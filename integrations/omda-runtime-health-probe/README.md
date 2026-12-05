# OMDA Runtime Health Probe

A read-only, dependency-free probe for the FreeLLMAPI runtime's existing `/livez` and `/readyz` endpoints.

## Run

```sh
node integrations/omda-runtime-health-probe/cli.mjs https://your-runtime.example
# or set OMDA_RUNTIME_URL
```

Exit codes: 0 = both checks healthy, 1 = one or more checks unhealthy, 2 = invalid invocation/configuration.

## Safety

- GET only; never sends credentials, cookies, tokens, or request bodies.
- HTTPS required for remote hosts; plain HTTP is accepted only for loopback testing.
- Redirects are rejected.
- Each request has a bounded timeout (500–10,000 ms).
- JSON response bodies are limited to 16 KiB.
- Output contains only check names, status, HTTP status, and a short machine-readable reason.

This is a diagnostic client, not proof that a deployment is secure or externally reachable. It does not change service configuration or deploy anything.
