import {verifyAuditLedger} from '../omda-freellmapi-audit/audit.mjs';

const MAX_BYTES = 256 * 1024;
const MAX_EVENTS = 500;

export function inspectAuditExport(input) {
  if (typeof input !== 'string' || Buffer.byteLength(input, 'utf8') > MAX_BYTES) {
    throw new RangeError('Audit export exceeds 256 KiB or is not text');
  }
  let parsed;
  try { parsed = JSON.parse(input); } catch { throw new TypeError('Invalid JSON export'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
      Object.keys(parsed).sort().join(',') !== 'events,schemaVersion' ||
      parsed.schemaVersion !== 1 || !Array.isArray(parsed.events) ||
      parsed.events.length > MAX_EVENTS) {
    throw new TypeError('Unsupported audit export schema');
  }
  const valid = verifyAuditLedger(parsed.events);
  const counts = Object.create(null);
  if (valid) for (const event of parsed.events) counts[event.type] = (counts[event.type] ?? 0) + 1;
  return Object.freeze({
    schemaVersion: 1,
    valid,
    eventCount: parsed.events.length,
    eventTypes: valid ? counts : {},
    firstTimestamp: valid ? (parsed.events[0]?.at ?? null) : null,
    lastTimestamp: valid ? (parsed.events.at(-1)?.at ?? null) : null,
    tamperEvidence: 'SHA-256 hash chain',
    detailDisclosure: false
  });
}
