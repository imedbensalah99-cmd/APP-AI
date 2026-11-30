# OMDA Human Approval Gateway

The gateway creates short-lived, single-use approvals bound to one registered worker, one running Task Session, and one allowlisted internal action.

## Supported actions

- \`task.prepare\`
- \`artifact.generate\`
- \`website.preview\`
- \`job.draft\`
- \`email.draft\`

The gateway intentionally does not approve email sending, job submission, public publishing, video publishing, deployment, or arbitrary shell commands.

## Owner API

- \`POST /api/omda/workers/:workerId/approvals\` — grant an approval.
- \`GET /api/omda/workers/:workerId/approvals\` — list approval history.
- \`GET /api/omda/workers/:workerId/approvals/:approvalId/verify\` — verify the event chain.
- \`POST /api/omda/workers/:workerId/approvals/:approvalId/revoke\` — revoke an unused approval.

Create body:

\`\`\`json
{
  "sessionId": "RUNNING_TASK_SESSION_UUID",
  "action": "artifact.generate",
  "ttlSeconds": 120
}
\`\`\`

TTL is bounded to 30–600 seconds. Only an active worker with a valid audit ledger and an explicit assignment to the running session can receive an approval. Repeated creation for the same worker/session/action returns the existing unconsumed approval rather than creating duplicates.

## Worker consume API

- \`POST /api/omda/worker/task-sessions/:sessionId/approvals/consume\`

The worker must authenticate with its Worker Credential, hold the current unexpired lease for the session, prove the lease token and revision, and have an active assignment. The approval ID, action, worker identity and session must all match. Consumption is atomic and one-time.

Example body:

\`\`\`json
{
  "approvalId": "APPROVAL_UUID",
  "action": "artifact.generate",
  "leaseId": "LEASE_UUID",
  "leaseToken": "ONE_TIME_LEASE_TOKEN",
  "leaseRevision": 1
}
\`\`\`

A successful response is an authorization decision only: \`executionStarted=false\` and \`effect=none\`. It does not execute a task, invoke a model, create a file, publish content, send email, submit an application or deploy infrastructure. A future executor must consume this decision inside the same bounded execution boundary before performing an action.

## Security and limits

- Dashboard session is required for owner grant/list/revoke/verify.
- Worker Credential is required for consume; Dashboard credentials are rejected by the worker runtime.
- Approvals are bound to immutable worker, exact assignment record, session and action fields; revoking and regranting an assignment never revives an older approval.
- Approval history is append-only with a SHA-256 event chain.
- Approval consumption requires a live lease owned by the authenticated worker and an intact lease ledger.
- Replays, expired approvals, revoked approvals, stale lease revisions and action mismatches fail closed.
- Maximum TTL: 600 seconds; maximum active approvals: 10 per worker and 20 per session; maximum retained approvals: 500 per account.
- SQLite migration is code-only in this PR and has not been applied to Render or Cloudflare.

## Validation

The dedicated workflow runs approval, worker, assignment, task-session and migration tests, then builds both server and client. Staging, Android acceptance and real executor integration remain separate release gates.
