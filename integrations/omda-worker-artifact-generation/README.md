# OMDA Worker Artifact Generation

This integration adds a bounded local file-generation handler behind the existing one-time human approval gateway.

## Supported output

- `.txt` — plain UTF-8 text
- `.md` — Markdown source (download only; never rendered as HTML by this feature)
- `.json` — valid JSON

HTML, JavaScript, SVG, PDF, CSV and arbitrary binary output are deliberately unsupported. File names are ASCII-only, path separators and `..` are rejected, and the filename extension must match the selected format.

Limits:

- Maximum file content: 64 KiB of UTF-8.
- Maximum retained files: 200 per account.
- Worker request envelope: 280 KiB maximum to allow JSON escaping overhead.
- Dashboard list: latest 50 files per worker.
- One generated file per approval.

## Worker request

First, the dashboard owner must grant a short-lived `artifact.generate` approval for a running task session already assigned to the worker. The worker must hold the current live lease.

Then submit:

```http
POST /api/omda/worker/task-sessions/TASK_SESSION_UUID/approvals/consume
Authorization: Bearer WORKER_CREDENTIAL
Content-Type: application/json
```

```json
{
  "approvalId": "APPROVAL_UUID",
  "action": "artifact.generate",
  "leaseId": "LEASE_UUID",
  "leaseToken": "LEASE_TOKEN",
  "leaseRevision": 1,
  "fileName": "task-summary.md",
  "format": "md",
  "content": "# Task summary\n\nPrepared locally after approval."
}
```

The response includes `generatedArtifact`, a SHA-256 verification result and `executionStarted: false`. Repeating the same request with the same still-live lease returns the same artifact. Reusing the approval with different content returns HTTP 409.

## Owner downloads

The authenticated dashboard owner can list generated files:

```http
GET /api/omda/workers/WORKER_REGISTRY_UUID/generated-artifacts
```

Export one file:

```http
GET /api/omda/workers/WORKER_REGISTRY_UUID/generated-artifacts/ARTIFACT_UUID/export
```

The export response includes the content and a recomputed SHA-256 digest. The Worker Console downloads only after checking the verification flag.

## Execution boundary

This handler writes a bounded text artifact to the local application database. It does not call any model provider, read arbitrary files, execute shell commands, access external networks, send email, submit jobs, publish content, build a website or deploy infrastructure. Other approval actions remain authorization-only.

The migration protects retained rows from ordinary update/delete and refuses rollback while generated files remain. No staging migration or deployment is performed by this change.
