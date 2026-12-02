import { createHash, randomUUID } from 'node:crypto';
import type { Db } from '../db/types.js';
import { TaskSessionError } from '../lib/omda-task-session-core.js';
import { verifyOmdaWorker } from './omda-workers.js';

export const MAX_OMDA_SITE_PREVIEW_INPUT_BYTES = 12 * 1024;
export const MAX_OMDA_SITE_PREVIEW_HTML_BYTES = 24 * 1024;
export const MAX_RETAINED_OMDA_SITE_PREVIEWS_PER_USER = 40;
export const MAX_OMDA_SITE_PREVIEW_LIST_ITEMS = 20;

export type OmdaWorkerSitePreviewTheme = 'slate' | 'indigo' | 'emerald';
export type OmdaWorkerSitePreviewLanguage = 'en' | 'ar';
export type OmdaWorkerSitePreviewSectionKind = 'text' | 'feature' | 'callout';

export interface OmdaWorkerSiteDefinition {
  title: string;
  tagline: string;
  language: OmdaWorkerSitePreviewLanguage;
  theme: OmdaWorkerSitePreviewTheme;
  sections: Array<{
    kind: OmdaWorkerSitePreviewSectionKind;
    heading: string;
    body: string;
  }>;
}

export interface PreparedOmdaWorkerSitePreview {
  title: string;
  language: OmdaWorkerSitePreviewLanguage;
  theme: OmdaWorkerSitePreviewTheme;
  html: string;
  contentSha256: string;
  contentBytes: number;
}

interface SitePreviewRow {
  id: string;
  user_id: number;
  approval_id: string;
  registry_id: string;
  assignment_id: string;
  session_id: string;
  worker_id: string;
  action: 'website.preview';
  status: 'succeeded';
  file_name: string;
  title: string;
  language: OmdaWorkerSitePreviewLanguage;
  theme: OmdaWorkerSitePreviewTheme;
  mime_type: string;
  html_content: string;
  content_sha256: string;
  content_bytes: number;
  created_at: string;
  completed_at: string;
}

const MIME_TYPE = 'text/html; charset=utf-8';
const THEMES: Record<OmdaWorkerSitePreviewTheme, { background: string; surface: string; ink: string; muted: string; accent: string }> = {
  slate: { background: '#f1f5f9', surface: '#ffffff', ink: '#0f172a', muted: '#475569', accent: '#334155' },
  indigo: { background: '#eef2ff', surface: '#ffffff', ink: '#1e1b4b', muted: '#4b5563', accent: '#4f46e5' },
  emerald: { background: '#ecfdf5', surface: '#ffffff', ink: '#064e3b', muted: '#4b5563', accent: '#059669' },
};

