import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuditCheckpoint, verifyAuditCheckpoint } from './checkpoint.mjs';

const hash = 'a'.repeat(64);
const good = { valid: true, count: 3, headHash: hash };

test('creates a minimal checkpoint from verified chain metadata', () => {
  assert.deepEqual(createAuditCheckpoint(good), { schemaVersion: 1, eventCount: 3, headHash: hash });
});
test('rejects unverified or malformed source metadata', () => {
  assert.throws(() => createAuditCheckpoint({ ...good, valid: false }), /valid audit-chain/);
  assert.throws(() => createAuditCheckpoint({ ...good, count: 1001 }), /valid audit-chain/);
});
test('accepts an unchanged anchored chain', () => {
  assert.equal(verifyAuditCheckpoint(createAuditCheckpoint(good), good).valid, true);
});
test('detects truncation below the anchor', () => {
  assert.deepEqual(verifyAuditCheckpoint(createAuditCheckpoint(good), { valid: true, count: 2, headHash: hash }),
    { valid: false, reason: 'checkpoint_truncation' });
});
test('detects a rewritten chain at the anchored length', () => {
  assert.deepEqual(verifyAuditCheckpoint(createAuditCheckpoint(good), { valid: true, count: 3, headHash: 'b'.repeat(64) }),
    { valid: false, reason: 'checkpoint_mismatch' });
});
test('allows append-only growth after a trusted anchor', () => {
  assert.deepEqual(verifyAuditCheckpoint(createAuditCheckpoint(good), { valid: true, count: 4, headHash: 'c'.repeat(64) }),
    { valid: true, anchoredCount: 3, currentCount: 4, advanced: true });
});
test('rejects extra checkpoint fields and invalid verification metadata', () => {
  assert.equal(verifyAuditCheckpoint({ ...createAuditCheckpoint(good), extra: true }, good).reason, 'invalid_checkpoint');
  assert.equal(verifyAuditCheckpoint(createAuditCheckpoint(good), { valid: false }).reason, 'invalid_chain_verification');
});
