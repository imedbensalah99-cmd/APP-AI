import { createHash } from 'node:crypto';

const MAX_EVENTS = 1000;
const MAX_EVENT_BYTES = 16 * 1024;
const MAX_DEPTH = 8;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const ACTION = /^[a-z][a-z0-9_.:-]{0,79}$/;
const OUTCOMES = new Set(['accepted', 'rejected', 'succeeded', 'failed', 'deferred']);
const GENESIS = '0'.repeat(64);

function canonical(value, depth = 0) {
  if (depth > MAX_DEPTH) throw new TypeError('details exceed maximum depth');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(v => canonical(v, depth + 1)).join(',') + ']';
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k], depth + 1)).join(',') + '}';
  }
  throw new TypeError('details must contain only JSON-safe values');
}
function digest(value) { return createHash('sha256').update(value).digest('hex'); }
function validate(event) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) throw new TypeError('event must be an object');
  const allowed = ['eventId', 'timestamp', 'actor', 'action', 'resourceType', 'resourceId', 'outcome', 'details'];
  for (const key of Object.keys(event)) if (!allowed.includes(key)) throw new TypeError('unknown event field: ' + key);
  for (const key of ['eventId', 'actor', 'resourceType', 'resourceId']) {
    if (typeof event[key] !== 'string' || !ID.test(event[key])) throw new TypeError(key + ' is invalid');
  }
  if (typeof event.action !== 'string' || !ACTION.test(event.action)) throw new TypeError('action is invalid');
  if (!OUTCOMES.has(event.outcome)) throw new TypeError('outcome is invalid');
  if (typeof event.timestamp !== 'string' || !Number.isFinite(Date.parse(event.timestamp))) throw new TypeError('timestamp must be ISO-compatible');
  const normalized = { ...event, timestamp: new Date(event.timestamp).toISOString() };
  const bytes = Buffer.byteLength(canonical(normalized));
  if (bytes > MAX_EVENT_BYTES) throw new RangeError('event exceeds 16 KiB');
  return normalized;
}
function hashRecord(record) {
  return digest(canonical({ sequence: record.sequence, previousHash: record.previousHash, event: record.event }));
}

/** In-memory, bounded hash chain. Persist exported records atomically in the host application. */
export function createAuditChain({ maxEvents = MAX_EVENTS } = {}) {
  if (!Number.isSafeInteger(maxEvents) || maxEvents < 1 || maxEvents > MAX_EVENTS) throw new RangeError('maxEvents must be between 1 and 1000');
  const records = [];
  return Object.freeze({
    append(input) {
      if (records.length >= maxEvents) throw new RangeError('audit chain capacity reached');
      const event = structuredClone(validate(input));
      if (records.some(r => r.event.eventId === event.eventId)) throw new TypeError('duplicate eventId');
      const previousHash = records.at(-1)?.hash ?? GENESIS;
      const record = { sequence: records.length + 1, previousHash, event };
      record.hash = hashRecord(record);
      records.push(Object.freeze(record));
      return structuredClone(record);
    },
    export() { return records.map(record => structuredClone(record)); },
    verify() { return verifyAuditChain(records); },
    get size() { return records.length; }
  });
}

/** Verify ordering, linkage, event schema, and each record digest. */
export function verifyAuditChain(input) {
  if (!Array.isArray(input) || input.length > MAX_EVENTS) return { valid: false, reason: 'invalid_chain' };
  let previousHash = GENESIS;
  const ids = new Set();
  for (let i = 0; i < input.length; i++) {
    const record = input[i];
    try {
      if (!record || record.sequence !== i + 1 || record.previousHash !== previousHash) return { valid: false, reason: 'broken_link', index: i };
      const event = validate(record.event);
      if (ids.has(event.eventId)) return { valid: false, reason: 'duplicate_event', index: i };
      ids.add(event.eventId);
      if (record.hash !== hashRecord({ sequence: record.sequence, previousHash: record.previousHash, event })) return { valid: false, reason: 'hash_mismatch', index: i };
      previousHash = record.hash;
    } catch {
      return { valid: false, reason: 'invalid_record', index: i };
    }
  }
  return { valid: true, count: input.length, headHash: previousHash };
}
