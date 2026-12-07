import test from "node:test";
import assert from "node:assert/strict";
import { buildJobDraft } from "./index.mjs";

const valid = {
  candidate: {
    name: "Amina Example",
    headline: "Compliance Analyst",
    experienceSummary: "Reviewed transaction alerts and documented escalation decisions.",
    skills: ["Transaction monitoring", "CDD"],
    education: "BSc Finance",
    achievements: ["Improved case documentation quality"],
    email: "amina@example.test",
    linkedin: "https://example.test/profile"
  },
  job: { company: "Example Bank", title: "AML Analyst", reference: "AML-01", requirements: ["CDD", "Monitoring"] }
};

test("creates a reviewable draft from supplied facts only", () => {
  const result = buildJobDraft(valid);
  assert.equal(result.status, "draft_ready_for_human_review");
  assert.equal(result.submissionPerformed, false);
  assert.match(result.coverLetterMarkdown, /Reviewed transaction alerts/);
  assert.match(result.coverLetterMarkdown, /Example Bank/);
});

test("flags missing facts instead of inventing them", () => {
  const result = buildJobDraft({ candidate: { name: "Amina" }, job: { company: "Bank", title: "Analyst" } });
  assert.equal(result.status, "needs_review");
  assert.ok(result.missingInformation.length >= 4);
  assert.match(result.coverLetterMarkdown, /verified, role-relevant experience/);
});

test("rejects unknown fields that could hide unsupported claims", () => {
  assert.throws(() => buildJobDraft({ ...valid, candidate: { ...valid.candidate, yearsExperience: 10 } }), /unsupported fields/);
});

test("rejects oversized text and control characters", () => {
  assert.throws(() => buildJobDraft({ ...valid, candidate: { ...valid.candidate, name: "x".repeat(181) } }), /at most/);
  assert.throws(() => buildJobDraft({ ...valid, candidate: { ...valid.candidate, name: "Amina" + String.fromCharCode(0) } }), /control characters/);
});

test("rejects malformed lists and excessive list sizes", () => {
  assert.throws(() => buildJobDraft({ ...valid, candidate: { ...valid.candidate, skills: "CDD" } }), /must contain/);
  assert.throws(() => buildJobDraft({ ...valid, candidate: { ...valid.candidate, skills: Array(13).fill("skill") } }), /at most/);
});

test("escapes Markdown metacharacters in user-supplied fields", () => {
  const result = buildJobDraft({ ...valid, job: { ...valid.job, title: "[Admin](https://bad.test)" } });
  assert.match(result.coverLetterMarkdown, /\\\[Admin\\\]/);
  assert.doesNotMatch(result.coverLetterMarkdown, /\]\(https:\/\/bad\.test\)/);
});
