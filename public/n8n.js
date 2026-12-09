/* =========================================================
 * public/n8n.js — Aba "N8N" (frontend)
 * ---------------------------------------------------------
 * Consome /api/n8n/* (backend n8n/service.js).
 *   - Status da conexão (configurado / desconectado)
 *   - Lista de workflows (com sensibilidade + botão executar)
 *   - Execuções recentes (status colorido)
 *   - Modal de autorização para workflows sensíveis
 *
 * Segurança:
 *   - A API key nunca trafega para o frontend (só no backend)
 *   - Workflows sensíveis/críticos exigem clique em PERMITIR
 *   - Payload de dados é exibido apenas como preview (limite 300 chars)
 * =======================================================*/

const N8N_API = '/api/n8n';

const N8N_STATE = {
  inited: false,
  loading: true,
  status: null,
  workflows: [],
  executions: [],
  pollTimer: null,
  busy: false,
  pendingAuth: null, // { scopeId, workflowId, workflowName, sensitivity, dataPreview }
};

const SENS_LABELS = {
  safe: 'Seguro',
  sensitive: 'Sensível',
  critical: 'Crítico',
};
const SENS_TONE = {
  safe: 'emerald',
  sensitive: 'amber',
  critical: 'rose',
};
const EXEC_TONE = {
  new: 'slate',
  running: 'amber',
  waiting: 'sky',
  success: 'emerald',
  error: 'rose',
  canceled: 'slate',
  crashed: 'rose',
  unknown: 'slate',
  submitted: 'sky',
};

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const fmtDate = (iso) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }); }
  catch { return ''; }
};

async function n8nApi(path, { method = 'GET', body = null } = {}) {
  const url = new URL(N8N_API + path, location.origin);
  const opts = { method, headers: {} };
  if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const r = await fetch(url.toString(), opts);
  let data = null;
  try { data = await r.json(); } catch { data = { ok: false, reason: 'Resposta inválida do servidor.' }; }
  if (!r.ok || data.ok === false) {
    const err = new Error(data.reason || data.error || 'Não foi possível concluir a operação.');
    err.raw = data;
    throw err;
  }
  return data;
}

function n8nToast(msg, kind = 'info') {
  const host = $('#n8n-toasts');
  if (!host) return;
  const colors = {
    info: 'border-sky-400/30 bg-sky-500/20 text-sky-100',
    ok: 'border-emerald-400/30 bg-emerald-500/20 text-emerald-100',
    err: 'border-rose-400/30 bg-rose-500/20 text-rose-100',
    warn: 'border-amber-400/30 bg-amber-500/20 text-amber-100',
  };
  const d = document.createElement('div');
  d.className = `pointer-events-auto max-w-[420px] rounded-xl border px-3 py-2 text-[12px] shadow-xl backdrop-blur ${colors[kind] || colors.info}`;
  d.textContent = msg;
  host.appendChild(d);
  setTimeout(() => {
    d.style.transition = 'opacity .3s, transform .3s';
    d.style.opacity = '0'; d.style.transform = 'translateY(6px)';
    setTimeout(() => d.remove(), 320);
  }, 5600);
}

/* ---------------- dados ---------------- */
async function loadStatus() { N8N_STATE.status = await n8nApi('/status'); return N8N_STATE.status; }
async function loadWorkflows() {
  try {
    const r = await n8nApi('/workflows');
    N8N_STATE.workflows = Array.isArray(r.workflows) ? r.workflows : [];
  } catch (e) {
    N8N_STATE.workflows = [];
    throw e;
  }
  return N8N_STATE.workflows;
}
async function loadExecutions() {
  try {
    const r = await n8nApi('/executions/recent?limit=20');
    N8N_STATE.executions = Array.isArray(r.executions) ? r.executions : [];
  } catch (e) {
    N8N_STATE.executions = [];
    throw e;
  }
  return N8N_STATE.executions;
}

async function reloadAll() {
  // status sempre funciona (mesmo não configurado)
  try { await loadStatus(); } catch { N8N_STATE.status = null; }
  if (N8N_STATE.status && N8N_STATE.status.configured) {
    await Promise.allSettled([loadWorkflows(), loadExecutions()]);
  } else {
    N8N_STATE.workflows = [];
    N8N_STATE.executions = [];
  }
}

