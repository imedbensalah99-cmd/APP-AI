# OMDA Free Capacity Planner

A dependency-free, offline projection helper for Render Free web-service instance-hour usage.

## Use

```js
import { planFreeCapacity } from './index.mjs';

const report = planFreeCapacity({
  schemaVersion: 1,
  periodDays: 30,
  services: [
    { serviceId: 'secure-staging', projectedActiveHours: 180,
      keepAliveEnabled: false, localPersistentDataRequired: false }
  ]
});
console.log(report);
```

The planner sums projected active hours across services against a 750-hour monthly workspace allowance. It marks projections at 90% as `near_limit` and above 100% as `over_limit`. Inputs are projections supplied by the operator, not live usage telemetry.

## Safety and limits

- Offline and read-only: no Render API, network, credential, deployment, or configuration access.
- Maximum 25 services, 31-day period, and 744 projected hours per service.
- Strict schema and unique service identifiers; unknown fields are rejected.
- Flags keep-alive patterns because they consume instance hours, and flags local persistent-data requirements because Free web-service filesystems are ephemeral.
- Does not attempt to keep services awake, change plans, or trigger deploys.
- This is a planning aid, not a billing meter. Confirm actual usage and workspace limits in the Render dashboard.

## Test

```bash
node --test index.test.mjs
```
