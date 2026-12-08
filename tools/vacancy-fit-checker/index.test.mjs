import test from "node:test";
import assert from "node:assert/strict";
import { compareVacancySkills } from "./index.mjs";

test("matches exact normalized labels and returns transparent coverage", () => {
  const result = compareVacancySkills({
    candidate: { skills: [{ name: " AML / KYC ", evidence: "Completed documented CDD reviews." }, "Excel"] },
    vacancy: { requirements: ["aml kyc", "Excel", "SQL"] }
  });
  assert.equal(result.matchedCount, 2);
  assert.equal(result.missingCount, 1);
  assert.equal(result.coveragePercent, 67);
  assert.equal(result.matched[0].evidenceProvided, true);
  assert.deepEqual(result.missing, ["SQL"]);
  assert.equal(result.humanReviewRequired, true);
});

test("does not infer synonyms or related skills", () => {
  const result = compareVacancySkills({
    candidate: { skills: ["transaction monitoring"] },
    vacancy: { requirements: ["AML", "transaction monitoring"] }
  });
  assert.deepEqual(result.missing, ["AML"]);
});

test("does not treat substring matches as matches", () => {
  const result = compareVacancySkills({
    candidate: { skills: ["Excel advanced"] },
    vacancy: { requirements: ["Excel"] }
  });
  assert.equal(result.matchedCount, 0);
});

test("rejects unknown fields", () => {
  assert.throws(() => compareVacancySkills({
    candidate: { skills: ["AML"], yearsExperience: 9 },
    vacancy: { requirements: ["AML"] }
  }), /unsupported fields/);
});

test("rejects duplicate normalized entries that could inflate coverage", () => {
  assert.throws(() => compareVacancySkills({
    candidate: { skills: ["AML", " aml! "] },
    vacancy: { requirements: ["AML"] }
  }), /duplicate normalized/);
});

test("rejects control characters and oversized evidence", () => {
  assert.throws(() => compareVacancySkills({
    candidate: { skills: ["AML\u0000"] },
    vacancy: { requirements: ["AML"] }
  }), /safe characters/);
  assert.throws(() => compareVacancySkills({
    candidate: { skills: [{ name: "AML", evidence: "x".repeat(501) }] },
    vacancy: { requirements: ["AML"] }
  }), /safe characters/);
});

test("bounds list sizes and requires both sides", () => {
  assert.throws(() => compareVacancySkills({
    candidate: { skills: Array(31).fill("skill").map((x, i) => x + i) },
    vacancy: { requirements: ["skill"] }
  }), /at most 30/);
  assert.throws(() => compareVacancySkills({
    candidate: { skills: [] },
    vacancy: { requirements: ["AML"] }
  }), /at least one/);
});

test("rejects malformed root and nested data", () => {
  assert.throws(() => compareVacancySkills([]), /plain object/);
  assert.throws(() => compareVacancySkills({
    candidate: { skills: [{ name: "AML", evidence: 42 }] },
    vacancy: { requirements: ["AML"] }
  }), /must be text/);
});

test("rejects labels that normalize to an empty value", () => {
  assert.throws(() => compareVacancySkills({
    candidate: { skills: ["!!!"] },
    vacancy: { requirements: ["AML"] }
  }), /empty after normalization/);
  assert.throws(() => compareVacancySkills({
    candidate: { skills: ["AML"] },
    vacancy: { requirements: ["---"] }
  }), /empty after normalization/);
});

test("rejects non-string skill entries before normalization", () => {
  assert.throws(() => compareVacancySkills({
    candidate: { skills: [null] },
    vacancy: { requirements: ["AML"] }
  }), /must be text/);
});
