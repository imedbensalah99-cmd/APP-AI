const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const RETRYABLE_CODES = new Set(["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"]);
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function retryAfterMs(value, nowMs) {
  if (value === undefined || value === null || value === "") return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(String(value));
  return Number.isFinite(date) ? Math.max(0, date - nowMs) : null;
}

/**
 * Decide whether a failed request may be retried. This function never performs I/O.
 * attempt is 1-based and counts the attempt that just failed.
 */
export function decideRetry(input, options = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("input must be an object");
  const allowed = new Set(["method", "status", "errorCode", "attempt", "idempotencyKey", "retryAfter", "deadlineAt", "now"]);
  for (const key of Object.keys(input)) if (!allowed.has(key)) throw new TypeError(`unknown input field: ${key}`);

  const method = String(input.method ?? "GET").toUpperCase();
  if (!/^[A-Z]{3,10}$/.test(method)) throw new TypeError("invalid method");
  const attempt = input.attempt ?? 1;
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > 1000) throw new RangeError("attempt must be an integer from 1 to 1000");
  const now = input.now ?? Date.now();
  if (!Number.isFinite(now) || now < 0) throw new TypeError("now must be a non-negative timestamp");
  const deadlineAt = input.deadlineAt ?? now + 60_000;
  if (!Number.isFinite(deadlineAt) || deadlineAt < 0) throw new TypeError("deadlineAt must be a non-negative timestamp");
  const maxAttempts = options.maxAttempts ?? 5;
  const maxDelayMs = options.maxDelayMs ?? 30_000;
  const baseDelayMs = options.baseDelayMs ?? 500;
  const random = options.random ?? Math.random;
  if (![maxAttempts, maxDelayMs, baseDelayMs].every(Number.isFinite) || maxAttempts < 1 || maxDelayMs < 0 || baseDelayMs < 0) throw new TypeError("invalid retry policy options");
  const status = input.status;
  if (status !== undefined && (!Number.isInteger(status) || status < 100 || status > 599)) throw new TypeError("invalid HTTP status");
  const code = input.errorCode === undefined ? "" : String(input.errorCode);
  const retryable = (status !== undefined && RETRYABLE_STATUS.has(status)) || RETRYABLE_CODES.has(code);
  const result = (retry, reason, delayMs = 0) => Object.freeze({ retry, reason, attempt, nextAttempt: retry ? attempt + 1 : null, delayMs });

  if (!retryable) return result(false, "non_retryable_failure");
  if (!SAFE_METHODS.has(method) && !(typeof input.idempotencyKey === "string" && /^[A-Za-z0-9._:-]{8,128}$/.test(input.idempotencyKey))) {
    return result(false, "idempotency_required");
  }
  if (attempt >= maxAttempts) return result(false, "attempt_limit_reached");
  if (deadlineAt <= now) return result(false, "deadline_exceeded");

  const exponential = Math.min(maxDelayMs, baseDelayMs * (2 ** Math.min(attempt - 1, 16)));
  const jitter = random();
  if (!Number.isFinite(jitter) || jitter < 0 || jitter > 1) throw new TypeError("random source must return a number between 0 and 1");
  const jittered = Math.round(exponential * (0.5 + jitter * 0.5));
  const serverDelay = retryAfterMs(input.retryAfter, now);
  const delayMs = clamp(serverDelay === null ? jittered : serverDelay, 0, maxDelayMs);
  if (now + delayMs >= deadlineAt) return result(false, "retry_would_exceed_deadline");
  return result(true, serverDelay === null ? "transient_failure" : "server_retry_after", delayMs);
}
