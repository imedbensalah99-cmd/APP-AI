# OMDA Job Draft Kit

A dependency-free, offline Node.js utility that creates a reviewable application-letter draft from explicitly supplied candidate facts and vacancy details.

## Run

Create an input JSON file (see `example.input.json`), then:

```sh
node tools/job-draft-kit/cli.mjs tools/job-draft-kit/example.input.json > application-draft.json
```

The CLI writes JSON to stdout only. It does not submit applications, send email, call an LLM, access a network, or write files. Redirecting stdout to a file is an explicit operator action.

Exit codes: `0` draft ready for human review; `1` generated but missing information requires review; `2` invalid input or execution error.

## Data contract

Only the documented candidate/job fields are accepted. Unknown fields are rejected to reduce accidental unsupported claims. Text and list lengths are bounded. Missing experience, education, achievements or contact details are called out; no years, qualifications, metrics or skills are inferred.

This is a drafting aid, not an ATS compatibility guarantee or an application submission system. Verify all statements against source records and the official vacancy before use.
