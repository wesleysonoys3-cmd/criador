// freelancer_routes.js — Módulo isolado de controle de diárias/serviços freelancer
// Firestore (freelance_jobs) + WhatsApp Evolux + link público do contratante.
// Isolado: NÃO altera index.html, agent_orchestrator.js nem agent.js.
import express from 'express';
import crypto from 'node:crypto';
import { sendTextMessage } from './evolux_whatsapp_api.js';

const router = express.Router();

const COLLECTION = 'freelance_jobs';
const DEFAULT_PIX_KEY = '03912415161';
const PIX_HOLDER = 'Tiago Melo';
const PIX_CITY = 'Brasilia';

/* ------------------------------------------------------------------ *
 *  Firestore (firebase-admin, inicialização preguiçosa e defensiva)
 * ------------------------------------------------------------------ */
let _db = null;
let _admin = null;
let _initTried = false;
let _initError = null;

async function getDb() {
  if (_db) return _db;
  if (_initTried && _initError) throw new Error(_initError);
  _initTried = true;
  try {
    const mod = await import('firebase-admin');
    const admin = (mod && mod.default) ? mod.default : mod;
    if (!admin.apps || admin.apps.length === 0) {
      const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
      if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT ausente no ambiente.');
      let creds;
      try {
        creds = JSON.parse(raw);
      } catch (_) {
        throw new Error('FIREBASE_SERVICE_ACCOUNT não contém JSON válido.');
      }
      if (creds && typeof creds.private_key === 'string') {
        creds.private_key = creds.private_key.replace(/\\n/g, '\n');
      }
      admin.initializeApp({ credential: admin.credential.cert(creds) });
    }
    _admin = admin;
    _db = admin.firestore();
    return _db;
  } catch (e) {
    _initError = String((e && e.message) || e);
    throw new Error(_initError);
  }
}

/* ------------------------------------------------------------------ *
 *  Helpers
 * ------------------------------------------------------------------ */
function makeToken() {
  return crypto.randomBytes(16).toString('hex');
}

function toIsoSafe(value) {
  if (!value) return null;
  try {
    if (typeof value.toDate === 'function') return value.toDate().toISOString();
    const d = value instanceof Date ? value : new Date(value);
    return isNaN(d.getTime()) ? null : d.toISOString();
  } catch (_) {
    return null;
  }
}

function normalizeEntries(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.map((e) => ({
    id: e && e.id ? String(e.id) : '',
    date: e && e.date ? String(e.date) : '',
    description: e && e.description ? String(e.description) : '',
    amount: Number(e && e.amount != null ? e.amount : 0) || 0,
  }));
}

function computeTotal(job) {
  const rate = Number(job.dailyRate) || 0;
  const entries = Array.isArray(job.entries) ? job.entries : [];
  return entries.reduce((sum, e) => {
    const amt = e && e.amount != null ? Number(e.amount) : rate;
    return sum + (Number.isFinite(amt) ? amt : rate);
  }, 0);
}

function serializeJob(docId, data) {
  const job = {
    id: docId,
    shareToken: data.shareToken || '',
    workLocation: data.workLocation || '',
    clientPhone: data.clientPhone || '',
    dailyRate: Number(data.dailyRate) || 0,
    pixKey: data.pixKey || DEFAULT_PIX_KEY,
    entries: normalizeEntries(data.entries),
    status: data.status === 'pago' ? 'pago' : 'pendente',
    createdAt: toIsoSafe(data.createdAt),
  };
  job.totalDays = job.entries.length;
  job.total = computeTotal(job);
  return job;
}

function baseUrl(req) {
  const configured = process.env.FREELANCE_PUBLIC_BASE_URL || process.env.PUBLIC_BASE_URL || '';
  if (configured) return String(configured).replace(/\/+$/, '');
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host') || `localhost:${process.env.PORT || 3000}`;
  return `${proto}://${host}`;
}

function clientLink(req, shareToken) {
  return `${baseUrl(req)}/cliente.html?token=${encodeURIComponent(shareToken || '')}`;
}

function brl(value) {
  return (Number(value) || 0).toFixed(2).replace('.', ',');
}

async function fetchJobById(db, id) {
  const snap = await db.collection(COLLECTION).doc(String(id)).get();
  if (!snap.exists) return null;
  return serializeJob(snap.id, snap.data() || {});
}

