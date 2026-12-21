import { createHash } from 'node:crypto';
const STATES = new Set(['queued','running','retry_wait','succeeded','failed','cancelled']);
const SAFETY = new Set(['read_only','idempotent','non_idempotent']);
const MAX_ATTEMPTS = 10, MAX_DELAY_MS = 3600000;
function fail(message){ throw new TypeError(message); }
function iso(value, field){ if(typeof value!=='string'||!Number.isFinite(Date.parse(value))) fail(field+' must be an ISO-compatible timestamp'); return new Date(value).toISOString(); }
function digest(value){ return createHash('sha256').update(value).digest('hex'); }
/** Pure planner: an expired lease is not proof that an external side effect did not occur. */
export function planTaskRecovery(task, options = {}) {
 if(!task||typeof task!=='object'||Array.isArray(task)) fail('task must be an object');
 const allowed=['taskId','status','attempt','maxAttempts','leaseExpiresAt','executionSafety','idempotencyKey'];
 for(const key of Object.keys(task)) if(!allowed.includes(key)) fail('unknown task field: '+key);
 const {taskId,status,attempt,maxAttempts,leaseExpiresAt,executionSafety,idempotencyKey}=task;
 if(typeof taskId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(taskId)) fail('invalid taskId');
 if(!STATES.has(status)) fail('invalid status');
 if(!Number.isSafeInteger(attempt)||attempt<1) fail('attempt must be a positive integer');
 if(!Number.isSafeInteger(maxAttempts)||maxAttempts<1||maxAttempts>MAX_ATTEMPTS||attempt>maxAttempts) fail('invalid maxAttempts');
 if(!SAFETY.has(executionSafety)) fail('invalid executionSafety');
 const now=options.now===undefined?Date.now():options.now;
 if(!Number.isSafeInteger(now)||now<0) fail('options.now must be epoch milliseconds');
 const delay=options.retryDelayMs===undefined?5000:options.retryDelayMs;
 if(!Number.isSafeInteger(delay)||delay<0||delay>MAX_DELAY_MS) fail('retryDelayMs out of bounds');
 if(status!=='running') return {action:'no_recovery',reason:'task_not_running',taskId,status};
 const expiry=Date.parse(iso(leaseExpiresAt,'leaseExpiresAt'));
 if(expiry>now) return {action:'wait',reason:'lease_still_valid',taskId,leaseExpiresAt:new Date(expiry).toISOString()};
 const recoveryId=digest([taskId,attempt,expiry].join(':'));
 if(executionSafety==='non_idempotent') return {action:'needs_review',reason:'expired_lease_may_hide_external_side_effect',taskId,recoveryId};
 if(executionSafety==='idempotent'&&(typeof idempotencyKey!=='string'||idempotencyKey.length<8||idempotencyKey.length>200)) return {action:'needs_review',reason:'missing_idempotency_key',taskId,recoveryId};
 if(attempt>=maxAttempts) return {action:'mark_failed',reason:'attempt_limit_reached',taskId,recoveryId,attempt};
 return {action:'schedule_retry',reason:'expired_lease_safe_to_retry',taskId,recoveryId,nextAttempt:attempt+1,nextRunAt:new Date(now+delay).toISOString(),idempotencyKey:executionSafety==='idempotent'?idempotencyKey:null};
}
