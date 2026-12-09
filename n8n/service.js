/* =========================================================
 * n8n/service.js — Integração com n8n (webhooks + REST API)
 * ---------------------------------------------------------
 * Fornece ao TIAgente OS a capacidade de:
 *   - Listar workflows disponíveis
 *   - Executar workflows (via REST API)
 *   - Consultar status de execuções
 *   - Rate limiting para evitar loops do agente
 *   - Health check da instância n8n
 *
 * Segurança:
 *   - HTTPS obrigatório (exceto 127.0.0.1 se allowHttp=true)
 *   - API key nunca é logada
 *   - Validação de URL
 *   - Rate limit por minuto (configurável)
 * =======================================================*/
import state from './state.js';

const _log = (...a) => console.log('[N8N][service]', ...a);

let _initialized = false;
let _baseUrl = '';
let _apiKey = '';
let _allowHttp = false;
let _rateLimitPerMin = 10;
let _rateWindow = []; // timestamps de execuções recentes
let _pollTimers = new Map(); // executionId -> timer (ETAPA 3: atualização em tempo real)

function nowIso() { return new Date().toISOString(); }

/* ---------------- Inicialização ---------------- */
export async function init({ baseUrl = null, apiKey = null, allowHttp = null, rateLimitPerMin = null, dataDir = null } = {}) {
  if (dataDir) state.setDataDir(dataDir);
  await state.loadAll();

  if (baseUrl) _baseUrl = String(baseUrl).trim().replace(/\/+$/, '');
  if (apiKey) _apiKey = String(apiKey).trim();
  if (allowHttp !== null) _allowHttp = !!allowHttp;
  if (rateLimitPerMin !== null) _rateLimitPerMin = Math.max(1, Number(rateLimitPerMin) || 10);

  state.config.baseUrl = _baseUrl;
  state.config.apiKeySet = !!_apiKey;
  state.config.allowHttp = _allowHttp;
  state.config.rateLimitPerMin = _rateLimitPerMin;
  // não salvar a apiKey em disco (fica apenas em memória)

  _initialized = true;
  _log('init: baseUrl=' + (_baseUrl || '(vazio)') + ' · apiKey=' + (_apiKey ? 'configurada' : 'ausente') + ' · allowHttp=' + _allowHttp);
  return { ok: true, configured: isConfigured() };
}

export function isConfigured() {
  return !!(_baseUrl && _apiKey);
}

export function getConfig() {
  return Object.assign({}, state.config, { apiKeySet: !!_apiKey });
}

export async function saveConfig(input) {
  const cfg = Object.assign({}, state.config, input || {});
  if (input && input.baseUrl) _baseUrl = String(input.baseUrl).trim().replace(/\/+$/, '');
  if (input && input.apiKey) _apiKey = String(input.apiKey).trim();
  if (input && typeof input.allowHttp === 'boolean') _allowHttp = !!input.allowHttp;
  if (input && input.rateLimitPerMin) _rateLimitPerMin = Math.max(1, Number(input.rateLimitPerMin) || 10);
  cfg.baseUrl = _baseUrl;
  cfg.apiKeySet = !!_apiKey;
  cfg.allowHttp = _allowHttp;
  cfg.rateLimitPerMin = _rateLimitPerMin;
  await state.saveConfig(cfg);
  return { ok: true, config: getConfig() };
}

/* ---------------- Validação de URL ---------------- */
function _validateUrl(url) {
  if (!url || typeof url !== 'string') throw new Error('URL inválida');
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error('URL malformada: ' + url); }
  if (parsed.protocol !== 'https:' && !(_allowHttp && parsed.protocol === 'http:')) {
    throw new Error('Apenas HTTPS é permitido' + (_allowHttp ? ' (ou HTTP em localhost)' : ''));
  }
  if (parsed.protocol === 'http:') {
    const host = parsed.hostname;
    if (!['127.0.0.1', 'localhost'].includes(host)) {
      throw new Error('HTTP só é permitido em localhost (127.0.0.1)');
    }
  }
  return parsed;
}

