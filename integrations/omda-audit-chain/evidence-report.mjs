import { createHash } from 'node:crypto';
import { verifyAuditChain } from './index.mjs';
import { verifyAuditCheckpoint } from './checkpoint.mjs';

const GENESIS = '0'.repeat(64);
const HASH = /^[a-f0-9]{64}$/;

/** Metadata-only report. Keep the checkpoint independently from the chain export. */
export function createAuditEvidenceReport(records, checkpoint) {
  const chain = verifyAuditChain(records);
  if (!chain.valid) return Object.freeze({
    schemaVersion: 1, status: 'invalid', reason: chain.reason,
    invalidIndex: Number.isSafeInteger(chain.index) ? chain.index : null,
    chainCount: Array.isArray(records) ? records.length : null
  });

  const checked = verifyAuditCheckpoint(checkpoint, chain);
  if (!checked.valid) return Object.freeze({
    schemaVersion: 1, status: 'invalid', reason: checked.reason,
    chainCount: chain.count,
    checkpointCount: Number.isSafeInteger(checkpoint?.eventCount) ? checkpoint.eventCount : null
  });

  // The summary-only checkpoint helper cannot verify the historical anchor
  // after append. Compare the record at the anchored sequence explicitly.
  const anchoredHash = checkpoint.eventCount === 0
    ? GENESIS
    : records[checkpoint.eventCount - 1]?.hash;

  if (anchoredHash !== checkpoint.headHash || !HASH.test(anchoredHash ?? '')) {
    return Object.freeze({
      schemaVersion: 1, status: 'invalid', reason: 'checkpoint_anchor_mismatch',
      chainCount: chain.count, checkpointCount: checkpoint.eventCount
    });
  }

  const payload = {
    schemaVersion: 1, status: 'valid', chainCount: chain.count,
    checkpointCount: checkpoint.eventCount, advanced: checked.advanced,
    headHash: chain.headHash, checkpointHash: checkpoint.headHash
  };
  const integrityDigest = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  return Object.freeze({ ...payload, integrityDigest });
}