/* ---------------- render ---------------- */
function toneClasses(tone) {
  const map = {
    slate: 'border-white/10 bg-white/5 text-slate-300',
    sky: 'border-sky-400/30 bg-sky-500/15 text-sky-200',
    amber: 'border-amber-400/30 bg-amber-500/15 text-amber-200',
    emerald: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200',
    rose: 'border-rose-400/30 bg-rose-500/15 text-rose-200',
    violet: 'border-violet-400/30 bg-violet-500/15 text-violet-200',
  };
  return map[tone] || map.slate;
}

function updateStatusBadge() {
  const badge = $('#n8n-status-badge');
  if (!badge) return;
  const s = N8N_STATE.status;
  if (!s) {
    badge.textContent = 'desconectado';
    badge.className = 'text-[10px] px-2 py-0.5 rounded-full bg-slate-700/60 text-slate-300';
    return;
  }
  if (s.configured) {
    badge.textContent = 'conectado';
    badge.className = 'text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30';
  } else {
    badge.textContent = 'não configurado';
    badge.className = 'text-[10px] px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-400/30';
  }
}

function renderNotConfigured() {
  return `<div class="rounded-xl border border-amber-400/20 bg-amber-500/5 px-4 py-3.5 text-[12.5px] text-amber-200 leading-relaxed">
    <div class="font-bold mb-1.5">🔗 n8n não configurado</div>
    <p class="text-amber-200/80 text-[12px]">Para usar automações, defina no arquivo <code class="font-mono text-[11px] bg-black/30 px-1 rounded">.env</code>:</p>
    <pre class="mt-2 bg-black/40 rounded-lg px-3 py-2 text-[11.5px] font-mono text-amber-200/90 overflow-x-auto">N8N_BASE_URL=https://seu-n8n.exemplo.com
N8N_API_KEY=sua_chave_api_aqui
N8N_ALLOW_HTTP=false
N8N_RATE_LIMIT_PER_MIN=10</pre>
    <p class="mt-2 text-amber-200/70 text-[11.5px]">Reinicie o servidor após configurar. Apenas HTTPS é permitido (exceto localhost com <code class="font-mono">N8N_ALLOW_HTTP=true</code>).</p>
  </div>`;
}

function renderWorkflowCard(wf) {
  const sens = wf.sensitivity || 'sensitive';
  const tone = SENS_TONE[sens] || 'amber';
  const active = wf.active ? '<span class="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-400/20">ativo</span>' : '<span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-500/15 text-slate-400 border border-slate-400/20">inativo</span>';
  return `<div class="rounded-xl border border-white/10 bg-white/[0.02] p-3 hover:border-white/20 transition-colors">
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="text-[13px] font-semibold text-white truncate">${esc(wf.name || 'Workflow sem nome')}</span>
          ${active}
        </div>
        <div class="text-[10.5px] font-mono text-slate-500 mt-0.5 truncate">id: ${esc(wf.id)}</div>
        ${wf.updatedAt ? `<div class="text-[10.5px] text-slate-500 mt-0.5">atualizado: ${fmtDate(wf.updatedAt)}</div>` : ''}
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <select data-n8n-sens="${esc(wf.id)}" class="text-[10.5px] rounded-md bg-black/40 border border-white/10 px-1.5 py-1 text-slate-200 focus:outline-none focus:border-amber-400/50">
          <option value="safe" ${sens === 'safe' ? 'selected' : ''}>Seguro</option>
          <option value="sensitive" ${sens === 'sensitive' ? 'selected' : ''}>Sensível</option>
          <option value="critical" ${sens === 'critical' ? 'selected' : ''}>Crítico</option>
        </select>
        <button data-n8n-act="run" data-n8n-id="${esc(wf.id)}" class="text-[11px] px-2.5 py-1 rounded-md bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 font-semibold hover:from-amber-300 hover:to-amber-500 transition-all shadow-sm shadow-amber-500/20">Executar</button>
      </div>
    </div>
    <div class="mt-2 flex items-center gap-2">
      <span class="text-[10px] px-2 py-0.5 rounded-full border ${toneClasses(tone)} font-semibold">${SENS_LABELS[sens] || sens}</span>
      ${sens === 'safe' ? '<span class="text-[10px] text-emerald-300/70">executa sem pedir autorização</span>' : '<span class="text-[10px] text-amber-300/70">exige autorização do usuário</span>'}
    </div>
  </div>`;
}

