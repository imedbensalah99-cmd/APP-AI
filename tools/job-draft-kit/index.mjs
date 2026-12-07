const LIMITS = { text: 2400, short: 180, list: 12 };

function plainObject(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError(`${label} must be a plain object`);
  }
  return value;
}

function text(value, label, max = LIMITS.text, required = false) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new TypeError(`${label} is required`);
    return "";
  }
  if (typeof value !== "string" || value.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value)) {
    throw new TypeError(`${label} must be a string of at most ${max} characters without control characters`);
  }
  return value.trim();
}

function list(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > LIMITS.list) throw new TypeError(`${label} must contain at most ${LIMITS.list} items`);
  return value.map((item, i) => text(item, `${label}[${i}]`, LIMITS.short, true));
}

function onlyKeys(object, allowed, label) {
  const extra = Object.keys(object).filter(key => !allowed.includes(key));
  if (extra.length) throw new TypeError(`${label} contains unsupported fields: ${extra.join(", ")}`);
}

function md(value) {
  return value.replace(/[\\\`*_{}\[\]()#+.!|>~-]/g, (character) => "\\" + character);
}

export function buildJobDraft(input) {
  plainObject(input, "input");
  onlyKeys(input, ["candidate", "job"], "input");
  const candidate = plainObject(input.candidate, "candidate");
  const job = plainObject(input.job, "job");
  onlyKeys(candidate, ["name", "headline", "experienceSummary", "skills", "education", "achievements", "email", "phone", "linkedin"], "candidate");
  onlyKeys(job, ["company", "title", "reference", "requirements"], "job");

  const name = text(candidate.name, "candidate.name", LIMITS.short, true);
  const headline = text(candidate.headline, "candidate.headline", LIMITS.short);
  const experience = text(candidate.experienceSummary, "candidate.experienceSummary");
  const education = text(candidate.education, "candidate.education", LIMITS.short);
  const skills = list(candidate.skills, "candidate.skills");
  const achievements = list(candidate.achievements, "candidate.achievements");
  const email = text(candidate.email, "candidate.email", LIMITS.short);
  const phone = text(candidate.phone, "candidate.phone", LIMITS.short);
  const linkedin = text(candidate.linkedin, "candidate.linkedin", LIMITS.short);
  const company = text(job.company, "job.company", LIMITS.short, true);
  const title = text(job.title, "job.title", LIMITS.short, true);
  const reference = text(job.reference, "job.reference", LIMITS.short);
  const requirements = list(job.requirements, "job.requirements");

  const missingInformation = [];
  if (!email && !phone) missingInformation.push("Add a verified contact method (email or phone).");
  if (!experience) missingInformation.push("Add a factual experience summary before using this draft.");
  if (!education) missingInformation.push("Confirm whether education should be included.");
  if (!requirements.length) missingInformation.push("Add the vacancy's verified requirements to support a relevance review.");
  if (!linkedin) missingInformation.push("Add a LinkedIn URL if you want it shown in the application.");
  if (!achievements.length) missingInformation.push("Add measurable achievements only if you can substantiate them.");

  const lines = [
    `# Application draft — ${md(title)}`,
    "",
    md(name),
    [email, phone, linkedin].filter(Boolean).map(md).join(" · "),
    "",
    `**To:** ${md(company)}`,
    `**Subject:** Application for ${md(title)}${reference ? ` (Ref: ${md(reference)})` : ""}`,
    "",
    "Dear Hiring Team,",
    "",
    `I am writing to express my interest in the ${md(title)} position at ${md(company)}.`,
    "",
    experience ? md(experience) : "[Add a verified, role-relevant experience summary.]",
    "",
    skills.length ? `Relevant skills: ${skills.map(md).join(", ")}.` : "[Add only skills you can demonstrate.]",
    education ? `Education: ${md(education)}.` : "",
    achievements.length ? `Selected achievements: ${achievements.map(md).join("; ")}.` : "",
    "",
    "Thank you for considering my application. I would welcome the opportunity to discuss my experience and suitability for the role.",
    "",
    "Kind regards,",
    md(name),
    "",
    "---",
    "",
    "## Verification before use",
    ...missingInformation.map(item => `- [ ] ${item}`),
    "- [ ] Confirm company name, job title and vacancy reference against the official posting.",
    "- [ ] Check every statement against the candidate's source CV and records.",
    "- [ ] Review and approve this draft before sending; this tool never submits applications."
  ].filter(Boolean);

  return {
    schemaVersion: 1,
    status: missingInformation.length ? "needs_review" : "draft_ready_for_human_review",
    submissionPerformed: false,
    candidateName: name,
    job: { company, title, reference: reference || null },
    missingInformation,
    coverLetterMarkdown: lines.join("\n"),
    provenance: "Generated exclusively from supplied candidate and vacancy fields; no credentials or qualifications are inferred."
  };
}
