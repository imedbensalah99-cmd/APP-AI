import test from "node:test";
import assert from "node:assert/strict";
import { buildApplicationBundle } from "./index.mjs";

const valid = {
  candidate: {
    name: "Candidate Example",
    headline: "AML Analyst",
    experienceSummary: "Performed transaction monitoring reviews.",
    skills: [{ name: "Transaction Monitoring", evidence: "Documented monitoring work." }, "Excel"],
    education: "Finance degree",
    achievements: ["Completed documented case reviews"],
    email: "candidate@example.invalid",
    linkedin: "https://example.invalid/profile"
  },
  job: {
    company: "Example Employer",
    title: "AML Analyst",
    reference: "REF-1",
    requirements: ["Transaction Monitoring", "Excel", "Sanctions Screening"]
  }
};

test("builds fit analysis and factual draft as one review bundle", () => {
  const result = buildApplicationBundle(valid);
  assert.equal(result.schemaVersion, 1);
  assert.equal(result.fit.coveragePercent, 67);
  assert.deepEqual(result.fit.missing, ["Sanctions Screening"]);
  assert.equal(result.draft.submissionPerformed, false);
  assert.equal(result.submissionPerformed, false);
  assert.equal(result.externalCommunicationPerformed, false);
  assert.equal(result.status, "ready_for_human_review");
  assert.equal(result.draft.coverLetterMarkdown.includes("Sanctions Screening"), false);
});

test("marks incomplete candidate information for review", () => {
  const input = structuredClone(valid);
  delete input.candidate.experienceSummary;
  const result = buildApplicationBundle(input);
  assert.equal(result.status, "needs_review");
  assert.ok(result.draft.missingInformation.length > 0);
});

test("rejects unknown root and candidate fields", () => {
  assert.throws(() => buildApplicationBundle({ ...valid, autoSubmit: true }), /unsupported fields/);
  const input = structuredClone(valid);
  input.candidate.yearsExperience = 10;
  assert.throws(() => buildApplicationBundle(input), /unsupported fields/);
});

test("rejects malformed skill entries", () => {
  const input = structuredClone(valid);
  input.candidate.skills[0] = { name: "AML", evidence: "proof", verified: true };
  assert.throws(() => buildApplicationBundle(input), /unsupported fields/);
});

test("does not infer synonyms or fabricate missing skills", () => {
  const input = structuredClone(valid);
  input.candidate.skills = ["AML"];
  const result = buildApplicationBundle(input);
  assert.equal(result.fit.matchedCount, 0);
  assert.equal(result.fit.missingCount, 3);
});

test("always requires human review and never submits", () => {
  const result = buildApplicationBundle(valid);
  assert.ok(result.reviewChecklist.length >= 4);
  assert.equal(result.fit.humanReviewRequired, true);
  assert.equal(result.submissionPerformed, false);
  assert.equal(result.externalCommunicationPerformed, false);
});
