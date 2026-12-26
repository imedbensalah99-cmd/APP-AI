import test from "node:test";
import assert from "node:assert/strict";
import { evaluateFreeWorkspace, FREE_WORKSPACE_LIMITS } from "./index.mjs";

const input = (projected, periodDays = 30) => ({ schemaVersion: 1, periodDays, projected });
const safe = { instanceHours: 300, outboundBandwidthGb: 2, buildPipelineMinutes: 200 };

test("accepts projections within all included allowances", () => {
  const result = evaluateFreeWorkspace(input(safe));
  assert.equal(result.status, "within_free_allowances");
  assert.equal(result.deploymentRecommendation, "within_included_allowances");
  assert.deepEqual(result.blockedResources, []);
});
test("reports independent utilization for each resource axis", () => {
  const result = evaluateFreeWorkspace(input(safe));
  assert.deepEqual(result.axes.map(x => x.resource), Object.keys(FREE_WORKSPACE_LIMITS));
  assert.equal(result.axes[0].remaining, 450);
});
test("warns at the 90 percent threshold without declaring an overage", () => {
  const result = evaluateFreeWorkspace(input({ ...safe, outboundBandwidthGb: 4.5 }));
  assert.equal(result.status, "caution");
  assert.deepEqual(result.nearLimitResources, ["outboundBandwidthGb"]);
  assert.equal(result.deploymentRecommendation, "review_before_deploy");
});
test("blocks recommendation when any single resource exceeds its allowance", () => {
  const result = evaluateFreeWorkspace(input({ ...safe, buildPipelineMinutes: 501 }));
  assert.equal(result.status, "blocked");
  assert.deepEqual(result.blockedResources, ["buildPipelineMinutes"]);
  assert.equal(result.deploymentRecommendation, "do_not_proceed");
});
test("reports multiple independent overages", () => {
  const result = evaluateFreeWorkspace(input({
    instanceHours: 751, outboundBandwidthGb: 5.1, buildPipelineMinutes: 501
  }));
  assert.equal(result.blockedResources.length, 3);
});
test("rejects unknown top-level and nested fields", () => {
  assert.throws(() => evaluateFreeWorkspace({ ...input(safe), deploy: true }), /unknown input field/);
  assert.throws(() => evaluateFreeWorkspace(input({ ...safe, apiKey: "x" })), /exactly/);
});
test("rejects missing or extra usage axes", () => {
  assert.throws(() => evaluateFreeWorkspace(input({ instanceHours: 1 })), /exactly/);
  assert.throws(() => evaluateFreeWorkspace(input({ ...safe, storageGb: 1 })), /exactly/);
});
test("rejects negative, infinite, and string-valued projections", () => {
  assert.throws(() => evaluateFreeWorkspace(input({ ...safe, instanceHours: -1 })), /finite non-negative/);
  assert.throws(() => evaluateFreeWorkspace(input({ ...safe, instanceHours: Infinity })), /finite non-negative/);
  assert.throws(() => evaluateFreeWorkspace(input({ ...safe, instanceHours: "2" })), /finite non-negative/);
});
test("bounds the reporting period", () => {
  assert.throws(() => evaluateFreeWorkspace(input(safe, 0)), /periodDays/);
  assert.throws(() => evaluateFreeWorkspace(input(safe, 32)), /periodDays/);
});
test("does not mutate caller input", () => {
  const source = input({ ...safe });
  const before = structuredClone(source);
  evaluateFreeWorkspace(source);
  assert.deepEqual(source, before);
});
