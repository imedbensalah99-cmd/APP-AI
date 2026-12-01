import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { getDb, initDb } from '../../db/index.js';
import { down as downGeneratedArtifacts } from '../../db/migrations/20261201_000001_omda_worker_generated_artifacts.js';
import { mintDashboardToken } from '../helpers/auth.js';

let app: Express;
let dashboardToken = '';
let originalEncryptionKey: string | undefined;

async function request(method: string, path: string, body?: unknown, token: string | null = dashboardToken) {
  const server = app.listen(0);
  const address = server.address() as { port: number };
  try {
    const response = await fetch('http://127.0.0.1:' + address.port + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

async function createWorker(label: string) {
  const response = await request('POST', '/api/omda/workers', { label });
  expect(response.status).toBe(201);
  return response.body as { worker: { id: string; workerId: string }; workerToken: string };
}

async function createRunningSession(label: string): Promise<string> {
  const created = await request('POST', '/api/omda/task-sessions', {
    label,
    planSha256: 'a'.repeat(64),
  });
  expect(created.status).toBe(201);
  const id = created.body.session.id as string;
  const started = await request('POST', '/api/omda/task-sessions/' + id + '/transitions', {
    action: 'start',
    expectedRevision: 0,
  });
  expect(started.status).toBe(200);
  return id;
}

async function assign(workerId: string, sessionId: string) {
  const response = await request('POST', '/api/omda/workers/' + workerId + '/assignments', { sessionId });
  expect(response.status).toBe(201);
}

async function claim(workerToken: string, sessionId: string) {
  const response = await request(
    'POST',
    '/api/omda/worker/task-sessions/' + sessionId + '/lease/claim',
    { ttlSeconds: 90 },
    workerToken,
  );
  expect(response.status).toBe(201);
  return response.body as { lease: { leaseId: string; revision: number }; leaseToken: string };
}

async function createApproval(workerId: string, sessionId: string) {
  const response = await request('POST', '/api/omda/workers/' + workerId + '/approvals', {
    sessionId,
    action: 'artifact.generate',
    ttlSeconds: 120,
  });
  expect(response.status).toBe(201);
  return response.body.approval.id as string;
}

function generationBody(
  approvalId: string,
  lease: { lease: { leaseId: string; revision: number }; leaseToken: string },
  fileName: string,
  format: 'txt' | 'md' | 'json',
  content: string,
) {
  return {
    approvalId,
    action: 'artifact.generate',
    leaseId: lease.lease.leaseId,
    leaseToken: lease.leaseToken,
    leaseRevision: lease.lease.revision,
    fileName,
    format,
    content,
  };
}

describe('OMDA approved generated artifacts', () => {
  beforeAll(() => {
    originalEncryptionKey = process.env.ENCRYPTION_KEY;
    process.env.ENCRYPTION_KEY = '5'.repeat(64);
    initDb(':memory:');
    app = createApp();
    dashboardToken = mintDashboardToken('generated-artifact-owner@example.com');
  });

  afterAll(() => {
    if (originalEncryptionKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = originalEncryptionKey;
  });

  it('creates, lists and exports an approved JSON file with a verified digest', async () => {
    const worker = await createWorker('json-artifact-worker');
    const sessionId = await createRunningSession('Generate JSON artifact');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const approvalId = await createApproval(worker.worker.id, sessionId);
    const content = JSON.stringify({ title: 'OMDA report', items: [1, 2, 3], payload: 'x'.repeat(4_096) }, null, 2);

    const consumed = await request(
      'POST',
      '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      generationBody(approvalId, lease, 'report.json', 'json', content),
      worker.workerToken,
    );
    expect(consumed.status).toBe(200);
    expect(consumed.body).toMatchObject({
      decision: 'approved_and_consumed',
      executionStarted: false,
      effect: 'downloadable_artifact_created',
      replayed: false,
      generatedArtifact: {
        fileName: 'report.json',
        format: 'json',
        status: 'succeeded',
      },
      generatedArtifactVerification: { valid: true },
    });

    const listed = await request('GET', '/api/omda/workers/' + worker.worker.id + '/generated-artifacts');
    expect(listed.status).toBe(200);
    expect(listed.body.items).toHaveLength(1);
    expect(listed.body.items[0].verification.valid).toBe(true);
    const artifactId = listed.body.items[0].artifact.id as string;

    const exported = await request(
      'GET',
      '/api/omda/workers/' + worker.worker.id + '/generated-artifacts/' + artifactId + '/export',
    );
    expect(exported.status).toBe(200);
    expect(exported.body.verification.valid).toBe(true);
    expect(exported.body.artifact.content).toBe(content);
    expect(exported.body.artifact.fileName).toBe('report.json');
  });

  it('rolls back approval consumption for unsafe filenames, invalid JSON and oversized UTF-8 content', async () => {
    const worker = await createWorker('validation-artifact-worker');
    const sessionId = await createRunningSession('Validate generated artifact input');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const approvalId = await createApproval(worker.worker.id, sessionId);
    const pathTraversal = await request(
      'POST',
      '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      generationBody(approvalId, lease, '../report.json', 'json', '{"safe":true}'),
      worker.workerToken,
    );
    expect(pathTraversal.status).toBe(400);

    const invalidJson = await request(
      'POST',
      '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      generationBody(approvalId, lease, 'report.json', 'json', '{invalid'),
      worker.workerToken,
    );
    expect(invalidJson.status).toBe(400);
    expect(invalidJson.body.error.type).toBe('generated_artifact_json_invalid');

    const oversized = await request(
      'POST',
      '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      generationBody(approvalId, lease, 'oversized.txt', 'txt', '😀'.repeat(16_385)),
      worker.workerToken,
    );
    expect(oversized.status).toBe(413);
    const approvals = await request('GET', '/api/omda/workers/' + worker.worker.id + '/approvals');
    expect(approvals.body.items[0].approval).toMatchObject({ id: approvalId, status: 'approved', revision: 1 });

    const valid = await request(
      'POST',
      '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      generationBody(approvalId, lease, 'notes.md', 'md', '# Safe local note\nNo external side effects.'),
      worker.workerToken,
    );
    expect(valid.status).toBe(200);
    expect(valid.body.generatedArtifact.fileName).toBe('notes.md');
  });

  it('replays an identical generation request and rejects a different payload for the consumed approval', async () => {
    const worker = await createWorker('replay-artifact-worker');
    const sessionId = await createRunningSession('Replay generated artifact');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const approvalId = await createApproval(worker.worker.id, sessionId);
    const body = generationBody(approvalId, lease, 'summary.txt', 'txt', 'bounded local output');

    const first = await request(
      'POST',
      '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      body,
      worker.workerToken,
    );
    expect(first.status).toBe(200);
    const replay = await request(
      'POST',
      '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      body,
      worker.workerToken,
    );
    expect(replay.status).toBe(200);
    expect(replay.body.replayed).toBe(true);
    expect(replay.body.generatedArtifact.id).toBe(first.body.generatedArtifact.id);

    const changedPayload = await request(
      'POST',
      '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      generationBody(approvalId, lease, 'summary.txt', 'txt', 'different output'),
      worker.workerToken,
    );
    expect(changedPayload.status).toBe(409);
    expect(changedPayload.body.error.type).toBe('generated_artifact_replay_conflict');
  });

  it('isolates owner access, refuses rollback with retained files and detects content tampering', async () => {
    const worker = await createWorker('integrity-artifact-worker');
    const sessionId = await createRunningSession('Protect generated file');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const approvalId = await createApproval(worker.worker.id, sessionId);
    const consumed = await request(
      'POST',
      '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      generationBody(approvalId, lease, 'integrity.txt', 'txt', 'original content'),
      worker.workerToken,
    );
    expect(consumed.status).toBe(200);
    const artifactId = consumed.body.generatedArtifact.id as string;

    const otherToken = mintDashboardToken('different-generated-artifact-owner@example.com');
    const denied = await request('GET', '/api/omda/workers/' + worker.worker.id + '/generated-artifacts', undefined, otherToken);
    expect(denied.status).toBe(404);
    expect(() => downGeneratedArtifacts(getDb())).toThrow(/files are retained/i);

    getDb().exec('DROP TRIGGER IF EXISTS trg_omda_worker_generated_artifacts_no_update');
    getDb().prepare('UPDATE omda_worker_generated_artifacts SET content = ? WHERE id = ?').run('tampered content', artifactId);
    const tampered = await request(
      'GET',
      '/api/omda/workers/' + worker.worker.id + '/generated-artifacts/' + artifactId + '/export',
    );
    expect(tampered.status).toBe(409);
    expect(tampered.body.error.type).toBe('generated_artifact_integrity_invalid');
  });
});
