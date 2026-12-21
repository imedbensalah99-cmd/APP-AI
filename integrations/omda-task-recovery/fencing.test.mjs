import test from 'node:test';
import assert from 'node:assert/strict';
import { checkLeaseFence } from './fencing.mjs';

const current = { leaseFence: 7, currentFence: 7, leaseOwner: 'worker-a', currentOwner: 'worker-a' };

test('accepts the current owner with the current fencing token', () => {
  assert.deepEqual(checkLeaseFence(current), { accepted: true, reason: 'current_lease_owner' });
});
test('rejects a stale worker after a newer lease was issued', () => {
  assert.deepEqual(checkLeaseFence({ ...current, leaseFence: 6 }), { accepted: false, reason: 'stale_fence' });
});
test('rejects a token from an unknown future generation', () => {
  assert.deepEqual(checkLeaseFence({ ...current, leaseFence: 8 }), { accepted: false, reason: 'unknown_future_fence' });
});
test('rejects a changed owner even when the numeric token matches', () => {
  assert.deepEqual(checkLeaseFence({ ...current, currentOwner: 'worker-b' }), { accepted: false, reason: 'lease_owner_changed' });
});
test('rejects malformed tokens and unknown fields', () => {
  assert.throws(() => checkLeaseFence({ ...current, leaseFence: 0 }), /positive safe integer/);
  assert.throws(() => checkLeaseFence({ ...current, secret: 'x' }), /unknown field/);
});
