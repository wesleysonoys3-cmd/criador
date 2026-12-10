// ============================================================
//  TiAgente Security · Vigia de Cadastros, Permissões e Segurança
//  (FASE 2: cadastros/aprovações · FASE 3: atividades administrativas)
//  - SOMENTE LEITURA no Firestore do Ajeita Aí (apenas .get())
//  - 100% determinístico (NÃO usa IA)
//  - Detecta eventos de cadastro/aprovação/permissão e de auditoria
//    administrativa (admin_audit_logs, identity_audit_logs,
//    account_deletion_logs, referral_audit_logs)
//  - Deduplica por documento; estabelece baseline na 1ª execução
//  - Persiste o último estado conhecido em disco
//  - Alerta por: log, estado consultável (painel TIAgente) e e-mail (opcional)
//  - NUNCA grava, altera ou apaga nada no Ajeita Aí.
// ============================================================
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const WATCHER_DIR = process.env.WATCHER_DIR
  ? path.resolve(__dirname, process.env.WATCHER_DIR)
  : path.resolve(__dirname, 'watcher');
const STATE_FILE = path.join(WATCHER_DIR, 'state.json');
const LOG_FILE = path.join(WATCHER_DIR, 'watcher.log');

const WATCHER_VERSION = '1.0.0';
const APP_INSTANCE_NAME = 'tiagente-watcher';

function clampInt(raw, def, min, max) {
  const n = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
}

