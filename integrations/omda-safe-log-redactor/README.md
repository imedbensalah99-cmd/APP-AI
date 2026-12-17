# OMDA Safe Log Redactor

A dependency-free, offline JSON sanitizer for operator-selected diagnostic exports.

## Use

```bash
node integrations/omda-safe-log-redactor/cli.mjs input.json sanitized.json
```

The output path must not already exist. Input and output paths must differ. The CLI reports only redaction counts and categories, not original values.

## Scope and limitations

Redacts common bearer/basic authorization values, credential-like assignments, GitHub token formats, PEM private-key blocks, and common sensitive URL query parameters. It preserves JSON structure and safe scalar values.

This is **best-effort sanitization, not a guarantee that arbitrary secrets are removed**. Review output before sharing. Unknown credential formats, encoded values, binary attachments and secrets split across fields may not be detected. Never use this tool as the sole control before public disclosure.

Limits: 64 KiB input, 8 nested levels, 100 array items or object properties per level, 8 KiB per string. No network, provider calls, telemetry, or dependencies.
