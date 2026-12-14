# OMDA Ops Snapshot

A dependency-free Node.js utility that turns an explicitly supplied, redacted service/deploy snapshot into a bounded operational summary. It does not call Render, Cloudflare, or any network endpoint and always sets `liveVerification: false`.

## Run

```bash
node tools/ops-snapshot/cli.mjs input.json
node --test tools/ops-snapshot/index.test.mjs
```

Input is capped at 64 KiB; at most 20 deploy records are accepted. Only an explicit allowlist of fields is accepted. Do not include environment variables, credentials, URLs containing credentials, or provider logs. Output contains only status metadata and finding codes. Output files are created exclusively and are never overwritten.
