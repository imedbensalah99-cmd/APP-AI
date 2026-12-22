const MAX_ENTRIES = 10_000;
const MAX_MESSAGE_LENGTH = 4_000;
const SECRET_PATTERNS = [
  /\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi,
  /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|token)\b(["']?\s*[:=]\s*["']?)[^\s"',}]+/gi,
  /\b(?:ghp_|github_pat_|gsk_|sk-)[A-Za-z0-9_\/-]{12,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];
const REDACTED = '[REDACTED]';

function timestampOf(value) {
  const raw = value.tsMs ?? value.created_at_ms ?? value.timestamp ?? value.createdAt;
  const parsed = typeof raw === 'number' ? raw : Date.parse(raw);
  if (!Number.isFinite(parsed) || parsed < 0) throw new TypeError('Each entry needs a valid non-negative timestamp');
  return parsed;
}

function safeText(value) {
  if (typeof value !== 'string') return '';
  let result = value.slice(0, MAX_MESSAGE_LENGTH);
  for (const pattern of SECRET_PATTERNS) result = result.replace(pattern, REDACTED);
  return result;
}

function safeLabel(value, max = 120) {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (!text || text.length > max || /[\r\n\0]/.test(text)) return undefined;
  return text;
}

/**
 * Build a deterministic, credential-scrubbed incident timeline from exported
 * server_logs/request_attempts records. Only allowlisted metadata is retained.
 */
export function buildIncidentTimeline(entries, { sinceMs = 0, untilMs = Number.MAX_SAFE_INTEGER } = {}) {
  if (!Array.isArray(entries) || entries.length > MAX_ENTRIES) {
    throw new TypeError(`entries must be an array with at most ${MAX_ENTRIES} items`);
  }
  if (!Number.isFinite(sinceMs) || !Number.isFinite(untilMs) || sinceMs < 0 || untilMs < sinceMs) {
    throw new TypeError('Invalid time window');
  }

  const timeline = [];
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new TypeError(`entries[${index}] must be an object`);
    }
    const tsMs = timestampOf(entry);
    if (tsMs < sinceMs || tsMs > untilMs) continue;
    const level = safeLabel(entry.level, 16)?.toLowerCase();
    const event = safeLabel(entry.event, 120);
    const source = safeLabel(entry.source, 120);
    const requestId = safeLabel(entry.requestId ?? entry.request_id, 128);
    const provider = safeLabel(entry.provider, 80);
    const model = safeLabel(entry.model, 120);
    const item = { tsMs, level: ['trace','debug','info','warn','error'].includes(level) ? level : 'info' };
    if (event) item.event = event;
    if (source) item.source = source;
    if (requestId) item.requestId = requestId;
    if (provider) item.provider = provider;
    if (model) item.model = model;
    const message = safeText(entry.message);
    if (message) item.message = message;
    timeline.push({ item, index });
  }

  timeline.sort((a, b) => a.item.tsMs - b.item.tsMs || a.index - b.index);
  const items = timeline.map(({ item }) => item);
  const byLevel = { trace: 0, debug: 0, info: 0, warn: 0, error: 0 };
  const requests = new Set();
  const events = Object.create(null);
  for (const item of items) {
    byLevel[item.level]++;
    if (item.requestId) requests.add(item.requestId);
    if (item.event) events[item.event] = (events[item.event] ?? 0) + 1;
  }
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    range: items.length ? { fromMs: items[0].tsMs, toMs: items.at(-1).tsMs } : null,
    summary: { total: items.length, uniqueRequests: requests.size, byLevel, byEvent: events },
    timeline: items,
  };
}
