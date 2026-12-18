import test from "node:test";
import assert from "node:assert/strict";
import { planRetry } from "./index.mjs";

test("retries transient GET with bounded exponential delay", () => {
  assert.deepEqual(planRetry({ method: "GET", status: 503, attempt: 2, random: 0.5 }), {
    retry: true, delayMs: 1000, reason: "retry_allowed"
  });
});
test("does not retry authentication and validation failures", () => {
  for (const status of [400, 401, 403, 404, 422]) {
    assert.equal(planRetry({ method: "GET", status, attempt: 1 }).retry, false);
  }
});
test("POST requires a valid idempotency key", () => {
  assert.equal(planRetry({ method: "POST", status: 503, attempt: 1 }).reason, "non_idempotent_request");
  assert.equal(planRetry({ method: "POST", status: 503, attempt: 1, idempotencyKey: "request-1234" }).retry, true);
});
test("stops at configured attempt limit", () => {
  assert.equal(planRetry({ method: "GET", status: 429, attempt: 3, maxAttempts: 3 }).reason, "attempt_limit_reached");
});
test("honors Retry-After but caps delay", () => {
  assert.equal(planRetry({ method: "GET", status: 429, attempt: 1, retryAfterMs: 12000 }).delayMs, 12000);
  assert.equal(planRetry({ method: "GET", status: 503, attempt: 1, retryAfterMs: 250000 }).delayMs, 30000);
});
test("rejects invalid inputs and unknown fields", () => {
  assert.throws(() => planRetry({ method: "GET", status: 503, attempt: 1, extra: true }), /unknown field/);
  assert.throws(() => planRetry({ method: "GET", status: 503, attempt: 0 }), /attempt/);
  assert.throws(() => planRetry({ method: "GET", status: 503, attempt: 1, random: 1 }), /random/);
});
