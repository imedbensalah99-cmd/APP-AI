const REQUIRED = ["testsPassed","securityReviewed","stagingVerified","rollbackDocumented","approvalRecorded"];

export function evaluateRelease(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("input must be an object");
  const allowed = new Set([...REQUIRED, "deploymentAuthorized"]);
  for (const key of Object.keys(input)) if (!allowed.has(key)) throw new TypeError(`unknown field: ${key}`);
  for (const key of [...REQUIRED, "deploymentAuthorized"]) if (typeof input[key] !== "boolean") throw new TypeError(`${key} must be boolean`);
  const blockers = REQUIRED.filter(key => input[key] !== true);
  const authorized = input.deploymentAuthorized === true;
  return Object.freeze({
    schemaVersion: 1,
    readiness: blockers.length === 0 ? "ready" : "blocked",
    blockers,
    deploymentAuthorized: authorized,
    mayDeploy: blockers.length === 0 && authorized,
    action: blockers.length ? "resolve_blockers" : authorized ? "manual_deployment_permitted" : "await_explicit_deployment_authorization"
  });
}
