import { readFile } from 'node:fs/promises';

const SHA_RE = /^[a-f0-9]{40}$/i;
const STATUSES = new Set(['live', 'suspended', 'unknown']);
const HEALTH = new Set(['healthy', 'unhealthy', 'unknown']);
const CI = new Set(['success', 'failure', 'unknown']);
const RESOURCE_KEYS = ['instanceHoursPct', 'bandwidthPct', 'buildMinutesPct'];

function fail(message) {
  throw new TypeError(message);
}

function exactKeys(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object`);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) fail(`Unknown ${label} field: ${key}`);
}

export function validateSnapshot(input) {
  exactKeys(input, ['schemaVersion', 'capturedAt', 'service', 'ci', 'resources'], 'snapshot');
  if (input.schemaVersion !== 1) fail('schemaVersion must be 1');
  if (typeof input.capturedAt !== 'string' || !Number.isFinite(Date.parse(input.capturedAt))) fail('capturedAt must be a valid date');
  exactKeys(input.service, ['status', 'commit', 'health'], 'service');
  if (!STATUSES.has(input.service.status)) fail('Invalid service.status');
  if (!HEALTH.has(input.service.health)) fail('Invalid service.health');
  if (input.service.commit !== null && (typeof input.service.commit !== 'string' || !SHA_RE.test(input.service.commit))) fail('service.commit must be null or a 40-character SHA');
  exactKeys(input.ci, ['conclusion'], 'ci');
  if (!CI.has(input.ci.conclusion)) fail('Invalid ci.conclusion');
  exactKeys(input.resources, RESOURCE_KEYS, 'resources');
  for (const key of RESOURCE_KEYS) {
    const value = input.resources[key];
    if (value !== null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100)) {
      fail(`resources.${key} must be null or a percentage from 0 to 100`);
    }
  }
  return structuredClone(input);
}

export function compareSnapshots(baselineInput, currentInput, options = {}) {
  const baseline = validateSnapshot(baselineInput);
  const current = validateSnapshot(currentInput);
  const maxAgeMinutes = options.maxAgeMinutes ?? 60;
  const now = options.now ?? Date.now();
  if (!Number.isInteger(maxAgeMinutes) || maxAgeMinutes < 1 || maxAgeMinutes > 1440) fail('maxAgeMinutes must be 1..1440');
  const ageMinutes = (now - Date.parse(current.capturedAt)) / 60000;
  const findings = [];
  const regressions = [];
  const improvements = [];

  if (ageMinutes < -5) findings.push({ code: 'FUTURE_SNAPSHOT', severity: 'hold', message: 'Current snapshot timestamp is in the future' });
  else if (ageMinutes > maxAgeMinutes) findings.push({ code: 'STALE_SNAPSHOT', severity: 'hold', message: 'Current snapshot is stale' });

  if (current.service.status === 'unknown' || current.service.health === 'unknown' || current.ci.conclusion === 'unknown') {
    findings.push({ code: 'INCOMPLETE_EVIDENCE', severity: 'hold', message: 'One or more operational signals are unknown' });
  }
  if (current.service.status === 'suspended' || current.service.health === 'unhealthy' || current.ci.conclusion === 'failure') {
    regressions.push({ code: 'SERVICE_OR_CI_FAILURE', message: 'Current service or CI state is failing' });
  }
  if (baseline.service.health === 'healthy' && current.service.health === 'unhealthy') {
    regressions.push({ code: 'HEALTH_REGRESSION', message: 'Health changed from healthy to unhealthy' });
  }
  for (const key of RESOURCE_KEYS) {
    const before = baseline.resources[key];
    const after = current.resources[key];
    if (before === null || after === null) {
      findings.push({ code: 'RESOURCE_EVIDENCE_MISSING', severity: 'hold', field: key, message: `Missing resource evidence: ${key}` });
    } else if (after >= 90 && before < 90) {
      regressions.push({ code: 'RESOURCE_WARNING_CROSSED', field: key, before, after, message: `${key} crossed the 90% warning threshold` });
    } else if (after < before) {
      improvements.push({ code: 'RESOURCE_USAGE_REDUCED', field: key, before, after });
    }
  }

  const decision = regressions.length ? 'regression' : findings.length ? 'hold' : 'stable';
  return {
    schemaVersion: 1,
    decision,
    baselineCapturedAt: baseline.capturedAt,
    currentCapturedAt: current.capturedAt,
    ageMinutes: Math.round(ageMinutes * 10) / 10,
    regressions,
    findings,
    improvements,
  };
}

export async function readSnapshot(path) {
  const file = await readFile(path);
  if (file.byteLength > 64 * 1024) fail('Snapshot file exceeds 64 KiB');
  let parsed;
  try { parsed = JSON.parse(file.toString('utf8')); }
  catch { fail('Snapshot file is not valid JSON'); }
  return validateSnapshot(parsed);
}

export function formatReport(report) {
  const lines = [
    '# OMDA Runtime Drift Report',
    '',
    `- Decision: **${report.decision.toUpperCase()}**`,
    `- Baseline: ${report.baselineCapturedAt}`,
    `- Current: ${report.currentCapturedAt}`,
    `- Snapshot age: ${report.ageMinutes} minutes`,
    '',
    '## Regressions',
    ...(report.regressions.length ? report.regressions.map(x => `- ${x.code}: ${x.message}`) : ['- None']),
    '',
    '## Evidence findings',
    ...(report.findings.length ? report.findings.map(x => `- ${x.code}: ${x.message}`) : ['- None']),
    '',
    '## Improvements',
    ...(report.improvements.length ? report.improvements.map(x => `- ${x.code}: ${x.field ?? ''}`) : ['- None']),
    '',
  ];
  return lines.join('\n');
}
