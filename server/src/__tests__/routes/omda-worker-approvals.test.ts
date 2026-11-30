import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { getDb, initDb } from '../../db/index.js';
import { down as downApprovals } from '../../db/migrations/20261130_000001_omda_worker_approvals.js';
import { mintDashboardToken } from '../helpers/auth.js';
import { createSession, createUser } from '../../services/auth.js';
import { createOmdaWorkerApproval } from '../../services/omda-worker-approvals.js';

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
  const created = await request('POST', '/api/omda/task-sessions', { label, planSha256: 'd'.repeat(64) }, token);
  expect(created.status).toBe(201);
  const id = created.body.session.id as string;
  const started = await request('POST', '/api/omda/task-sessions/' + id + '/transitions', { action: 'start', expectedRevision: 0 }, token);
  expect(started.status).toBe(200);
  return id;
}
async function assign(workerId: string, sessionId: string) {
  const response = await request('POST', '/api/omda/workers/' + workerId + '/assignments', { sessionId });
  expect(response.status).toBe(201);
  return response.body.assignment;
}
async function claim(workerToken: string, sessionId: string) {
  const response = await request('POST', '/api/omda/worker/task-sessions/' + sessionId + '/lease/claim', { ttlSeconds: 90 }, workerToken);
  expect(response.status).toBe(201);
  return response.body as { lease: { leaseId: string; revision: number }; leaseToken: string };
}
function consumeBody(approvalId: string, action: string, lease: { lease: { leaseId: string; revision: number }; leaseToken: string }) {
  return {
    approvalId,
    action,
    leaseId: lease.lease.leaseId,
    leaseToken: lease.leaseToken,
    leaseRevision: lease.lease.revision,
  };
}

