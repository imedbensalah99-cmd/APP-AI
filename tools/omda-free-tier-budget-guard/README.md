# OMDA Free Tier Budget Guard

A dependency-free, offline evaluator for manually collected Render Free usage snapshots.

## Why
Free services must not be assumed to be cost-free after included limits are exhausted. This tool gives the isolated OMDA project a fail-closed budget check before an operator considers a deployment or other usage-increasing action.

## Use
```js
import { evaluateFreeTierBudget } from "./index.mjs";
const result = evaluateFreeTierBudget(snapshot);
console.log(result.decision, result.metrics);
```

Decisions:
- `pass`: all required metrics are below the warning threshold.
- `warn`: at least one metric reached the warning threshold (80% by default).
- `block`: a measured value exceeds its declared limit.
- `hold`: missing, malformed, stale-schema, or unknown data; do not infer safety.

Required metrics are instance hours, outbound bandwidth (GB), and build pipeline minutes. The snapshot must identify the free plan and a valid billing period. Limits are supplied explicitly so the tool does not hard-code changing provider allowances.

## Safety
- Offline only; no network requests, credentials, telemetry, deploys, or service wake-ups.
- Rejects unknown top-level fields and invalid numeric values.
- Does not modify the input snapshot.
- The output is an advisory calculation, not a billing statement or provider API integration.
- Collect usage from the provider dashboard manually and verify the current limits before relying on a result.

## Tests
Run with Node.js 20 or newer:
```sh
node --test tools/omda-free-tier-budget-guard/index.test.mjs
```
