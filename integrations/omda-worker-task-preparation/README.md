# OMDA Approved Task Preparation

This integration adds one bounded local handler for the existing one-time worker approval gateway.

## Supported handler

- task.prepare consumes the worker approval and atomically stores a deterministic JSON preparation packet.
- Other currently allowlisted approval actions remain authorization-only and return executionStarted=false with effect=none until a separately reviewed handler exists.

## Worker request

```http
POST /api/omda/worker/task-sessions/{sessionId}/approvals/consume
Authorization: Bearer {WORKER_CREDENTIAL}
Content-Type: application/json
```

```json
{
  "approvalId": "APPROVAL_UUID",
  "action": "task.prepare",
  "leaseId": "LEASE_UUID",
  "leaseToken": "ONE_TIME_LEASE_TOKEN",
  "leaseRevision": 1
}
```

A successful response includes the preparation artifact and explicitly reports executionStarted=false and effect=internal_artifact_created.

The approval consumption, audit event and artifact insert share one SQLite transaction. A retry with the same still-live lease returns the same receipt (replayed=true) rather than creating a second artifact.

## Owner console

The authenticated Worker Console lists recent task-preparation receipts and downloads a JSON export through:

- GET /api/omda/workers/{registryId}/executions
- GET /api/omda/workers/{registryId}/executions/{executionId}/export

The export verifies the stored SHA-256 before returning the artifact. Records are scoped to the authenticated owner and worker registry.

## Data and safety boundaries

- The Task Session stores only planSha256; the packet states that original plan content is unavailable and does not reconstruct it.
- This handler does not call a model provider, make external network requests, execute shell commands, send email, submit jobs, publish content or deploy infrastructure.
- The action does not start the underlying task. It creates a preparation packet for subsequent human review.
- Artifact JSON is limited to 8 KiB; retained executions are limited to 200 per account; the console lists the latest 50 for a worker.
- Execution artifacts and their identity fields are immutable through ordinary database operations. Migration rollback is refused while records exist.
- The migration is code-only in this PR. It has not been applied to Render, Cloudflare D1 or any live database.

## Validation

Run the focused workflow OMDA Worker Task Preparation. It covers the approval-consumption transaction, retry idempotency, owner isolation, artifact digest verification, migration round-trip, server tests/build and client tests/build.