function digest(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function textField(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== 'string') {
    throw new TaskSessionError(400, 'site_preview_input_invalid', label + ' must be text');
  }
  const normalized = value.trim();
  if (normalized.length < min || normalized.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(normalized)) {
    throw new TaskSessionError(400, 'site_preview_input_invalid', label + ' is outside its allowed text bounds');
  }
  return normalized;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeSite(site: OmdaWorkerSiteDefinition): OmdaWorkerSiteDefinition {
  if (!isRecord(site) || !exactKeys(site, ['title', 'tagline', 'language', 'theme', 'sections'])) {
    throw new TaskSessionError(400, 'site_preview_input_invalid', 'Site definition must contain only title, tagline, language, theme and sections');
  }
  if (site.language !== 'en' && site.language !== 'ar') {
    throw new TaskSessionError(400, 'site_preview_language_invalid', 'Only English and Arabic previews are supported');
  }
  if (site.theme !== 'slate' && site.theme !== 'indigo' && site.theme !== 'emerald') {
    throw new TaskSessionError(400, 'site_preview_theme_invalid', 'Choose one of the supported static preview themes');
  }
  if (!Array.isArray(site.sections) || site.sections.length < 1 || site.sections.length > 8) {
    throw new TaskSessionError(400, 'site_preview_sections_invalid', 'A site preview requires between 1 and 8 sections');
  }
  const sections = site.sections.map((section, index) => {
    if (!isRecord(section) || !exactKeys(section, ['kind', 'heading', 'body'])) {
      throw new TaskSessionError(400, 'site_preview_section_invalid', 'Each section must contain only kind, heading and body');
    }
    if (section.kind !== 'text' && section.kind !== 'feature' && section.kind !== 'callout') {
      throw new TaskSessionError(400, 'site_preview_section_invalid', 'Section ' + (index + 1) + ' has an unsupported kind');
    }
    return {
      kind: section.kind,
      heading: textField(section.heading, 'Section heading', 1, 80),
      body: textField(section.body, 'Section body', 1, 600),
    };
  });
  const normalized: OmdaWorkerSiteDefinition = {
    title: textField(site.title, 'Site title', 1, 60),
    tagline: textField(site.tagline, 'Site tagline', 1, 160),
    language: site.language,
    theme: site.theme,
    sections,
  };
  if (Buffer.byteLength(JSON.stringify(normalized), 'utf8') > MAX_OMDA_SITE_PREVIEW_INPUT_BYTES) {
    throw new TaskSessionError(413, 'site_preview_input_too_large', 'Site definition must not exceed 12 KiB');
  }
  return normalized;
}

export function prepareOmdaWorkerSitePreview(site: OmdaWorkerSiteDefinition): PreparedOmdaWorkerSitePreview {
  const normalized = normalizeSite(site);
  const palette = THEMES[normalized.theme];
  const dir = normalized.language === 'ar' ? 'rtl' : 'ltr';
  const sectionsHtml = normalized.sections.map((section, index) => {
    const body = escapeHtml(section.body).replace(/\r\n?|\n/g, '<br>');
    return '<section class="section section-' + section.kind + '" aria-labelledby="section-' + index + '">' +
      '<div class="section-index">' + String(index + 1).padStart(2, '0') + '</div>' +
      '<h2 id="section-' + index + '">' + escapeHtml(section.heading) + '</h2>' +
      '<p>' + body + '</p>' +
      '</section>';
  }).join('\n');
  const css = ':root{color-scheme:light;--page:' + palette.background + ';--surface:' + palette.surface +
    ';--ink:' + palette.ink + ';--muted:' + palette.muted + ';--accent:' + palette.accent +
    ';font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}' +
    '*{box-sizing:border-box}body{margin:0;background:var(--page);color:var(--ink);line-height:1.6}' +
    '.shell{width:min(960px,calc(100% - 32px));margin:0 auto;padding:48px 0 32px}' +
    '.hero{padding:clamp(28px,6vw,64px);border-radius:28px;background:var(--surface);border:1px solid #cbd5e1}' +
    '.eyebrow{font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--accent)}' +
    'h1{font-size:clamp(32px,6vw,56px);line-height:1.08;margin:12px 0 14px;overflow-wrap:anywhere}' +
    '.tagline{font-size:clamp(16px,2.4vw,21px);color:var(--muted);max-width:60ch;margin:0}' +
    '.sections{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:16px;margin-top:18px}' +
    '.section{min-width:0;padding:24px;border-radius:20px;background:var(--surface);border:1px solid #cbd5e1}' +
    '.section-feature{border-top:4px solid var(--accent)}.section-callout{background:var(--ink);color:#fff}' +
    '.section-index{font-size:11px;font-weight:700;color:var(--accent)}.section-callout .section-index{color:#a5b4fc}' +
    'h2{font-size:19px;margin:8px 0}.section p{margin:0;color:var(--muted);overflow-wrap:anywhere}' +
    '.section-callout p{color:#e2e8f0}.footer{margin-top:20px;text-align:center;font-size:11px;color:var(--muted)}' +
    '@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}';
  const html = [
    '<!doctype html>',
    '<html lang="' + normalized.language + '" dir="' + dir + '">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="default-src ' + "'none'" + '; style-src ' + "'unsafe-inline'" + '; img-src ' + "'none'" + '; font-src ' + "'none'" + '; connect-src ' + "'none'" + '; form-action ' + "'none'" + '; base-uri ' + "'none'" + '; object-src ' + "'none'" + '">',
    '<title>' + escapeHtml(normalized.title) + '</title>',
    '<style>' + css + '</style>',
    '</head>',
    '<body>',
    '<main class="shell">',
    '<header class="hero"><div class="eyebrow">OMDA · STATIC PREVIEW</div><h1>' + escapeHtml(normalized.title) + '</h1><p class="tagline">' + escapeHtml(normalized.tagline) + '</p></header>',
    '<div class="sections">' + sectionsHtml + '</div>',
    '<footer class="footer">Static preview only · No scripts · No external requests · Not published</footer>',
    '</main>',
    '</body>',
    '</html>',
  ].join('\n');
  const contentBytes = Buffer.byteLength(html, 'utf8');
  if (contentBytes > MAX_OMDA_SITE_PREVIEW_HTML_BYTES) {
    throw new TaskSessionError(413, 'site_preview_html_too_large', 'Generated site preview must not exceed 24 KiB');
  }
  return {
    title: normalized.title,
    language: normalized.language,
    theme: normalized.theme,
    html,
    contentSha256: digest(html),
    contentBytes,
  };
}

function publicPreview(row: SitePreviewRow) {
  return {
    id: row.id,
    workerId: row.worker_id,
    sessionId: row.session_id,
    fileName: row.file_name,
    title: row.title,
    language: row.language,
    theme: row.theme,
    mimeType: row.mime_type,
    contentSha256: row.content_sha256,
    contentBytes: row.content_bytes,
    status: row.status,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  };
}

function readPreview(row: SitePreviewRow) {
  const bytes = Buffer.byteLength(row.html_content, 'utf8');
  const actualHash = digest(row.html_content);
  const safeStaticDocument =
    row.html_content.includes('default-src ' + "'none'") &&
    !/<(?:script|iframe|object|embed|form|img|video|audio|a|link)\b/i.test(row.html_content);
  if (
    row.action !== 'website.preview' ||
    row.status !== 'succeeded' ||
    row.mime_type !== MIME_TYPE ||
    row.file_name !== 'omda-site-preview-' + row.id + '.html' ||
    !/^[0-9a-f-]{36}$/i.test(row.id) ||
    typeof row.title !== 'string' || row.title.length < 1 || row.title.length > 60 ||
    (row.language !== 'en' && row.language !== 'ar') ||
    !Object.hasOwn(THEMES, row.theme) ||
    !safeStaticDocument ||
    bytes !== row.content_bytes ||
    bytes < 1 ||
    bytes > MAX_OMDA_SITE_PREVIEW_HTML_BYTES ||
    actualHash !== row.content_sha256
  ) {
    throw new TaskSessionError(409, 'site_preview_integrity_invalid', 'Static site preview failed integrity verification');
  }
  return {
    preview: publicPreview(row),
    verification: { valid: true, contentSha256: actualHash, contentBytes: bytes },
    html: row.html_content,
  };
}

const SELECT_COLUMNS = 'id, user_id, approval_id, registry_id, assignment_id, session_id, worker_id, action, status, file_name, title, language, theme, mime_type, html_content, content_sha256, content_bytes, created_at, completed_at';

function getByApprovalRow(db: Db, userId: number, registryId: string, approvalId: string): SitePreviewRow | undefined {
  return db.prepare(
    'SELECT ' + SELECT_COLUMNS + ' FROM omda_worker_site_previews WHERE user_id = ? AND registry_id = ? AND approval_id = ?'
  ).get(userId, registryId, approvalId) as SitePreviewRow | undefined;
}

export function createOmdaWorkerSitePreview(db: Db, input: {
  principal: { userId: number; registryId: string; workerId: string };
  sessionId: string;
  approvalId: string;
  assignmentId: string;
  prepared: PreparedOmdaWorkerSitePreview;
  createdAt: string;
}) {
  const retained = db.prepare('SELECT COUNT(*) AS count FROM omda_worker_site_previews WHERE user_id = ?')
    .get(input.principal.userId) as { count: number };
  if (retained.count >= MAX_RETAINED_OMDA_SITE_PREVIEWS_PER_USER) {
    throw new TaskSessionError(429, 'site_preview_retention_limit', 'The account reached its retained site-preview limit');
  }
  if (
    input.prepared.contentBytes !== Buffer.byteLength(input.prepared.html, 'utf8') ||
    input.prepared.contentBytes > MAX_OMDA_SITE_PREVIEW_HTML_BYTES ||
    digest(input.prepared.html) !== input.prepared.contentSha256
  ) {
    throw new TaskSessionError(409, 'site_preview_integrity_invalid', 'Prepared site preview failed integrity verification');
  }
  const id = randomUUID();
  const fileName = 'omda-site-preview-' + id + '.html';
  const row: SitePreviewRow = {
    id,
    user_id: input.principal.userId,
    approval_id: input.approvalId,
    registry_id: input.principal.registryId,
    assignment_id: input.assignmentId,
    session_id: input.sessionId,
    worker_id: input.principal.workerId,
    action: 'website.preview',
    status: 'succeeded',
    file_name: fileName,
    title: input.prepared.title,
    language: input.prepared.language,
    theme: input.prepared.theme,
    mime_type: MIME_TYPE,
    html_content: input.prepared.html,
    content_sha256: input.prepared.contentSha256,
    content_bytes: input.prepared.contentBytes,
    created_at: input.createdAt,
    completed_at: input.createdAt,
  };
  db.prepare(
    'INSERT INTO omda_worker_site_previews (' + SELECT_COLUMNS + ') VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    row.id, row.user_id, row.approval_id, row.registry_id, row.assignment_id, row.session_id, row.worker_id,
    row.action, row.status, row.file_name, row.title, row.language, row.theme, row.mime_type, row.html_content,
    row.content_sha256, row.content_bytes, row.created_at, row.completed_at,
  );
  const result = readPreview(row);
  return { preview: result.preview, verification: result.verification };
}

export function getOmdaWorkerSitePreviewByApproval(db: Db, userId: number, registryId: string, approvalId: string) {
  const row = getByApprovalRow(db, userId, registryId, approvalId);
  if (!row) return null;
  const result = readPreview(row);
  return { preview: result.preview, verification: result.verification };
}

export function listOmdaWorkerSitePreviews(db: Db, userId: number, registryId: string) {
  const worker = verifyOmdaWorker(db, userId, registryId);
  if (!worker.valid) {
    throw new TaskSessionError(409, 'worker_ledger_invalid', 'Worker registry history failed integrity verification');
  }
  const rows = db.prepare(
    'SELECT ' + SELECT_COLUMNS + ' FROM omda_worker_site_previews WHERE user_id = ? AND registry_id = ? ORDER BY created_at DESC, id DESC LIMIT ?'
  ).all(userId, registryId, MAX_OMDA_SITE_PREVIEW_LIST_ITEMS) as SitePreviewRow[];
  return {
    workerId: worker.worker.workerId,
    items: rows.map(row => {
      const result = readPreview(row);
      return { preview: result.preview, verification: result.verification };
    }),
    maxRetainedPreviews: MAX_RETAINED_OMDA_SITE_PREVIEWS_PER_USER,
  };
}

export function exportOmdaWorkerSitePreview(db: Db, userId: number, registryId: string, previewId: string) {
  const worker = verifyOmdaWorker(db, userId, registryId);
  if (!worker.valid) {
    throw new TaskSessionError(409, 'worker_ledger_invalid', 'Worker registry history failed integrity verification');
  }
  const row = db.prepare(
    'SELECT ' + SELECT_COLUMNS + ' FROM omda_worker_site_previews WHERE id = ? AND user_id = ? AND registry_id = ?'
  ).get(previewId, userId, registryId) as SitePreviewRow | undefined;
  if (!row) throw new TaskSessionError(404, 'site_preview_not_found', 'Static site preview not found');
  const result = readPreview(row);
  return {
    preview: { ...result.preview, html: result.html },
    verification: result.verification,
  };
}
