// ============================================================
//  TiAgente Security · Monitor de Disponibilidade (FASE 1)
//  - 100% determinístico (NÃO usa IA)
//  - Vigia endpoints HTTP por intervalo fixo
//  - Detecta transições up<->down, deduplica alertas
//  - Persiste último estado conhecido em disco
//  - Alerta por: log, estado consultável (painel TIAgente) e e-mail (opcional)
//  - NÃO modifica o site monitorado. Somente leitura (GET).
// ============================================================
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MONITOR_DIR = process.env.MONITOR_DIR
  ? path.resolve(__dirname, process.env.MONITOR_DIR)
  : path.resolve(__dirname, 'monitor');
const TARGETS_FILE = process.env.MONITOR_TARGETS_FILE
  ? path.resolve(__dirname, process.env.MONITOR_TARGETS_FILE)
  : path.join(MONITOR_DIR, 'targets.json');
const STATE_FILE = path.join(MONITOR_DIR, 'state.json');
const LOG_FILE = path.join(MONITOR_DIR, 'monitor.log');

const MONITOR_VERSION = '1.0.0';

function clampInt(raw, def, min, max) {
  const n = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
}

const ENABLED = String(process.env.MONITOR_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
const INTERVAL_MS = clampInt(process.env.MONITOR_INTERVAL_MS, 60000, 10000, 3600000);
const TIMEOUT_MS = clampInt(process.env.MONITOR_TIMEOUT_MS, 10000, 2000, 60000);
const FAIL_THRESHOLD = clampInt(process.env.MONITOR_FAIL_THRESHOLD, 2, 1, 10);
const MAX_INCIDENTS = clampInt(process.env.MONITOR_MAX_INCIDENTS, 200, 10, 2000);
const ALERT_TO = (process.env.MONITOR_ALERT_EMAIL_TO || '').trim();

// Alvos iniciais. A URL da API foi VERIFICADA (HTTP 200 em 2026-12-10).
// O painel admin ainda não foi localizado em domínio público — mantido
// desativado até o proprietário confirmar a URL. Ajuste via PUT /api/monitor/targets.
const DEFAULT_TARGETS = [
  {
    id: 'ajeitaai-api-health',
    name: 'Ajeita Aí · API /health',
    url: 'https://ajeitaai-api.onrender.com/health',
    method: 'GET',
    expectStatus: [200],
    expectJsonOk: true,
    enabled: true,
  },
  {
    id: 'ajeitaai-web',
    name: 'Ajeita Aí · site público',
    url: 'https://ajeitaai.onrender.com',
    method: 'GET',
    expectStatus: [200],
    expectJsonOk: false,
    enabled: true,
  },
  {
    id: 'ajeitaai-admin',
    name: 'Ajeita Aí · painel admin (URL a confirmar)',
    url: 'https://ajeitaai-admin.onrender.com',
    method: 'GET',
    expectStatus: [200],
    expectJsonOk: false,
    enabled: false,
  },
];

/* ---------------- helpers ---------------- */
function ensureDir() {
  if (!fs.existsSync(MONITOR_DIR)) fs.mkdirSync(MONITOR_DIR, { recursive: true });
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
    try { console.warn('[monitor] falha ao persistir estado:', String(e && e.message || e)); } catch {}
  }
}
function logLine(line) {
  const stamped = `[${new Date().toISOString()}] ${line}`;
  try { ensureDir(); fs.appendFileSync(LOG_FILE, stamped + '\n', 'utf8'); } catch {}
  try { console.log('[monitor]', line); } catch {}
}
function nowIso() { return new Date().toISOString(); }

