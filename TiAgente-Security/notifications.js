// ============================================================
//  TiAgente Security · Central de Notificações (FASE 4)
//  Consolida, num único feed, tudo o que o guardião detecta:
//   - FASE 1 (monitor) : quedas/recuperações de disponibilidade
//   - FASE 2/3 (vigia) : cadastros, aprovações e auditoria de segurança
//  - 100% determinístico (NÃO usa IA)
//  - NÃO altera monitor/vigia: apenas LÊ o estado deles (pull)
//  - Persiste o feed + estado de leitura; expõe para o painel via REST
//  - Deduplica por id de origem e mantém histórico além da janela curta
//    que cada fonte guarda em memória.
// ============================================================
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as monitor from './monitor.js';
import * as watcher from './watcher.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const NOTIF_DIR = process.env.NOTIFICATIONS_DIR
  ? path.resolve(__dirname, process.env.NOTIFICATIONS_DIR)
  : path.resolve(__dirname, 'notifications');
const STATE_FILE = path.join(NOTIF_DIR, 'state.json');
const LOG_FILE = path.join(NOTIF_DIR, 'notifications.log');

const VERSION = '1.0.0';

function clampInt(raw, def, min, max) {
  const n = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
}

const ENABLED = String(process.env.NOTIFICATIONS_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
const MAX_ITEMS = clampInt(process.env.NOTIFICATIONS_MAX, 500, 50, 5000);
const REFRESH_MS = clampInt(process.env.NOTIFICATIONS_REFRESH_MS, 30000, 5000, 600000);

const SEV_ORDER = { info: 0, baixo: 1, medio: 2, alto: 3, critico: 4 };

/* ---------------- helpers ---------------- */
function ensureDir() {
  if (!fs.existsSync(NOTIF_DIR)) fs.mkdirSync(NOTIF_DIR, { recursive: true });
}
function readJson(p, fallback) {
  try {
    if (!fs.existsSync(p)) return fallback;
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return fallback;
  }
}
function writeJsonAtomic(p, obj) {
  try {
    const tmp = p + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
    fs.renameSync(tmp, p);
  } catch (e) {
    try { console.warn('[notifications] falha ao persistir estado:', String((e && e.message) || e)); } catch {}
  }
}
function logLine(line) {
  const stamped = `[${new Date().toISOString()}] ${line}`;
  try { ensureDir(); fs.appendFileSync(LOG_FILE, stamped + '\n', 'utf8'); } catch {}
  try { console.log('[notifications]', line); } catch {}
}
function nowIso() { return new Date().toISOString(); }
function errMsg(e) { return String((e && e.message) || e); }

/* ---------------- estado ---------------- */
function emptySelf() {
  return {
    version: VERSION,
    enabled: ENABLED,
    refreshMs: REFRESH_MS,
    startedAt: nowIso(),
    lastRefreshAt: null,
    refreshCount: 0,
    running: false,
    lastError: null,
  };
}

let state = readJson(STATE_FILE, null);
if (!state || typeof state !== 'object') state = { self: emptySelf(), items: [] };
state.self = { ...emptySelf(), ...(state.self || {}) };
state.self.startedAt = nowIso();
state.self.running = false;
if (!Array.isArray(state.items)) state.items = [];
if (state.items.length > MAX_ITEMS) state.items.length = MAX_ITEMS;

// índice em memória p/ deduplicação por id
const _index = new Set(state.items.map((i) => i && i.id).filter(Boolean));

/* ------------------------------------------------------------
   Normalização — converte os eventos das fontes para um formato
   único { id, source, area, severity, title, detail, at, read }.
------------------------------------------------------------ */
function normalizeMonitor(status) {
  const out = [];
  const incs = (status && status.incidents) || [];
  for (const inc of incs) {
    if (!inc || !inc.id) continue;
    const type = inc.type;
    const severity = inc.severity || (type === 'down' ? 'alto' : type === 'recovery' ? 'info' : 'baixo');
    const name = inc.name || inc.targetId || 'alvo';
    const title = type === 'down'
      ? `Indisponível: ${name}`
      : type === 'recovery'
        ? `Recuperado: ${name}`
        : `Disponibilidade: ${name}`;
    out.push({
      id: `monitor:${inc.id}`,
      source: 'monitor',
      area: 'Disponibilidade',
      severity,
      title,
      detail: inc.detail || inc.url || '',
      ref: inc.targetId || null,
      at: inc.at || nowIso(),
    });
  }
  return out;
}

function normalizeWatcher(status) {
  const out = [];
  const events = (status && status.events) || [];
  for (const ev of events) {
    if (!ev || !ev.id) continue;
    out.push({
      id: `watcher:${ev.id}`,
      source: 'watcher',
      area: ev.area || 'Cadastros',
      severity: ev.severity || 'baixo',
      title: ev.title || ev.signal || 'Evento',
      detail: ev.detail || '',
      ref: ev.signal || null,
      awaiting: !!ev.awaiting,
      at: ev.at || nowIso(),
    });
  }
  return out;
}

/** Insere os itens ainda não vistos (dedup por id); mantém o feed limitado. */
function upsert(items) {
  const added = [];
  for (const it of items) {
    if (!it || !it.id || _index.has(it.id)) continue;
    _index.add(it.id);
    added.push({ ...it, read: false });
  }
  if (added.length) {
    // mais recentes primeiro
    added.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    state.items.unshift(...added);
    if (state.items.length > MAX_ITEMS) {
      const removed = state.items.splice(MAX_ITEMS);
      for (const r of removed) _index.delete(r.id);
    }
  }
  return added;
}

/* ---------------- leitura das fontes (pull) ---------------- */
async function refresh() {
  if (!ENABLED) return { enabled: false, added: 0, addedItems: [] };
  let mon = null;
  let wat = null;
  try { mon = monitor.getStatus(); } catch (e) { state.self.lastError = 'monitor: ' + errMsg(e); }
  try { wat = watcher.getStatus(); } catch (e) { state.self.lastError = 'vigia: ' + errMsg(e); }
  const collected = [...normalizeMonitor(mon), ...normalizeWatcher(wat)];
  const added = upsert(collected);
  state.self.lastRefreshAt = nowIso();
  state.self.refreshCount += 1;
  writeJsonAtomic(STATE_FILE, state);
  if (added.length) {
    const high = added.filter((i) => (SEV_ORDER[i.severity] ?? 0) >= SEV_ORDER.alto);
    if (high.length) logLine(`ALTA PRIORIDADE (${high.length}): ${high.slice(0, 6).map((i) => i.title).join(' | ')}`);
  }
  return { enabled: true, added: added.length, addedItems: added, total: state.items.length, unread: unreadCount() };
}

/* ---------------- consultas ---------------- */
function list({ limit = 100, unreadOnly = false, minSeverity = null, source = null } = {}) {
  const min = minSeverity && SEV_ORDER[minSeverity] != null ? SEV_ORDER[minSeverity] : -1;
  let items = state.items;
  if (unreadOnly) items = items.filter((i) => !i.read);
  if (min >= 0) items = items.filter((i) => (SEV_ORDER[i.severity] ?? 0) >= min);
  if (source) items = items.filter((i) => i.source === source);
  const n = Math.max(1, Math.min(1000, limit));
  return items.slice(0, n);
}

function unreadCount() {
  let n = 0;
  for (const i of state.items) if (!i.read) n += 1;
  return n;
}

function markRead(ids) {
  const set = new Set((Array.isArray(ids) ? ids : []).map(String));
  let updated = 0;
  for (const i of state.items) {
    if (i.read) continue;
    if (set.has(i.id)) { i.read = true; updated += 1; }
  }
  if (updated) writeJsonAtomic(STATE_FILE, state);
  return updated;
}

function markAllRead() {
  let updated = 0;
  for (const i of state.items) {
    if (!i.read) { i.read = true; updated += 1; }
  }
  if (updated) writeJsonAtomic(STATE_FILE, state);
  return updated;
}

function getStatus() {
  const bySeverity = { info: 0, baixo: 0, medio: 0, alto: 0, critico: 0 };
  const unreadBySeverity = { info: 0, baixo: 0, medio: 0, alto: 0, critico: 0 };
  const bySource = { monitor: 0, watcher: 0 };
  for (const i of state.items) {
    const s = bySeverity[i.severity] != null ? i.severity : 'baixo';
    bySeverity[s] += 1;
    if (i.source === 'monitor' || i.source === 'watcher') bySource[i.source] += 1;
    if (!i.read) { unreadBySeverity[s] += 1; }
  }
  return {
    ok: true,
    notifications: {
      version: VERSION,
      enabled: ENABLED,
      running: !!_timer && state.self.running,
      refreshMs: REFRESH_MS,
      lastRefreshAt: state.self.lastRefreshAt,
      refreshCount: state.self.refreshCount,
      total: state.items.length,
      unread: unreadCount(),
      lastError: state.self.lastError || null,
    },
    bySeverity,
    unreadBySeverity,
    bySource,
  };
}

/* ---------------- loop ---------------- */
let _timer = null;

function start() {
  ensureDir();
  if (!ENABLED) {
    state.self.running = false;
    logLine('central DESATIVADA (NOTIFICATIONS_ENABLED=false)');
    writeJsonAtomic(STATE_FILE, state);
    return;
  }
  if (_timer) return;
  state.self.running = true;
  logLine(`central INICIADA · intervalo ${REFRESH_MS}ms · feed máx ${MAX_ITEMS} itens`);
  setTimeout(() => { void refresh().catch(() => {}); }, 3000);
  _timer = setInterval(() => { void refresh().catch(() => {}); }, REFRESH_MS);
}

function stop() {
  if (_timer) { clearInterval(_timer); _timer = null; }
  state.self.running = false;
  try { writeJsonAtomic(STATE_FILE, state); } catch {}
}

export { start, stop, refresh, list, getStatus, markRead, markAllRead, unreadCount, NOTIF_DIR, LOG_FILE, STATE_FILE };