const ENABLED = String(process.env.WATCHER_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
const INTERVAL_MS = clampInt(process.env.WATCHER_INTERVAL_MS, 300000, 60000, 3600000);
const LIMIT = clampInt(process.env.WATCHER_QUERY_LIMIT, 200, 10, 1000);
const MAX_EVENTS = clampInt(process.env.WATCHER_MAX_EVENTS, 300, 20, 3000);
const ALERT_TO = (process.env.MONITOR_ALERT_EMAIL_TO || process.env.WATCHER_ALERT_EMAIL_TO || '').trim();

/* Cloud Logging (OPCIONAL e DORMENTE) — falhas de autenticação/acessos suspeitos.
   Só roda se CLOUDLOG_ENABLED=true E a lib @google-cloud/logging estiver
   instalada E a credencial tiver o papel roles/logging.viewer.
   Requer validação do filtro contra os logs reais antes de confiar nos alertas. */
const CLOUDLOG_ENABLED = String(process.env.CLOUDLOG_ENABLED || 'false').trim().toLowerCase() === 'true';
const CLOUDLOG_FILTER = (process.env.CLOUDLOG_FILTER || 'logName:"identitytoolkit.googleapis.com"').trim();
const CLOUDLOG_MAX = clampInt(process.env.CLOUDLOG_MAX, 50, 1, 500);

/* ------------------------------------------------------------
   CREDENCIAL — apenas o mínimo necessário (papel de leitura).
   Preferência: AJEITAAI_FIREBASE_SERVICE_ACCOUNT_PATH (.env local).
   Nenhum valor de credencial é logado ou exposto pela API.
------------------------------------------------------------ */
function resolveCredentialDescriptor() {
  const p = (process.env.AJEITAAI_FIREBASE_SERVICE_ACCOUNT_PATH || '').trim();
  if (p) return { kind: 'path', path: p };
  const j = (process.env.AJEITAAI_FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (j) return { kind: 'json', json: j };
  const gac = (process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim();
  const proj = (process.env.AJEITAAI_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || '').trim();
  if (gac || proj) return { kind: 'adc', path: gac, projectId: proj || undefined };
  return null;
}

let _db = null;

async function connect() {
  if (_db) return _db;
  const desc = resolveCredentialDescriptor();
  if (!desc) {
    throw new Error(
      'credencial ausente: defina AJEITAAI_FIREBASE_SERVICE_ACCOUNT_PATH no .env do TiAgente-Security',
    );
  }
  const appMod = await import('firebase-admin/app');
  const fsMod = await import('firebase-admin/firestore');
  const { initializeApp, cert, applicationDefault, getApp } = appMod;

  let credential;
  let projectId = desc.projectId;
  if (desc.kind === 'path') {
    const raw = fs.readFileSync(desc.path, 'utf8');
    const sa = JSON.parse(raw);
    credential = cert(sa);
    projectId = projectId || sa.project_id;
  } else if (desc.kind === 'json') {
    const sa = JSON.parse(desc.json);
    credential = cert(sa);
    projectId = projectId || sa.project_id;
  } else {
    credential = applicationDefault();
  }

  let app;
  try {
    app = getApp(APP_INSTANCE_NAME);
  } catch {
    const options = { credential };
    if (projectId) options.projectId = projectId;
    app = initializeApp(options, APP_INSTANCE_NAME);
  }
  const firestore = fsMod.getFirestore(app);
  firestore.settings({ ignoreUndefinedProperties: true });
  _db = firestore;
  state.self.projectId = projectId || null;
  return _db;
}

/* ------------------------------------------------------------
   SINAIS — regras determinísticas (coleção/coletas, sem IA).
   kind 'cursor': detecta documentos com timestamp maior que o
   último visto (novos eventos pontuais).
   kind 'state' : detecta documentos que passaram a existir em um
   estado relevante (ex.: aguardando aprovação), por id.
------------------------------------------------------------ */
const CURSOR_SIGNALS = [
  {
    id: 'users.new',
    area: 'Cadastros',
    collection: 'profiles',
    timeField: 'createdAt',
    severity: 'baixo',
    label: (d, i) => `Novo usuário cadastrado: ${d.displayName || d.email || i}`,
    detail: (d, i) => `papel=${d.role || '?'} · ${d.email || 'sem e-mail'} · uid=${d.uid || i}`,
  },
  {
    id: 'pros.started',
    area: 'Cadastros',
    collection: 'professional_listings',
    timeField: 'createdAt',
    severity: 'baixo',
    label: (d, i) => `Novo cadastro profissional iniciado: ${d.displayName || i}`,
    detail: (d) => `status=${d.status || '?'} · ${d.cityName || d.city || 'cidade não informada'}`,
  },
  {
    id: 'pros.published',
    area: 'Cadastros',
    collection: 'professional_listings',
    timeField: 'updatedAt',
    match: (d) => d.status === 'published',
    severity: 'medio',
    label: (d, i) => `Perfil profissional publicado: ${d.displayName || i}`,
    detail: (d) => `${d.cityName || d.city || 'cidade não informada'}`,
  },
  {
    id: 'kyc.decided',
    area: 'Aprovações',
    collection: 'kyc_submissions',
    timeField: 'reviewedAt',
    match: (d) => d.status === 'approved' || d.status === 'rejected',
    severity: 'baixo',
    label: (d) => (d.status === 'approved' ? 'KYC aprovado' : 'KYC rejeitado'),
    detail: (d) => `nome=${d.fullName || '?'} · uid=${d.uid}${d.rejectionReason ? ' · motivo: ' + d.rejectionReason : ''}`,
  },
  {
    id: 'identity.decided',
    area: 'Permissões',
    collection: 'identity_verifications',
    timeField: 'decidedAt',
    match: (d) => d.status === 'verified' || d.status === 'rejected',
    severity: 'baixo',
    label: (d) => (d.status === 'verified' ? 'Identidade verificada' : 'Identidade rejeitada'),
    detail: (d) => `uid=${d.uid || d.id}${d.decisionReason ? ' · motivo: ' + d.decisionReason : ''}`,
  },
];

const STATE_SIGNALS = [
  {
    id: 'kyc.pending',
    area: 'Aprovações',
    collection: 'kyc_submissions',
    where: ['status', '==', 'pending'],
    severity: 'alto',
    awaiting: true,
    label: () => 'Cadastro aguardando aprovação (KYC)',
    detail: (d) => `nome=${d.fullName || '?'} · uid=${d.uid} · enviado=${fmtTime(d.createdAt)}`,
  },
  {
    id: 'identity.pending',
    area: 'Aprovações',
    collection: 'identity_verifications',
    where: ['status', '==', 'pending'],
    severity: 'medio',
    awaiting: true,
    label: () => 'Verificação de identidade aguardando análise',
    detail: (d) => `uid=${d.uid || d.id} · enviado=${fmtTime(d.submittedAt)}`,
  },
];

const PRIVILEGED_ROLES = ['admin', 'moderator'];

/* ------------------------------------------------------------
   FASE 3 — SINAIS DE SEGURANÇA (auditoria administrativa).
   Reaproveitam o mesmo mecanismo "cursor" acima; apenas observam
   as coleções de auditoria que o próprio Ajeita Aí já grava.
------------------------------------------------------------ */
const ADMIN_ACTION_LABELS = {
  order_archive: 'Arquivamento de pedido',
  marketing_campaign_delete: 'Exclusão de campanha (marketing)',
  marketing_campaign_send: 'Envio de campanha (marketing)',
  communication_campaign_send: 'Envio de campanha (comunicação)',
  communication_campaign_delete: 'Exclusão de campanha (comunicação)',
  communication_automation_update: 'Alteração de automação (comunicação)',
  communication_holiday_update: 'Alteração de feriado (comunicação)',
  communication_campaign_from_promo: 'Campanha criada a partir de promoção',
  communication_settings_update: 'Alteração de configurações (comunicação)',
  home_settings_updated: 'Alteração de configurações da home',
  coin_plan_updated: 'Alteração de plano de moedas',
  settings_updated: 'Alteração de configurações gerais',
  support_request_update: 'Atualização de solicitação de suporte',
  purge: 'Expurgo definitivo de dados',
};
// Ações administrativas que merecem atenção imediata (prioridade alta).
const HIGH_RISK_ADMIN_ACTIONS = new Set([
  'purge',
  'settings_updated',
  'coin_plan_updated',
  'communication_settings_update',
  'home_settings_updated',
  'marketing_campaign_delete',
  'communication_campaign_delete',
]);

const IDENTITY_ACTION_LABELS = {
  submit: 'Envio para análise',
  approve: 'Aprovação',
  reject: 'Rejeição',
  request_resubmission: 'Solicitação de reenvio',
  revoke: 'Revogação',
  purge: 'Expurgo',
};

const AUDIT_SIGNALS = [
  {
    id: 'admin.actions',
    area: 'Segurança',
    collection: 'admin_audit_logs',
    timeField: 'createdAt',
    severity: (d) => (HIGH_RISK_ADMIN_ACTIONS.has(d.action) ? 'alto' : 'medio'),
    label: (d) => `Ação administrativa: ${ADMIN_ACTION_LABELS[d.action] || d.action || 'desconhecida'}`,
    detail: (d) =>
      `por ${d.actorEmail || d.actorUid || '?'} (${d.actorRole || '?'}) · ` +
      `alvo ${d.targetType || '?'}=${d.targetId || '?'}` +
      `${d.reason ? ' · ' + d.reason : ''}`,
  },
  {
    id: 'identity.audit',
    area: 'Segurança',
    collection: 'identity_audit_logs',
    timeField: 'timestamp',
    severity: (d) => (d.action === 'revoke' || d.action === 'purge' ? 'alto' : 'medio'),
    label: (d) => `Identidade · ${IDENTITY_ACTION_LABELS[d.action] || d.action || 'ação'}`,
    detail: (d) =>
      `uid alvo=${d.uid || '?'} · por admin=${d.adminUid || '?'}${d.reason ? ' · ' + d.reason : ''}`,
  },
  {
    id: 'accounts.deleted',
    area: 'Segurança',
    collection: 'account_deletion_logs',
    timeField: 'createdAt',
    severity: 'alto',
    label: () => 'Conta de usuário EXCLUÍDA',
    detail: (d) => `titular=${d.actorUid || '?'} (${d.actorRole || '?'})`,
  },
  {
    id: 'referrals.audit',
    area: 'Segurança',
    collection: 'referral_audit_logs',
    timeField: 'createdAt',
    severity: 'baixo',
    label: (d) => `Auditoria de indicações: ${d.action || 'evento'}`,
    detail: (d) => `${d.targetUid ? 'uid=' + d.targetUid + ' · ' : ''}${d.reason || ''}`.trim() || 'registro de auditoria',
  },
];

// Todos os sinais temporais (cadastros/permissões + auditoria de segurança).
const ALL_CURSOR_SIGNALS = [...CURSOR_SIGNALS, ...AUDIT_SIGNALS];

// Sinal do Cloud Logging (Fase 3 opcional/dormente). NÃO afirmamos a natureza
// do evento: apresentamos como "revisar", pois o formato real precisa ser
// confirmado pelo proprietário antes de tratá-lo como falha de login.
const CLOUDLOG_SIGNAL = {
  id: 'cloudlog.auth',
  area: 'Segurança',
  severity: (d) => (['ERROR', 'CRITICAL', 'ALERT', 'EMERGENCY'].includes(String(d.severity).toUpperCase()) ? 'alto' : 'medio'),
  label: () => 'Evento em log de autenticação (Cloud Logging) — revisar',
  detail: (d) => `severidade=${d.severity || '?'} · log=${d.logName || '?'} · revise a natureza do evento`,
};

/* ---------------- helpers ---------------- */
function ensureDir() {
  if (!fs.existsSync(WATCHER_DIR)) fs.mkdirSync(WATCHER_DIR, { recursive: true });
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
    try { console.warn('[watcher] falha ao persistir estado:', String((e && e.message) || e)); } catch {}
  }
}
function logLine(line) {
  const stamped = `[${new Date().toISOString()}] ${line}`;
  try { ensureDir(); fs.appendFileSync(LOG_FILE, stamped + '\n', 'utf8'); } catch {}
  try { console.log('[watcher]', line); } catch {}
}
function nowIso() { return new Date().toISOString(); }
function fmtTime(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '?';
  return new Date(n).toISOString();
}

/* ---------------- estado ---------------- */
function emptyState() {
  return {
    self: {
      version: WATCHER_VERSION,
      enabled: ENABLED,
      intervalMs: INTERVAL_MS,
      startedAt: nowIso(),
      lastTickAt: null,
      tickCount: 0,
      running: false,
      connected: false,
      projectId: null,
      baselineAt: null,
      lastError: null,
    },
    cursors: {},     // signalId -> timestamp ms
    recentIds: {},   // signalId -> ids já notificados no timestamp de corte
    seen: {},        // signalId -> ids atualmente no estado vigiado
    counts: {},      // signalId -> quantidade observada no último ciclo
    privileged: { admin: [], moderator: [] },
    events: [],      // mais recentes primeiro
    cloudlog: {      // FASE 3 opcional (Cloud Logging) — dormente por padrão
      connected: false,
      libraryMissing: false,
      lastError: null,
      lastRunAt: null,
      lastCount: 0,
      seenIds: [],
    },
  };
}
const state = readJson(STATE_FILE, null) || emptyState();
state.self = { ...emptyState().self, ...(state.self || {}) };
state.self.startedAt = nowIso();
state.self.running = false;
for (const k of ['cursors', 'recentIds', 'seen', 'counts']) {
  if (!state[k] || typeof state[k] !== 'object') state[k] = {};
}
if (!state.privileged || typeof state.privileged !== 'object') state.privileged = { admin: [], moderator: [] };
if (!Array.isArray(state.events)) state.events = [];
if (!state.cloudlog || typeof state.cloudlog !== 'object') {
  state.cloudlog = { connected: false, libraryMissing: false, lastError: null, lastRunAt: null, lastCount: 0, seenIds: [] };
}
if (!Array.isArray(state.cloudlog.seenIds)) state.cloudlog.seenIds = [];

function resolveSeverity(sig, data) {
  try {
    return typeof sig.severity === 'function' ? sig.severity(data) : sig.severity;
  } catch {
    return sig.severity || 'baixo';
  }
}

function buildEvent(sig, id, data) {
  return {
    id: `${sig.id}:${id}:${Date.now()}`,
    signal: sig.id,
    area: sig.area,
    severity: resolveSeverity(sig, data),
    awaiting: !!sig.awaiting,
    refId: id,
    at: nowIso(),
    title: typeof sig.label === 'function' ? sig.label(data, id) : String(sig.label || sig.id),
    detail: typeof sig.detail === 'function' ? sig.detail(data, id) : String(sig.detail || ''),
  };
}

/* ---------------- e-mail (opcional, mesmo padrão da Fase 1) ---------------- */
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

async function sendDigestEmail(events) {
  const host = (process.env.SMTP_HOST || '').trim();
  if (!host || !ALERT_TO || !events.length) return false;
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
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } : undefined,
    });
    const from = (process.env.SMTP_FROM || process.env.SMTP_USER || host).trim();
    const byArea = {};
    for (const ev of events) (byArea[ev.area] = byArea[ev.area] || []).push(ev);
    const lines = [];
    for (const [area, list] of Object.entries(byArea)) {
      lines.push(`== ${area} (${list.length}) ==`);
      for (const ev of list) lines.push(`• ${ev.title}\n  ${ev.detail}\n  quando: ${ev.at} · prioridade: ${ev.severity}`);
      lines.push('');
    }
    await transport.sendMail({
      from,
      to: ALERT_TO,
      subject: `[TIAgente · Ajeita Aí] ${events.length} evento(s) de cadastro/aprovação`,
      text: [
        `Detectado(s) ${events.length} evento(s) no Ajeita Aí.`,
        '',
        ...lines,
        'TiAgente Security · Vigia de Cadastros e Permissões',
      ].join('\n'),
    });
    return true;
  } catch (e) {
    logLine('falha ao enviar e-mail: ' + String((e && e.message) || e));
    return false;
  }
}

