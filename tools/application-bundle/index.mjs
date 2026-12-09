import { buildJobDraft } from "../job-draft-kit/index.mjs";
import { compareVacancySkills } from "../vacancy-fit-checker/index.mjs";

function plain(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError(`${label} must be a plain object`);
  }
  return value;
}

function onlyKeys(value, allowed, label) {
  const extra = Object.keys(value).filter(key => !allowed.includes(key));
  if (extra.length) throw new TypeError(`${label} contains unsupported fields: ${extra.join(", ")}`);
}

/** Combines exact skill coverage with a factual, review-only application draft. */
export function buildApplicationBundle(input) {
  plain(input, "input");
  onlyKeys(input, ["candidate", "job"], "input");
  const candidate = plain(input.candidate, "candidate");
  const job = plain(input.job, "job");
  if (!Array.isArray(candidate.skills)) throw new TypeError("candidate.skills must be an array");

  const fit = compareVacancySkills({
    candidate: { skills: candidate.skills },
    vacancy: { requirements: job.requirements }
  });

  const draftCandidate = { ...candidate, skills: candidate.skills.map((skill, index) => {
    if (typeof skill === "string") return skill;
    plain(skill, `candidate.skills[${index}]`);
    onlyKeys(skill, ["name", "evidence"], `candidate.skills[${index}]`);
    return skill.name;
  }) };
  const draft = buildJobDraft({ candidate: draftCandidate, job });

  return {
    schemaVersion: 1,
    generatedBy: "omda-application-bundle",
    status: draft.status === "draft_ready_for_human_review" ? "ready_for_human_review" : "needs_review",
    fit,
    draft,
    reviewChecklist: [
      "Verify every candidate statement against the source CV or records.",
      "Verify vacancy details against the employer's official posting.",
      "Investigate missing requirements; never add a skill solely to improve coverage.",
      "Obtain explicit human approval before any external use."
    ],
    submissionPerformed: false,
    externalCommunicationPerformed: false
  };
}
