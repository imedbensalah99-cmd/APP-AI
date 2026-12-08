# OMDA Vacancy Fit Checker

A dependency-free, offline Node.js utility that compares candidate-supplied skill labels with vacancy requirements.

## Run

```sh
node tools/vacancy-fit-checker/cli.mjs tools/vacancy-fit-checker/example.input.json
```

The CLI reads one operator-selected JSON file (maximum 24 KiB) and writes JSON to stdout. It makes no network calls and does not submit applications or contact employers.

## Matching contract

- Unicode NFKC normalization, English-locale lowercase, punctuation/symbol normalization and whitespace collapse.
- Exact normalized-label equality only. No fuzzy matching, synonym inference, proficiency scoring, years-of-experience inference or eligibility prediction.
- Duplicate normalized labels are rejected so repeated entries cannot inflate coverage.
- Optional evidence is returned as user-supplied text and is not independently verified.
- Every result sets `humanReviewRequired: true`.

Coverage is a transparent keyword-coverage percentage, not a hiring probability or recommendation. Verify every requirement against the official vacancy and candidate records.

## Limits

Maximum 30 skills and 30 requirements, 160 characters per label, 500 characters per evidence item and 24 KiB input. No dependencies, credentials, model calls, filesystem writes or external services.
