# OMDA Worker Static Website Preview

This integration turns the existing `website.preview` approval into a bounded local HTML preview. It is a static renderer, not a browser automation service, general-purpose code runner, or publishing pipeline.

## Worker request

A worker must have valid credentials, an active assignment, a running task session, a current unexpired lease, and a matching unexpired one-time `website.preview` approval.

```http
POST /api/omda/worker/task-sessions/SESSION_UUID/approvals/consume
Authorization: Bearer WORKER_CREDENTIAL
Content-Type: application/json
```

```json
{
  "approvalId": "APPROVAL_UUID",
  "action": "website.preview",
  "leaseId": "LEASE_UUID",
  "leaseToken": "LEASE_TOKEN",
  "leaseRevision": 1,
  "site": {
    "title": "OMDA Studio",
    "tagline": "A responsive static preview",
    "language": "en",
    "theme": "indigo",
    "sections": [
      {
        "kind": "feature",
        "heading": "Local rendering",
        "body": "Text is escaped and rendered into a fixed template."
      }
    ]
  }
}
```

## Output and limits

- Creates one immutable `.html` preview per approval.
- Supports English or Arabic direction and fixed slate, indigo or emerald themes.
- Requires 1–8 text-only sections; no user HTML, CSS, scripts, images, URLs or arbitrary assets are accepted.
- Site definition: at most 12 KiB; rendered HTML: at most 24 KiB; request envelope: at most 16 KiB.
- Retains at most 40 previews per account; Worker Console lists the latest 20 for a worker.
- Stores SHA-256 and byte count; listing/export re-check the digest and static-document constraints.
- Replaying identical content returns the original preview. Changed content with a consumed approval returns HTTP 409.
- Approval consumption, audit event and preview row are committed in one SQLite transaction.

## Preview security

The generated document uses a fixed inline stylesheet and a restrictive CSP meta policy. Dynamic text is HTML-escaped. It contains no scripts, forms, remote links, images, media, or embedded documents. Worker Console renders it only in an iframe with an empty `sandbox` attribute and `no-referrer` policy. The downloaded HTML carries the same restrictive CSP.

## Explicit non-goals

No model provider calls, arbitrary filesystem access, shell execution, package installation, network fetch, email, job submission, public publishing, or deployment. This is not a live website and it does not execute user-supplied JavaScript.

## Owner endpoints

- `GET /api/omda/workers/:workerId/site-previews`
- `GET /api/omda/workers/:workerId/site-previews/:previewId/export`

Both require the existing dashboard session and scope records to the authenticated owner and worker.

## CI

`.github/workflows/omda-worker-site-preview-ci.yml` runs the focused server integration tests, server TypeScript build, full client tests and client production build. No Render or Cloudflare resources are changed by this integration.
