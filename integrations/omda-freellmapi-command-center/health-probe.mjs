const MAX_URL_LENGTH = 2048;
const MAX_RESPONSE_BYTES = 4096;
const DEFAULT_TIMEOUT_MS = 5000;

export function normalizeRuntimeOrigin(value) {
  if (typeof value !== 'string' || value.length > MAX_URL_LENGTH) {
    throw new TypeError('Enter a valid HTTPS runtime origin.');
  }
  let url;
  try { url = new URL(value.trim()); } catch { throw new TypeError('Enter a valid HTTPS runtime origin.'); }
  if (url.protocol !== 'https:' || url.username || url.password ||
      (url.pathname !== '/' && url.pathname !== '') || url.search || url.hash) {
    throw new TypeError('Use an HTTPS origin only, without credentials, path, query or fragment.');
  }
  return url.origin;
}

async function readBoundedBody(response) {
  const declaredLength = Number(response.headers?.get?.('content-length') || 0);
  if (declaredLength > MAX_RESPONSE_BYTES) return null;
  if (response.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_RESPONSE_BYTES) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
    } finally { reader.releaseLock?.(); }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return new TextDecoder().decode(bytes);
  }
  const body = await response.text();
  return new TextEncoder().encode(body).byteLength <= MAX_RESPONSE_BYTES ? body : null;
}

async function readProbe(response) {
  if (response.status < 200 || response.status >= 300) {
    return { ok: false, httpStatus: response.status, state: 'http_error' };
  }
  const body = await readBoundedBody(response);
  if (body === null) return { ok: false, httpStatus: response.status, state: 'response_too_large' };
  let data;
  try { data = JSON.parse(body); } catch {
    return { ok: false, httpStatus: response.status, state: 'invalid_response' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.status !== 'string') {
    return { ok: false, httpStatus: response.status, state: 'invalid_response' };
  }
  const result = { ok: data.status === 'ok', httpStatus: response.status, state: data.status === 'ok' ? 'ok' : 'unavailable' };
  if (typeof data.reason === 'string' && /^[a-z0-9_]{1,64}$/.test(data.reason)) result.reason = data.reason;
  if (typeof data.version === 'string' && data.version.length <= 40) result.version = data.version;
  if (Number.isSafeInteger(data.uptime_s) && data.uptime_s >= 0) result.uptimeSeconds = data.uptime_s;
  if (Number.isSafeInteger(data.ready_upstreams) && data.ready_upstreams >= 0) result.readyUpstreams = data.ready_upstreams;
  return result;
}

async function probe(origin, endpoint, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const response = await fetchImpl(origin + endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal
    });
    const result = await readProbe(response);
    return { ...result, latencyMs: Math.max(0, Date.now() - started) };
  } catch (error) {
    return {
      ok: false,
      state: controller.signal.aborted ? 'timeout' : 'network_error',
      latencyMs: Math.max(0, Date.now() - started)
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function probeRuntime(value, options = {}) {
  const origin = normalizeRuntimeOrigin(value);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (typeof fetchImpl !== 'function' || !Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 10000) {
    throw new TypeError('Invalid probe configuration.');
  }
  const [liveness, readiness] = await Promise.all([
    probe(origin, '/livez', fetchImpl, timeoutMs),
    probe(origin, '/readyz', fetchImpl, timeoutMs)
  ]);
  return {
    origin,
    checkedAt: new Date().toISOString(),
    live: liveness,
    ready: readiness,
    overall: liveness.ok && readiness.ok ? 'healthy' : liveness.state === 'ok' ? 'degraded' : 'unavailable',
    readOnly: true,
    credentialsSent: false
  };
}
