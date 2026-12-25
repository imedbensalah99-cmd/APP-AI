const MAX_SERVICES = 25;
const MONTHLY_INSTANCE_HOURS = 750;
const MAX_PERIOD_DAYS = 31;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;

function plainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function validate(input) {
  if (!plainObject(input)) throw new TypeError('input must be a plain object');
  const allowed = ['schemaVersion', 'periodDays', 'services'];
  if (Object.keys(input).some(key => !allowed.includes(key))) throw new TypeError('unknown input field');
  if (input.schemaVersion !== 1) throw new TypeError('schemaVersion must be 1');
  if (!Number.isSafeInteger(input.periodDays) || input.periodDays < 1 || input.periodDays > MAX_PERIOD_DAYS) {
    throw new RangeError('periodDays must be an integer from 1 to 31');
  }
  if (!Array.isArray(input.services) || input.services.length < 1 || input.services.length > MAX_SERVICES) {
    throw new RangeError('services must contain 1 to 25 entries');
  }
  const ids = new Set();
  const maxHours = input.periodDays * 24;
  const services = input.services.map(service => {
    if (!plainObject(service)) throw new TypeError('each service must be a plain object');
    const fields = ['serviceId', 'projectedActiveHours', 'keepAliveEnabled', 'localPersistentDataRequired'];
    if (Object.keys(service).some(key => !fields.includes(key))) throw new TypeError('unknown service field');
    if (typeof service.serviceId !== 'string' || !ID.test(service.serviceId)) throw new TypeError('serviceId is invalid');
    if (ids.has(service.serviceId)) throw new TypeError('serviceId must be unique');
    ids.add(service.serviceId);
    if (typeof service.projectedActiveHours !== 'number' || !Number.isFinite(service.projectedActiveHours) || service.projectedActiveHours < 0 || service.projectedActiveHours > maxHours) {
      throw new RangeError('projectedActiveHours is outside the selected period');
    }
    for (const field of ['keepAliveEnabled', 'localPersistentDataRequired']) {
      if (typeof service[field] !== 'boolean') throw new TypeError(`${field} must be boolean`);
    }
    return { ...service };
  });
  return { periodDays: input.periodDays, services };
}

/** Projection only: this function never calls Render or changes service settings. */
export function planFreeCapacity(input) {
  const { periodDays, services } = validate(input);
  const projectedHours = services.reduce((sum, service) => sum + service.projectedActiveHours, 0);
  const headroomHours = MONTHLY_INSTANCE_HOURS - projectedHours;
  const warnings = [];
  for (const service of services) {
    if (service.keepAliveEnabled) warnings.push({ code: 'KEEPALIVE_CONSUMES_HOURS', serviceId: service.serviceId });
    if (service.localPersistentDataRequired) warnings.push({ code: 'EPHEMERAL_FILESYSTEM_RISK', serviceId: service.serviceId });
  }
  if (projectedHours > MONTHLY_INSTANCE_HOURS) warnings.push({ code: 'WORKSPACE_HOURS_EXCEEDED' });
  else if (projectedHours >= MONTHLY_INSTANCE_HOURS * 0.9) warnings.push({ code: 'WORKSPACE_HOURS_NEAR_LIMIT' });
  const status = projectedHours > MONTHLY_INSTANCE_HOURS ? 'over_limit' :
    projectedHours >= MONTHLY_INSTANCE_HOURS * 0.9 ? 'near_limit' : 'within_limit';
  return Object.freeze({
    schemaVersion: 1,
    mode: 'projection_only',
    periodDays,
    workspaceBudgetHours: MONTHLY_INSTANCE_HOURS,
    projectedWorkspaceHours: Number(projectedHours.toFixed(2)),
    headroomHours: Number(headroomHours.toFixed(2)),
    utilizationPercent: Number((projectedHours / MONTHLY_INSTANCE_HOURS * 100).toFixed(1)),
    status,
    warnings
  });
}
