import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuditChain } from './index.mjs';
import { createAuditCheckpoint } from './checkpoint.mjs';
import { createAuditEvidenceReport } from './evidence-report.mjs';

function event(eventId) {
  return {
    eventId, timestamp: '2026-12-24T05:00:00.000Z', actor: 'worker-a',
    action: 'task.completed', resourceType: 'task', resourceId: 'task-1',
    outcome: 'succeeded', details: { attempt: 1 }
  };
}

test('creates a valid metadata-only report at the checkpoint head', () => {
  const chain = createAuditChain(); chain.append(event('evt-1'));
  const checkpoint = createAuditCheckpoint(chain.verify());
  const report = createAuditEvidenceReport(chain.export(), checkpoint);
  assert.equal(report.status, 'valid');
  assert.equal(report.chainCount, 1);
  assert.equal(report.advanced, false);
  assert.match(report.integrityDigest, /^[a-f0-9]{64}$/);
  assert.equal('details' in report, false);
});

test('accepts append-only growth when the original anchor remains present', () => {
  const chain = createAuditChain(); chain.append(event('evt-1'));
  const checkpoint = createAuditCheckpoint(chain.verify());
  chain.append(event('evt-2'));
  const report = createAuditEvidenceReport(chain.export(), checkpoint);
  assert.equal(report.status, 'valid');
  assert.equal(report.advanced, true);
});

test('detects a changed historical anchor after later events were appended', () => {
  const chain = createAuditChain(); chain.append(event('evt-1'));
  const checkpoint = createAuditCheckpoint(chain.verify());
  chain.append(event('evt-2'));
  const tamperedCheckpoint = { ...checkpoint, headHash: 'f'.repeat(64) };
  const report = createAuditEvidenceReport(chain.export(), tamperedCheckpoint);
  assert.equal(report.status, 'invalid');
  assert.equal(report.reason, 'checkpoint_anchor_mismatch');
});

test('detects truncation below the checkpoint count', () => {
  const chain = createAuditChain(); chain.append(event('evt-1')); chain.append(event('evt-2'));
  const checkpoint = createAuditCheckpoint(chain.verify());
  const report = createAuditEvidenceReport(chain.export().slice(0, 1), checkpoint);
  assert.equal(report.status, 'invalid');
  assert.equal(report.reason, 'checkpoint_truncation');
});

test('rejects a tampered audit record', () => {
  const chain = createAuditChain(); chain.append(event('evt-1'));
  const checkpoint = createAuditCheckpoint(chain.verify());
  const records = chain.export(); records[0].event.outcome = 'failed';
  assert.equal(createAuditEvidenceReport(records, checkpoint).status, 'invalid');
});

test('rejects malformed checkpoints without exposing event contents', () => {
  const chain = createAuditChain(); chain.append(event('evt-1'));
  const report = createAuditEvidenceReport(chain.export(), { schemaVersion: 1 });
  assert.equal(report.status, 'invalid');
  assert.equal(report.reason, 'invalid_checkpoint');
  assert.equal(JSON.stringify(report).includes('worker-a'), false);
});
