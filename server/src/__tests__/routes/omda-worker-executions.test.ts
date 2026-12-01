import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { getDb, initDb } from '../../db/index.js';
import { down as downExecutions } from '../../db/migrations/20261130_000002_omda_worker_executions.js';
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

async function createRunningSession(label: string, token = dashboardToken): Promise<string> {
  const created = await request('POST', '/api/omda/task-sessions', {
    label,
    planSha256: 'e'.repeat(64),
  }, token);
  expect(created.status).toBe(201);
  const id = created.body.session.id as string;
  const started = await request('POST', '/api/omda/task-sessions/' + id + '/transitions', {
    action: 'start',
    expectedRevision: 0,
  }, token);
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

function consumeBody(approvalId: string, lease: { lease: { leaseId: string; revision: number }; leaseToken: string }) {
  return {
    approvalId,
    action: 'task.prepare',
    leaseId: lease.lease.leaseId,
    leaseToken: lease.leaseToken,
    leaseRevision: lease.lease.revision,
  };
}

describe('OMDA approved local task preparation', () => {
  beforeAll(() => {
    originalEncryptionKey = process.env.ENCRYPTION_KEY;
    process.env.ENCRYPTION_KEY = '4'.repeat(64);
    initDb(':memory:');
    app = createApp();
    dashboardToken = mintDashboardToken('task-preparation-owner@example.com');
  });

  afterAll(() => {
    if (originalEncryptionKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = originalEncryptionKey;
  });

  it('creates one durable preparation artifact atomically with one-time approval consumption', async () => {
    const worker = await createWorker('task-preparation-worker');
    const sessionId = await createRunningSession('Prepare a secure task');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const approval = await request('POST', '/api/omda/workers/' + worker.worker.id + '/approvals', {
      sessionId,
      action: 'task.prepare',
      ttlSeconds: 120,
    });
    expect(approval.status).toBe(201);

    const consumed = await request(
      'POST',
      '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      consumeBody(approval.body.approval.id, lease),
      worker.workerToken,
    );
    expect(consumed.status).toBe(200);
    expect(consumed.body).toMatchObject({
      decision: 'approved_and_consumed',
      executionStarted: false,
      effect: 'internal_artifact_created',
      replayed: false,
      approval: { id: approval.body.approval.id, status: 'consumed', revision: 2 },
      execution: { action: 'task.prepare', status: 'succeeded' },
      verification: { valid: true },
      artifact: {
        kind: 'omda.task-preparation',
        task: { id: sessionId, label: 'Prepare a secure task', planSha256: 'e'.repeat(64) },
        integrity: { taskSessionLedgerValid: true, planContentIncluded: false },
        executionBoundary: {
          providerCalls: 0,
          externalNetwork: false,
          shellExecution: false,
          externalSideEffects: false,
        },
      },
    });
    expect(consumed.body.artifact.checklist).toHaveLength(3);

    const listed = await request('GET', '/api/omda/workers/' + worker.worker.id + '/executions');
    expect(listed.status).toBe(200);
    expect(listed.body.items).toHaveLength(1);
    expect(listed.body.items[0].verification.valid).toBe(true);
    const executionId = listed.body.items[0].execution.id as string;

    const exported = await request(
      'GET',
      '/api/omda/workers/' + worker.worker.id + '/executions/' + executionId + '/export',
    );
    expect(exported.status).toBe(200);
    expect(exported.body).toMatchObject({
      execution: { id: executionId, status: 'succeeded' },
      verification: { valid: true },
      artifact: { executionId, kind: 'omda.task-preparation' },
    });

    const replay = await request(
      'POST',
      '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      consumeBody(approval.body.approval.id, lease),
      worker.workerToken,
    );
    expect(replay.status).toBe(200);
    expect(replay.body.replayed).toBe(true);
    expect(replay.body.execution.id).toBe(executionId);
    const total = getDb().prepare('SELECT COUNT(*) AS count FROM omda_worker_executions').get() as { count: number };
    expect(total.count).toBe(1);
  });

  it('does not create an artifact for an authorization-only action without a local handler', async () => {
    const worker = await createWorker('authorization-only-worker');
    const sessionId = await createRunningSession('Website preview authorization only');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const approval = await request('POST', '/api/omda/workers/' + worker.worker.id + '/approvals', {
      sessionId,
      action: 'website.preview',
      ttlSeconds: 120,
    });
    expect(approval.status).toBe(201);
    const consumed = await request(
      'POST',
      '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      { ...consumeBody(approval.body.approval.id, lease), action: 'website.preview' },
      worker.workerToken,
    );
    expect(consumed.status).toBe(200);
    expect(consumed.body).toMatchObject({
      executionStarted: false,
      effect: 'none',
    });
    expect(consumed.body.artifact).toBeUndefined();
    const total = getDb().prepare('SELECT COUNT(*) AS count FROM omda_worker_executions').get() as { count: number };
    expect(total.count).toBe(1);
  });

  it('isolates execution history by owner and refuses modified artifact content', async () => {
    const worker = await createWorker('isolated-execution-worker');
    const sessionId = await createRunningSession('Integrity protected preparation');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const approval = await request('POST', '/api/omda/workers/' + worker.worker.id + '/approvals', {
      sessionId,
      action: 'task.prepare',
    });
    expect(approval.status).toBe(201);
    const consumed = await request(
      'POST',
      '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      consumeBody(approval.body.approval.id, lease),
      worker.workerToken,
    );
    expect(consumed.status).toBe(200);
    const executionId = consumed.body.execution.id as string;

    const otherToken = mintDashboardToken('different-task-preparation-owner@example.com');
    const denied = await request('GET', '/api/omda/workers/' + worker.worker.id + '/executions', undefined, otherToken);
    expect(denied.status).toBe(404);

    expect(() => downExecutions(getDb())).toThrow(/execution artifacts are retained/i);

    getDb().exec('DROP TRIGGER IF EXISTS trg_omda_worker_executions_no_update');
    getDb().prepare('UPDATE omda_worker_executions SET artifact_json = ? WHERE id = ?').run('{}', executionId);
    const tampered = await request(
      'GET',
      '/api/omda/workers/' + worker.worker.id + '/executions/' + executionId + '/export',
    );
    expect(tampered.status).toBe(409);
    expect(tampered.body.error.type).toBe('worker_execution_artifact_invalid');
  });
});
