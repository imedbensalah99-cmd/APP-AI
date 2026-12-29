# OMDA Evidence Console

A zero-dependency, local browser viewer for sanitized operational snapshots produced in the Runtime Drift Auditor format.

## Use

Open `index.html` in a modern browser, choose a JSON snapshot, and inspect its service, health, CI, resource headroom, freshness, and conservative assessment. The file is processed locally; there are no network requests, telemetry, uploads, credentials, or deployment actions.

The input must match schema version 1:
- `capturedAt`: ISO timestamp
- `service`: `status` (live/degraded/offline/unknown), `commit` (40-char SHA or null), `health` (healthy/unhealthy/unknown)
- `ci.conclusion`: success/failure/cancelled/unknown
- `resources`: instanceHoursPct, bandwidthPct, buildMinutesPct (0–1000 or null; values above 100 represent overage)

Files larger than 64 KiB are rejected. Unknown fields are rejected. Keep secrets, tokens, environment values, request bodies, and personal data out of snapshots.

## Decision model

- PASS: all supplied evidence is complete, fresh, and non-failing.
- HOLD: evidence is stale or incomplete.
- BLOCK: a supplied signal explicitly reports failed CI, unhealthy/offline/degraded service, or a resource at 100%.

This is a read-only evidence viewer. It does not fetch live data and cannot authorize or perform deployment.

## Tests

```bash
node --test tools/omda-evidence-console/index.test.mjs
```
