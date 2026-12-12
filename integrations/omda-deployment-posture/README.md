# OMDA Deployment Posture Inspector

A dependency-free, read-only CLI that analyzes a **sanitized, operator-supplied** Render service configuration export. It highlights universal IPv4/IPv6 ingress, missing health-check paths, automatic deployment, maintenance mode, and free-tier constraints.

## Run

```bash
node integrations/omda-deployment-posture/cli.mjs ./render-config-export.json
```

Exit codes: `0` no critical findings, `1` one or more critical findings, `2` invalid input or invocation. The sample input intentionally returns exit code 1 because it includes `0.0.0.0/0`.

## Input contract

Accepted keys only: `serviceName`, `plan`, `autoDeploy`, `healthCheckPath`, `ipAllowList`, `maintenanceMode`, `region`, `runtime`. Maximum file size is 32 KiB; at most 20 allowlist entries. Do not include environment variables, credentials, URLs containing tokens, or other secrets. Unknown keys are rejected.

## Safety and limitations

- No network access, Render API calls, credentials, filesystem writes, or infrastructure changes.
- The report sets `liveVerification: false`; it analyzes only the supplied snapshot and can be stale.
- `0.0.0.0/0` and `::/0` are flagged as universal ranges. Other CIDR ranges are not validated for reachability or ownership.
- An empty allowlist is not assumed private; the report asks the operator to verify platform defaults.
- This is a preflight aid, not a complete security audit or a replacement for access-control review.
