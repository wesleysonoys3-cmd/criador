// ============================================================================
//  FASE 5 · tiagent_owner_authority.js — OWNER AUTHORITY SYSTEM
//  (PARTE 6 do spec master)
//
//  Sistema de autorização do PROPRIETÁRIO para operações sensíveis/críticas.
//  Regras do spec implementadas:
//    • Autenticação no BACKEND (nunca no frontend).
//    • Senha NUNCA em texto puro: hash scrypt (N=16384,r=8,p=1) + salt aleatório.
//    • Senha NUNCA no código, prompts, frontend ou logs.
//    • Credencial inicial configurada por configuração segura (env
//      OWNER_AUTHORITY_PASSWORD no backend) → transformada em hash e descartada.
//    • Proteção contra tentativas repetidas (lockout após N falhas).
//    • Possibilidade de alteração de credencial (exige senha atual).
//    • Permissões por ESCOPO (domínio + projeto + operações + risco máximo).
//    • Autorização válida durante as etapas da tarefa, dentro do escopo aprovado
//      (não exige confirmação repetida de etapas de baixo risco já autorizadas).
//    • Mudança de domínio/objetivo/risco/operação crítica → nova solicitação.
//    • A senha NÃO desativa as proteções do sistema: só concede escopos.
//    • Proprietário pode: consultar, revogar, alterar credencial, ver histórico,
//      definir limites e interromper tarefas.
//
//  Módulo PURO (node:crypto/fs): sem dependência de Express/WS. O servidor injeta
//  dataDir + emit. Testável de forma isolada.
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const AUTHORITY_VERSION = '1.0.0';

export const RISK_ORDER = Object.freeze({ low: 0, medium: 1, high: 2, critical: 3 });
export const RISK_LEVELS = Object.freeze(['low', 'medium', 'high', 'critical']);

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEYLEN = 64;
const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_LOCKOUT_MS = 5 * 60 * 1000;
const GRANT_TTL_MS = 2 * 60 * 60 * 1000; // 2h, igual ao scope de internet
const PENDING_TTL_MS = 15 * 60 * 1000;
const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias

function nowMs() { return Date.now(); }

function riskRank(r) {
  const k = String(r || 'low').toLowerCase();
  return Object.prototype.hasOwnProperty.call(RISK_ORDER, k) ? RISK_ORDER[k] : RISK_ORDER.critical;
}

function safeEq(a, b) {
  try {
    const ba = Buffer.from(String(a), 'utf8');
    const bb = Buffer.from(String(b), 'utf8');
    if (ba.length !== bb.length) return false;
    return crypto.timingSafeEqual(ba, bb);
  } catch { return false; }
}

function genId(prefix) {
  return prefix + '_' + nowMs().toString(36) + '_' + crypto.randomBytes(4).toString('hex');
}

