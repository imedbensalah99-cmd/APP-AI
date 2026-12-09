# OMDA Application Bundle

Combines the existing Vacancy Fit Checker and Job Draft Kit into one offline Node.js workflow. It emits a single JSON artifact containing exact-label requirement coverage, a factual cover-letter draft, missing-information notices, provenance limitations, and a human-review checklist.

## Run

```sh
node tools/application-bundle/cli.mjs tools/application-bundle/example.input.json > application-bundle.json
```

Exit codes: `0` ready for human review; `1` missing candidate information requires review; `2` invalid input or runtime error. Input is limited to 64 KiB.

Skill coverage is exact normalized label matching only. It is not an eligibility, suitability, or hiring prediction. Candidate-provided evidence is not independently verified. The bundle never sends email, submits applications, calls a model, accesses the network, or writes files except when the operator explicitly redirects stdout.
