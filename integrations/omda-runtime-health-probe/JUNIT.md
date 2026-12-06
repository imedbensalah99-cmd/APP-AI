# JUnit output for OMDA Runtime Health Probe

Generate CI-compatible JUnit XML without adding dependencies:

```sh
node integrations/omda-runtime-health-probe/junit-cli.mjs https://your-runtime.example > omda-runtime-health.xml
```

Set `OMDA_RUNTIME_URL` instead of passing the URL argument when preferred.

Exit codes: 0 = all checks pass, 1 = at least one health check fails, 2 = invalid invocation or configuration.

The report contains only the two fixed check names, sanitized machine-readable failure reasons, HTTP status where available, and a timestamp. It never includes the probed URL, response body, credentials, or raw exception text. The command performs only the existing GET-only liveness/readiness checks; it does not publish, deploy, or mutate service state.
