/* =========================================================
 * n8n/state.js — Persistência do módulo de integração n8n
 * ---------------------------------------------------------
 * Armazena:
 *   - Mapeamento workflowId -> { label, sensitivity, description }
 *   - Execuções recentes (últimas N) para exibição no painel
 *   - Contadores de rate-limit por sessão
 *
 * Escrita atômica (.tmp + rename) no mesmo padrão de
 * youtube/state.js. Sem banco de dados.
 * =======================================================*/
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const SCHEMA = 'n8n_v1';
export const MAX_EXECUTIONS = 100;

const _log = (...a) => console.log('[N8N][state]', ...a);

class N8nState {
  constructor() {
    this.dataDir = path.resolve(process.cwd(), 'n8n/data');
    this.config = {
      baseUrl: '',
      apiKeySet: false,
      authMode: 'api_key', // api_key | header_auth | none
      allowHttp: false,
      defaultSensitivity: 'sensitive', // safe | sensitive | critical
      rateLimitPerMin: 10,
    };
    this.workflows = new Map(); // id -> { id, name, label, sensitivity, description }
    this.executions = []; // últimas execuções (mais recentes primeiro)
    this.activity = [];
    this._chain = Promise.resolve();
  }

  setDataDir(dir) { if (dir) this.dataDir = dir; }
  configPath() { return path.join(this.dataDir, 'n8n_config.json'); }
  workflowsPath() { return path.join(this.dataDir, 'n8n_workflows.json'); }
  executionsPath() { return path.join(this.dataDir, 'n8n_executions.json'); }
  activityPath() { return path.join(this.dataDir, 'n8n_activity.jsonl'); }

  async _ensureDir() {
    try { await fs.mkdir(this.dataDir, { recursive: true }); } catch { /* ok */ }
  }

  _enqueueWrite(fn) {
    const run = this._chain.then(fn, fn);
    this._chain = run.catch(() => {});
    return run;
  }

  async _writeJson(target, obj) {
    await this._ensureDir();
    const snapshot = JSON.stringify(obj, null, 2);
    return this._enqueueWrite(async () => {
      const tmp = target + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
      await fs.writeFile(tmp, snapshot, 'utf8');
      await fs.rename(tmp, target);
    });
  }

  async _readJson(target, fallback) {
    try {
      const raw = await fs.readFile(target, 'utf8');
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  /* ---------------- Config ---------------- */
  async loadConfig() {
    const c = await this._readJson(this.configPath(), {});
    this.config = Object.assign({}, this.config, c || {});
    return this.config;
  }

  async saveConfig(cfg) {
    this.config = Object.assign({}, this.config, cfg || {});
    await this._writeJson(this.configPath(), this.config);
    this.appendActivity({ type: 'config_atualizada' });
    return this.config;
  }

  /* ---------------- Workflows ---------------- */
  async loadWorkflows() {
    const arr = await this._readJson(this.workflowsPath(), []);
    this.workflows = new Map();
    (Array.isArray(arr) ? arr : []).forEach((w) => {
      if (w && w.id) this.workflows.set(String(w.id), w);
    });
    return this.workflows;
  }

  async saveWorkflows() {
    const arr = Array.from(this.workflows.values());
    await this._writeJson(this.workflowsPath(), arr);
  }

  upsertWorkflow(wf) {
    if (!wf || !wf.id) return null;
    const id = String(wf.id);
    const existing = this.workflows.get(id) || {};
    const merged = Object.assign({}, existing, wf, { id });
    this.workflows.set(id, merged);
    return merged;
  }

  getWorkflow(id) {
    return this.workflows.get(String(id || '')) || null;
  }

  listWorkflowsMeta() {
    return Array.from(this.workflows.values());
  }

  /* ---------------- Execuções ---------------- */
  async loadExecutions() {
    this.executions = await this._readJson(this.executionsPath(), []);
    if (!Array.isArray(this.executions)) this.executions = [];
    return this.executions;
  }

  pushExecution(exec) {
    if (!exec) return;
    this.executions.unshift(exec);
    if (this.executions.length > MAX_EXECUTIONS) {
      this.executions = this.executions.slice(0, MAX_EXECUTIONS);
    }
    this._writeJson(this.executionsPath(), this.executions).catch(() => {});
  }

  updateExecution(id, patch) {
    const idx = this.executions.findIndex((e) => String(e.id) === String(id));
    if (idx >= 0) {
      this.executions[idx] = Object.assign({}, this.executions[idx], patch || {});
      this._writeJson(this.executionsPath(), this.executions).catch(() => {});
      return this.executions[idx];
    }
    return null;
  }

  getExecution(id) {
    return this.executions.find((e) => String(e.id) === String(id)) || null;
  }

  /* ---------------- Atividade ---------------- */
  appendActivity(entry) {
    const line = JSON.stringify(Object.assign({ ts: Date.now() }, entry || {}));
    this._enqueueWrite(async () => {
      await this._ensureDir();
      await fs.appendFile(this.activityPath(), line + '\n', 'utf8');
    }).catch(() => {});
  }

  /* ---------------- Init ---------------- */
  async loadAll() {
    await this.loadConfig();
    await this.loadWorkflows();
    await this.loadExecutions();
    return true;
  }
}

const state = new N8nState();
export default state;
