# OMDA Runtime Drift Auditor

Offline CLI to compare two sanitized operational snapshots and identify regressions, missing evidence, stale observations, and resource improvements. It performs no network calls and cannot deploy, restart, or modify services.

## Snapshot schema

Each JSON file must contain only these fields:

```json
{
  "schemaVersion": 1,
  "capturedAt": "2026-12-28T05:00:00.000Z",
  "service": {
    "status": "live",
    "commit": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "health": "healthy"
  },
  "ci": { "conclusion": "success" },
  "resources": {
    "instanceHoursPct": 30,
    "bandwidthPct": 20,
    "buildMinutesPct": 10
  }
}
```

Use `unknown` for unavailable service, health, or CI evidence and `null` for unavailable resource measurements. Do not put tokens, environment variables, request bodies, user data, or provider credentials in snapshots. Unknown fields are rejected.

## Usage

```bash
node tools/omda-runtime-drift-auditor/cli.mjs baseline.json current.json
node tools/omda-runtime-drift-auditor/cli.mjs baseline.json current.json --json
node tools/omda-runtime-drift-auditor/cli.mjs baseline.json current.json --markdown --out drift-report.md
```

Exit codes: `0` stable, `1` invalid input/I/O, `2` regression, `3` hold due to missing or stale evidence.

The default freshness ceiling is 60 minutes. The library API accepts `maxAgeMinutes` from 1 to 1440 and an injectable `now` for deterministic tests. Input files are capped at 64 KiB each. Report output uses exclusive file creation and restrictive permissions.

This is a local evidence comparison utility, not a live monitoring integration or deployment gate.
