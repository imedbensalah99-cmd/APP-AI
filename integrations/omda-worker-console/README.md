# OMDA Worker Console

The authenticated dashboard page at \`/workers\` manages the existing Worker Registry and Task Session Assignment APIs.

## Capabilities

- List worker identities and their registry-ledger verification result.
- Create a worker and reveal its 256-bit credential once.
- Rotate or revoke an active worker credential using its current revision.
- List a worker's assignment history.
- Assign the selected worker to an existing **running** Task Session.
- Revoke an active assignment using its current revision.
- Inspect the verification result returned with each assignment.

## Authentication and secret handling

The page uses the existing dashboard API client. The dashboard session token remains managed by the application's existing authentication layer. A worker credential is kept only in React component memory after create/rotate; this page never writes it to localStorage, sessionStorage, cookies, URL parameters, or analytics. The token is displayed once and can be copied only after a direct user click. Closing or navigating away from the page clears the in-memory reveal.

Use a dedicated worker credential only in a trusted worker environment. Do not paste it into chat, logs, issue reports, or source control.

## API calls

- \`GET /api/omda/workers\`
- \`POST /api/omda/workers\`
- \`POST /api/omda/workers/:id/rotate\`
- \`POST /api/omda/workers/:id/revoke\`
- \`GET /api/omda/task-sessions?page=1&pageSize=100\`
- \`GET /api/omda/workers/:id/assignments\`
- \`POST /api/omda/workers/:id/assignments\`
- \`POST /api/omda/workers/:id/assignments/:sessionId/revoke\`

All mutations use the existing strict request schemas and revision checks on the server. The console filters assignment candidates to running sessions because a worker cannot claim a lease for a draft or paused session.

## Explicit non-goals

This is an operator console, not an executor. It does not launch a process, run a command, invoke a model provider, send email, submit a job application, publish a website/video, or deploy a service. It does not create or alter Cloudflare, Render, or other infrastructure resources.

## Validation

The focused client workflow runs the client Vitest suite (including the i18n consistency check) and the Vite/TypeScript production build on the isolated branch and its pull request.