/* ---------------- HTTP helper (sem logs de credenciais) ---------------- */
async function _n8nFetch(path, opts = {}) {
  if (!isConfigured()) throw new Error('n8n não configurado (baseUrl/apiKey ausentes)');
  const url = _baseUrl + path;
  _validateUrl(url);
  const headers = Object.assign({
    'X-N8N-API-KEY': _apiKey,
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  }, opts.headers || {});

  const controller = new AbortController();
  const timeoutMs = opts.timeoutMs || 30000;
  const t = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: opts.method || 'GET',
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
    clearTimeout(t);

    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }

    if (!res.ok) {
      const msg = (data && (data.message || data.error)) || ('HTTP ' + res.status);
      const err = new Error('n8n ' + msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return { status: res.status, data };
  } catch (e) {
    clearTimeout(t);
    if (e.name === 'AbortError') throw new Error('Timeout ao chamar n8n (' + timeoutMs + 'ms)');
    throw e;
  }
}

/* ---------------- Rate limit ---------------- */
function _checkRateLimit() {
  const now = Date.now();
  _rateWindow = _rateWindow.filter((ts) => now - ts < 60000);
  if (_rateWindow.length >= _rateLimitPerMin) {
    const err = new Error('Rate limit atingido: ' + _rateLimitPerMin + ' execuções por minuto');
    err.code = 'RATE_LIMIT';
    throw err;
  }
  _rateWindow.push(now);
}

/* ---------------- Status / Health ---------------- */
export function status() {
  return {
    ok: true,
    configured: isConfigured(),
    baseUrl: _baseUrl || null,
    apiKeySet: !!_apiKey,
    allowHttp: _allowHttp,
    rateLimitPerMin: _rateLimitPerMin,
    recentExecutions: state.executions.length,
    workflowsConfigured: state.workflows.size,
  };
}

export async function healthCheck() {
  if (!isConfigured()) return { ok: false, reason: 'n8n não configurado' };
  try {
    const r = await _n8nFetch('/api/v1/workflows?limit=1', { timeoutMs: 10000 });
    return { ok: true, status: r.status, reachable: true };
  } catch (e) {
    return { ok: false, reason: String(e.message || e), reachable: false };
  }
}

/* ---------------- Workflows ---------------- */
export async function listWorkflows() {
  const r = await _n8nFetch('/api/v1/workflows?limit=250');
  const list = Array.isArray(r.data) ? r.data : (r.data && r.data.data) || [];
  // Atualiza metadados locais
  list.forEach((wf) => {
    state.upsertWorkflow({
      id: String(wf.id),
      name: wf.name || '',
      active: !!wf.active,
      updatedAt: wf.updatedAt || null,
    });
  });
  await state.saveWorkflows();
  return { ok: true, workflows: list.map((w) => ({
    id: String(w.id),
    name: w.name || '',
    active: !!w.active,
    updatedAt: w.updatedAt || null,
  })) };
}

export async function getWorkflowMeta(id) {
  return state.getWorkflow(id);
}

export async function updateWorkflowMeta(id, patch) {
  const existing = state.getWorkflow(id);
  if (!existing) return { ok: false, reason: 'workflow não encontrado nos metadados locais' };
  const merged = state.upsertWorkflow(Object.assign({}, existing, patch || {}, { id: String(id) }));
  await state.saveWorkflows();
  return { ok: true, workflow: merged };
}

/* ---------------- Execuções ---------------- */
export async function runWorkflow(workflowId, data = {}, opts = {}) {
  if (!workflowId) throw new Error('workflowId é obrigatório');
  _checkRateLimit();

  const body = {
    items: data && typeof data === 'object' ? [data] : (Array.isArray(data) ? data : [{ data }]),
  };

  const r = await _n8nFetch('/api/v1/workflows/' + encodeURIComponent(workflowId) + '/run', {
    method: 'POST',
    body,
    timeoutMs: opts.timeoutMs || 60000,
  });

  const executionId = r.data && r.data.id ? String(r.data.id) : null;

  const execRecord = {
    id: executionId || ('local_' + Date.now()),
    workflowId: String(workflowId),
    status: executionId ? (r.data.status || 'running') : 'submitted',
    startedAt: nowIso(),
    finishedAt: null,
    data: null,
    error: null,
  };
  state.pushExecution(execRecord);
  state.appendActivity({ type: 'workflow_executado', workflowId, executionId: execRecord.id });

  return { ok: true, executionId: execRecord.id, workflowId: String(workflowId), raw: r.data };
}