describe('OMDA human approval gateway', () => {
  beforeAll(() => {
    originalEncryptionKey = process.env.ENCRYPTION_KEY;
    process.env.ENCRYPTION_KEY = '3'.repeat(64);
    initDb(':memory:');
    app = createApp();
    dashboardToken = mintDashboardToken('approval-owner@example.com');
  });
  afterAll(() => {
    if (originalEncryptionKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = originalEncryptionKey;
  });

  it('requires dashboard ownership, a running session and an explicit worker assignment', async () => {
    const worker = await createWorker('approval-owner-worker');
    const sessionId = await createRunningSession('Approval assignment gate');
    const denied = await request('POST', '/api/omda/workers/' + worker.worker.id + '/approvals', {
      sessionId, action: 'task.prepare',
    });
    expect(denied.status).toBe(403);
    expect(denied.body.error.type).toBe('worker_assignment_required');

    await assign(worker.worker.id, sessionId);
    const created = await request('POST', '/api/omda/workers/' + worker.worker.id + '/approvals', {
      sessionId, action: 'task.prepare',
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      created: true,
      ttlSeconds: 120,
      approval: { workerId: worker.worker.workerId, sessionId, action: 'task.prepare', status: 'approved', revision: 1 },
      verification: { valid: true, eventCount: 1 },
    });
    const unauthenticated = await request('GET', '/api/omda/workers/' + worker.worker.id + '/approvals', undefined, null);
    expect(unauthenticated.status).toBe(401);
    const listed = await request('GET', '/api/omda/workers/' + worker.worker.id + '/approvals');
    expect(listed.status).toBe(200);
    expect(listed.body.items).toHaveLength(1);
    expect(JSON.stringify(listed.body)).not.toContain('token_hash');
  });

  it('consumes one matching approval exactly once while the assigned worker owns a live lease', async () => {
    const worker = await createWorker('one-time-approval-worker');
    const sessionId = await createRunningSession('One-time approval');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const created = await request('POST', '/api/omda/workers/' + worker.worker.id + '/approvals', {
      sessionId, action: 'artifact.generate', ttlSeconds: 60,
    });
    expect(created.status).toBe(201);
    const approvalId = created.body.approval.id as string;

    const mismatch = await request('POST', '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      consumeBody(approvalId, 'job.draft', lease), worker.workerToken);
    expect(mismatch.status).toBe(403);
    expect(mismatch.body.error.type).toBe('worker_approval_action_mismatch');

    const consumed = await request('POST', '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      consumeBody(approvalId, 'artifact.generate', lease), worker.workerToken);
    expect(consumed.status).toBe(200);
    expect(consumed.body).toMatchObject({
      decision: 'approved_and_consumed',
      executionStarted: false,
      effect: 'none',
      approval: { id: approvalId, status: 'consumed', revision: 2 },
    });
    const replay = await request('POST', '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      consumeBody(approvalId, 'artifact.generate', lease), worker.workerToken);
    expect(replay.status).toBe(409);
    expect(replay.body.error.type).toBe('worker_approval_not_active');
    const verified = await request('GET', '/api/omda/workers/' + worker.worker.id + '/approvals/' + approvalId + '/verify');
    expect(verified.body).toMatchObject({ valid: true, eventCount: 2, approval: { status: 'consumed' } });
  });

  it('rejects a different worker even when it is assigned to the same session', async () => {
    const first = await createWorker('approval-worker-first');
    const second = await createWorker('approval-worker-second');
    const sessionId = await createRunningSession('Approval worker binding');
    await assign(first.worker.id, sessionId);
    await assign(second.worker.id, sessionId);
    const lease = await claim(first.workerToken, sessionId);
    const created = await request('POST', '/api/omda/workers/' + first.worker.id + '/approvals', {
      sessionId, action: 'website.preview',
    });
    expect(created.status).toBe(201);
    const denied = await request('POST', '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      consumeBody(created.body.approval.id, 'website.preview', lease), second.workerToken);
    expect(denied.status).toBe(403);
    expect(denied.body.error.type).toBe('lease_worker_mismatch');
  });

  it('does not revive an approval after its original worker assignment is revoked and regranted', async () => {
    const worker = await createWorker('assignment-bound-approval-worker');
    const sessionId = await createRunningSession('Assignment-bound approval');
    await assign(worker.worker.id, sessionId);
    const oldLease = await claim(worker.workerToken, sessionId);
    const created = await request('POST', '/api/omda/workers/' + worker.worker.id + '/approvals', {
      sessionId, action: 'task.prepare',
    });
    expect(created.status).toBe(201);

    const assignment = await request('GET', '/api/omda/workers/' + worker.worker.id + '/assignments');
    const active = assignment.body.items.find((item: { assignment: { status: string } }) => item.assignment.status === 'active').assignment;
    const revoked = await request('POST', '/api/omda/workers/' + worker.worker.id + '/assignments/' + sessionId + '/revoke', {
      expectedRevision: active.revision,
    });
    expect(revoked.status).toBe(200);
    await assign(worker.worker.id, sessionId);
    const newLease = await claim(worker.workerToken, sessionId);
    expect(newLease.lease.leaseId).not.toBe(oldLease.lease.leaseId);

    const denied = await request('POST', '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      consumeBody(created.body.approval.id, 'task.prepare', newLease), worker.workerToken);
    expect(denied.status).toBe(409);
    expect(denied.body.error.type).toBe('worker_approval_assignment_changed');

    const reapproved = await request('POST', '/api/omda/workers/' + worker.worker.id + '/approvals', {
      sessionId, action: 'task.prepare',
    });
    expect(reapproved.status).toBe(201);
    expect(reapproved.body.created).toBe(true);
    expect(reapproved.body.approval.id).not.toBe(created.body.approval.id);
    const oldVerification = await request('GET', '/api/omda/workers/' + worker.worker.id + '/approvals/' + created.body.approval.id + '/verify');
    expect(oldVerification.body).toMatchObject({ valid: true, approval: { status: 'revoked' } });
  });

  it('records expiry and refuses a late consume', async () => {
    const worker = await createWorker('expired-approval-worker');
    const sessionId = await createRunningSession('Expired approval');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const oldNow = new Date(Date.now() - 120_000);
    const owner = getDb().prepare('SELECT user_id FROM omda_workers WHERE id = ?').get(worker.worker.id) as { user_id: number };
    const created = createOmdaWorkerApproval(getDb(), owner.user_id, worker.worker.id, {
      sessionId, action: 'email.draft', ttlSeconds: 30,
    }, oldNow);
    const response = await request('POST', '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      consumeBody(created.approval.id, 'email.draft', lease), worker.workerToken);
    expect(response.status).toBe(410);
    expect(response.body.error.type).toBe('worker_approval_expired');
    const verified = await request('GET', '/api/omda/workers/' + worker.worker.id + '/approvals/' + created.approval.id + '/verify');
    expect(verified.body).toMatchObject({ valid: true, eventCount: 2, approval: { status: 'expired' } });
  });

  it('allows the owner to revoke an unused approval and rejects unsupported external actions', async () => {
    const worker = await createWorker('revocable-approval-worker');
    const sessionId = await createRunningSession('Revocable approval');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const created = await request('POST', '/api/omda/workers/' + worker.worker.id + '/approvals', {
      sessionId, action: 'job.draft',
    });
    expect(created.status).toBe(201);
    const invalid = await request('POST', '/api/omda/workers/' + worker.worker.id + '/approvals', {
      sessionId, action: 'email.send',
    });
    expect(invalid.status).toBe(400);
    const revoked = await request('POST', '/api/omda/workers/' + worker.worker.id + '/approvals/' + created.body.approval.id + '/revoke', {
      expectedRevision: 1,
    });
    expect(revoked.status).toBe(200);
    expect(revoked.body).toMatchObject({ approval: { status: 'revoked', revision: 2 }, verification: { valid: true, eventCount: 2 } });
    const denied = await request('POST', '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      consumeBody(created.body.approval.id, 'job.draft', lease), worker.workerToken);
    expect(denied.status).toBe(409);
    expect(denied.body.error.type).toBe('worker_approval_not_active');
  });

  it('fails closed when the approval audit chain is tampered with and protects retained records from rollback', async () => {
    const worker = await createWorker('tampered-approval-worker');
    const sessionId = await createRunningSession('Approval audit tampering');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const created = await request('POST', '/api/omda/workers/' + worker.worker.id + '/approvals', {
      sessionId, action: 'task.prepare',
    });
    expect(created.status).toBe(201);
    getDb().exec('DROP TRIGGER trg_omda_worker_approval_events_no_update');
    getDb().prepare('UPDATE omda_worker_approval_events SET event_hash = ? WHERE approval_id = ? AND seq = 0')
      .run('f'.repeat(64), created.body.approval.id);
    const denied = await request('POST', '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume',
      consumeBody(created.body.approval.id, 'task.prepare', lease), worker.workerToken);
    expect(denied.status).toBe(409);
    expect(denied.body.error.type).toBe('worker_approval_invalid');
    const verification = await request('GET', '/api/omda/workers/' + worker.worker.id + '/approvals/' + created.body.approval.id + '/verify');
    expect(verification.body).toMatchObject({ valid: false, reason: 'event_hash_mismatch' });
    expect(() => downApprovals(getDb())).toThrow(/approval records or audit history are retained/i);
  });

  it('serializes concurrent consumers so only one request can consume the approval', async () => {
    const worker = await createWorker('concurrent-approval-worker');
    const sessionId = await createRunningSession('Concurrent approval consume');
    await assign(worker.worker.id, sessionId);
    const lease = await claim(worker.workerToken, sessionId);
    const created = await request('POST', '/api/omda/workers/' + worker.worker.id + '/approvals', {
      sessionId, action: 'artifact.generate',
    });
    expect(created.status).toBe(201);
    const path = '/api/omda/worker/task-sessions/' + sessionId + '/approvals/consume';
    const body = consumeBody(created.body.approval.id, 'artifact.generate', lease);
    const results = await Promise.all([
      request('POST', path, body, worker.workerToken),
      request('POST', path, body, worker.workerToken),
    ]);
    expect(results.map(item => item.status).sort()).toEqual([200, 409]);
  });

  it('does not reveal another owner’s worker registry', async () => {
    const worker = await createWorker('owner-private-approval-worker');
    const otherUser = createUser('approval-other-owner@example.com', 'password123');
    const otherToken = createSession(otherUser.userId);
    const hidden = await request('POST', '/api/omda/workers/' + worker.worker.id + '/approvals', {
      sessionId: '00000000-0000-4000-8000-000000000001', action: 'task.prepare',
    }, otherToken);
    expect(hidden.status).toBe(404);
  });
});
