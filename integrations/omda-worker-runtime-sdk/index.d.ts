export class OmdaWorkerRuntimeError extends Error {
  status: number;
  code: string;
}
export interface OmdaLease {
  leaseId: string;
  leaseToken: string;
  expectedRevision: number;
}
export interface OmdaApprovalRequest extends OmdaLease {
  approvalId: string;
  action: 'task.prepare' | 'artifact.generate' | 'website.preview';
  [key: string]: unknown;
}
export interface OmdaWorkerRuntimeClientOptions {
  /** HTTPS worker runtime base URL, ending in /api/omda/worker */
  baseUrl: string;
  /** One-time revealed worker credential; keep in a secret store or process environment. */
  workerToken: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}
export class OmdaWorkerRuntimeClient {
  constructor(options: OmdaWorkerRuntimeClientOptions);
  getIdentity(options?: { signal?: AbortSignal }): Promise<Record<string, unknown>>;
  getLease(sessionId: string, options?: { signal?: AbortSignal }): Promise<Record<string, unknown>>;
  claimLease(sessionId: string, options?: { ttlSeconds?: number; signal?: AbortSignal }): Promise<Record<string, unknown>>;
  renewLease(sessionId: string, lease: OmdaLease, options?: { signal?: AbortSignal }): Promise<Record<string, unknown>>;
  releaseLease(sessionId: string, lease: OmdaLease, options?: { signal?: AbortSignal }): Promise<Record<string, unknown>>;
  consumeApproval(sessionId: string, approval: OmdaApprovalRequest, options?: { signal?: AbortSignal }): Promise<Record<string, unknown>>;
}