function renderExecCard(e) {
  const tone = EXEC_TONE[e.status] || 'slate';
  const wfName = (N8N_STATE.workflows.find(w => String(w.id) === String(e.workflowId)) || {}).name || e.workflowId || '—';
  return `<div class="rounded-lg border border-white/10 bg-white/[0.02] p-2.5">
    <div class="flex items-center justify-between gap-2">
      <span class="text-[12px] font-medium text-white/90 truncate">${esc(wfName)}</span>
      <span class="text-[10px] px-1.5 py-0.5 rounded-full border ${toneClasses(tone)} font-semibold shrink-0">${esc(e.status || 'unknown')}</span>
    </div>
    <div class="text-[10.5px] font-mono text-slate-500 mt-1 truncate">#${esc(e.id)}</div>
    <div class="text-[10.5px] text-slate-500 mt-0.5">${e.startedAt ? fmtDate(e.startedAt) : ''}${e.stoppedAt ? ' → ' + fmtDate(e.stoppedAt) : ''}</div>
    ${e.error ? `<div class="text-[11px] text-rose-300/80 mt-1 break-words">⚠ ${esc(String(e.error).slice(0, 140))}</div>` : ''}
  </div>`;
}

function render() {
  const body = $('#n8n-body');
  if (!body) return;
  updateStatusBadge();
  if (N8N_STATE.loading) {
    body.innerHTML = '<div class="text-[12px] text-slate-400">Carregando…</div>';
    return;
  }
  const s = N8N_STATE.status;
  if (!s || !s.configured) {
    body.innerHTML = renderNotConfigured();
    return;
  }
  const wfsHtml = N8N_STATE.workflows.length
    ? N8N_STATE.workflows.map(renderWorkflowCard).join('')
    : '<div class="text-[12px] text-slate-500 italic">Nenhum workflow encontrado. Crie workflows na sua instância n8n.</div>';
  const execsHtml = N8N_STATE.executions.length
    ? N8N_STATE.executions.map(renderExecCard).join('')
    : '<div class="text-[12px] text-slate-500 italic">Nenhuma execução recente.</div>';
  body.innerHTML = `
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div>
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-[11.5px] font-bold uppercase tracking-wide text-slate-400">Workflows (${N8N_STATE.workflows.length})</h3>
        </div>
        <div class="space-y-2">${wfsHtml}</div>
      </div>
      <div>
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-[11.5px] font-bold uppercase tracking-wide text-slate-400">Execuções recentes</h3>
        </div>
        <div class="space-y-2">${execsHtml}</div>
      </div>
    </div>
  `;
}

/* ---------------- ações ---------------- */
async function doRunWorkflow(id) {
  if (N8N_STATE.busy) return;
  N8N_STATE.busy = true;
  try {
    n8nToast('Executando workflow…', 'info');
    const r = await n8nApi('/workflows/' + encodeURIComponent(id) + '/run', { method: 'POST', body: { data: {} } });
    n8nToast('Workflow executado · executionId=' + (r.executionId || '?'), 'ok');
    await loadExecutions();
    render();
  } catch (e) {
    n8nToast('Erro ao executar: ' + (e.message || ''), 'err');
  } finally {
    N8N_STATE.busy = false;
  }
}

async function doUpdateSensitivity(id, sensitivity) {
  try {
    await n8nApi('/workflows/' + encodeURIComponent(id) + '/meta', { method: 'PUT', body: { sensitivity } });
    const wf = N8N_STATE.workflows.find(w => String(w.id) === String(id));
    if (wf) wf.sensitivity = sensitivity;
    n8nToast(`Sensibilidade atualizada: ${SENS_LABELS[sensitivity] || sensitivity}`, 'ok');
  } catch (e) {
    n8nToast('Erro ao atualizar sensibilidade: ' + (e.message || ''), 'err');
  }
}

function n8nOnClick(e) {
  const t = e.target.closest('[data-n8n-act], [data-n8n-sens]');
  if (!t) return;
  const act = t.dataset.n8nAct;
  if (act === 'reload') {
    N8N_STATE.loading = true; render();
    reloadAll().then(() => { N8N_STATE.loading = false; render(); }).catch(() => { N8N_STATE.loading = false; render(); });
    return;
  }
  if (act === 'run') {
    const id = t.dataset.n8nId;
    if (id) doRunWorkflow(id);
    return;
  }
  // select de sensibilidade
  const sensId = t.dataset.n8nSens;
  if (sensId && t.tagName === 'SELECT') {
    doUpdateSensitivity(sensId, t.value);
    return;
  }
}
document.addEventListener('click', n8nOnClick);
document.addEventListener('change', (e) => {
  const sel = e.target.closest('[data-n8n-sens]');
  if (sel) doUpdateSensitivity(sel.dataset.n8nSens, sel.value);
});

