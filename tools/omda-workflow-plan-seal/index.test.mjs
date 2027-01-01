import test from "node:test";
import assert from "node:assert/strict";
import { sealWorkflowPlan, verifyWorkflowPlanSeal } from "./index.mjs";

const plan = {
  schemaVersion: 1, status: "READY",
  summary: { taskCount: 1, scheduledCount: 1, unscheduledCount: 0, makespanMinutes: 5, maxDurationMinutes: 20 },
  schedule: [{ id: "build", startMinute: 0, finishMinute: 5, durationMinutes: 5, cpuUnits: 1, memoryMb: 128 }],
  unscheduled: [], limits: { maxParallel: 1, cpuUnits: 2, memoryMb: 512, maxDurationMinutes: 20 }
};

test("seals a READY plan with a bounded expiry", () => {
  const seal = sealWorkflowPlan(plan, { nowMs: 10000, ttlMs: 60000 });
  assert.equal(seal.planSha256.length, 64);
  assert.equal(Date.parse(seal.expiresAt) - Date.parse(seal.issuedAt), 60000);
});
test("verifies an unchanged plan", () => {
  const seal = sealWorkflowPlan(plan, { nowMs: 10000 });
  assert.deepEqual(verifyWorkflowPlanSeal(plan, seal, { nowMs: 11000 }), { status: "PASS", reason: "sealed_plan_matches" });
});
test("detects a changed plan", () => {
  const seal = sealWorkflowPlan(plan, { nowMs: 10000 });
  const changed = structuredClone(plan); changed.schedule[0].durationMinutes = 6;
  assert.equal(verifyWorkflowPlanSeal(changed, seal, { nowMs: 11000 }).reason, "plan_digest_mismatch");
});
test("rejects expired seals", () => {
  const seal = sealWorkflowPlan(plan, { nowMs: 10000, ttlMs: 1000 });
  assert.equal(verifyWorkflowPlanSeal(plan, seal, { nowMs: 11000 }).reason, "expired");
});
test("rejects seals issued in the future", () => {
  const seal = sealWorkflowPlan(plan, { nowMs: 20000 });
  assert.equal(verifyWorkflowPlanSeal(plan, seal, { nowMs: 10000 }).reason, "not_yet_valid");
});
test("refuses BLOCK plans", () => {
  assert.throws(() => sealWorkflowPlan({ ...plan, status: "BLOCK" }), /READY/);
});
test("refuses plans with unscheduled tasks", () => {
  assert.throws(() => sealWorkflowPlan({ ...plan, unscheduled: [{ id: "x" }] }), /unscheduled/);
});
test("refuses unknown plan fields", () => {
  assert.throws(() => sealWorkflowPlan({ ...plan, token: "secret" }), /unknown plan field/);
});
test("refuses TTL above one hour", () => {
  assert.throws(() => sealWorkflowPlan(plan, { nowMs: 1, ttlMs: 3600001 }), /ttlMs/);
});
test("holds unknown seal fields", () => {
  const seal = { ...sealWorkflowPlan(plan, { nowMs: 10000 }), approvedBy: "agent" };
  assert.equal(verifyWorkflowPlanSeal(plan, seal, { nowMs: 11000 }).reason, "unknown_seal_field");
});
test("canonical digest ignores object key order", () => {
  const reordered = { limits: plan.limits, unscheduled: [], schedule: plan.schedule, summary: plan.summary, status: "READY", schemaVersion: 1 };
  const seal = sealWorkflowPlan(plan, { nowMs: 10000 });
  assert.equal(verifyWorkflowPlanSeal(reordered, seal, { nowMs: 11000 }).status, "PASS");
});
test("does not mutate the input plan", () => {
  const before = JSON.stringify(plan);
  sealWorkflowPlan(plan, { nowMs: 10000 });
  assert.equal(JSON.stringify(plan), before);
});
