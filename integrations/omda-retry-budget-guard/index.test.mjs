import test from "node:test";
import assert from "node:assert/strict";
import { decideRetry } from "./index.mjs";

test("retries transient HTTP status with bounded jitter", () => {
  const result = decideRetry({ method: "GET", status: 503, attempt: 2, now: 1000, deadlineAt: 10000 }, { random: () => 1 });
  assert.deepEqual(result, { retry: true, reason: "transient_failure", attempt: 2, nextAttempt: 3, delayMs: 1000 });
});

test("does not retry permanent status", () => {
  assert.equal(decideRetry({ method: "GET", status: 404 }).reason, "non_retryable_failure");
});

test("requires idempotency key for mutation", () => {
  assert.equal(decideRetry({ method: "POST", status: 503 }).reason, "idempotency_required");
  assert.equal(decideRetry({ method: "POST", status: 503, idempotencyKey: "job-12345678" }).retry, true);
});

test("honors and caps Retry-After", () => {
  const result = decideRetry({ method: "GET", status: 429, retryAfter: "90", now: 1000, deadlineAt: 100000 }, { random: () => 0 });
  assert.equal(result.delayMs, 30000);
  assert.equal(result.reason, "server_retry_after");
});

test("stops at attempt budget", () => {
  assert.equal(decideRetry({ method: "GET", status: 503, attempt: 5 }).reason, "attempt_limit_reached");
});

test("stops when retry would exceed deadline", () => {
  assert.equal(decideRetry({ method: "GET", status: 503, now: 1000, deadlineAt: 1100 }, { random: () => 1 }).reason, "retry_would_exceed_deadline");
});

test("retries selected transient network errors only", () => {
  assert.equal(decideRetry({ method: "GET", errorCode: "ECONNRESET" }).retry, true);
  assert.equal(decideRetry({ method: "GET", errorCode: "ENOTFOUND" }).retry, false);
});

test("rejects unknown fields and invalid random values", () => {
  assert.throws(() => decideRetry({ method: "GET", status: 503, secret: "x" }), /unknown input field/);
  assert.throws(() => decideRetry({ method: "GET", status: 503 }, { random: () => 2 }), /random source/);
});
