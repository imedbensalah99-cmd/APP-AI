const HASH = /^[a-f0-9]{64}$/;
const MAX_EVENTS = 1000;

/**
 * Create a compact checkpoint to store independently from the audit export.
 * The caller must protect the checkpoint in a separate trusted location.
 */
export function createAuditCheckpoint(verification) {
  if (!verification || verification.valid !== true ||
      !Number.isSafeInteger(verification.count) ||
      verification.count < 0 || verification.count > MAX_EVENTS ||
      typeof verification.headHash !== 'string' || !HASH.test(verification.headHash)) {
    throw new TypeError('a valid audit-chain verification result is required');
  }
  return Object.freeze({
    schemaVersion: 1,
    eventCount: verification.count,
    headHash: verification.headHash
  });
}

/** Compare a freshly verified chain with a separately retained checkpoint. */
export function verifyAuditCheckpoint(checkpoint, verification) {
  if (!checkpoint || typeof checkpoint !== 'object' || Array.isArray(checkpoint) ||
      Object.keys(checkpoint).sort().join(',') !== 'eventCount,headHash,schemaVersion' ||
      checkpoint.schemaVersion !== 1 ||
      !Number.isSafeInteger(checkpoint.eventCount) ||
      checkpoint.eventCount < 0 || checkpoint.eventCount > MAX_EVENTS ||
      typeof checkpoint.headHash !== 'string' || !HASH.test(checkpoint.headHash)) {
    return { valid: false, reason: 'invalid_checkpoint' };
  }
  if (!verification || verification.valid !== true ||
      !Number.isSafeInteger(verification.count) ||
      typeof verification.headHash !== 'string' || !HASH.test(verification.headHash)) {
    return { valid: false, reason: 'invalid_chain_verification' };
  }
  if (verification.count < checkpoint.eventCount) {
    return { valid: false, reason: 'checkpoint_truncation' };
  }
  if (verification.count === checkpoint.eventCount && verification.headHash !== checkpoint.headHash) {
    return { valid: false, reason: 'checkpoint_mismatch' };
  }
  return { valid: true, anchoredCount: checkpoint.eventCount, currentCount: verification.count,
    advanced: verification.count > checkpoint.eventCount };
}
