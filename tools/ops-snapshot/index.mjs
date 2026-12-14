const SERVICE_STATES = new Set(["not_suspended","suspended"]);
const DEPLOY_STATES = new Set(["live","build_in_progress","update_in_progress","build_failed","update_failed","canceled","deactivated"]);

export function buildOpsSnapshot(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("input must be an object");
  const allowed = new Set(["service","deploys","observedAt"]);
  for (const key of Object.keys(input)) if (!allowed.has(key)) throw new TypeError(`unknown input field: ${key}`);
  const s=input.service;
  if (!s || typeof s !== "object" || Array.isArray(s)) throw new TypeError("service is required");
  const serviceAllowed=new Set(["name","suspended","autoDeploy","plan","region","healthCheckPath"]);
  for (const key of Object.keys(s)) if (!serviceAllowed.has(key)) throw new TypeError(`unknown service field: ${key}`);
  if (typeof s.name!=="string" || !s.name.trim() || s.name.length>100) throw new TypeError("invalid service name");
  if (!SERVICE_STATES.has(s.suspended)) throw new TypeError("invalid suspended state");
  if (typeof s.autoDeploy!=="boolean") throw new TypeError("autoDeploy must be boolean");
  if (typeof s.plan!=="string" || s.plan.length>40) throw new TypeError("invalid plan");
  if (typeof s.region!=="string" || s.region.length>40) throw new TypeError("invalid region");
  if (s.healthCheckPath!==null && s.healthCheckPath!=="" && (typeof s.healthCheckPath!=="string" || !/^\/[a-zA-Z0-9/_-]{1,100}$/.test(s.healthCheckPath))) throw new TypeError("invalid health check path");
  if (!Array.isArray(input.deploys) || input.deploys.length>20) throw new TypeError("deploys must contain at most 20 entries");
  const deploys=input.deploys.map(d=>{
    if (!d || typeof d!=="object" || Array.isArray(d)) throw new TypeError("invalid deploy entry");
    for(const k of Object.keys(d)) if(!["status","createdAt","finishedAt"].includes(k)) throw new TypeError(`unknown deploy field: ${k}`);
    if(!DEPLOY_STATES.has(d.status)) throw new TypeError("invalid deploy status");
    for(const k of ["createdAt","finishedAt"]) if(d[k]!==null && d[k]!==undefined && (typeof d[k]!=="string" || Number.isNaN(Date.parse(d[k])))) throw new TypeError(`invalid ${k}`);
    return {status:d.status,createdAt:d.createdAt??null,finishedAt:d.finishedAt??null};
  });
  const observedAt=input.observedAt??null;
  if(observedAt!==null && (typeof observedAt!=="string" || Number.isNaN(Date.parse(observedAt)))) throw new TypeError("invalid observedAt");
  const latest=deploys[0]??null;
  const findings=[];
  if(s.suspended==="suspended") findings.push({code:"SERVICE_SUSPENDED",severity:"critical"});
  if(!s.healthCheckPath) findings.push({code:"HEALTH_CHECK_UNCONFIGURED",severity:"warning"});
  if(latest && ["build_failed","update_failed"].includes(latest.status)) findings.push({code:"LATEST_DEPLOY_FAILED",severity:"critical"});
  if(s.autoDeploy) findings.push({code:"AUTO_DEPLOY_ENABLED",severity:"info"});
  const overall=findings.some(x=>x.severity==="critical")?"attention":findings.some(x=>x.severity==="warning")?"review":"clear";
  return {schemaVersion:1,source:"operator-supplied-render-snapshot",liveVerification:false,observedAt,service:{name:s.name,suspended:s.suspended,autoDeploy:s.autoDeploy,plan:s.plan,region:s.region,healthCheckPath:s.healthCheckPath||null},latestDeploy:latest,overall,findings};
}
