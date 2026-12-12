import { readFile } from 'node:fs/promises';

const MAX_BYTES = 32 * 1024;
const ALLOWED_KEYS = new Set(['serviceName', 'plan', 'autoDeploy', 'healthCheckPath', 'ipAllowList', 'maintenanceMode', 'region', 'runtime']);
function isRecord(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function cleanText(value, field, max = 120) {
  const hasControl = typeof value === 'string' && [...value].some((char) => {
    const code = char.charCodeAt(0);
    return code <= 31 || code === 127;
  });
  if (typeof value !== 'string' || value.length > max || hasControl) throw new TypeError(`Invalid ${field}`);
  return value.trim();
}
function validateInput(input) {
  if (!isRecord(input)) throw new TypeError('Input must be an object');
  for (const key of Object.keys(input)) if (!ALLOWED_KEYS.has(key)) throw new TypeError(`Unknown field: ${key}`);
  const serviceName = cleanText(input.serviceName, 'serviceName');
  const plan = cleanText(input.plan, 'plan', 40).toLowerCase();
  const region = cleanText(input.region, 'region', 40);
  const runtime = cleanText(input.runtime, 'runtime', 40);
  if (typeof input.autoDeploy !== 'boolean') throw new TypeError('Invalid autoDeploy');
  const healthCheckPath = cleanText(input.healthCheckPath, 'healthCheckPath', 200);
  if (healthCheckPath && (!healthCheckPath.startsWith('/') || healthCheckPath.startsWith('//'))) throw new TypeError('Invalid healthCheckPath');
  if (!Array.isArray(input.ipAllowList) || input.ipAllowList.length > 20) throw new TypeError('Invalid ipAllowList');
  const ipAllowList = input.ipAllowList.map((entry) => {
    if (!isRecord(entry) || Object.keys(entry).some((key) => !['cidrBlock', 'description'].includes(key))) throw new TypeError('Invalid allowlist entry');
    return { cidrBlock: cleanText(entry.cidrBlock, 'cidrBlock', 64), description: cleanText(entry.description ?? '', 'description', 120) };
  });
  if (!isRecord(input.maintenanceMode) || Object.keys(input.maintenanceMode).some((key) => !['enabled'].includes(key)) || typeof input.maintenanceMode.enabled !== 'boolean') throw new TypeError('Invalid maintenanceMode');
  return { serviceName, plan, autoDeploy: input.autoDeploy, healthCheckPath, ipAllowList, maintenanceMode: input.maintenanceMode, region, runtime };
}
function isPublicWildcard(cidr) { return cidr === '0.0.0.0/0' || cidr === '::/0'; }
export function analyzeDeploymentPosture(input) {
  const config = validateInput(input);
  const findings = [];
  const add = (code, severity, message, recommendation) => findings.push({ code, severity, message, recommendation });
  if (config.ipAllowList.some(({ cidrBlock }) => isPublicWildcard(cidrBlock))) add('PUBLIC_INGRESS', 'critical', 'The service allowlist contains a universal network range.', 'Replace the wildcard with the smallest verified source ranges; confirm the access path before changing it.');
  else if (config.ipAllowList.length === 0) add('EMPTY_ALLOWLIST', 'warning', 'No explicit source ranges are listed in this configuration export.', 'Confirm the platform default and intended ingress policy; do not assume this means the service is private.');
  if (!config.healthCheckPath) add('HEALTH_CHECK_MISSING', 'warning', 'No platform health-check path is configured.', 'Configure a lightweight unauthenticated health endpoint after verifying its behavior.');
  if (config.autoDeploy) add('AUTO_DEPLOY_ENABLED', 'info', 'Automatic deployment is enabled for this service.', 'Keep it enabled only when branch protections and CI gates match the release policy.');
  if (config.maintenanceMode.enabled) add('MAINTENANCE_ENABLED', 'warning', 'Maintenance mode is enabled.', 'Verify this is intentional and disable it only through an approved change.');
  if (config.plan === 'free') add('FREE_TIER_LIMITS', 'info', 'The service uses a free plan with platform resource and availability limits.', 'Treat cold starts, resource ceilings, and suspension behavior as expected constraints.');
  const rank = { critical: 0, warning: 1, info: 2 };
  findings.sort((a, b) => rank[a.severity] - rank[b.severity] || a.code.localeCompare(b.code));
  const counts = { critical: 0, warning: 0, info: 0 };
  for (const finding of findings) counts[finding.severity] += 1;
  return { schemaVersion: 1, serviceName: config.serviceName, posture: counts.critical ? 'needs_attention' : counts.warning ? 'review_recommended' : 'no_findings', findings, counts, source: 'operator_supplied_render_config_export', liveVerification: false, secretsInspected: false };
}
export async function analyzeFile(path) {
  const bytes = await readFile(path);
  if (bytes.byteLength > MAX_BYTES) throw new RangeError('Input exceeds 32 KiB');
  let input;
  try { input = JSON.parse(bytes.toString('utf8')); } catch { throw new SyntaxError('Input is not valid JSON'); }
  return analyzeDeploymentPosture(input);
}
