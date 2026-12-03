const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const MAX_REQUEST_BYTES = 280 * 1024;

export class OmdaWorkerRuntimeError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'OmdaWorkerRuntimeError';
    this.status = status;
    this.code = code;
  }
}

function requireUuid(value, label) {
  if (typeof value !== 'string' || !UUID.test(value)) throw new TypeError(label + ' must be a UUID');
  return value;
}

function validateBaseUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new TypeError('baseUrl must be an HTTPS URL without credentials, query or fragment');
  }
  return url.toString().replace(/\/$/, '');
}

export class OmdaWorkerRuntimeClient {
  #baseUrl;
  #token;
  #fetch;
  #timeoutMs;

  constructor({ baseUrl, workerToken, fetchImpl = globalThis.fetch, timeoutMs = 10_000 }) {
    this.#baseUrl = validateBaseUrl(baseUrl);
    if (typeof workerToken !== 'string' || !TOKEN.test(workerToken)) throw new TypeError('workerToken has an invalid format');
    if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl must be a function');
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 500 || timeoutMs > 30_000) {
      throw new TypeError('timeoutMs must be between 500 and 30000');
    }
    this.#token = workerToken;
    this.#fetch = fetchImpl;
    this.#timeoutMs = timeoutMs;
  }

  async #request(path, { method = 'GET', body, signal } = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error('OMDA worker request timed out')), this.#timeoutMs);
    const abort = () => controller.abort(signal.reason);
    if (signal) {
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
    }
    try {
      const headers = { Authorization: 'Bearer ' + this.#token, Accept: 'application/json' };
      let payload;
      if (body !== undefined) {
        payload = JSON.stringify(body);
        if (Buffer.byteLength(payload, 'utf8') > MAX_REQUEST_BYTES) throw new RangeError('Worker request exceeds 280 KiB');
        headers['Content-Type'] = 'application/json';
      }
      const response = await this.#fetch(this.#baseUrl + path, {
        method, headers, body: payload, signal: controller.signal, redirect: 'error',
      });
      const raw = await response.text();
      let data;
      try { data = raw ? JSON.parse(raw) : {}; }
      catch { throw new OmdaWorkerRuntimeError(response.status, 'invalid_server_response', 'OMDA runtime returned invalid JSON'); }
      if (!response.ok) {
        const error = data?.error ?? {};
        throw new OmdaWorkerRuntimeError(response.status, String(error.type ?? 'request_failed'), String(error.message ?? 'OMDA worker request failed'));
      }
      return data;
    } finally {
      clearTimeout(timeout);
      if (signal) signal.removeEventListener('abort', abort);
    }
  }

  getIdentity(options) {
    return this.#request('/me', options);
  }

  getLease(sessionId, options) {
    requireUuid(sessionId, 'sessionId');
    return this.#request('/task-sessions/' + encodeURIComponent(sessionId) + '/lease', options);
  }

  claimLease(sessionId, { ttlSeconds, ...options } = {}) {
    requireUuid(sessionId, 'sessionId');
    const body = ttlSeconds === undefined ? {} : { ttlSeconds };
    return this.#request('/task-sessions/' + encodeURIComponent(sessionId) + '/lease/claim', { ...options, method: 'POST', body });
  }

  renewLease(sessionId, lease, options) {
    return this.#mutateLease(sessionId, 'renew', lease, options);
  }

  releaseLease(sessionId, lease, options) {
    return this.#mutateLease(sessionId, 'release', lease, options);
  }

  #mutateLease(sessionId, action, lease, options = {}) {
    requireUuid(sessionId, 'sessionId');
    if (!lease || !UUID.test(lease.leaseId ?? '') || !TOKEN.test(lease.leaseToken ?? '') ||
        !Number.isSafeInteger(lease.expectedRevision) || lease.expectedRevision < 1) {
      throw new TypeError('lease must include leaseId, leaseToken and expectedRevision');
    }
    return this.#request('/task-sessions/' + encodeURIComponent(sessionId) + '/lease/' + action, {
      ...options,
      method: 'POST',
      body: { leaseId: lease.leaseId, leaseToken: lease.leaseToken, expectedRevision: lease.expectedRevision },
    });
  }

  consumeApproval(sessionId, approval, options) {
    requireUuid(sessionId, 'sessionId');
    if (!approval || !UUID.test(approval.approvalId ?? '') || !UUID.test(approval.leaseId ?? '') ||
        !TOKEN.test(approval.leaseToken ?? '') || !Number.isSafeInteger(approval.leaseRevision) ||
        approval.leaseRevision < 1 || !['task.prepare', 'artifact.generate', 'website.preview'].includes(approval.action)) {
      throw new TypeError('approval must contain valid IDs, lease fields and a supported executable action');
    }
    const { approvalId, ...payload } = approval;
    // POST is intentionally never retried: callers must reconcile through the approval/artifact list.
    return this.#request('/task-sessions/' + encodeURIComponent(sessionId) + '/approvals/consume', {
      ...options,
      method: 'POST',
      body: { approvalId, ...payload },
    });
  }
}
