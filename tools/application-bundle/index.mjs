const LIMITS = Object.freeze({ items: 30, label: 160, evidence: 500, text: 2400, short: 180, list: 12 });
function plain(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) throw new TypeError(`${label} must be a plain object`);
  return value;
}
function only(value, allowed, label) {
  const extra = Object.keys(value).filter(key => !allowed.includes(key));
  if (extra.length) throw new TypeError(`${label} contains unsupported fields: ${extra.join(", ")}`);
}
function safeText(value, label, max, required = false) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new TypeError(`${label} is required`);
    return "";
  }
  if (typeof value !== "string") throw new TypeError(`${label} must be text`);
  const result = value.normalize("NFKC").trim();
  if (result.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(result) || (required && !result)) throw new TypeError(`${label} must contain safe text of at most ${max} characters`);
  return result;
}
function canonical(value) {
  return value.toLocaleLowerCase("en").replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/gu, " ").trim();
}
function skillList(items, label) {
  if (!Array.isArray(items) || items.length < 1 || items.length > LIMITS.items) throw new TypeError(`${label} must contain 1-${LIMITS.items} items`);
  const seen = new Set();
  return items.map((entry, i) => {
    let name, evidence = null;
    if (typeof entry === "string") name = safeText(entry, `${label}[${i}]`, LIMITS.label, true);
    else {
      plain(entry, `${label}[${i}]`);
      only(entry, ["name", "evidence"], `${label}[${i}]`);
      name = safeText(entry.name, `${label}[${i}].name`, LIMITS.label, true);
      evidence = entry.evidence == null ? null : safeText(entry.evidence, `${label}[${i}].evidence`, LIMITS.evidence, true);
    }
    const key = canonical(name);
    if (!key || seen.has(key)) throw new TypeError(`${label} contains an empty or duplicate normalized item`);
    seen.add(key);
    return { name, evidence, key };
  });
}
function boundedList(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > LIMITS.list) throw new TypeError(`${label} must contain at most ${LIMITS.list} items`);
  return value.map((v, i) => safeText(v, `${label}[${i}]`, LIMITS.short, true));
}
function md(value) { return value.replace(/[\\\`*_{}\[\]()#+.!|>~-]/g, c => "\\" + c); }

export function buildApplicationBundle(input) {
  plain(input, "input"); only(input, ["candidate", "job"], "input");
  const candidate = plain(input.candidate, "candidate"), job = plain(input.job, "job");
  only(candidate, ["name","headline","experienceSummary","skills","education","achievements","email","phone","linkedin"], "candidate");
  only(job, ["company","title","reference","requirements"], "job");
  const name = safeText(candidate.name, "candidate.name", LIMITS.short, true);
  const headline = safeText(candidate.headline, "candidate.headline", LIMITS.short);
  const experience = safeText(candidate.experienceSummary, "candidate.experienceSummary", LIMITS.text);
  const education = safeText(candidate.education, "candidate.education", LIMITS.short);
  const email = safeText(candidate.email, "candidate.email", LIMITS.short);
  const phone = safeText(candidate.phone, "candidate.phone", LIMITS.short);
  const linkedin = safeText(candidate.linkedin, "candidate.linkedin", LIMITS.short);
  const achievements = boundedList(candidate.achievements, "candidate.achievements");
  const skills = skillList(candidate.skills, "candidate.skills");
  const requirements = job.requirements;
  if (!Array.isArray(requirements) || requirements.length < 1 || requirements.length > LIMITS.items) throw new TypeError("job.requirements must contain 1-30 items");
  const req = requirements.map((v,i) => safeText(v, `job.requirements[${i}]`, LIMITS.label, true));
  const reqKeys = req.map(canonical);
  if (reqKeys.some((v,i) => !v || reqKeys.indexOf(v) !== i)) throw new TypeError("job.requirements contains an empty or duplicate normalized item");
  const byKey = new Map(skills.map(s => [s.key,s]));
  const matched = [], missing = [];
  for (let i=0;i<req.length;i++) {
    const s = byKey.get(reqKeys[i]);
    if (s) matched.push({ requirement:req[i], candidateSkill:s.name, evidenceProvided:Boolean(s.evidence), evidence:s.evidence });
    else missing.push(req[i]);
  }
  const company = safeText(job.company, "job.company", LIMITS.short, true);
  const title = safeText(job.title, "job.title", LIMITS.short, true);
  const reference = safeText(job.reference, "job.reference", LIMITS.short);
  const missingInformation = [];
  if (!email && !phone) missingInformation.push("Add a verified contact method.");
  if (!experience) missingInformation.push("Add a factual experience summary.");
  if (!education) missingInformation.push("Confirm education details.");
  if (!achievements.length) missingInformation.push("Add only substantiated achievements if relevant.");
  if (!linkedin) missingInformation.push("Add a LinkedIn URL if it should appear.");
  const letter = [
    `# Application draft — ${md(title)}`, "", md(name),
    [email,phone,linkedin].filter(Boolean).map(md).join(" · "), "",
    `**To:** ${md(company)}`,
    `**Subject:** Application for ${md(title)}${reference ? ` (Ref: ${md(reference)})` : ""}`, "",
    "Dear Hiring Team,", "",
    `I am writing to express my interest in the ${md(title)} position at ${md(company)}.`, "",
    experience ? md(experience) : "[Add a verified experience summary.]",
    "", `Relevant skills: ${skills.map(s => md(s.name)).join(", ")}.`,
    education ? `Education: ${md(education)}.` : "",
    achievements.length ? `Selected achievements: ${achievements.map(md).join("; ")}.` : "",
    "", "Thank you for considering my application. I would welcome the opportunity to discuss my experience.",
    "", "Kind regards,", md(name), "", "## Verification before use",
    ...missingInformation.map(v => `- [ ] ${v}`),
    "- [ ] Verify every statement against source records.",
    "- [ ] Verify vacancy details against the employer's official posting.",
    "- [ ] Obtain human approval before any external use."
  ].filter(Boolean).join("\n");
  const draftStatus = missingInformation.length ? "needs_review" : "draft_ready_for_human_review";
  return {
    schemaVersion:1, generatedBy:"omda-application-bundle",
    status:draftStatus === "needs_review" ? "needs_review" : "ready_for_human_review",
    fit:{ method:"exact_normalized_label_match", requirementCount:req.length, matchedCount:matched.length,
      missingCount:missing.length, coveragePercent:Math.round(matched.length/req.length*100),
      matched, missing, limitations:["Keyword coverage is not an eligibility or hiring prediction.","Only exact normalized labels are matched; synonyms are not inferred.","Candidate-provided evidence is not independently verified."], humanReviewRequired:true },
    draft:{ status:draftStatus, submissionPerformed:false, candidateName:name, headline:headline||null,
      job:{company,title,reference:reference||null}, missingInformation, coverLetterMarkdown:letter,
      provenance:"Generated only from supplied fields; no credentials or qualifications are inferred." },
    reviewChecklist:["Verify candidate statements against source CV or records.","Verify vacancy details against the employer's official posting.","Investigate missing requirements; never add skills to inflate coverage.","Obtain explicit human approval before external use."],
    submissionPerformed:false, externalCommunicationPerformed:false
  };
}