/* ---------------- polling ---------------- */
function startPolling() {
  stopPolling();
  N8N_STATE.pollTimer = setInterval(async () => {
    try {
      if (N8N_STATE.status && N8N_STATE.status.configured) {
        await loadExecutions();
        // só re-renderiza se a aba estiver visível
        const panel = $('#n8n-panel');
        if (panel && !panel.classList.contains('hidden')) render();
      }
    } catch { /* ignora */ }
  }, 5000);
}
function stopPolling() { if (N8N_STATE.pollTimer) { clearInterval(N8N_STATE.pollTimer); N8N_STATE.pollTimer = null; } }

/* ---------------- modal de autorização ---------------- */
function n8nShowAuthModal(data) {
  const d = data || {};
  N8N_STATE.pendingAuth = {
    scopeId: d.scopeId || null,
    workflowId: d.workflowId || null,
    workflowName: d.workflowName || d.workflowId || 'Workflow',
    sensitivity: d.sensitivity || 'sensitive',
    dataPreview: d.dataPreview || '',
  };
  const nameEl = $('#n8n-auth-workflow');
  const sensEl = $('#n8n-auth-sensitivity');
  const dataEl = $('#n8n-auth-data');
  const scopeEl = $('#n8n-auth-scope');
  if (nameEl) nameEl.textContent = N8N_STATE.pendingAuth.workflowName;
  if (sensEl) {
    const tone = SENS_TONE[N8N_STATE.pendingAuth.sensitivity] || 'amber';
    sensEl.textContent = SENS_LABELS[N8N_STATE.pendingAuth.sensitivity] || N8N_STATE.pendingAuth.sensitivity;
    sensEl.className = 'text-[10px] px-2 py-0.5 rounded-full border ' + toneClasses(tone) + ' font-semibold';
  }
  if (dataEl) {
    dataEl.textContent = N8N_STATE.pendingAuth.dataPreview || '(sem dados de entrada)';
  }
  if (scopeEl) {
    scopeEl.textContent = 'escopo: ' + (N8N_STATE.pendingAuth.scopeId || '—').slice(0, 20);
  }
  const modal = $('#n8n-auth-modal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }
}

function n8nHideAuthModal() {
  N8N_STATE.pendingAuth = null;
  const modal = $('#n8n-auth-modal');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }
}

function n8nSendAuth(authorized) {
  const pending = N8N_STATE.pendingAuth;
  if (!pending || !pending.scopeId) {
    console.warn('[n8n] send auth sem scopeId');
    n8nHideAuthModal();
    return;
  }
  // Envia via app.js (que tem acesso ao sendWS / doSubmit)
  if (typeof window.__n8nSendAuth === 'function') {
    window.__n8nSendAuth(authorized, pending.scopeId, pending.workflowId);
  }
  n8nHideAuthModal();
}

/* ---------------- hooks da aba (chamados por public/app.js) ---------------- */
window.__n8nOnTabOpen = function () {
  try {
    if (!N8N_STATE.inited) {
      N8N_STATE.inited = true;
      N8N_STATE.loading = true; render();
      reloadAll().then(() => { N8N_STATE.loading = false; render(); startPolling(); })
        .catch(() => { N8N_STATE.loading = false; render(); startPolling(); });
    } else {
      N8N_STATE.loading = true; render();
      reloadAll().then(() => { N8N_STATE.loading = false; render(); }).catch(() => { N8N_STATE.loading = false; render(); });
      startPolling();
    }
  } catch (e) { console.error('[n8n] open erro:', e); }
};
window.__n8nOnTabClose = function () { stopPolling(); };

// Expor funções do modal para o app.js chamar nos eventos WS
window.__n8nShowAuthModal = n8nShowAuthModal;
window.__n8nHideAuthModal = n8nHideAuthModal;

// Bind botões do modal
document.addEventListener('DOMContentLoaded', () => {
  const yes = $('#n8n-auth-yes');
  const no = $('#n8n-auth-no');
  if (yes) yes.addEventListener('click', (e) => { e.preventDefault(); n8nSendAuth(true); });
  if (no) no.addEventListener('click', (e) => { e.preventDefault(); n8nSendAuth(false); });
});

if (document.readyState !== 'loading') {
  const yes = $('#n8n-auth-yes');
  const no = $('#n8n-auth-no');
  if (yes) yes.addEventListener('click', (e) => { e.preventDefault(); n8nSendAuth(true); });
  if (no) no.addEventListener('click', (e) => { e.preventDefault(); n8nSendAuth(false); });
}