export async function getExecution(executionId) {
  if (!executionId) throw new Error('executionId é obrigatório');
  const r = await _n8nFetch('/api/v1/executions/' + encodeURIComponent(executionId) + '?includeData=true');
  const ex = r.data || {};
  const status = ex.status || 'unknown';

  // Atualiza registro local
  state.updateExecution(executionId, {
    status,
    finishedAt: ex.stoppedAt || (status === 'success' || status === 'error' || status === 'canceled' ? nowIso() : null),
    data: ex.data || null,
    error: ex.error ? (ex.error.message || String(ex.error)) : null,
  });

  return { ok: true, execution: {
    id: String(ex.id || executionId),
    workflowId: ex.workflowId ? String(ex.workflowId) : null,
    status,
    startedAt: ex.startedAt || null,
    stoppedAt: ex.stoppedAt || null,
    mode: ex.mode || null,
    data: ex.data || null,
    error: ex.error ? (ex.error.message || String(ex.error)) : null,
  } };
}

export async function listExecutions({ workflowId = null, status = null, limit = 20 } = {}) {
  let path = '/api/v1/executions?limit=' + Math.min(Number(limit) || 20, 100);
  if (workflowId) path += '&workflowId=' + encodeURIComponent(workflowId);
  if (status) path += '&status=' + encodeURIComponent(status);
  const r = await _n8nFetch(path);
  const list = Array.isArray(r.data) ? r.data : (r.data && r.data.data) || [];
  return { ok: true, executions: list.map((e) => ({
    id: String(e.id),
    workflowId: e.workflowId ? String(e.workflowId) : null,
    status: e.status || 'unknown',
    startedAt: e.startedAt || null,
    stoppedAt: e.stoppedAt || null,
    mode: e.mode || null,
  })) };
}

export function listRecentExecutions(limit = 20) {
  return state.executions.slice(0, Math.max(1, Number(limit) || 20));
}

/* ---------------- Observadores (ETAPA 3: atualização em tempo real via WS) ---------------- */
const _observers = new Set();
export function onExecutionUpdate(fn) {
  if (typeof fn === 'function') _observers.add(fn);
  return () => _observers.delete(fn);
}
function _notifyObservers(execution) {
  for (const fn of _observers) {
    try { fn(execution); } catch {}
  }
}

/* Polling de uma execução específica (usado pelo frontend quando solicita) */
export async function pollExecution(executionId, { intervalMs = 3000, maxMs = 300000 } = {}) {
  if (_pollTimers.has(executionId)) return { ok: true, alreadyPolling: true };
  const start = Date.now();
  const tick = async () => {
    try {
      const r = await getExecution(executionId);
      _notifyObservers(r.execution);
      const status = r.execution.status;
      if (['success', 'error', 'canceled', 'crashed'].includes(status)) {
        _pollTimers.delete(executionId);
        return;
      }
    } catch (e) {
      _log('pollExecution erro:', String(e.message || e));
    }
    if (Date.now() - start < maxMs) {
      const timer = setTimeout(tick, intervalMs);
      _pollTimers.set(executionId, timer);
    } else {
      _pollTimers.delete(executionId);
    }
  };
  const timer = setTimeout(tick, intervalMs);
  _pollTimers.set(executionId, timer);
  return { ok: true, polling: true };
}

export function stopPolling(executionId) {
  const timer = _pollTimers.get(executionId);
  if (timer) { clearTimeout(timer); _pollTimers.delete(executionId); }
}

export default {
  init, isConfigured, getConfig, saveConfig, status, healthCheck,
  listWorkflows, getWorkflowMeta, updateWorkflowMeta,
  runWorkflow, getExecution, listExecutions, listRecentExecutions,
  onExecutionUpdate, pollExecution, stopPolling,
};
