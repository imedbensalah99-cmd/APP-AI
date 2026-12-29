const ALLOWED = new Set(['schemaVersion','capturedAt','service','ci','resources']);
const SERVICE_KEYS = new Set(['status','commit','health']);
const CI_KEYS = new Set(['conclusion']);
const RESOURCE_KEYS = new Set(['instanceHoursPct','bandwidthPct','buildMinutesPct']);
const SHA = /^[a-f0-9]{40}$/i;
const iso = value => typeof value === 'string' && Number.isFinite(Date.parse(value));

function exactKeys(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(label + ' must be an object');
  for (const key of Object.keys(value)) if (!allowed.has(key)) throw new TypeError('Unknown ' + label + ' field: ' + key);
}
function enumValue(value, allowed, label) {
  if (!allowed.includes(value)) throw new TypeError('Invalid ' + label);
}
function percent(value, label) {
  if (value !== null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1000)) {
    throw new TypeError(label + ' must be null or a percentage from 0 to 1000');
  }
}

export function evaluateSnapshot(snapshot, { now = Date.now(), maxAgeMinutes = 60 } = {}) {
  exactKeys(snapshot, ALLOWED, 'snapshot');
  if (snapshot.schemaVersion !== 1) throw new TypeError('Unsupported schemaVersion');
  if (!iso(snapshot.capturedAt)) throw new TypeError('capturedAt must be a valid ISO date');
  const captured = Date.parse(snapshot.capturedAt);
  if (captured > now + 60_000) throw new TypeError('capturedAt cannot be in the future');
  if (!Number.isFinite(maxAgeMinutes) || maxAgeMinutes < 1 || maxAgeMinutes > 1440) throw new TypeError('maxAgeMinutes must be 1..1440');

  exactKeys(snapshot.service, SERVICE_KEYS, 'service');
  enumValue(snapshot.service.status, ['live','degraded','offline','unknown'], 'service.status');
  enumValue(snapshot.service.health, ['healthy','unhealthy','unknown'], 'service.health');
  if (snapshot.service.commit !== null && (typeof snapshot.service.commit !== 'string' || !SHA.test(snapshot.service.commit))) {
    throw new TypeError('service.commit must be a 40-character SHA or null');
  }
  exactKeys(snapshot.ci, CI_KEYS, 'ci');
  enumValue(snapshot.ci.conclusion, ['success','failure','cancelled','unknown'], 'ci.conclusion');
  exactKeys(snapshot.resources, RESOURCE_KEYS, 'resources');
  for (const key of RESOURCE_KEYS) percent(snapshot.resources[key], key);

  const ageMinutes = Math.max(0, (now - captured) / 60_000);
  const reasons = [];
  if (ageMinutes > maxAgeMinutes) reasons.push('Evidence is stale');
  if (snapshot.service.status === 'offline' || snapshot.service.status === 'degraded') reasons.push('Service is not fully live');
  if (snapshot.service.health === 'unhealthy') reasons.push('Health check is failing');
  if (snapshot.ci.conclusion === 'failure') reasons.push('CI has failed');
  const values = Object.values(snapshot.resources);
  if (values.some(v => v !== null && v >= 100)) reasons.push('At least one resource reached its stated limit');

  const unknown = snapshot.service.status === 'unknown' || snapshot.service.health === 'unknown' ||
    snapshot.service.commit === null || snapshot.ci.conclusion === 'unknown' || values.some(v => v === null);
  const decision = reasons.some(r => r !== 'Evidence is stale') ? 'BLOCK' :
    (unknown || ageMinutes > maxAgeMinutes) ? 'HOLD' : 'PASS';
  if (unknown) reasons.push('Some evidence is unavailable');
  if (!reasons.length) reasons.push('All supplied evidence is within the stated checks');

  return Object.freeze({
    decision,
    ageMinutes: Math.round(ageMinutes * 10) / 10,
    reasons: Object.freeze(reasons),
    resourceHeadroomPct: Object.freeze(Object.fromEntries(Object.entries(snapshot.resources).map(([k,v]) => [k, v === null ? null : 100-v]))),
    service: Object.freeze({ ...snapshot.service }),
    ci: Object.freeze({ ...snapshot.ci }),
    capturedAt: snapshot.capturedAt
  });
}
