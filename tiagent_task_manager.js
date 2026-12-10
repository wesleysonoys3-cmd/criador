// ============================================================================
//  TIAgente OS · FASE 2 · TASK MANAGER (Task Orchestrator)
//  ---------------------------------------------------------------------------
//  Gerenciador central de tarefas exigido pela PARTE 4 do spec:
//   - Tarefa com identificador único, objetivo, contexto próprio, plano, etapas,
//     dependências, ferramentas, agentes, progresso, resultado parcial/final,
//     histórico de eventos, erros, limites, permissões e estado atual.
//   - 9 estados: IDLE, THINKING, PLANNING, RUNNING, WAITING_PERMISSION, PAUSED,
//     COMPLETED, FAILED, CANCELLED.
//   - Fila por sessão + controle de concorrência + lock por projeto (build).
//   - Cancelamento/pausa cooperativos POR TAREFA (não afeta outras tarefas).
//   - Deduplicação de tarefas idênticas em janela curta.
//   - Persistência atômica (tmp + rename) e recuperação após restart.
//
//  Este módulo é PURO (sem dependências externas) e NÃO conhece WebSocket.
//  O servidor injeta callbacks via configure(): onEvent / onStart / wsResolver.
// ============================================================================

import * as fs from 'node:fs/promises';
import * as fsc from 'node:fs';
import * as path from 'node:path';
import crypto from 'node:crypto';

export const TASK_STATES = Object.freeze({
  IDLE: 'IDLE',
  THINKING: 'THINKING',
  PLANNING: 'PLANNING',
  RUNNING: 'RUNNING',
  WAITING_PERMISSION: 'WAITING_PERMISSION',
  PAUSED: 'PAUSED',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
});

export const TASK_MANAGER_VERSION = '1.0.0';

const TERMINAL = new Set([TASK_STATES.COMPLETED, TASK_STATES.FAILED, TASK_STATES.CANCELLED]);
const ACTIVE = new Set([TASK_STATES.THINKING, TASK_STATES.PLANNING, TASK_STATES.RUNNING, TASK_STATES.WAITING_PERMISSION]);

const MAX_EVENTS_PER_TASK = Number(process.env.TIAGENT_TASK_MAX_EVENTS || 300);
const MAX_ARCHIVED_TASKS = Number(process.env.TIAGENT_TASK_MAX_ARCHIVE || 400);

const _cfg = {
  baseDir: null,
  maxConcurrent: Number(process.env.TIAGENT_MAX_CONCURRENT_TASKS || 2),
  dedupeWindowMs: Number(process.env.TIAGENT_TASK_DEDUPE_MS || 5000),
  watchdogMs: Number(process.env.TIAGENT_TASK_MAX_MS || 60 * 60 * 1000),
  onEvent: null,   // ({ task, event, data, sessionId })
  onStart: null,   // async (task) => void
  wsResolver: null,// (sessionId) => ws|null
};

const _tasks = new Map();       // id -> task
const _bySession = new Map();   // sessionId -> Set<id>
let _persistTimer = null;
let _watchdogTimer = null;

// ---------------------------------------------------------------------------
// stores
// ---------------------------------------------------------------------------
function _storePath() {
  if (!_cfg.baseDir) return null;
  return path.join(_cfg.baseDir, 'tiagent_tasks.json');
}

function _objectiveHash(s) {
  return crypto.createHash('sha1').update(String(s || '').trim().toLowerCase().slice(0, 800)).digest('hex').slice(0, 16);
}

function _newId() {
  return 'task_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex');
}

function _publicView(task) {
  if (!task) return null;
  return {
    id: task.id,
    sessionId: task.sessionId,
    project: task.project,
    kind: task.kind,
    objective: task.objective,
    objectiveHash: task.objectiveHash,
    state: task.state,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    startedAt: task.startedAt,
    endedAt: task.endedAt,
    progress: task.progress,
    plan: task.plan,
    steps: task.steps,
    dependsOn: task.dependsOn,
    tools: task.tools,
    agents: task.agents,
    partialResult: task.partialResult,
    finalResult: task.finalResult,
    errors: task.errors,
    limits: task.limits,
    permissions: task.permissions,
    events: task.events.slice(-60),
  };
}

export function publicView(task) { return _publicView(task); }