/* ---------------- ciclo de verificação ---------------- */
let _running = null;
let _lastErrorLogged = null;

async function runOnce({ manual = false } = {}) {
  if (_running) return _running;
  _running = (async () => {
    const first = !state.self.baselineAt;
    let db;
    try {
      db = await connect();
    } catch (e) {
      const msg = String((e && e.message) || e);
      state.self.connected = false;
      state.self.lastError = msg;
      if (_lastErrorLogged !== msg) {
        _lastErrorLogged = msg;
        logLine(`SEM CONEXÃO com o Ajeita Aí · ${msg}`);
      }
      state.self.lastTickAt = nowIso();
      state.self.tickCount += 1;
      writeJsonAtomic(STATE_FILE, state);
      return { at: nowIso(), manual, connected: false, error: msg, events: [] };
    }

    _lastErrorLogged = null;
    const produced = [];

    // ---- baseline: registra o ponto de partida sem emitir eventos ----
    if (first) {
      for (const sig of ALL_CURSOR_SIGNALS) {
        try {
          const top = await db.collection(sig.collection).orderBy(sig.timeField, 'desc').limit(1).get();
          const doc = top.docs[0];
          const d = doc ? doc.data() || {} : {};
          state.cursors[sig.id] = Number(d[sig.timeField]) || 0;
          state.recentIds[sig.id] = doc ? [doc.id] : [];
        } catch (e) {
          logLine(`baseline incompleto em ${sig.collection}: ${String((e && e.message) || e)}`);
          state.cursors[sig.id] = 0;
          state.recentIds[sig.id] = [];
        }
      }
      for (const sig of STATE_SIGNALS) {
        try {
          const snap = await db.collection(sig.collection).where(...sig.where).limit(LIMIT).get();
          state.seen[sig.id] = snap.docs.map((d) => d.id);
          state.counts[sig.id] = snap.size;
        } catch (e) {
          logLine(`baseline incompleto em ${sig.collection}: ${String((e && e.message) || e)}`);
          state.seen[sig.id] = [];
          state.counts[sig.id] = 0;
        }
      }
      try { await checkPrivileged(db, true, produced); } catch (e) {
        logLine(`baseline de papéis incompleto: ${String((e && e.message) || e)}`);
      }
      if (CLOUDLOG_ENABLED) {
        try { await runCloudLogging(produced, { baseline: true }); } catch (e) {
          logLine(`baseline de Cloud Logging incompleto: ${String((e && e.message) || e)}`);
        }
      }
      state.self.baselineAt = nowIso();
      const pend = STATE_SIGNALS.map((s) => `${s.id}=${state.counts[s.id] || 0}`).join(', ');
      produced.push({
        id: `watcher.baseline:${Date.now()}`,
        signal: 'watcher.baseline',
        area: 'Sistema',
        severity: 'info',
        awaiting: false,
        refId: 'baseline',
        at: nowIso(),
        title: 'Monitoramento conectado — baseline estabelecido',
        detail: `ponto de partida registrado; pendências atuais: ${pend || 'nenhuma'}`,
      });
    } else {
      // ---- sinais por cursor (eventos pontuais) ----
      for (const sig of ALL_CURSOR_SIGNALS) {
        try {
          const cursor = Number(state.cursors[sig.id]) || 0;
          const snap = await db
            .collection(sig.collection)
            .where(sig.timeField, '>=', cursor)
            .orderBy(sig.timeField, 'asc')
            .limit(LIMIT)
            .get();
          const already = new Set(state.recentIds[sig.id] || []);
          let maxSeen = cursor;
          let atMax = [];
          let matched = 0;
          for (const doc of snap.docs) {
            const d = doc.data() || {};
            const t = Number(d[sig.timeField]) || 0;
            if (t > maxSeen) { maxSeen = t; atMax = []; }
            if (t === maxSeen) atMax.push(doc.id);
            if (already.has(doc.id)) continue;
            if (sig.match && !sig.match(d)) continue;
            matched += 1;
            produced.push(buildEvent(sig, doc.id, d));
          }
          state.cursors[sig.id] = maxSeen;
          state.recentIds[sig.id] = atMax.slice(-500);
          state.counts[sig.id] = matched;
        } catch (e) {
          logLine(`falha no sinal ${sig.id}: ${String((e && e.message) || e)}`);
        }
      }

      // ---- sinais por estado (ex.: aguardando aprovação) ----
      for (const sig of STATE_SIGNALS) {
        try {
          const snap = await db.collection(sig.collection).where(...sig.where).limit(LIMIT).get();
          const ids = new Set(snap.docs.map((d) => d.id));
          const seen = new Set(state.seen[sig.id] || []);
          for (const doc of snap.docs) {
            if (seen.has(doc.id)) continue;
            produced.push(buildEvent(sig, doc.id, doc.data() || {}));
          }
          state.seen[sig.id] = [...ids].slice(-2000);
          state.counts[sig.id] = ids.size;
        } catch (e) {
          logLine(`falha no sinal ${sig.id}: ${String((e && e.message) || e)}`);
        }
      }

      // ---- mudanças de papel privilegiado (segurança) ----
      try { await checkPrivileged(db, false, produced); } catch (e) {
        logLine(`falha ao verificar papéis: ${String((e && e.message) || e)}`);
      }

      // ---- Cloud Logging (opcional/dormente): falhas de autenticação ----
      if (CLOUDLOG_ENABLED) {
        try { await runCloudLogging(produced, { baseline: false }); } catch (e) {
          logLine(`falha no Cloud Logging: ${String((e && e.message) || e)}`);
        }
      }
    }

    if (produced.length) {
      for (const ev of produced) state.events.unshift(ev);
      if (state.events.length > MAX_EVENTS) state.events.length = MAX_EVENTS;
      const summarize = produced.map((e) => e.title).slice(0, 6).join(' | ');
      logLine(`OCORRÊNCIA(S): ${produced.length} · ${summarize}`);
      void sendDigestEmail(produced);
    }

    state.self.connected = true;
    state.self.lastError = null;
    state.self.lastTickAt = nowIso();
    state.self.tickCount += 1;
    writeJsonAtomic(STATE_FILE, state);
    return { at: nowIso(), manual, connected: true, events: produced };
  })();

  try {
    return await _running;
  } finally {
    _running = null;
  }
}

