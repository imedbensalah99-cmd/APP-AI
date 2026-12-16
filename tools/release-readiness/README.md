# OMDA Release Readiness Gate

A local, dependency-free evidence gate. It evaluates explicit release evidence and writes a JSON report; it does not call GitHub, Render, Cloudflare, or deploy anything.

## Run

```bash
node tools/release-readiness/cli.mjs input.json report.json
node --test tools/release-readiness/index.test.mjs
```

Input must contain boolean fields: `testsPassed`, `securityReviewed`, `stagingVerified`, `rollbackDocumented`, `approvalRecorded`, and `deploymentAuthorized`. All evidence fields except deployment authorization must be true for readiness. Deployment authorization is a separate explicit boolean; the tool only reports permission and never performs deployment.

Input limit: 16 KiB. Existing output files are not overwritten. Unknown fields are rejected to avoid accidentally accepting credentials or unreviewed evidence.
