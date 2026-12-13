# OMDA Command Center — Read-only Runtime Status

The Command Center includes an operator-triggered browser probe for the existing runtime health endpoints.

## Use

1. Serve this directory together with `../omda-freellmapi-artifact-factory/` from a static HTTPS origin.
2. Open `index.html`.
3. Enter the runtime's HTTPS origin only (no path, query, fragment or credentials).
4. Select **فحص الحالة الآن** to issue two GET requests: `/livez` and `/readyz`.

The probe is manual; it does not poll in the background.

## Security and limitations

- HTTPS origins only; URL credentials and non-origin URL components are rejected.
- Requests use GET, `credentials: omit`, `cache: no-store`, and `redirect: error`.
- Each request has a five-second timeout and a 4 KiB response-body cap enforced while streaming; oversized streams are cancelled immediately.
- Only allowlisted status metadata is returned. Response bodies, tokens, provider details and arbitrary fields are not rendered.
- No API key, cookies, browser storage, backend mutation, task control, worker control or audit export is used.
- Browser access requires the API to permit the page's origin through CORS. The probe does not bypass CORS.
- This only checks liveness/readiness. It does not prove agent workers, task sessions, leases, provider health, or deployment security.
- The static UI is not an authenticated operator console. Do not expose private operational data through it.

## Tests

```sh
node --test integrations/omda-freellmapi-command-center/health-probe.test.mjs
```