/** Verifica concessões de papel admin/moderador comparando com o último conhecido. */
async function checkPrivileged(db, first, produced) {
  const snap = await db.collection('profiles').where('role', 'in', PRIVILEGED_ROLES).limit(LIMIT).get();
  const current = { admin: [], moderator: [] };
  for (const doc of snap.docs) {
    const d = doc.data() || {};
    const role = d.role;
    if (!current[role]) continue;
    current[role].push({ uid: d.uid || doc.id, email: d.email || '', name: d.displayName || '' });
  }
  if (!first) {
    const prevAdmin = new Set((state.privileged.admin || []).map((x) => x.uid));
    const prevMod = new Set((state.privileged.moderator || []).map((x) => x.uid));
    for (const u of current.admin) {
      if (prevAdmin.has(u.uid)) continue;
      produced.push(buildEvent({
        id: 'roles.admin',
        area: 'Segurança',
        severity: 'alto',
        label: () => 'Novo ADMINISTRADOR concedido',
        detail: () => `uid=${u.uid} · ${u.email || 'sem e-mail'}`,
      }, u.uid, {}));
    }
    for (const u of current.moderator) {
      if (prevMod.has(u.uid)) continue;
      produced.push(buildEvent({
        id: 'roles.moderator',
        area: 'Segurança',
        severity: 'medio',
        label: () => 'Novo MODERADOR concedido',
        detail: () => `uid=${u.uid} · ${u.email || 'sem e-mail'}`,
      }, u.uid, {}));
    }
  }
  state.privileged = current;
}

