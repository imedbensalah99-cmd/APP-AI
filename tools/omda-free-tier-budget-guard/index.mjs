const REQUIRED = ["instanceHours", "outboundBandwidthGb", "pipelineMinutes"];
const ALLOWED = new Set(["schemaVersion", "plan", "period", "limits", "usage", "observedAt"]);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function finiteNonNegative(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
function validDate(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

/**
 * Evaluate a manually collected usage snapshot. This function never calls a
 * provider, wakes a service, or changes billing/deployment configuration.
 */
export function evaluateFreeTierBudget(snapshot, options = {}) {
  const warningRatio = options.warningRatio ?? 0.8;
  if (!Number.isFinite(warningRatio) || warningRatio <= 0 || warningRatio >= 1) {
    throw new TypeError("warningRatio must be between 0 and 1");
  }
  if (!isObject(snapshot)) return { decision: "hold", reasons: ["snapshot_not_object"] };
  const unknown = Object.keys(snapshot).filter((key) => !ALLOWED.has(key));
  if (unknown.length) return { decision: "hold", reasons: ["unknown_fields_rejected"] };
  if (snapshot.schemaVersion !== 1 || snapshot.plan !== "free") {
    return { decision: "hold", reasons: ["unsupported_schema_or_plan"] };
  }
  if (!isObject(snapshot.period) || !validDate(snapshot.period.start) ||
      !validDate(snapshot.period.end) || Date.parse(snapshot.period.start) >= Date.parse(snapshot.period.end)) {
    return { decision: "hold", reasons: ["invalid_billing_period"] };
  }
  if (!validDate(snapshot.observedAt) || Date.parse(snapshot.observedAt) > Date.now() + 60_000) {
    return { decision: "hold", reasons: ["invalid_observation_time"] };
  }
  if (!isObject(snapshot.limits) || !isObject(snapshot.usage)) {
    return { decision: "hold", reasons: ["missing_limits_or_usage"] };
  }
  for (const key of REQUIRED) {
    if (!finiteNonNegative(snapshot.limits[key]) || snapshot.limits[key] === 0 ||
        !finiteNonNegative(snapshot.usage[key])) {
      return { decision: "hold", reasons: ["invalid_or_missing_metric:" + key] };
    }
  }
  const metrics = {};
  const exceeded = [];
  const warnings = [];
  for (const key of REQUIRED) {
    const limit = snapshot.limits[key];
    const used = snapshot.usage[key];
    const ratio = used / limit;
    metrics[key] = { limit, used, remaining: Math.max(0, limit - used), ratio };
    if (used > limit) exceeded.push(key);
    else if (ratio >= warningRatio) warnings.push(key);
  }
  if (exceeded.length) return { decision: "block", reasons: exceeded.map((key) => "limit_exceeded:" + key), metrics };
  if (warnings.length) return { decision: "warn", reasons: warnings.map((key) => "approaching_limit:" + key), metrics };
  return { decision: "pass", reasons: [], metrics };
}
