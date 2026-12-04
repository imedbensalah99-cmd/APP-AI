import test from 'node:test';
import assert from 'node:assert/strict';
import { runWorkerPreflight } from './preflight.js';

test('reports authenticated readiness without exposing identity payload', async () => {
  const result = await runWorkerPreflight({ getIdentity: async () => ({ workerId: 'worker-secret-label', token: 'never-return-this' }) });
  assert.deepEqual(result, { ok: true, checks: [{ name: 'runtime_authentication', status: 'pass', detail: 'authenticated' }] });
  assert.equal(JSON.stringify(result).includes('never-return-this'), false);
  assert.equal(JSON.stringify(result).includes('worker-secret-label'), false);
});

test('fails closed for malformed identity responses', async () => {
  const result = await runWorkerPreflight({ getIdentity: async () => ({ workerId: '' }) });
  assert.equal(result.ok, false);
  assert.equal(result.checks[0].detail, 'invalid_identity_response');
});

test('returns sanitized server error code and status only', async () => {
  const result = await runWorkerPreflight({ getIdentity: async () => {
    const error = new Error('Bearer abc must never escape');
    error.status = 401;
    error.code = 'worker_unauthorized';
    throw error;
  } });
  assert.deepEqual(result, { ok: false, checks: [{ name: 'runtime_authentication', status: 'fail', detail: 'worker_unauthorized', httpStatus: 401 }] });
  assert.equal(JSON.stringify(result).includes('Bearer'), false);
});

test('does not throw when client contract is absent', async () => {
  assert.deepEqual(await runWorkerPreflight(null), {
    ok: false, checks: [{ name: 'client', status: 'fail', detail: 'invalid_client' }],
  });
});