/* ------------------------------------------------------------
   FASE 3 (opcional) — Cloud Logging, DORMENTE.
   Falhas de autenticação / acessos suspeitos NÃO ficam no Firestore;
   observá-las exigiria ler o Cloud Logging (papel roles/logging.viewer).
   Este bloco só roda com CLOUDLOG_ENABLED=true E a lib
   @google-cloud/logging instalada. O filtro padrão é conservador e
   DEVE ser validado contra os logs reais antes de confiar nos alertas:
   NÃO afirmamos a natureza do evento, apenas sinalizamos para revisão.
------------------------------------------------------------ */
let _logging = null;
let _loggingTried = false;

async function getLoggingClient() {
  if (_loggingTried) return _logging;
  _loggingTried = true;
  try {
    const mod = await import('@google-cloud/logging');
    const Logging = mod.Logging || (mod.default && mod.default.Logging);
    if (!Logging) throw new Error('export "Logging" ausente na lib');
    const desc = resolveCredentialDescriptor();
    const opts = {};
    if (desc && desc.kind === 'path' && desc.path) opts.keyFilename = desc.path;
    if (desc && desc.projectId) opts.projectId = desc.projectId;
    _logging = new Logging(opts);
  } catch (e) {
    _logging = null;
    state.cloudlog.libraryMissing = true;
    state.cloudlog.lastError = `lib @google-cloud/logging indisponível: ${String((e && e.message) || e)}`;
    logLine(state.cloudlog.lastError);
  }
  return _logging;
}

