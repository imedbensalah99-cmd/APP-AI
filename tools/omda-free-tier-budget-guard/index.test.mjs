import test from "node:test";
import assert from "node:assert/strict";
import { evaluateFreeTierBudget } from "./index.mjs";

const base = {
  schemaVersion: 1,
  plan: "free",
  period: { start: "2026-12-01T00:00:00Z", end: "2027-01-01T00:00:00Z" },
  limits: { instanceHours: 750, outboundBandwidthGb: 5, pipelineMinutes: 500 },
  usage: { instanceHours: 120, outboundBandwidthGb: 1, pipelineMinutes: 40 },
  observedAt: "2026-12-30T04:00:00Z"
};

test("passes when every metric is below warning threshold", () => {
  assert.equal(evaluateFreeTierBudget(base).decision, "pass");
});
test("warns at the configured threshold", () => {
  const value = structuredClone(base);
  value.usage.outboundBandwidthGb = 4;
  assert.equal(evaluateFreeTierBudget(value).decision, "warn");
});
test("blocks a confirmed overage", () => {
  const value = structuredClone(base);
  value.usage.pipelineMinutes = 501;
  assert.equal(evaluateFreeTierBudget(value).decision, "block");
});
test("holds when a metric is missing", () => {
  const value = structuredClone(base);
  delete value.usage.instanceHours;
  assert.equal(evaluateFreeTierBudget(value).decision, "hold");
});
test("holds on unknown fields instead of silently accepting them", () => {
  assert.equal(evaluateFreeTierBudget({ ...base, apiKey: "never" }).decision, "hold");
});
test("holds on paid or unknown plan", () => {
  assert.equal(evaluateFreeTierBudget({ ...base, plan: "starter" }).decision, "hold");
});
test("holds on negative usage", () => {
  const value = structuredClone(base);
  value.usage.instanceHours = -1;
  assert.equal(evaluateFreeTierBudget(value).decision, "hold");
});
test("holds on non-finite usage", () => {
  const value = structuredClone(base);
  value.usage.pipelineMinutes = Infinity;
  assert.equal(evaluateFreeTierBudget(value).decision, "hold");
});
test("holds on invalid period", () => {
  const value = structuredClone(base);
  value.period.end = value.period.start;
  assert.equal(evaluateFreeTierBudget(value).decision, "hold");
});
test("holds on future observation", () => {
  const value = structuredClone(base);
  value.observedAt = "2999-01-01T00:00:00Z";
  assert.equal(evaluateFreeTierBudget(value).decision, "hold");
});
test("reports remaining amounts without negative values", () => {
  const value = structuredClone(base);
  value.usage.instanceHours = 760;
  const result = evaluateFreeTierBudget(value);
  assert.equal(result.metrics.instanceHours.remaining, 0);
  assert.equal(result.decision, "block");
});
test("rejects invalid warning ratio", () => {
  assert.throws(() => evaluateFreeTierBudget(base, { warningRatio: 1 }), TypeError);
});
test("does not mutate the supplied snapshot", () => {
  const value = structuredClone(base);
  const before = JSON.stringify(value);
  evaluateFreeTierBudget(value);
  assert.equal(JSON.stringify(value), before);
});
