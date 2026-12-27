import test from "node:test";
import assert from "node:assert/strict";
import { evaluateDeploymentEvidence } from "./index.mjs";

const NOW = Date.parse("2026-12-27T05:00:00.000Z");
const SHA = "a".repeat(40);
const base = () => ({
  schemaVersion: 1,
  branch: "omda-freellmapi-secure-runtime-v1",
  sourceCommit: SHA,
  ciConclusion: "success",
  ciRunUrl: "https://github.com/imedbensalah99-cmd/APP-AI/actions/runs/123456",
  deployStatus: "live",
  deployedCommit: SHA,
  healthStatus: "healthy",
  resourceStatus: "within_limit",
  observedAt: "2026-12-27T04:55:00.000Z"
});

test("passes only when all evidence is fresh and aligned", () => {
  const result = evaluateDeploymentEvidence(base(), { now: NOW });
  assert.equal(result.decision, "pass");
  assert.deepEqual(result.reasons, ["all_required_evidence_present"]);
});

test("blocks a failed CI run", () => {
  const input = base(); input.ciConclusion = "failure";
  assert.equal(evaluateDeploymentEvidence(input, { now: NOW }).decision, "block");
});

test("blocks a failed deployment", () => {
  const input = base(); input.deployStatus = "failed";
  assert.equal(evaluateDeploymentEvidence(input, { now: NOW }).decision, "block");
});

test("blocks unhealthy service evidence", () => {
  const input = base(); input.healthStatus = "unhealthy";
  assert.equal(evaluateDeploymentEvidence(input, { now: NOW }).decision, "block");
});

test("blocks resource overage", () => {
  const input = base(); input.resourceStatus = "over_limit";
  assert.equal(evaluateDeploymentEvidence(input, { now: NOW }).decision, "block");
});

test("blocks a deployed commit mismatch", () => {
  const input = base(); input.deployedCommit = "b".repeat(40);
  assert.equal(evaluateDeploymentEvidence(input, { now: NOW }).decision, "block");
});

test("holds when evidence is stale", () => {
  const input = base(); input.observedAt = "2026-12-27T04:00:00.000Z";
  const result = evaluateDeploymentEvidence(input, { now: NOW });
  assert.equal(result.decision, "hold");
  assert.ok(result.reasons.includes("evidence_stale"));
});

test("holds when a required signal is unknown", () => {
  const input = base(); input.healthStatus = "unknown";
  assert.equal(evaluateDeploymentEvidence(input, { now: NOW }).decision, "hold");
});

test("holds when CI success has no run URL", () => {
  const input = base(); input.ciRunUrl = null;
  assert.equal(evaluateDeploymentEvidence(input, { now: NOW }).decision, "hold");
});

test("rejects unknown fields rather than echoing potentially sensitive values", () => {
  const input = { ...base(), apiKey: "must-not-be-accepted" };
  assert.throws(() => evaluateDeploymentEvidence(input, { now: NOW }), /unknown evidence field/);
});

test("rejects non-GitHub URLs and query strings", () => {
  const input = base(); input.ciRunUrl = "https://evil.example/actions/runs/123";
  assert.throws(() => evaluateDeploymentEvidence(input, { now: NOW }), /GitHub Actions/);
});

test("rejects invalid SHAs and malformed branches", () => {
  const input = base(); input.sourceCommit = "deadbeef";
  assert.throws(() => evaluateDeploymentEvidence(input, { now: NOW }), /full Git SHA/);
  const badBranch = base(); badBranch.branch = "../production";
  assert.throws(() => evaluateDeploymentEvidence(badBranch, { now: NOW }), /branch is invalid/);
});

test("does not mutate caller evidence", () => {
  const input = base();
  const before = structuredClone(input);
  evaluateDeploymentEvidence(input, { now: NOW });
  assert.deepEqual(input, before);
});
