# OMDA Application Bundle

A self-contained, offline Node.js workflow that combines exact-label vacancy skill coverage with a factual cover-letter draft. It produces one JSON artifact containing matched/missing requirements, candidate-provided evidence, coverage limitations, the draft, missing-information notices, and a human-review checklist.

## Run

```sh
node tools/application-bundle/cli.mjs tools/application-bundle/example.input.json > application-bundle.json
```

Exit codes: `0` ready for human review; `1` missing candidate information requires review; `2` invalid input or runtime error. Input is limited to 64 KiB.

Skill coverage is exact normalized label matching only. It is not an eligibility, suitability, or hiring prediction. Candidate-provided evidence is not independently verified. The tool makes no network or model calls, sends no email, submits no application, and writes no file unless the operator explicitly redirects stdout.

## Security and limits

The CLI rejects unknown fields, control characters, duplicate normalized labels, oversized skill lists, and evidence strings beyond the documented limits. Keep input files private: generated JSON can contain contact details and candidate evidence. Do not commit real applicant data.
