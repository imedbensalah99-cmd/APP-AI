import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuditChain, verifyAuditChain } from './index.mjs';

const event = (eventId = 'evt-1', details = { attempt: 1 }) => ({
  eventId, timestamp: '2026-12-22T05:00:00.000Z', actor: 'worker-a',
  action: 'task.lease.claimed', resourceType: 'task', resourceId: 'task-42',
  outcome: 'accepted', details
});

test('appends ordered records with a verifiable hash chain', () => {
  const chain = createAuditChain();
  chain.append(event());
  chain.append(event('evt-2'));
  assert.equal(chain.size, 2);
  assert.equal(chain.verify().valid, true);
  assert.equal(chain.export()[1].previousHash, chain.export()[0].hash);
});

test('isolates appended details from caller mutation', () => {
  const chain = createAuditChain();
  const input = event();
  chain.append(input);
  input.details.attempt = 99;
  assert.equal(chain.verify().valid, true);
  assert.equal(chain.export()[0].event.details.attempt, 1);
});

test('detects modified event details', () => {
  const chain = createAuditChain(); chain.append(event());
  const copy = chain.export(); copy[0].event.details.attempt = 9;
  assert.deepEqual(verifyAuditChain(copy), { valid: false, reason: 'hash_mismatch', index: 0 });
});

test('detects reordered or removed records', () => {
  const chain = createAuditChain(); chain.append(event()); chain.append(event('evt-2'));
  assert.equal(verifyAuditChain(chain.export().reverse()).valid, false);
  assert.equal(verifyAuditChain(chain.export().slice(1)).valid, false);
});

test('rejects duplicate IDs and unknown fields', () => {
  const chain = createAuditChain(); chain.append(event());
  assert.throws(() => chain.append(event()), /duplicate eventId/);
  assert.throws(() => chain.append({ ...event('evt-2'), secret: 'no' }), /unknown event field/);
});

test('rejects non-JSON values and oversized details', () => {
  const chain = createAuditChain();
  assert.throws(() => chain.append(event('evt-2', { bad: undefined })), /JSON-safe/);
  assert.throws(() => chain.append(event('evt-3', { note: 'x'.repeat(17000) })), /16 KiB/);
});

test('enforces bounded capacity and maxEvents configuration', () => {
  const chain = createAuditChain({ maxEvents: 1 }); chain.append(event());
  assert.throws(() => chain.append(event('evt-2')), /capacity/);
  assert.throws(() => createAuditChain({ maxEvents: 1001 }), /between 1 and 1000/);
});

test('returns an empty valid chain and normalizes timestamps', () => {
  const chain = createAuditChain();
  assert.deepEqual(chain.verify(), { valid: true, count: 0, headHash: '0'.repeat(64) });
  assert.equal(chain.append({ ...event(), timestamp: '2026-12-22T05:00:00Z' }).event.timestamp, '2026-12-22T05:00:00.000Z');
});