/* ---------------- alvos ---------------- */
function loadTargets() {
  ensureDir();
  if (!fs.existsSync(TARGETS_FILE)) {
    writeJsonAtomic(TARGETS_FILE, { updatedAt: nowIso(), targets: DEFAULT_TARGETS });
    return { updatedAt: nowIso(), targets: DEFAULT_TARGETS.slice() };
  }
  const data = readJson(TARGETS_FILE, null);
  if (!data || !Array.isArray(data.targets) || data.targets.length === 0) {
    writeJsonAtomic(TARGETS_FILE, { updatedAt: nowIso(), targets: DEFAULT_TARGETS });
    return { updatedAt: nowIso(), targets: DEFAULT_TARGETS.slice() };
  }
  return data;
}
function saveTargets(targets) {
  const payload = { updatedAt: nowIso(), targets };
  writeJsonAtomic(TARGETS_FILE, payload);
  return payload;
}
function sanitizeTargets(input) {
  if (!Array.isArray(input)) throw new Error('targets deve ser uma lista');
  const seen = new Set();
  const out = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const url = String(raw.url || '').trim();
    if (!/^https?:\/\//i.test(url)) continue;
    let id = String(raw.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
    if (!id) id = 'target_' + Math.random().toString(36).slice(2, 8);
    if (seen.has(id)) id = id + '_' + Math.random().toString(36).slice(2, 5);
    seen.add(id);
    out.push({
      id,
      name: String(raw.name || id).slice(0, 120),
      url,
      method: String(raw.method || 'GET').toUpperCase() === 'HEAD' ? 'HEAD' : 'GET',
      expectStatus: Array.isArray(raw.expectStatus) && raw.expectStatus.length
        ? raw.expectStatus.map((n) => Number(n)).filter((n) => Number.isFinite(n))
        : [200],
      expectJsonOk: raw.expectJsonOk === true,
      enabled: raw.enabled !== false,
    });
  }
  return out;
}

/* ---------------- estado ---------------- */
function emptyState() {
  return {
    self: {
      version: MONITOR_VERSION,
      enabled: ENABLED,
      intervalMs: INTERVAL_MS,
      timeoutMs: TIMEOUT_MS,
      failThreshold: FAIL_THRESHOLD,
      startedAt: nowIso(),
      lastTickAt: null,
      tickCount: 0,
      running: false,
    },
    targets: {},   // id -> runtime state
    incidents: [], // mais recentes primeiro
  };
}
let state = readJson(STATE_FILE, null) || emptyState();
state.self = { ...emptyState().self, ...(state.self || {}) };
state.self.startedAt = nowIso();
state.self.running = false;
if (!Array.isArray(state.incidents)) state.incidents = [];
if (!state.targets || typeof state.targets !== 'object') state.targets = {};

function targetRuntime(t) {
  return state.targets[t.id] || {
    id: t.id,
    name: t.name,
    url: t.url,
    status: 'unknown',           // unknown | up | down
    consecutiveFail: 0,
    consecutiveOk: 0,
    lastCheckAt: null,
    lastOkAt: null,
    lastChangeAt: null,
    lastLatencyMs: null,
    lastHttpStatus: null,
    lastError: null,
    downSince: null,
  };
}

function recordIncident(inc) {
  state.incidents.unshift(inc);
  if (state.incidents.length > MAX_INCIDENTS) state.incidents.length = MAX_INCIDENTS;
  const label = inc.type === 'down' ? 'QUEDA' : inc.type === 'recovery' ? 'RECUPERAÇÃO' : 'INFO';
  logLine(`${label} · ${inc.name} (${inc.url}) · ${inc.detail}`);
  if (ALERT_TO) void sendAlertEmail(inc);
}

/* ---------------- sonda HTTP ---------------- */
async function probe(t) {
  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(t.url, {
      method: t.method || 'GET',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { 'user-agent': 'TiAgente-Security-Monitor/' + MONITOR_VERSION, 'cache-control': 'no-cache' },
    });
    const ms = Date.now() - started;
    let bodyOk = null;
    if (t.expectJsonOk) {
      try {
        const j = await res.json();
        bodyOk = !!(j && j.ok !== false && j.status !== 'down');
      } catch { bodyOk = false; }
    } else {
      try { await res.arrayBuffer(); } catch {}
    }
    const expect = (t.expectStatus && t.expectStatus.length) ? t.expectStatus : [200];
    const statusOk = expect.includes(res.status);
    const ok = statusOk && (bodyOk === null ? true : bodyOk === true);
    return {
      ok,
      httpStatus: res.status,
      ms,
      error: ok ? null : (statusOk ? 'verificação de corpo falhou' : 'HTTP ' + res.status),
    };
  } catch (e) {
    const ms = Date.now() - started;
    const msg = e && e.name === 'AbortError' ? `timeout (${TIMEOUT_MS}ms)` : String((e && e.message) || e);
    return { ok: false, httpStatus: 0, ms, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- e-mail (opcional) ---------------- */
let _nodemailer = null;
let _nodemailerTried = false;
async function getNodemailer() {
  if (_nodemailerTried) return _nodemailer;
  _nodemailerTried = true;
  try {
    const mod = await import('nodemailer');
    _nodemailer = mod.default || mod;
  } catch {
    _nodemailer = null;
  }
  return _nodemailer;
}

async function sendAlertEmail(inc) {
  const host = (process.env.SMTP_HOST || '').trim();
  if (!host || !ALERT_TO) return false;
  const nm = await getNodemailer();
  if (!nm) {
    logLine('e-mail não enviado: dependência "nodemailer" ausente (rode npm install no TiAgente-Security)');
    return false;
  }
  try {
    const port = clampInt(process.env.SMTP_PORT, 587, 1, 65535);
    const secure = String(process.env.SMTP_SECURE || '').trim().toLowerCase() === 'true' || port === 465;
    const transport = nm.createTransport({
      host,
      port,
      secure,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' }
        : undefined,
    });
    const from = (process.env.SMTP_FROM || process.env.SMTP_USER || host).trim();
    const prefix = inc.type === 'down' ? '[TIAgente] QUEDA' : inc.type === 'recovery' ? '[TIAgente] Recuperado' : '[TIAgente] Aviso';
    await transport.sendMail({
      from,
      to: ALERT_TO,
      subject: `${prefix}: ${inc.name}`,
      text: [
        `Evento : ${inc.type}`,
        `Alvo   : ${inc.name}`,
        `URL    : ${inc.url}`,
        `Detalhe: ${inc.detail}`,
        `Quando : ${inc.at}`,
        '',
        'TiAgente Security · Monitor de Disponibilidade',
      ].join('\n'),
    });
    return true;
  } catch (e) {
    logLine('falha ao enviar e-mail: ' + String((e && e.message) || e));
    return false;
  }
}

/* ---------------- ciclo de verificação ---------------- */
let _runningCycle = null;

async function runOnce({ manual = false } = {}) {
  if (_runningCycle) return _runningCycle; // evita sobreposição/duplicidade
  _runningCycle = (async () => {
    const { targets } = loadTargets();
    const active = targets.filter((t) => t.enabled !== false);
    const results = [];
    for (const t of active) {
      const rt = targetRuntime(t);
      rt.name = t.name;
      rt.url = t.url;

      const p = await probe(t);
      rt.lastCheckAt = nowIso();
      rt.lastLatencyMs = p.ms;
      rt.lastHttpStatus = p.httpStatus;
      rt.lastError = p.error;

      if (p.ok) {
        rt.consecutiveOk += 1;
        rt.consecutiveFail = 0;
        rt.lastOkAt = rt.lastCheckAt;
        if (rt.status !== 'up') {
          const wasDown = rt.status === 'down';
          rt.status = 'up';
          rt.lastChangeAt = rt.lastCheckAt;
          const downSince = rt.downSince;
          rt.downSince = null;
          recordIncident({
            id: `${t.id}:up:${Date.now()}`,
            type: wasDown ? 'recovery' : 'info',
            targetId: t.id,
            name: t.name,
            url: t.url,
            at: nowIso(),
            severity: wasDown ? 'info' : 'baixo',
            detail: wasDown
              ? `voltou a responder (HTTP ${p.httpStatus}, ${p.ms}ms; fora do ar desde ${downSince || '?'})`
              : `primeira verificação bem-sucedida (HTTP ${p.httpStatus}, ${p.ms}ms)`,
          });
        }
      } else {
        rt.consecutiveFail += 1;
        rt.consecutiveOk = 0;
        if (rt.status !== 'down' && rt.consecutiveFail >= FAIL_THRESHOLD) {
          rt.status = 'down';
          rt.lastChangeAt = rt.lastCheckAt;
          rt.downSince = rt.lastCheckAt;
          recordIncident({
            id: `${t.id}:down:${Date.now()}`,
            type: 'down',
            targetId: t.id,
            name: t.name,
            url: t.url,
            at: nowIso(),
            severity: 'alto',
            detail: `sem resposta OK após ${rt.consecutiveFail} tentativas (${p.error || 'falha'})`,
          });
        }
      }

      state.targets[t.id] = rt;
      results.push({
        id: t.id,
        name: t.name,
        url: t.url,
        ok: p.ok,
        status: rt.status,
        httpStatus: p.httpStatus,
        latencyMs: p.ms,
        error: p.error,
      });
    }

    state.self.lastTickAt = nowIso();
    state.self.tickCount += 1;
    writeJsonAtomic(STATE_FILE, state);
    return { at: nowIso(), manual, results };
  })();

  try {
    return await _runningCycle;
  } finally {
    _runningCycle = null;
  }
}

/* ---------------- loop ---------------- */
let _timer = null;

function start() {
  ensureDir();
  loadTargets();
  if (!ENABLED) {
    state.self.running = false;
    logLine('monitor DESATIVADO (MONITOR_ENABLED=false)');
    writeJsonAtomic(STATE_FILE, state);
    return;
  }
  if (_timer) return;
  state.self.running = true;
  logLine(`monitor INICIADO · intervalo ${INTERVAL_MS}ms · alvos em ${path.basename(TARGETS_FILE)}`);
  // primeira verificação logo em seguida
  setTimeout(() => { void runOnce().catch(() => {}); }, 1500);
  _timer = setInterval(() => { void runOnce().catch(() => {}); }, INTERVAL_MS);
}

function stop() {
  if (_timer) { clearInterval(_timer); _timer = null; }
  state.self.running = false;
  try { writeJsonAtomic(STATE_FILE, state); } catch {}
}

/* ---------------- leitura p/ painel/API ---------------- */
function getStatus() {
  const staleMs = state.self.lastTickAt ? Date.now() - new Date(state.self.lastTickAt).getTime() : null;
  const stale = ENABLED && (staleMs === null || staleMs > INTERVAL_MS * 3);
  const list = Object.values(state.targets).map((rt) => ({
    id: rt.id,
    name: rt.name,
    url: rt.url,
    status: rt.status,
    lastCheckAt: rt.lastCheckAt,
    lastLatencyMs: rt.lastLatencyMs,
    lastHttpStatus: rt.lastHttpStatus,
    lastError: rt.lastError,
    downSince: rt.downSince,
    consecutiveFail: rt.consecutiveFail,
  }));
  const summary = { total: list.length, up: 0, down: 0, unknown: 0 };
  for (const t of list) summary[t.status] = (summary[t.status] || 0) + 1;
  return {
    ok: true,
    monitor: {
      version: MONITOR_VERSION,
      enabled: ENABLED,
      running: !!_timer && state.self.running,
      intervalMs: INTERVAL_MS,
      failThreshold: FAIL_THRESHOLD,
      startedAt: state.self.startedAt,
      lastTickAt: state.self.lastTickAt,
      tickCount: state.self.tickCount,
      stale,
      staleMs,
      emailAlerts: !!(ALERT_TO && (process.env.SMTP_HOST || '').trim()),
      alertEmailTo: ALERT_TO || null,
    },
    summary,
    targets: list,
    incidents: state.incidents.slice(0, 50),
  };
}

function getTargets() { return loadTargets(); }

function setTargets(input) {
  const clean = sanitizeTargets(input);
  const payload = saveTargets(clean);
  // limpa estados de alvos removidos
  const keep = new Set(clean.map((t) => t.id));
  for (const id of Object.keys(state.targets)) if (!keep.has(id)) delete state.targets[id];
  writeJsonAtomic(STATE_FILE, state);
  return payload;
}

export { start, stop, runOnce, getStatus, getTargets, setTargets, MONITOR_DIR, TARGETS_FILE, LOG_FILE };
