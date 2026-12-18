const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS", "PUT", "DELETE"]);
const MAX_ATTEMPTS = 5;
const MAX_DELAY_MS = 30_000;

function boundedInteger(value, name, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new TypeError(name + " must be an integer from " + min + " to " + max);
  }
  return value;
}

/**
 * Decide whether a failed request may be retried. This function never performs I/O.
 * Non-idempotent methods require an explicit idempotency key.
 */
export function planRetry(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("input must be an object");
  const allowed = new Set(["method", "status", "attempt", "maxAttempts", "baseDelayMs", "retryAfterMs", "idempotencyKey", "random"]);
  for (const key of Object.keys(input)) if (!allowed.has(key)) throw new TypeError("unknown field: " + key);

  const method = typeof input.method === "string" ? input.method.toUpperCase() : "";
  if (!/^[A-Z]{3,10}$/.test(method)) throw new TypeError("invalid method");
  const status = boundedInteger(input.status, "status", 100, 599);
  const attempt = boundedInteger(input.attempt, "attempt", 1, MAX_ATTEMPTS);
  const maxAttempts = input.maxAttempts === undefined ? 3 : boundedInteger(input.maxAttempts, "maxAttempts", 1, MAX_ATTEMPTS);
  const baseDelayMs = input.baseDelayMs === undefined ? 500 : boundedInteger(input.baseDelayMs, "baseDelayMs", 0, MAX_DELAY_MS);
  const retryAfterMs = input.retryAfterMs === undefined ? null : boundedInteger(input.retryAfterMs, "retryAfterMs", 0, 300_000);
  const random = input.random === undefined ? 0.5 : input.random;
  if (typeof random !== "number" || !Number.isFinite(random) || random < 0 || random >= 1) throw new TypeError("random must be in [0, 1)");

  const idempotent = SAFE_METHODS.has(method) || (method === "POST" && typeof input.idempotencyKey === "string" && /^[A-Za-z0-9._:-]{8,128}$/.test(input.idempotencyKey));
  let reason = "non_retryable_status";
  if (!idempotent) reason = "non_idempotent_request";
  else if (!RETRYABLE_STATUS.has(status)) reason = "status_not_retryable";
  else if (attempt >= maxAttempts) reason = "attempt_limit_reached";

  if (reason !== "non_retryable_status" && reason !== "status_not_retryable" && reason !== "attempt_limit_reached" && reason !== "non_idempotent_request") {
    reason = "retry_allowed";
  }
  const retry = idempotent && RETRYABLE_STATUS.has(status) && attempt < maxAttempts;
  if (!retry) return Object.freeze({ retry: false, delayMs: 0, reason });

  const exponential = Math.min(MAX_DELAY_MS, baseDelayMs * (2 ** (attempt - 1)));
  const jittered = Math.floor(exponential * (0.5 + random));
  const serverDelay = retryAfterMs === null ? 0 : Math.min(retryAfterMs, MAX_DELAY_MS);
  return Object.freeze({
    retry: true,
    delayMs: Math.min(MAX_DELAY_MS, Math.max(jittered, serverDelay)),
    reason: "retry_allowed"
  });
}
