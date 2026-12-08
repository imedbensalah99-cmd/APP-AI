const LIMITS = Object.freeze({ items: 30, label: 160, evidence: 500 });

function object(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError(`${label} must be a plain object`);
  }
  return value;
}

function keys(value, allowed, label) {
  const extras = Object.keys(value).filter(key => !allowed.includes(key));
  if (extras.length) throw new TypeError(`${label} contains unsupported fields: ${extras.join(", ")}`);
}

function boundedText(value, label, max) {
  if (typeof value !== "string") throw new TypeError(`${label} must be text`);
  const result = value.normalize("NFKC").trim();
  if (!result || result.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(result)) {
    throw new TypeError(`${label} must contain 1-${max} safe characters`);
  }
  return result;
}

function canonical(value) {
  return value.toLocaleLowerCase("en").replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/gu, " ").trim();
}

function unique(items, label) {
  if (!Array.isArray(items) || items.length > LIMITS.items) {
    throw new TypeError(`${label} must be an array with at most ${LIMITS.items} items`);
  }
  const seen = new Set();
  for (const [index, item] of items.entries()) {
    const raw = typeof item === "string"
      ? item
      : item && typeof item === "object" && !Array.isArray(item) ? item.name : null;
    const name = boundedText(raw, `${label}[${index}].name`, LIMITS.label);
    const key = canonical(name);
    if (!key) throw new TypeError(`${label}[${index}] becomes empty after normalization`);
    if (seen.has(key)) throw new TypeError(`${label} contains duplicate normalized entries`);
    seen.add(key);
  }
  return items;
}

/**
 * Compares only exact normalized labels. It deliberately does not infer synonyms,
 * proficiency, eligibility, years of experience, or job suitability.
 */
export function compareVacancySkills(input) {
  object(input, "input");
  keys(input, ["candidate", "vacancy"], "input");
  const candidate = object(input.candidate, "candidate");
  const vacancy = object(input.vacancy, "vacancy");
  keys(candidate, ["skills"], "candidate");
  keys(vacancy, ["requirements"], "vacancy");

  const rawSkills = unique(candidate.skills, "candidate.skills");
  const rawRequirements = unique(vacancy.requirements, "vacancy.requirements");
  if (!rawSkills.length || !rawRequirements.length) {
    throw new TypeError("candidate.skills and vacancy.requirements must both contain at least one item");
  }

  const skills = rawSkills.map((entry, index) => {
    if (typeof entry === "string") {
      const name = boundedText(entry, `candidate.skills[${index}]`, LIMITS.label);
      return { name, evidence: null, key: canonical(name) };
    }
    object(entry, `candidate.skills[${index}]`);
    keys(entry, ["name", "evidence"], `candidate.skills[${index}]`);
    const name = boundedText(entry.name, `candidate.skills[${index}].name`, LIMITS.label);
    const evidence = entry.evidence === undefined || entry.evidence === null
      ? null
      : boundedText(entry.evidence, `candidate.skills[${index}].evidence`, LIMITS.evidence);
    return { name, evidence, key: canonical(name) };
  });

  const requirements = rawRequirements.map((entry, index) => {
    const name = boundedText(entry, `vacancy.requirements[${index}]`, LIMITS.label);
    return { name, key: canonical(name) };
  });

  const byKey = new Map(skills.map(skill => [skill.key, skill]));
  const matched = [];
  const missing = [];
  for (const requirement of requirements) {
    const skill = byKey.get(requirement.key);
    if (skill) matched.push({ requirement: requirement.name, candidateSkill: skill.name, evidenceProvided: Boolean(skill.evidence), evidence: skill.evidence });
    else missing.push(requirement.name);
  }

  return {
    schemaVersion: 1,
    method: "exact_normalized_label_match",
    requirementCount: requirements.length,
    matchedCount: matched.length,
    missingCount: missing.length,
    coveragePercent: Math.round((matched.length / requirements.length) * 100),
    matched,
    missing,
    limitations: [
      "This is a keyword coverage check, not a suitability, eligibility or hiring prediction.",
      "Only exact normalized labels are matched; synonyms and related skills are intentionally not inferred.",
      "Candidate-provided evidence is not independently verified."
    ],
    humanReviewRequired: true
  };
}