function cloudlogKey(entry) {
  const meta = entry && entry.metadata ? entry.metadata : {};
  return String(meta.insertId || `${meta.timestamp || ''}|${meta.logName || ''}`);
}

/** Lê o Cloud Logging (somente leitura). baseline=true apenas registra o
    ponto de partida sem emitir alertas (como no Firestore). */
async function runCloudLogging(produced, { baseline = false } = {}) {
  if (!CLOUDLOG_ENABLED) return;
  const logging = await getLoggingClient();
  if (!logging) {
    state.cloudlog.connected = false;
    state.cloudlog.lastRunAt = nowIso();
    return;
  }
  try {
    const [entries] = await logging.getEntries({
      filter: CLOUDLOG_FILTER,
      pageSize: CLOUDLOG_MAX,
      orderBy: 'timestamp desc',
      autoPaginate: false,
    });
    const seen = new Set(state.cloudlog.seenIds || []);
    const newKeys = [];
    for (const entry of entries) {
      const key = cloudlogKey(entry);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      newKeys.push(key);
      if (baseline) continue;
      const meta = entry.metadata || {};
      produced.push(buildEvent(CLOUDLOG_SIGNAL, key, { severity: meta.severity, logName: meta.logName }));
    }
    state.cloudlog.seenIds = [...(state.cloudlog.seenIds || []), ...newKeys].slice(-2000);
    state.cloudlog.connected = true;
    state.cloudlog.lastError = null;
    state.cloudlog.lastRunAt = nowIso();
    state.cloudlog.lastCount = entries.length;
  } catch (e) {
    state.cloudlog.connected = false;
    state.cloudlog.lastError = String((e && e.message) || e);
    state.cloudlog.lastRunAt = nowIso();
    if (!state.cloudlog.libraryMissing) logLine(`Cloud Logging indisponível: ${state.cloudlog.lastError}`);
  }
}

