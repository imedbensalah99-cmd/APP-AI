# OMDA Incident Timeline

Build a compact, deterministic incident report from exported FreeLLMAPI log records.

## Input

A JSON array containing records from exported `server_logs` and/or request-attempt data. Accepted timestamp fields are `tsMs`, `created_at_ms`, `timestamp`, or `createdAt`. Metadata is allowlisted; arbitrary fields (including credentials and stack objects) are never copied.

## Run

```bash
node integrations/omda-incident-timeline/cli.mjs logs.json incident-report.json
node --test integrations/omda-incident-timeline/timeline.test.mjs
```

Optional inclusive time bounds (Unix milliseconds):

```bash
node integrations/omda-incident-timeline/cli.mjs logs.json incident-report.json 1797900000000 1797990000000
```

The CLI caps input at 1 MiB and 10,000 records, refuses identical input/output paths, and creates output with exclusive mode (it will not overwrite an existing file). Output files are created with owner-only permissions where supported.

## Safety

Messages are capped and passed through best-effort credential patterns. Only allowlisted metadata is retained. This is a diagnostic aid, not a guarantee that arbitrary log content is safe to publish. Review the report before sharing it. The tool performs no network requests and does not modify the source file.
