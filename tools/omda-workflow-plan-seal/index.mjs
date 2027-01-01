import { createHash } from "node:crypto";

const PLAN_KEYS = new Set(["schemaVersion", "status", "summary", "schedule", "unscheduled", "limits"]);
const SEAL_KEYS = new Set(["schemaVersion", "planSha256", "issuedAt", "expiresAt"]);
const MAX_TTL_MS = 60 * 60 * 1000;

function canonical(value, depth = 0) {
  if (depth > 32) throw new TypeError("maximum JSON depth exceeded");
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(v => canonical(v, depth + 1)).join(",") + "]";
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError("plan must contain only plain JSON values");
  }
  const keys = Object.keys(value).sort();
  return "{" + keys.map(k => JSON.stringify(k) + ":" + canonical(value[k], depth + 1)).join(",") + "}";
}

function validatePlan(plan) {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) throw new TypeError("plan must be an object");
  for (const key of Object.keys(plan)) if (!PLAN_KEYS.has(key)) throw new TypeError("unknown plan field: " + key);
  if (plan.schemaVersion !== 1 || plan.status !== "READY") throw new TypeError("only schemaVersion 1 READY plans can be sealed");
  if (!Array.isArray(plan.schedule) || plan.schedule.length < 1 || plan.schedule.length > 100) throw new TypeError("schedule must contain 1..100 items");
  if (!Array.isArray(plan.unscheduled) || plan.unscheduled.length !== 0) throw new TypeError("plan must not contain unscheduled tasks");
  canonical(plan);
}

function digest(plan) {
  return createHash("sha256").update(canonical(plan), "utf8").digest("hex");
}

export function sealWorkflowPlan(plan, options = {}) {
  validatePlan(plan);
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new TypeError("options must be an object");
  const nowMs = options.nowMs ?? Date.now();
  const ttlMs = options.ttlMs ?? 5 * 60 * 1000;
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw new RangeError("nowMs must be a non-negative safe integer");
  if (!Number.isSafeInteger(ttlMs) || ttlMs < 1000 || ttlMs > MAX_TTL_MS) throw new RangeError("ttlMs must be between 1000 and 3600000");
  const expiresAt = nowMs + ttlMs;
  if (!Number.isSafeInteger(expiresAt)) throw new RangeError("expiry is outside the safe time range");
  return Object.freeze({
    schemaVersion: 1,
    planSha256: digest(plan),
    issuedAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(expiresAt).toISOString()
  });
}

export function verifyWorkflowPlanSeal(plan, seal, options = {}) {
  try {
    validatePlan(plan);
    if (!seal || typeof seal !== "object" || Array.isArray(seal)) return { status: "HOLD", reason: "invalid_seal" };
    for (const key of Object.keys(seal)) if (!SEAL_KEYS.has(key)) return { status: "HOLD", reason: "unknown_seal_field" };
    if (seal.schemaVersion !== 1 || typeof seal.planSha256 !== "string" || !/^[a-f0-9]{64}$/.test(seal.planSha256)) {
      return { status: "HOLD", reason: "invalid_seal" };
    }
    const issued = Date.parse(seal.issuedAt), expires = Date.parse(seal.expiresAt);
    const nowMs = options.nowMs ?? Date.now();
    if (!Number.isSafeInteger(nowMs) || nowMs < 0 || !Number.isFinite(issued) || !Number.isFinite(expires) || expires <= issued) {
      return { status: "HOLD", reason: "invalid_time_window" };
    }
    if (issued > nowMs) return { status: "HOLD", reason: "not_yet_valid" };
    if (expires <= nowMs) return { status: "HOLD", reason: "expired" };
    if (expires - issued > MAX_TTL_MS) return { status: "HOLD", reason: "ttl_exceeds_limit" };
    if (digest(plan) !== seal.planSha256) return { status: "BLOCK", reason: "plan_digest_mismatch" };
    return { status: "PASS", reason: "sealed_plan_matches" };
  } catch {
    return { status: "HOLD", reason: "invalid_plan_or_seal" };
  }
}
