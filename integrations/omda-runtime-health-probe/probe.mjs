import { setTimeout as delay } from 'node:timers/promises';

const MAX_BODY_BYTES = 16 * 1024;

function normalizeBaseUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('invalid_base_url'); }
  if (url.username || url.password || url.search || url.hash) throw new Error('base_url_must_not_contain_credentials_or_query');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new Error('https_required');
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url;
}

async function readJsonLimited(response) {
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_BODY_BYTES) throw new Error('response_too_large');
  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) throw new Error('response_too_large');
  try { return JSON.parse(text); } catch { throw new Error('invalid_json_response'); }
}

export async function probeRuntime(baseUrl, options = {}) {
  const url = normalizeBaseUrl(baseUrl);
  const timeoutMs = Math.min(10_000, Math.max(500, Number(options.timeoutMs) || 4_000));
  const fetchImpl = options.fetchImpl || fetch;
  const checks = [];
  for (const [name, path] of [['liveness', '/livez'], ['readiness', '/readyz']]) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const endpoint = new URL(url.href);
      const prefix = url.pathname === '/' ? '' : url.pathname;\n      endpoint.pathname = prefix + path;
      const response = await fetchImpl(endpoint, {
        method: 'GET', headers: { accept: 'application/json' },
        redirect: 'error', signal: controller.signal,
      });
      const body = await readJsonLimited(response);
      const passed = response.ok && body && body.status === 'ok';
      checks.push({ name, status: passed ? 'pass' : 'fail', httpStatus: response.status,
        reason: passed ? null : (typeof body?.reason === 'string' ? body.reason.slice(0, 80) : 'unhealthy') });
    } catch (error) {
      const reason = error?.name === 'AbortError' ? 'timeout' :
        ['response_too_large', 'invalid_json_response'].includes(error?.message) ? error.message : 'unreachable';
      checks.push({ name, status: 'fail', httpStatus: null, reason });
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: checks.every(c => c.status === 'pass'), checkedAt: new Date().toISOString(), checks };
}
