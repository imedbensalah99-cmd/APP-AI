const LIMITS = Object.freeze({
  instanceHours: 750,
  outboundBandwidthGb: 5,
  buildPipelineMinutes: 500
});
const MAX_PERIOD_DAYS = 31;
const FIELDS = Object.keys(LIMITS);
const ALLOWED = new Set(["schemaVersion","periodDays","projected"]);

function plainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
function validate(input) {
  if (!plainObject(input)) throw new TypeError("input must be a plain object");
  if (Object.keys(input).some(key => !ALLOWED.has(key))) throw new TypeError("unknown input field");
  if (input.schemaVersion !== 1) throw new TypeError("schemaVersion must be 1");
  if (!Number.isSafeInteger(input.periodDays) || input.periodDays < 1 || input.periodDays > MAX_PERIOD_DAYS) {
    throw new RangeError("periodDays must be an integer from 1 to 31");
  }
  if (!plainObject(input.projected)) throw new TypeError("projected must be a plain object");
  if (Object.keys(input.projected).length !== FIELDS.length ||
      FIELDS.some(field => !Object.hasOwn(input.projected, field)) ||
      Object.keys(input.projected).some(field => !FIELDS.includes(field))) {
    throw new TypeError("projected must contain exactly the three supported usage fields");
  }
  const projected = {};
  for (const field of FIELDS) {
    const value = input.projected[field];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      throw new RangeError(field + " must be a finite non-negative number");
    }
    projected[field] = value;
  }
  return { periodDays: input.periodDays, projected };
}

/** Offline projection only. It never calls Render, performs network I/O, or triggers deployments. */
export function evaluateFreeWorkspace(input) {
  const { periodDays, projected } = validate(input);
  const axes = FIELDS.map(field => {
    const limit = LIMITS[field];
    const value = projected[field];
    const utilizationPercent = Number((value / limit * 100).toFixed(1));
    const status = value > limit ? "over_limit" :
      value >= limit * 0.9 ? "near_limit" : "within_limit";
    return Object.freeze({
      resource: field,
      projected: value,
      includedLimit: limit,
      remaining: Number((limit - value).toFixed(2)),
      utilizationPercent,
      status
    });
  });
  const blocked = axes.filter(axis => axis.status === "over_limit").map(axis => axis.resource);
  const warnings = axes.filter(axis => axis.status === "near_limit").map(axis => axis.resource);
  return Object.freeze({
    schemaVersion: 1,
    mode: "offline_projection",
    periodDays,
    policy: "zero_spend",
    status: blocked.length ? "blocked" : warnings.length ? "caution" : "within_free_allowances",
    deploymentRecommendation: blocked.length ? "do_not_proceed" :
      warnings.length ? "review_before_deploy" : "within_included_allowances",
    axes,
    blockedResources: blocked,
    nearLimitResources: warnings
  });
}

export const FREE_WORKSPACE_LIMITS = LIMITS;