/* ------------------------------------------------------------------ *
 *  Rotas
 * ------------------------------------------------------------------ */

// GET /api/freelance/jobs — lista todas as obras + total geral a receber (pendentes)
router.get('/jobs', async (req, res) => {
  try {
    const db = await getDb();
    const snap = await db.collection(COLLECTION).get();
    const jobs = snap.docs.map((d) => serializeJob(d.id, d.data() || {}));
    jobs.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const totalAReceber = jobs
      .filter((j) => j.status === 'pendente')
      .reduce((sum, j) => sum + j.total, 0);
    const totalDias = jobs.reduce((sum, j) => sum + j.totalDays, 0);
    res.json({
      ok: true,
      totalAReceber: Number(totalAReceber.toFixed(2)),
      totalJobs: jobs.length,
      totalDias,
      jobs,
    });
  } catch (e) {
    const msg = String((e && e.message) || e);
    const offline = /FIREBASE_SERVICE_ACCOUNT|firebase-admin|JSON válido/.test(msg);
    res.status(offline ? 503 : 500).json({ ok: false, error: msg });
  }
});

// POST /api/freelance/jobs — cria uma nova obra/serviço
router.post('/jobs', async (req, res) => {
  try {
    const db = await getDb();
    const body = req.body || {};
    const workLocation = String(body.workLocation || '').trim();
    if (!workLocation) {
      return res.status(400).json({ ok: false, error: 'O campo "workLocation" é obrigatório.' });
    }
    const dailyRate = Number(body.dailyRate);
    if (!Number.isFinite(dailyRate) || dailyRate <= 0) {
      return res.status(400).json({ ok: false, error: 'O campo "dailyRate" deve ser um número maior que zero.' });
    }
    const doc = {
      shareToken: makeToken(),
      workLocation,
      clientPhone: String(body.clientPhone || '').trim(),
      dailyRate,
      pixKey: String(body.pixKey || '').trim() || DEFAULT_PIX_KEY,
      entries: [],
      status: 'pendente',
      createdAt: new Date(),
    };
    const ref = await db.collection(COLLECTION).add(doc);
    const created = await fetchJobById(db, ref.id);
    res.status(201).json({ ok: true, job: created });
  } catch (e) {
    const msg = String((e && e.message) || e);
    const offline = /FIREBASE_SERVICE_ACCOUNT|firebase-admin|JSON válido/.test(msg);
    res.status(offline ? 503 : 500).json({ ok: false, error: msg });
  }
});

// POST /api/freelance/jobs/:id/entries — adiciona um dia trabalhado
router.post('/jobs/:id/entries', async (req, res) => {
  try {
    const db = await getDb();
    const admin = _admin;
    const id = String(req.params.id);
    const body = req.body || {};

    const current = await fetchJobById(db, id);
    if (!current) return res.status(404).json({ ok: false, error: 'Obra/serviço não encontrado.' });

    const date = String(body.date || '').trim() || new Date().toISOString().slice(0, 10);
    const description = String(body.description || '').trim() || 'Diária de trabalho';
    const rate = Number(current.dailyRate) || 0;
    const amount = Number.isFinite(Number(body.amount)) && body.amount !== undefined
      ? Number(body.amount)
      : rate;

    const entry = {
      id: makeToken(),
      date,
      description,
      amount,
    };

    await db.collection(COLLECTION).doc(id).update({
      entries: admin.firestore.FieldValue.arrayUnion(entry),
    });

    const updated = await fetchJobById(db, id);

    let whatsapp = null;
    const notify = body.notifyWhatsapp === true;
    if (notify && current.clientPhone) {
      const total = Number(updated ? updated.total : 0);
      const msg = [
        '✅ *Check-in registrado!*',
        `📍 Local: ${current.workLocation}`,
        `📅 Data: ${date}`,
        `🔧 Serviço: ${description}`,
        `💰 Total acumulado: R$ ${brl(total)}`,
        `🔗 Acompanhe e pague aqui: ${clientLink(req, current.shareToken)}`,
      ].join('\n');
      whatsapp = await sendTextMessage(current.clientPhone, msg, process.env.EVOLUX_INSTANCE_ID);
    }

    res.json({ ok: true, job: updated, whatsapp });
  } catch (e) {
    const msg = String((e && e.message) || e);
    const offline = /FIREBASE_SERVICE_ACCOUNT|firebase-admin|JSON válido/.test(msg);
    res.status(offline ? 503 : 500).json({ ok: false, error: msg });
  }
});