function hashPassword(password, saltHex) {
  const salt = saltHex ? Buffer.from(saltHex, 'hex') : crypto.randomBytes(16);
  const hash = crypto.scryptSync(Buffer.from(String(password), 'utf8'), salt, KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return { algo: 'scrypt', N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, keylen: KEYLEN, salt: salt.toString('hex'), hash: hash.toString('hex') };
}

function verifyPasswordHash(password, cred) {
  if (!cred || !cred.salt || !cred.hash) return false;
  try {
    const salt = Buffer.from(cred.salt, 'hex');
    const expected = Buffer.from(cred.hash, 'hex');
    const got = crypto.scryptSync(Buffer.from(String(password), 'utf8'), salt, cred.keylen || KEYLEN, { N: cred.N || SCRYPT_N, r: cred.r || SCRYPT_R, p: cred.p || SCRYPT_P });
    if (got.length !== expected.length) return false;
    return crypto.timingSafeEqual(got, expected);
  } catch { return false; }
}

export function createOwnerAuthority({ dataDir, emit = null, log = null, maxAttempts = DEFAULT_MAX_ATTEMPTS, lockoutMs = DEFAULT_LOCKOUT_MS } = {}) {
  const dir = dataDir || path.resolve(process.cwd(), 'tiagent_authority');
  const file = path.join(dir, 'owner_authority.json');
  const logger = typeof log === 'function' ? log : () => {};
  const emitFn = typeof emit === 'function' ? emit : () => {};

  let db = {
    version: AUTHORITY_VERSION,
    credential: null,          // { algo, salt, hash, ... , updatedAt }
    grants: [],                // autorizações concedidas
    pending: [],               // solicitações aguardando senha
    history: [],               // trilha de auditoria
    sessions: [],              // sessões persistentes de navegador (tokens opacos)
    allowedDirs: [],           // diretórios autorizados para acesso local (FS)
    limits: {
      enabled: true,
      maxRisk: 'critical',
      allowedDomains: ['*'],
      maxActiveGrants: 50,
      grantTtlMs: GRANT_TTL_MS
    },
    lockout: { failCount: 0, until: 0 },
    updatedAt: nowMs()
  };

  function persist() {
    try {
      db.updatedAt = nowMs();
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
      fs.renameSync(tmp, file);
    } catch (e) {
      logger('[OWNER_AUTH] persist falhou:', e && e.message || e);
    }
  }

  function load() {
    try {
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        db = Object.assign(db, parsed || {});
        db.grants = Array.isArray(db.grants) ? db.grants : [];
        db.pending = Array.isArray(db.pending) ? db.pending : [];
        db.history = Array.isArray(db.history) ? db.history : [];
        db.sessions = Array.isArray(db.sessions) ? db.sessions : [];
        db.allowedDirs = Array.isArray(db.allowedDirs) ? db.allowedDirs : [];
        db.limits = Object.assign({ enabled: true, maxRisk: 'critical', allowedDomains: ['*'], maxActiveGrants: 50, grantTtlMs: GRANT_TTL_MS }, db.limits || {});
        db.lockout = Object.assign({ failCount: 0, until: 0 }, db.lockout || {});
      }
    } catch (e) {
      logger('[OWNER_AUTH] load falhou:', e && e.message || e);
    }
  }

  function _history(type, data) {
    db.history.push(Object.assign({ ts: nowMs(), type }, data || {}));
    if (db.history.length > 1000) db.history = db.history.slice(-1000);
  }

  function hasCredential() { return !!(db.credential && db.credential.hash); }

  // ---- Credencial ---------------------------------------------------------
  function setInitialFromEnv(envPassword) {
    if (!envPassword || hasCredential()) return { ok: false, reason: hasCredential() ? 'credential_already_set' : 'no_env_password' };
    db.credential = Object.assign(hashPassword(envPassword), { updatedAt: nowMs() });
    _history('credential_set', { via: 'env' });
    persist();
    logger('[OWNER_AUTH] credencial inicial configurada via env (hash scrypt).');
    return { ok: true };
  }

  function setCredential(newPassword, currentPassword) {
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      return { ok: false, reason: 'senha_fraca_min_6' };
    }
    if (hasCredential()) {
      const v = verifyPassword(currentPassword);
      if (!v.ok) return { ok: false, reason: v.reason || 'senha_atual_invalida' };
    }
    db.credential = Object.assign(hashPassword(newPassword), { updatedAt: nowMs() });
    _history('credential_changed', {});
    persist();
    return { ok: true };
  }

  function verifyPassword(password) {
    if (!hasCredential()) return { ok: false, reason: 'credential_nao_configurada' };
    const lock = db.lockout || { failCount: 0, until: 0 };
    if (lock.until && nowMs() < lock.until) {
      const retryMs = lock.until - nowMs();
      return { ok: false, reason: 'bloqueado_tentativas', retryAfterMs: retryMs };
    }
    const ok = verifyPasswordHash(password, db.credential);
    if (ok) {
      db.lockout = { failCount: 0, until: 0 };
      persist();
      return { ok: true };
    }
    const failCount = (lock.failCount || 0) + 1;
    if (failCount >= maxAttempts) {
      db.lockout = { failCount, until: nowMs() + lockoutMs };
      _history('lockout', { failCount });
      persist();
      return { ok: false, reason: 'bloqueado_tentativas', retryAfterMs: lockoutMs };
    }
    db.lockout = { failCount, until: 0 };
    persist();
    return { ok: false, reason: 'senha_invalida', remaining: maxAttempts - failCount };
  }

  // ---- Limites e escopo ---------------------------------------------------
  function getLimits() { return Object.assign({}, db.limits); }

  function setLimits(patch = {}) {
    const next = Object.assign({}, db.limits);
    if (patch.enabled != null) next.enabled = patch.enabled === true;
    if (patch.maxRisk && RISK_ORDER[String(patch.maxRisk).toLowerCase()] != null) next.maxRisk = String(patch.maxRisk).toLowerCase();
    if (Array.isArray(patch.allowedDomains) && patch.allowedDomains.length) next.allowedDomains = patch.allowedDomains.map(String);
    if (Number.isFinite(patch.maxActiveGrants) && patch.maxActiveGrants > 0) next.maxActiveGrants = Math.floor(patch.maxActiveGrants);
    if (Number.isFinite(patch.grantTtlMs) && patch.grantTtlMs > 0) next.grantTtlMs = Math.floor(patch.grantTtlMs);
    db.limits = next;
    _history('limits_changed', { limits: next });
    persist();
    return { ok: true, limits: next };
  }

  function _domainAllowed(domain) {
    const list = db.limits.allowedDomains || ['*'];
    if (list.includes('*')) return true;
    const d = String(domain || '').toLowerCase();
    return list.some(x => x === '*' || d === String(x).toLowerCase() || d.endsWith('.' + String(x).toLowerCase()));
  }

  // ---- Solicitação de autorização (fluxo do chat) -------------------------
  function requestAuthorization({ taskId = null, operation = 'operacao_generica', domain = null, project = null, risk = 'high', reason = '', resources = [], limits = null, scope = null } = {}) {
    const req = {
      id: genId('authreq'),
      taskId: taskId || null,
      operation: String(operation),
      domain: domain ? String(domain) : null,
      project: project ? String(project) : null,
      risk: RISK_LEVELS.includes(String(risk)) ? String(risk) : 'high',
      reason: String(reason || ''),
      resources: Array.isArray(resources) ? resources.map(String) : [],
      limits: limits || null,
      scope: scope || null, // escopo aprovado (domínio+projeto+operações+risco)
      status: 'pending',
      createdAt: nowMs(),
      expiresAt: nowMs() + PENDING_TTL_MS
    };
    db.pending.push(req);
    if (db.pending.length > 200) db.pending = db.pending.slice(-200);
    _history('authorization_requested', { id: req.id, taskId: req.taskId, operation: req.operation, domain: req.domain, project: req.project, risk: req.risk });
    persist();
    // Evento para a interface (modal com detalhes + campo de senha)
    emitFn('owner:authorization_requested', {
      id: req.id,
      taskId: req.taskId,
      operation: req.operation,
      domain: req.domain,
      project: req.project,
      risk: req.risk,
      reason: req.reason,
      resources: req.resources,
      limits: req.limits,
      expiresAt: req.expiresAt,
      passwordRequired: true,
      credentialConfigured: hasCredential()
    });
    return req;
  }

  function _getPending(id) {
    const i = db.pending.findIndex(p => p && p.id === id);
    if (i < 0) return null;
    const p = db.pending[i];
    if (p.status !== 'pending') return null;
    if (p.expiresAt && nowMs() > p.expiresAt) { p.status = 'expired'; persist(); return null; }
    return p;
  }

  function _activeGrants(ts = nowMs()) {
    return db.grants.filter(g => g && g.status === 'active' && (!g.expiresAt || g.expiresAt > ts));
  }

  function grant({ requestId = null, password, scope = null, ttlMs = null } = {}) {
    const pend = requestId ? _getPending(requestId) : null;
    if (requestId && !pend) return { ok: false, reason: 'solicitacao_invalida_ou_expirada' };

    const v = verifyPassword(password);
    if (!v.ok) {
      if (pend) { /* mantém pendente para nova tentativa */ }
      _history('authorization_denied', { requestId, reason: v.reason });
      persist();
      return { ok: false, reason: v.reason, retryAfterMs: v.retryAfterMs || null, remaining: v.remaining || null };
    }

    if (_activeGrants().length >= (db.limits.maxActiveGrants || 50)) {
      return { ok: false, reason: 'limite_de_autorizacoes_ativas' };
    }

    const base = scope || (pend && pend.scope) || {};
    const domain = base.domain != null ? base.domain : (pend && pend.domain) || null;
    const project = base.project != null ? base.project : (pend && pend.project) || null;
    const risk = String(base.maxRisk || (pend && pend.risk) || 'high').toLowerCase();
    const operations = Array.isArray(base.operations) && base.operations.length ? base.operations.map(String) : ['*'];

    if (!_domainAllowed(domain)) {
      _history('authorization_denied', { requestId, reason: 'dominio_fora_do_limite', domain });
      persist();
      return { ok: false, reason: 'dominio_fora_do_limite' };
    }
    if (riskRank(risk) > riskRank(db.limits.maxRisk)) {
      _history('authorization_denied', { requestId, reason: 'risco_acima_do_limite', risk });
      persist();
      return { ok: false, reason: 'risco_acima_do_limite' };
    }

    const grantObj = {
      id: genId('authgrant'),
      taskId: (pend && pend.taskId) || null,
      operation: (pend && pend.operation) || 'operacao_generica',
      domain: domain || '*',
      project: project || '*',
      operations,
      maxRisk: risk,
      status: 'active',
      createdAt: nowMs(),
      expiresAt: nowMs() + (ttlMs || db.limits.grantTtlMs || GRANT_TTL_MS)
    };
    db.grants.push(grantObj);
    if (pend) pend.status = 'granted';
    _history('authorization_granted', { grantId: grantObj.id, taskId: grantObj.taskId, domain: grantObj.domain, project: grantObj.project, maxRisk: grantObj.maxRisk });
    persist();
    emitFn('owner:authorized', { grant: publicGrant(grantObj) });
    return { ok: true, grant: publicGrant(grantObj) };
  }

  function deny({ requestId = null, reason = 'negado_pelo_proprietario' } = {}) {
    const pend = requestId ? _getPending(requestId) : null;
    if (pend) pend.status = 'denied';
    _history('authorization_denied', { requestId, reason });
    persist();
    emitFn('owner:denied', { requestId, reason });
    return { ok: true };
  }

  function _grantMatches(g, { taskId, domain, project, operation, risk }) {
    if (g.status !== 'active') return false;
    if (g.expiresAt && nowMs() > g.expiresAt) return false;
    // Escopo de tarefa: se o grant é de tarefa e o taskId difere → NÃO vale (TESTE 10 analog).
    if (g.taskId && taskId && String(g.taskId) !== String(taskId)) return false;
    if (g.taskId && !taskId) return false;
    if (g.domain && g.domain !== '*' && domain != null && String(g.domain).toLowerCase() !== String(domain).toLowerCase()) return false;
    if (g.domain && g.domain !== '*' && domain == null) return false;
    if (g.project && g.project !== '*' && project != null && String(g.project) !== String(project)) return false;
    if (g.project && g.project !== '*' && project == null) return false;
    const ops = Array.isArray(g.operations) ? g.operations : ['*'];
    if (!ops.includes('*') && operation != null && !ops.includes(String(operation))) return false;
    if (riskRank(risk) > riskRank(g.maxRisk)) return false;
    return true;
  }

  function isAuthorized({ taskId = null, domain = null, project = null, operation = null, risk = 'low' } = {}) {
    if (!db.limits.enabled) return { authorized: false, reason: 'owner_authority_desabilitado_protecoes_preservadas' };
    const hit = _activeGrants().find(g => _grantMatches(g, { taskId, domain, project, operation, risk }));
    if (hit) return { authorized: true, grantId: hit.id, scope: { domain: hit.domain, project: hit.project, maxRisk: hit.maxRisk } };
    return { authorized: false, reason: 'sem_autorizacao_no_escopo' };
  }

  function publicGrant(g) {
    return {
      id: g.id, taskId: g.taskId, operation: g.operation, domain: g.domain, project: g.project,
      operations: g.operations, maxRisk: g.maxRisk, status: g.status,
      createdAt: g.createdAt, expiresAt: g.expiresAt
    };
  }

  function listGrants({ includeExpired = false } = {}) {
    const ts = nowMs();
    return db.grants
      .filter(g => includeExpired || (g.status === 'active' && (!g.expiresAt || g.expiresAt > ts)))
      .map(publicGrant);
  }

  function getPending() {
    return db.pending.filter(p => p && p.status === 'pending' && (!p.expiresAt || p.expiresAt > nowMs()))
      .map(p => ({ id: p.id, taskId: p.taskId, operation: p.operation, domain: p.domain, project: p.project, risk: p.risk, reason: p.reason, resources: p.resources, expiresAt: p.expiresAt }));
  }

  function revokeGrant(id) {
    const g = db.grants.find(x => x && x.id === id);
    if (!g) return { ok: false, reason: 'grant_nao_encontrado' };
    g.status = 'revoked';
    g.revokedAt = nowMs();
    _history('grant_revoked', { grantId: id });
    persist();
    return { ok: true };
  }

  function revokeTask(taskId) {
    let n = 0;
    for (const g of db.grants) {
      if (g && g.status === 'active' && String(g.taskId) === String(taskId)) { g.status = 'revoked'; g.revokedAt = nowMs(); n++; }
    }
    _history('task_grants_revoked', { taskId, count: n });
    persist();
    return { ok: true, revoked: n };
  }

  function revokeAll() {
    let n = 0;
    for (const g of db.grants) { if (g && g.status === 'active') { g.status = 'revoked'; g.revokedAt = nowMs(); n++; } }
    _history('all_grants_revoked', { count: n });
    persist();
    return { ok: true, revoked: n };
  }

  function getHistory({ limit = 100 } = {}) {
    const n = Math.max(1, Math.min(1000, Number(limit) || 100));
    return db.history.slice(-n);
  }

  // ---- Sessões persistentes de navegador ---------------------------------
  function _activeSessions(ts = nowMs()) {
    return (db.sessions || []).filter(s => s && s.status === 'active' && (!s.expiresAt || s.expiresAt > ts));
  }

  function publicSession(s) {
    return {
      id: s.id, device: s.device, ip: s.ip, userAgent: s.userAgent,
      status: s.status, createdAt: s.createdAt, expiresAt: s.expiresAt, lastSeen: s.lastSeen
    };
  }

  // Cria sessão após login válido. Retorna token opaco (só transmitido uma vez).
  function createSession({ password, device = 'navegador', ip = null, userAgent = null, ttlMs = DEFAULT_SESSION_TTL_MS } = {}) {
    const v = verifyPassword(password);
    if (!v.ok) return { ok: false, reason: v.reason, retryAfterMs: v.retryAfterMs || null, remaining: v.remaining || null };
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const sess = {
      id: genId('sess'),
      tokenHash,        // NUNCA armazenamos o token em texto puro
      device: String(device || 'navegador').slice(0, 80),
      ip: ip ? String(ip).slice(0, 64) : null,
      userAgent: userAgent ? String(userAgent).slice(0, 200) : null,
      status: 'active',
      createdAt: nowMs(),
      expiresAt: nowMs() + (ttlMs || DEFAULT_SESSION_TTL_MS),
      lastSeen: nowMs()
    };
    db.sessions = db.sessions || [];
    db.sessions.push(sess);
    if (db.sessions.length > 100) db.sessions = db.sessions.slice(-100);
    _history('session_created', { sessionId: sess.id, device: sess.device });
    persist();
    emitFn('owner:session_created', { session: publicSession(sess) });
    return { ok: true, token, session: publicSession(sess) };
  }

  // Valida token (recebe em texto puro, compara hash). Atualiza lastSeen.
  function validateSession(token) {
    if (!token) return { ok: false, reason: 'sem_token' };
    const tokenHash = crypto.createHash('sha256').update(String(token)).digest('hex');
    const s = _activeSessions().find(x => x.tokenHash === tokenHash);
    if (!s) return { ok: false, reason: 'sessao_invalida_ou_expirada' };
    s.lastSeen = nowMs();
    persist();
    return { ok: true, session: publicSession(s) };
  }

  function listSessions() {
    return (db.sessions || []).slice(-50).reverse().map(publicSession);
  }

  function revokeSession(id) {
    const s = (db.sessions || []).find(x => x && x.id === id);
    if (!s) return { ok: false, reason: 'sessao_nao_encontrada' };
    s.status = 'revoked';
    s.revokedAt = nowMs();
    _history('session_revoked', { sessionId: id });
    persist();
    return { ok: true };
  }

  function revokeAllSessions({ keepCurrentId = null } = {}) {
    let n = 0;
    for (const s of db.sessions || []) {
      if (s && s.status === 'active' && (!keepCurrentId || s.id !== keepCurrentId)) {
        s.status = 'revoked'; s.revokedAt = nowMs(); n++;
      }
    }
    _history('all_sessions_revoked', { count: n });
    persist();
    return { ok: true, revoked: n };
  }

  // ---- Diretórios autorizados (escopo de FS local) -----------------------
  function getAllowedDirs() { return Array.isArray(db.allowedDirs) ? db.allowedDirs.slice() : []; }

  function addAllowedDir(dirPath) {
    if (!dirPath || typeof dirPath !== 'string') return { ok: false, reason: 'caminho_invalido' };
    const resolved = path.resolve(String(dirPath).trim());
    db.allowedDirs = Array.isArray(db.allowedDirs) ? db.allowedDirs : [];
    if (db.allowedDirs.includes(resolved)) return { ok: true, dir: resolved, already: true };
    db.allowedDirs.push(resolved);
    _history('allowed_dir_added', { dir: resolved });
    persist();
    return { ok: true, dir: resolved };
  }

  function removeAllowedDir(dirPath) {
    const resolved = path.resolve(String(dirPath || '').trim());
    const before = db.allowedDirs.length;
    db.allowedDirs = (db.allowedDirs || []).filter(d => d !== resolved);
    if (db.allowedDirs.length === before) return { ok: false, reason: 'dir_nao_autorizado' };
    _history('allowed_dir_removed', { dir: resolved });
    persist();
    return { ok: true };
  }

  // Verifica se um caminho está dentro de algum diretório autorizado.
  function isDirAllowed(targetPath) {
    if (!targetPath) return { ok: false, reason: 'caminho_invalido' };
    const resolved = path.resolve(String(targetPath));
    const dirs = db.allowedDirs || [];
    for (const d of dirs) {
      const rel = path.relative(d, resolved);
      if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
        return { ok: true, allowedDir: d };
      }
    }
    return { ok: false, reason: 'fora_dos_diretorios_autorizados' };
  }

  function status() {
    return {
      version: AUTHORITY_VERSION,
      credentialConfigured: hasCredential(),
      credentialUpdatedAt: (db.credential && db.credential.updatedAt) || null,
      activeGrants: _activeGrants().length,
      pendingRequests: getPending().length,
      activeSessions: _activeSessions().length,
      allowedDirs: getAllowedDirs(),
      limits: getLimits(),
      locked: !!(db.lockout && db.lockout.until && nowMs() < db.lockout.until),
      historyCount: db.history.length
    };
  }

  // ---- Inicialização ------------------------------------------------------
  function init({ envPassword = null } = {}) {
    load();
    if (envPassword && !hasCredential()) setInitialFromEnv(envPassword);
    logger(`[OWNER_AUTH] init · credentialConfigured=${hasCredential() ? 'sim' : 'não'} · grants=${_activeGrants().length} · pending=${getPending().length}`);
    return status();
  }

  return {
    AUTHORITY_VERSION,
    init, status, hasCredential,
    setInitialFromEnv, setCredential, verifyPassword,
    getLimits, setLimits,
    requestAuthorization, grant, deny, isAuthorized,
    listGrants, getPending, revokeGrant, revokeTask, revokeAll, getHistory,
    createSession, validateSession, listSessions, revokeSession, revokeAllSessions,
    getAllowedDirs, addAllowedDir, removeAllowedDir, isDirAllowed,
  };
}

export default { createOwnerAuthority, AUTHORITY_VERSION, RISK_ORDER, RISK_LEVELS };
