# OMDA Deployment Evidence Gate

A dependency-free, fail-closed evaluator for deployment evidence snapshots.

## Run

```bash
node --test tools/omda-deployment-evidence-gate/index.test.mjs
```

## Input contract

Supply one JSON-compatible object with `schemaVersion: 1`, branch, full source and deployed Git SHAs, CI conclusion and GitHub Actions run URL, deployment state, health state, resource state, and an observation timestamp.

The evaluator returns:

- `pass`: every required signal is positive, commit SHAs match, and evidence is no older than 15 minutes.
- `block`: a known failure, unhealthy service, over-limit resource state, or deployed/source commit mismatch exists.
- `hold`: evidence is missing, unknown, stale, or from the future.

Pass `{ now, maxAgeMs }` as the second argument for deterministic evaluation and custom freshness windows.

## Security and limits

- This module evaluates a supplied snapshot; it does not query GitHub or Render and never deploys.
- A passing result is a review signal, not deployment authorization.
- CI links must be HTTPS GitHub Actions run URLs; arbitrary hosts, credentials, query strings, and fragments are rejected.
- Unknown fields are rejected to avoid silently accepting or reflecting credentials.
- Output contains only allow-listed evidence fields and stable reason codes.
- The caller must authenticate evidence collection and protect the snapshot's provenance. A forged snapshot can otherwise produce a forged decision.
- Missing telemetry never counts as healthy or within limits.