/* ---------------- loop ---------------- */
let _timer = null;

function start() {
  ensureDir();
  if (!ENABLED) {
    state.self.running = false;
    logLine('vigia DESATIVADO (WATCHER_ENABLED=false)');
    writeJsonAtomic(STATE_FILE, state);
    return;
  }
  if (_timer) return;
  state.self.running = true;
  const desc = resolveCredentialDescriptor();
  logLine(
    `vigia INICIADO · intervalo ${INTERVAL_MS}ms · credencial: ${desc ? desc.kind : 'AUSENTE (aguardando .env)'}`,
  );
  setTimeout(() => { void runOnce().catch(() => {}); }, 2500);
  _timer = setInterval(() => { void runOnce().catch(() => {}); }, INTERVAL_MS);
}

function stop() {
  if (_timer) { clearInterval(_timer); _timer = null; }
  state.self.running = false;
  try { writeJsonAtomic(STATE_FILE, state); } catch {}
}

/* ---------------- leitura p/ painel/API ---------------- */
function getStatus() {
  const desc = resolveCredentialDescriptor();
  const staleMs = state.self.lastTickAt ? Date.now() - new Date(state.self.lastTickAt).getTime() : null;
  const stale = ENABLED && (staleMs === null || staleMs > INTERVAL_MS * 3);
  const awaiting = {};
  for (const s of STATE_SIGNALS) awaiting[s.id] = state.counts[s.id] || 0;
  return {
    ok: true,
    watcher: {
      version: WATCHER_VERSION,
      enabled: ENABLED,
      running: !!_timer && state.self.running,
      connected: !!state.self.connected,
      credentialConfigured: !!desc,
      credentialKind: desc ? desc.kind : null,
      projectId: state.self.projectId || null,
      intervalMs: INTERVAL_MS,
      startedAt: state.self.startedAt,
      baselineAt: state.self.baselineAt,
      lastTickAt: state.self.lastTickAt,
      tickCount: state.self.tickCount,
      stale,
      staleMs,
      lastError: state.self.lastError || null,
      emailAlerts: !!(ALERT_TO && (process.env.SMTP_HOST || '').trim()),
      alertEmailTo: ALERT_TO || null,
    },
    sources: {
      firestoreReadOnly: true,
      auditedCollections: AUDIT_SIGNALS.map((s) => s.collection),
      // Falhas de autenticação/acessos suspeitos NÃO estão no Firestore.
      // Ficam observáveis apenas via Cloud Logging (CLOUDLOG_ENABLED=true
      // + lib @google-cloud/logging + papel roles/logging.viewer).
      authFailureLogs: CLOUDLOG_ENABLED && !!state.cloudlog.connected,
    },
    cloudlog: {
      enabled: CLOUDLOG_ENABLED,
      connected: !!state.cloudlog.connected,
      libraryMissing: !!state.cloudlog.libraryMissing,
      lastRunAt: state.cloudlog.lastRunAt || null,
      lastError: state.cloudlog.lastError || null,
      filter: CLOUDLOG_ENABLED ? CLOUDLOG_FILTER : null,
    },
    awaiting,
    privileged: {
      admin: (state.privileged.admin || []).map((x) => x.uid),
      moderator: (state.privileged.moderator || []).map((x) => x.uid),
    },
    events: state.events.slice(0, 100),
  };
}

export { start, stop, runOnce, getStatus, WATCHER_DIR, LOG_FILE, STATE_FILE };
