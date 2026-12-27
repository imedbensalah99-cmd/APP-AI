const SHA_RE = /^[a-f0-9]{40}$/i;
const BRANCH_RE = /^[A-Za-z0-9._/-]{1,128}$/;
const CI = new Set(["success", "failure", "pending", "unknown"]);
const DEPLOY = new Set(["live", "failed", "pending", "unknown"]);
const HEALTH = new Set(["healthy", "unhealthy", "unknown"]);
const RESOURCE = new Set(["within_limit", "near_limit", "over_limit", "unknown"]);
const KEYS = new Set([
  "schemaVersion", "branch", "sourceCommit", "ciConclusion", "ciRunUrl",
  "deployStatus", "deployedCommit", "healthStatus", "resourceStatus", "observedAt"
]);

function invalid(message) {
  const error = new TypeError(message);
  error.code = "INVALID_EVIDENCE";
  throw error;
}

function safeUrl(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || value.length > 300) invalid("ciRunUrl must be a short GitHub Actions URL");
  let parsed;
  try { parsed = new URL(value); } catch { invalid("ciRunUrl is invalid"); }
  if (parsed.protocol !== "https:" || parsed.hostname !== "github.com" ||
      !/^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/runs\/[0-9]+\/?$/.test(parsed.pathname) ||
      parsed.username || parsed.password || parsed.search || parsed.hash) {
    invalid("ciRunUrl must point to a GitHub Actions run");
  }
  return parsed.href;
}

/**
 * Fail-closed deployment evidence evaluator.
 * It evaluates supplied evidence only; it does not query CI, Render, or deploy anything.
 */
export function evaluateDeploymentEvidence(evidence, options = {}) {
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) invalid("evidence must be an object");
  for (const key of Object.keys(evidence)) if (!KEYS.has(key)) invalid("unknown evidence field: " + key);
  if (evidence.schemaVersion !== 1) invalid("schemaVersion must be 1");
  if (typeof evidence.branch !== "string" || !BRANCH_RE.test(evidence.branch) || evidence.branch.includes("..")) invalid("branch is invalid");
  if (typeof evidence.sourceCommit !== "string" || !SHA_RE.test(evidence.sourceCommit)) invalid("sourceCommit must be a full Git SHA");
  if (typeof evidence.deployedCommit !== "string" || !SHA_RE.test(evidence.deployedCommit)) invalid("deployedCommit must be a full Git SHA");
  if (!CI.has(evidence.ciConclusion)) invalid("ciConclusion is invalid");
  if (!DEPLOY.has(evidence.deployStatus)) invalid("deployStatus is invalid");
  if (!HEALTH.has(evidence.healthStatus)) invalid("healthStatus is invalid");
  if (!RESOURCE.has(evidence.resourceStatus)) invalid("resourceStatus is invalid");
  if (typeof evidence.observedAt !== "string" || !Number.isFinite(Date.parse(evidence.observedAt))) invalid("observedAt must be an ISO-compatible timestamp");
  const ciRunUrl = safeUrl(evidence.ciRunUrl);
  const now = options.now === undefined ? Date.now() : options.now;
  const maxAgeMs = options.maxAgeMs === undefined ? 15 * 60 * 1000 : options.maxAgeMs;
  if (!Number.isFinite(now) || !Number.isFinite(maxAgeMs) || maxAgeMs < 0) invalid("time options are invalid");

  const ageMs = now - Date.parse(evidence.observedAt);
  const reasons = [];
  let decision = "hold";
  if (evidence.ciConclusion === "failure") reasons.push("ci_failed");
  if (evidence.deployStatus === "failed") reasons.push("deployment_failed");
  if (evidence.healthStatus === "unhealthy") reasons.push("health_check_failed");
  if (evidence.resourceStatus === "over_limit") reasons.push("resource_limit_exceeded");
  if (evidence.deployedCommit.toLowerCase() !== evidence.sourceCommit.toLowerCase()) reasons.push("deployed_commit_mismatch");

  if (reasons.length) {
    decision = "block";
  } else if (ageMs < 0 || ageMs > maxAgeMs) {
    reasons.push(ageMs < 0 ? "evidence_from_future" : "evidence_stale");
  } else if (
    evidence.ciConclusion === "success" &&
    ciRunUrl &&
    evidence.deployStatus === "live" &&
    evidence.healthStatus === "healthy" &&
    evidence.resourceStatus === "within_limit" &&
    evidence.deployedCommit.toLowerCase() === evidence.sourceCommit.toLowerCase()
  ) {
    decision = "pass";
    reasons.push("all_required_evidence_present");
  } else {
    if (evidence.ciConclusion !== "success" || !ciRunUrl) reasons.push("ci_evidence_incomplete");
    if (evidence.deployStatus !== "live") reasons.push("deployment_not_live");
    if (evidence.healthStatus !== "healthy") reasons.push("health_not_confirmed");
    if (evidence.resourceStatus !== "within_limit") reasons.push("resource_headroom_not_confirmed");
  }

  return Object.freeze({
    schemaVersion: 1,
    decision,
    branch: evidence.branch,
    sourceCommit: evidence.sourceCommit.toLowerCase(),
    deployedCommit: evidence.deployedCommit.toLowerCase(),
    ciConclusion: evidence.ciConclusion,
    ciRunUrl,
    deployStatus: evidence.deployStatus,
    healthStatus: evidence.healthStatus,
    resourceStatus: evidence.resourceStatus,
    observedAt: new Date(Date.parse(evidence.observedAt)).toISOString(),
    ageMs,
    reasons: Object.freeze([...new Set(reasons)])
  });
}