// ---------------------------------------------------------------------------
// lifecycle
// ---------------------------------------------------------------------------
export function init(opts = {}) {
  if (opts.baseDir) _cfg.baseDir = path.resolve(opts.baseDir);
  if (Number.isFinite(opts.maxConcurrent) && opts.maxConcurrent > 0) _cfg.maxConcurrent = Math.floor(opts.maxConcurrent);
  if (Number.isFinite(opts.dedupeWindowMs) && opts.dedupeWindowMs >= 0) _cfg.dedupeWindowMs = Math.floor(opts.dedupeWindowMs);
  if (Number.isFinite(opts.watchdogMs) && opts.watchdogMs > 0) _cfg.watchdogMs = Math.floor(opts.watchdogMs);
  return { ok: true, baseDir: _cfg.baseDir, maxConcurrent: _cfg.maxConcurrent };
}

export function configure(cb = {}) {
  if (typeof cb.onEvent === 'function') _cfg.onEvent = cb.onEvent;
  if (typeof cb.onStart === 'function') _cfg.onStart = cb.onStart;
  if (typeof cb.wsResolver === 'function') _cfg.wsResolver = cb.wsResolver;
  return { ok: true };
}

async function _loadFromDisk() {
  const p = _storePath();
  if (!p) return { ok: false, error: 'baseDir não configurado' };
  try {
    await fs.mkdir(path.dirname(p), { recursive: true });
    if (!fsc.existsSync(p)) return { ok: true, loaded: 0 };
    const raw = await fs.readFile(p, 'utf8');
    const data = JSON.parse(raw);
    const arr = Array.isArray(data && data.tasks) ? data.tasks : [];
    let loaded = 0;
    for (const t of arr) {
      if (!t || typeof t !== 'object' || !t.id) continue;
      // limpa transientes que não devem vir do disco
      const task = Object.assign({}, t);
      task._control = { cancelRequested: false, pauseRequested: false };
      task._ctx = null;
      task._starting = false;
      task._userParts = null;
      if (!Array.isArray(task.events)) task.events = [];
      if (!Array.isArray(task.errors)) task.errors = [];
      if (!Array.isArray(task.tools)) task.tools = [];
      if (!Array.isArray(task.agents)) task.agents = [];
      if (!Array.isArray(task.steps)) task.steps = [];
      _tasks.set(task.id, task);
      if (!_bySession.has(task.sessionId)) _bySession.set(task.sessionId, new Set());
      _bySession.get(task.sessionId).add(task.id);
      loaded++;
    }
    return { ok: true, loaded };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

// Marca tarefas que estavam ativas quando o processo morreu como PAUSED
// (recuperáveis), conforme TESTE 14 do spec.
export async function recoverAfterRestart() {
  const res = await _loadFromDisk();
  let recovered = 0;
  for (const t of _tasks.values()) {
    if (ACTIVE.has(t.state)) {
      t.state = TASK_STATES.PAUSED;
      t._control.pauseRequested = true;
      _appendEventInternal(t, 'recovered_after_restart', { fromState: 'ativas' });
      t.updatedAt = Date.now();
      recovered++;
    }
  }
  _startWatchdog();
  _persistDebounced();
  return { ok: res.ok, loaded: res.loaded || 0, recovered, error: res.error || null };
}

function _startWatchdog() {
  if (_watchdogTimer) return;
  _watchdogTimer = setInterval(() => {
    const now = Date.now();
    for (const t of _tasks.values()) {
      if (!ACTIVE.has(t.state)) continue;
      const started = t.startedAt || t.createdAt;
      if (_cfg.watchdogMs > 0 && now - started > _cfg.watchdogMs) {
        _appendEventInternal(t, 'watchdog_timeout', { elapsedMs: now - started });
        t.errors.push({ ts: now, message: 'Limite de tempo de execução excedido (watchdog).', code: 'WATCHDOG_TIMEOUT' });
        requestCancel(t.id, { reason: 'watchdog_timeout' });
      }
    }
  }, 60 * 1000);
  if (_watchdogTimer && typeof _watchdogTimer.unref === 'function') _watchdogTimer.unref();
}

// ---------------------------------------------------------------------------
// persistence (atomic + debounce)
// ---------------------------------------------------------------------------
function _persistDebounced() {
  if (_persistTimer) return;
  _persistTimer = setTimeout(() => { _persistTimer = null; _persistNow().catch(() => {}); }, 400);
  if (_persistTimer && typeof _persistTimer.unref === 'function') _persistTimer.unref();
}

async function _persistNow() {
  const p = _storePath();
  if (!p) return { ok: false };
  try {
    await fs.mkdir(path.dirname(p), { recursive: true });
    // arquiva tarefas terminais além do limite (mantém apenas as mais recentes)
    const all = Array.from(_tasks.values()).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const terminal = all.filter(t => TERMINAL.has(t.state));
    const drop = new Set();
    if (terminal.length > MAX_ARCHIVED_TASKS) {
      for (const t of terminal.slice(0, terminal.length - MAX_ARCHIVED_TASKS)) drop.add(t.id);
    }
    const out = [];
    for (const t of all) {
      if (drop.has(t.id)) continue;
      out.push(_serializable(t));
    }
    const tmp = p + '.tmp.' + process.pid + '.' + crypto.randomBytes(4).toString('hex');
    await fs.writeFile(tmp, JSON.stringify({ version: TASK_MANAGER_VERSION, updatedAt: Date.now(), tasks: out }, null, 2), 'utf8');
    await fs.rename(tmp, p);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

function _serializable(t) {
  const c = Object.assign({}, t);
  c.events = Array.isArray(c.events) ? c.events.slice(-MAX_EVENTS_PER_TASK) : [];
  delete c._control;
  delete c._ctx;
  delete c._userParts;
  delete c._starting;
  return c;
}

export function persistNow() { return _persistNow(); }

// ---------------------------------------------------------------------------
// notifications
// ---------------------------------------------------------------------------
function _notify(task, event, data = {}) {
  if (!task) return;
  try {
    if (typeof _cfg.onEvent === 'function') {
      let ws = null;
      try { if (typeof _cfg.wsResolver === 'function') ws = _cfg.wsResolver(task.sessionId); } catch {}
      _cfg.onEvent({ task, event, data, sessionId: task.sessionId, ws });
    }
  } catch {}
}

function _appendEventInternal(task, type, data) {
  const evt = { ts: Date.now(), type: String(type || 'event').slice(0, 60), data: data && typeof data === 'object' ? data : { value: data } };
  task.events.push(evt);
  if (task.events.length > MAX_EVENTS_PER_TASK) task.events.splice(0, task.events.length - MAX_EVENTS_PER_TASK);
  return evt;
}

export function appendEvent(id, type, data) {
  const task = _tasks.get(id);
  if (!task) return null;
  const evt = _appendEventInternal(task, type, data);
  task.updatedAt = Date.now();
  _persistDebounced();
  return evt;
}

// ---------------------------------------------------------------------------
// creation
// ---------------------------------------------------------------------------
export function createTask(input = {}) {
  const sessionId = String(input.sessionId || '').trim();
  if (!sessionId) return { ok: false, error: 'sessionId obrigatório' };
  const objective = String(input.objective || '').trim().slice(0, 4000);
  const hash = _objectiveHash(objective);
  const now = Date.now();

  // Deduplicação: mesma sessão + mesmo objetivo + dentro da janela + não terminal.
  if (_cfg.dedupeWindowMs > 0) {
    for (const t of _tasks.values()) {
      if (t.sessionId === sessionId && t.objectiveHash === hash && !TERMINAL.has(t.state)) {
        if (now - (t.createdAt || 0) <= _cfg.dedupeWindowMs) {
          return { ok: false, duplicate: true, task: _publicView(t) };
        }
      }
    }
  }

  const task = {
    id: _newId(),
    sessionId,
    project: String(input.project || 'default').slice(0, 120),
    kind: String(input.kind || 'chat').slice(0, 40),
    objective,
    objectiveHash: hash,
    state: TASK_STATES.IDLE,
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    endedAt: null,
    progress: { current: 0, total: 0, percent: 0 },
    plan: { steps: [], notes: '' },
    steps: [],
    dependsOn: Array.isArray(input.dependsOn) ? input.dependsOn.slice(0, 50) : [],
    tools: [],
    agents: [],
    partialResult: null,
    finalResult: null,
    events: [],
    errors: [],
    limits: Object.assign({ maxSteps: null, maxMs: _cfg.watchdogMs, maxToolCalls: null }, input.limits || {}),
    permissions: Object.assign({ scopes: [], grantedBy: null }, input.permissions || {}),
    _control: { cancelRequested: false, pauseRequested: false },
    _ctx: null,
    _starting: false,
    _userParts: Array.isArray(input.userParts) ? input.userParts : null,
  };
  _appendEventInternal(task, 'created', { kind: task.kind, project: task.project });
  _tasks.set(task.id, task);
  if (!_bySession.has(sessionId)) _bySession.set(sessionId, new Set());
  _bySession.get(sessionId).add(task.id);
  _persistDebounced();
  _notify(task, 'task:created', { task: _publicView(task) });
  return { ok: true, task };
}

// ---------------------------------------------------------------------------
// queries
// ---------------------------------------------------------------------------
export function getTask(id) { return _tasks.get(id) || null; }

export function listTasks(sessionId) {
  const ids = sessionId ? _bySession.get(sessionId) : null;
  const base = ids ? Array.from(ids).map(id => _tasks.get(id)).filter(Boolean)
                   : Array.from(_tasks.values());
  return base.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map(_publicView);
}

export function activeCount(sessionId) {
  let n = 0;
  const ids = _bySession.get(sessionId);
  if (!ids) return 0;
  for (const id of ids) {
    const t = _tasks.get(id);
    if (t && ACTIVE.has(t.state)) n++;
  }
  return n;
}

export function countRunningBuilds(project) {
  let n = 0;
  for (const t of _tasks.values()) {
    if (t.kind === 'build' && t.project === project && ACTIVE.has(t.state)) n++;
  }
  return n;
}

function _canRun(task) {
  if (activeCount(task.sessionId) >= _cfg.maxConcurrent) return false;
  // Lock de recurso: apenas um build concorrente por projeto (evita conflito de estado RC27).
  if (task.kind === 'build' && countRunningBuilds(task.project) > 0) return false;
  return true;
}

// ---------------------------------------------------------------------------
// state transitions
// ---------------------------------------------------------------------------
export function setTaskState(id, state, extra = {}) {
  const task = _tasks.get(id);
  if (!task) return null;
  if (!Object.values(TASK_STATES).includes(state)) return null;
  if (TERMINAL.has(task.state) && task.state !== state) {
    // Não permite sair de estado terminal (exceto reafirmar o mesmo)
    return _publicView(task);
  }
  task.state = state;
  task.updatedAt = Date.now();
  if (state === TASK_STATES.RUNNING && !task.startedAt) task.startedAt = Date.now();
  if (TERMINAL.has(state) && !task.endedAt) task.endedAt = Date.now();
  _appendEventInternal(task, 'state', Object.assign({ state }, extra));
  _persistDebounced();
  _notify(task, 'task:state', Object.assign({ id: task.id, state, task: _publicView(task) }, extra));
  return _publicView(task);
}

export function updateTask(id, patch = {}) {
  const task = _tasks.get(id);
  if (!task) return null;
  const allowed = ['plan', 'steps', 'partialResult', 'finalResult', 'permissions', 'limits', 'dependsOn'];
  for (const k of allowed) {
    if (k in patch) task[k] = patch[k];
  }
  task.updatedAt = Date.now();
  _persistDebounced();
  _notify(task, 'task:updated', { id: task.id, keys: Object.keys(patch), task: _publicView(task) });
  return _publicView(task);
}

export function setProgress(id, current, total) {
  const task = _tasks.get(id);
  if (!task) return null;
  const c = Math.max(0, Math.floor(Number(current) || 0));
  const t = Math.max(0, Math.floor(Number(total) || 0));
  task.progress = { current: c, total: t, percent: t > 0 ? Math.min(100, Math.round((c / t) * 100)) : 0 };
  task.updatedAt = Date.now();
  _persistDebounced();
  _notify(task, 'task:progress', { id: task.id, progress: task.progress });
  return task.progress;
}

export function addTool(id, name) {
  const task = _tasks.get(id);
  if (!task || !name) return null;
  const n = String(name).slice(0, 80);
  if (!task.tools.includes(n)) { task.tools.push(n); task.updatedAt = Date.now(); _persistDebounced(); }
  return task.tools;
}

export function addAgent(id, name) {
  const task = _tasks.get(id);
  if (!task || !name) return null;
  const n = String(name).slice(0, 80);
  if (!task.agents.includes(n)) { task.agents.push(n); task.updatedAt = Date.now(); _persistDebounced(); }
  return task.agents;
}

export function addError(id, error) {
  const task = _tasks.get(id);
  if (!task) return null;
  const msg = typeof error === 'string' ? error : String((error && error.message) || error || 'erro');
  task.errors.push({ ts: Date.now(), message: msg.slice(0, 1000), code: (error && error.code) || null });
  task.updatedAt = Date.now();
  _appendEventInternal(task, 'error', { message: msg.slice(0, 200) });
  _persistDebounced();
  _notify(task, 'task:error', { id: task.id, message: msg.slice(0, 300), task: _publicView(task) });
  return task.errors;
}

export function completeTask(id, result = {}) {
  const task = _tasks.get(id);
  if (!task) return null;
  if (task._control.cancelRequested || task.state === TASK_STATES.CANCELLED) {
    return setTaskState(id, TASK_STATES.CANCELLED, { reason: 'cancelled_before_complete' });
  }
  task.finalResult = (result && typeof result === 'object') ? result : { value: result };
  task.progress = { current: task.progress.total || task.progress.current, total: task.progress.total, percent: 100 };
  setTaskState(id, TASK_STATES.COMPLETED, { reason: 'finished' });
  _notify(task, 'task:done', { id: task.id, state: task.state, result: task.finalResult, task: _publicView(task) });
  _schedule();
  return _publicView(task);
}

export function failTask(id, error) {
  const task = _tasks.get(id);
  if (!task) return null;
  if (task._control.cancelRequested || task.state === TASK_STATES.CANCELLED) {
    return setTaskState(id, TASK_STATES.CANCELLED, { reason: 'cancelled_before_fail' });
  }
  addError(id, error);
  setTaskState(id, TASK_STATES.FAILED, { reason: 'error' });
  _notify(task, 'task:done', { id: task.id, state: task.state, error: String((error && error.message) || error || 'erro'), task: _publicView(task) });
  _schedule();
  return _publicView(task);
}

// ---------------------------------------------------------------------------
// cooperative control (por tarefa)
// ---------------------------------------------------------------------------
export function requestCancel(id, extra = {}) {
  const task = _tasks.get(id);
  if (!task) return null;
  task._control.cancelRequested = true;
  const ctx = task._ctx;
  if (ctx) {
    ctx.abortRequested = true;
    ctx.__hardCancel = true;
    if (typeof ctx.pauseResolver === 'function') { try { ctx.pauseResolver(); } catch {} }
  }
  _appendEventInternal(task, 'cancel_requested', extra);
  setTaskState(id, TASK_STATES.CANCELLED, Object.assign({ reason: 'user_cancel' }, extra));
  _notify(task, 'task:done', { id: task.id, state: TASK_STATES.CANCELLED, task: _publicView(task) });
  _schedule();
  return _publicView(task);
}

export function requestPause(id) {
  const task = _tasks.get(id);
  if (!task || TERMINAL.has(task.state)) return null;
  task._control.pauseRequested = true;
  const ctx = task._ctx;
  if (ctx) {
    ctx.pauseRequested = true;
    if (typeof ctx.pauseResolver === 'function') { try { ctx.pauseResolver(); } catch {} }
  }
  setTaskState(id, TASK_STATES.PAUSED, { reason: 'user_pause' });
  return _publicView(task);
}

export function requestResume(id) {
  const task = _tasks.get(id);
  if (!task || TERMINAL.has(task.state)) return null;
  task._control.pauseRequested = false;
  const ctx = task._ctx;
  if (ctx) {
    // Limpa o flag e acorda waitIfPaused() para retomar a execução.
    ctx.pauseRequested = false;
    if (typeof ctx.pauseResolver === 'function') { try { ctx.pauseResolver(); } catch {} }
  }
  setTaskState(id, TASK_STATES.RUNNING, { reason: 'user_resume' });
  return _publicView(task);
}

export function isCancelRequested(id) { const t = _tasks.get(id); return !!(t && t._control.cancelRequested); }
export function isPauseRequested(id) { const t = _tasks.get(id); return !!(t && t._control.pauseRequested); }

export function attachContext(id, ctx) {
  const task = _tasks.get(id);
  if (!task) return null;
  task._ctx = ctx || null;
  return task;
}

// ---------------------------------------------------------------------------
// scheduler
// ---------------------------------------------------------------------------
export function _schedule() {
  if (typeof _cfg.onStart !== 'function') return { started: 0 };
  const idle = Array.from(_tasks.values())
    .filter(t => t.state === TASK_STATES.IDLE && !t._starting)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  let started = 0;
  for (const t of idle) {
    if (!_canRun(t)) continue;
    t._starting = true;
    started++;
    try { _cfg.onStart(t); } catch (e) { t._starting = false; failTask(t.id, e); }
  }
  return { started };
}

export function snapshot() {
  const byState = {};
  for (const s of Object.values(TASK_STATES)) byState[s] = 0;
  for (const t of _tasks.values()) byState[t.state] = (byState[t.state] || 0) + 1;
  return {
    version: TASK_MANAGER_VERSION,
    total: _tasks.size,
    byState,
    maxConcurrent: _cfg.maxConcurrent,
    store: _storePath(),
  };
}
