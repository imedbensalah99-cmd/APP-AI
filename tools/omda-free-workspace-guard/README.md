# OMDA Free Workspace Guard

An offline, dependency-free projection guard for three shared Render Hobby allowances:

- Free web-service instance hours: 750 per workspace per calendar month.
- Included outbound bandwidth: 5 GB per month.
- Included build pipeline: 500 minutes per month.

## Use

```js
import { evaluateFreeWorkspace } from "./index.mjs";

const result = evaluateFreeWorkspace({
  schemaVersion: 1,
  periodDays: 30,
  projected: {
    instanceHours: 300,
    outboundBandwidthGb: 2,
    buildPipelineMinutes: 200
  }
});
console.log(result.deploymentRecommendation);
```

The guard returns independent per-resource utilization, remaining included allowance, a caution at 90%, and a no-go recommendation when any projected resource exceeds its included allowance. It does not estimate overage charges or make billing guarantees.

## Safety

- Offline only: no API calls, network access, credentials, service changes, or deploy triggers.
- Strict input schema; rejects unknown fields and non-finite/negative values.
- Does not mutate caller input.
- A recommendation is advisory, not an enforced deployment gate. A human must review actual workspace usage before deploying.
- Use Render's Billing > Monthly Included Usage for authoritative live usage.

## Test

`node --test tools/omda-free-workspace-guard/index.test.mjs`

## Source of limits

The values are the published Hobby included amounts documented by Render. Re-check official documentation when plans or allowances change:
- https://render.com/docs/free
- https://render.com/pricing
