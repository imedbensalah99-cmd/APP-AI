const MAX_OWNER_LENGTH = 128;

/**
 * Pure fencing predicate for a worker's final write.
 * The caller MUST evaluate this inside the same DB transaction as its write:
 * currentFence and currentOwner must be read atomically with the mutation.
 */
export function checkLeaseFence(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('input must be an object');
  }
  const allowed = ['leaseFence', 'currentFence', 'leaseOwner', 'currentOwner'];
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) throw new TypeError('unknown field: ' + key);
  }
  const { leaseFence, currentFence, leaseOwner, currentOwner } = input;
  for (const [name, value] of [['leaseFence', leaseFence], ['currentFence', currentFence]]) {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new TypeError(name + ' must be a positive safe integer');
    }
  }
  for (const [name, value] of [['leaseOwner', leaseOwner], ['currentOwner', currentOwner]]) {
    if (typeof value !== 'string' || value.length < 1 || value.length > MAX_OWNER_LENGTH) {
      throw new TypeError(name + ' must be a non-empty bounded string');
    }
  }
  if (leaseFence !== currentFence) {
    return { accepted: false, reason: leaseFence < currentFence ? 'stale_fence' : 'unknown_future_fence' };
  }
  if (leaseOwner !== currentOwner) {
    return { accepted: false, reason: 'lease_owner_changed' };
  }
  return { accepted: true, reason: 'current_lease_owner' };
}
