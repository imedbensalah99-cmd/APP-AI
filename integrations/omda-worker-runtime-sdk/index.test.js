import test from 'node:test';
import assert from 'node:assert/strict';
import { OmdaWorkerRuntimeClient, OmdaWorkerRuntimeError } from './index.js';

const sessionId = '123e4567-e89b-42d3-a456-426614174000';
const leaseId = '223e4567-e89b-42d3-a456-426614174000';
const approvalId = '323e4567-e89b-42d3-a456-426614174000';
const token = 'a'.repeat(43);
const baseUrl = 'https://worker.example.test/api/omda/worker';

function client(fetchImpl) {
  return new OmdaWorkerRuntimeClient({ baseUrl, workerToken: token, fetchImpl });
}

test('validates HTTPS origin and credential format before making a request', () => {
  assert.throws(() => new OmdaWorkerRuntimeClient({ baseUrl: 'http://worker.test', workerToken: token }));
  assert.throws(() => new OmdaWorkerRuntimeClient({ baseUrl, workerToken: 'short' }));
});

test('GET identity attaches bearer token and parses JSON', async () => {
  const api = client(async (url, init) => {
    assert.equal(url, baseUrl + '/me');
    assert.equal(init.headers.Authorization, 'Bearer ' + token);
    return new Response(JSON.stringify({ workerId: 'worker-1' }), { status: 200 });
  });
  assert.deepEqual(await api.getIdentity(), { workerId: 'worker-1' });
});

test('lease claim sends bounded POST body and does not retry', async () => {
  let calls = 0;
  const api = client(async (_url, init) => {
    calls += 1;
    assert.equal(init.method, 'POST');
    assert.equal(init.body, JSON.stringify({ ttlSeconds: 60 }));
    return new Response(JSON.stringify({ leaseId }), { status: 201 });
  });
  assert.deepEqual(await api.claimLease(sessionId, { ttlSeconds: 60 }), { leaseId });
  assert.equal(calls, 1);
});

test('approval consume preserves server errors and makes one request only', async () => {
  let calls = 0;
  const api = client(async () => {
    calls += 1;
    return new Response(JSON.stringify({ error: { type: 'worker_approval_expired', message: 'Expired' } }), { status: 410 });
  });
  await assert.rejects(
    api.consumeApproval(sessionId, {
      approvalId, action: 'task.prepare', leaseId, leaseToken: token, leaseRevision: 1,
    }),
    error => error instanceof OmdaWorkerRuntimeError && error.status === 410 && error.code === 'worker_approval_expired',
  );
  assert.equal(calls, 1);
});

test('rejects invalid session IDs before network access', async () => {
  let calls = 0;
  const api = client(async () => { calls += 1; return new Response('{}'); });
  assert.throws(() => api.getLease('../bad'));
  assert.equal(calls, 0);
});

test('refuses request bodies over the documented envelope cap', async () => {
  let calls = 0;
  const api = client(async () => { calls += 1; return new Response('{}'); });
  await assert.rejects(
    api.consumeApproval(sessionId, {
      approvalId, action: 'artifact.generate', leaseId, leaseToken: token, leaseRevision: 1,
      fileName: 'large.txt', format: 'txt', content: 'x'.repeat(281 * 1024),
    }),
    RangeError,
  );
  assert.equal(calls, 0);
});