// PATCH /api/freelance/jobs/:id/status — alterna pendente/pago
router.patch('/jobs/:id/status', async (req, res) => {
  try {
    const db = await getDb();
    const id = String(req.params.id);
    const status = String((req.body && req.body.status) || '').trim().toLowerCase();
    if (status !== 'pendente' && status !== 'pago') {
      return res.status(400).json({ ok: false, error: 'O campo "status" deve ser "pendente" ou "pago".' });
    }
    const ref = db.collection(COLLECTION).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ ok: false, error: 'Obra/serviço não encontrado.' });
    await ref.update({ status });
    const updated = await fetchJobById(db, id);
    res.json({ ok: true, job: updated });
  } catch (e) {
    const msg = String((e && e.message) || e);
    const offline = /FIREBASE_SERVICE_ACCOUNT|firebase-admin|JSON válido/.test(msg);
    res.status(offline ? 503 : 500).json({ ok: false, error: msg });
  }
});

// GET /api/freelance/public/:shareToken — leitura para o contratante (404 se não existir)
router.get('/public/:shareToken', async (req, res) => {
  try {
    const db = await getDb();
    const token = String(req.params.shareToken || '').trim();
    if (!token) return res.status(400).json({ ok: false, error: 'Token ausente.' });
    const snap = await db.collection(COLLECTION).where('shareToken', '==', token).limit(1).get();
    if (snap.empty) return res.status(404).json({ ok: false, error: 'Extrato não encontrado.' });
    const doc = snap.docs[0];
    const job = serializeJob(doc.id, doc.data() || {});
    // Somente leitura: não expõe telefone do contratante
    res.json({
      ok: true,
      job: {
        shareToken: job.shareToken,
        workLocation: job.workLocation,
        dailyRate: job.dailyRate,
        pixKey: job.pixKey,
        entries: job.entries,
        status: job.status,
        createdAt: job.createdAt,
        totalDays: job.totalDays,
        total: Number(job.total.toFixed(2)),
      },
    });
  } catch (e) {
    const msg = String((e && e.message) || e);
    const offline = /FIREBASE_SERVICE_ACCOUNT|firebase-admin|JSON válido/.test(msg);
    res.status(offline ? 503 : 500).json({ ok: false, error: msg });
  }
});

// POST /api/freelance/jobs/:id/send-whatsapp — envia resumo completo ao contratante
router.post('/jobs/:id/send-whatsapp', async (req, res) => {
  try {
    const db = await getDb();
    const id = String(req.params.id);
    const job = await fetchJobById(db, id);
    if (!job) return res.status(404).json({ ok: false, error: 'Obra/serviço não encontrado.' });
    if (!job.clientPhone) {
      return res.status(400).json({ ok: false, error: 'Esta obra não possui WhatsApp do contratante cadastrado.' });
    }

    const linhas = job.entries.length
      ? job.entries
          .slice()
          .sort((a, b) => String(a.date).localeCompare(String(b.date)))
          .map((e) => `• ${e.date} — ${e.description} (R$ ${brl(e.amount)})`)
          .join('\n')
      : '• Nenhum dia registrado ainda.';

    const msg = [
      `📋 *Resumo de Serviços*`,
      `📍 Local da obra: ${job.workLocation}`,
      '',
      `🗓️ *Dias trabalhados (${job.totalDays}):*`,
      linhas,
      '',
      `💰 *Valor total: R$ ${brl(job.total)}*`,
      `🔑 Chave PIX (CPF): ${job.pixKey || DEFAULT_PIX_KEY}`,
      `🔗 Acompanhe e pague aqui: ${clientLink(req, job.shareToken)}`,
    ].join('\n');

    const whatsapp = await sendTextMessage(job.clientPhone, msg, process.env.EVOLUX_INSTANCE_ID);
    res.json({ ok: true, whatsapp });
  } catch (e) {
    const msg = String((e && e.message) || e);
    const offline = /FIREBASE_SERVICE_ACCOUNT|firebase-admin|JSON válido/.test(msg);
    res.status(offline ? 503 : 500).json({ ok: false, error: msg });
  }
});

export { PIX_HOLDER, PIX_CITY, DEFAULT_PIX_KEY };
export default router;
