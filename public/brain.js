/* =========================================================
 * public/brain.js — Aba "CÉREBRO DO TIAGENTE" (frontend)
 * ---------------------------------------------------------
 * Painel que mostra SOMENTE informações MEDIDAS pelo sistema:
 *   - Provedor de IA selecionado (último usado + utilizáveis)
 *   - Chamadas de API, tokens (quando disponíveis) e falhas
 *   - Estado da memória (contagem por categoria)
 *   - Memórias recuperadas / aprendizados recentes (histórico)
 *   - Estado das ferramentas (internet / n8n)
 *   - Lista de memórias com correção (validar) e exclusão
 *
 * Backend: GET /api/brain/status + /api/memoria/*
 * Nada é inventado: se o dado não foi medido, aparece como "—".
 * =======================================================*/

const BRAIN_API = '/api/brain';
const MEM_API = '/api/memoria';

const BRAIN_STATE = {
  inited: false,
  loading: false,
  status: null,
  memories: [],
  filterCategory: '',
  pollTimer: null,
  busy: false,
};

const BRAIN_CAT_LABEL = {
  projetos: 'Projetos',
  tecnica: 'Técnica',
  procedimentos: 'Procedimentos',
  erros: 'Erros',
  preferencias: 'Preferências',
  recursos: 'Recursos',
};

const $b = (sel, root = document) => root.querySelector(sel);
const escB = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const fmtNum = (n) => {
  const v = Number(n || 0);
  return v.toLocaleString('pt-BR');
};
const fmtMs = (ms) => {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${sec}s`;
  return `${sec}s`;
};
const fmtTs = (ts) => {
  if (!ts) return '';
  try { return new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
  catch { return ''; }
};

async function brainFetch(path, { method = 'GET', body = null } = {}) {
  const opts = { method, headers: {} };
  if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const r = await fetch(path, opts);
  let data = null;
  try { data = await r.json(); } catch { data = { ok: false, error: 'Resposta inválida do servidor.' }; }
  if (!r.ok || data.ok === false) throw new Error(data.error || 'Não foi possível concluir a operação.');
  return data;
}

function brainToast(msg, kind = 'info') {
  const host = $b('#brain-body');
  if (!host) return;
  const colors = {
    info: 'border-violet-400/30 bg-violet-500/20 text-violet-100',
    ok: 'border-emerald-400/30 bg-emerald-500/20 text-emerald-100',
    warn: 'border-amber-400/30 bg-amber-500/20 text-amber-100',
    err: 'border-rose-400/30 bg-rose-500/20 text-rose-100',
  };
  const d = document.createElement('div');
  d.className = 'pointer-events-none fixed right-4 bottom-4 z-[80] px-3 py-2 rounded-lg border text-[11.5px] shadow-lg ' + (colors[kind] || colors.info);
  d.textContent = msg;
  document.body.appendChild(d);
  setTimeout(() => { try { d.remove(); } catch {} }, 3200);
}

function brainCard(title, value, sub, tone) {
  const t = tone || 'slate';
  const toneMap = {
    slate: 'text-slate-100', brand: 'text-brand-300', emerald: 'text-emerald-300',
    amber: 'text-amber-300', rose: 'text-rose-300', violet: 'text-violet-300', sky: 'text-sky-300',
  };
  return `
    <div class="rounded-xl border border-surface-border bg-surface-card/70 p-3 flex flex-col gap-1 min-w-0">
      <div class="text-[10px] uppercase tracking-widest font-bold text-slate-500 truncate">${escB(title)}</div>
      <div class="text-[17px] font-bold ${toneMap[t] || toneMap.slate} truncate" title="${escB(String(value))}">${escB(String(value))}</div>
      ${sub ? `<div class="text-[10.5px] text-slate-500 truncate" title="${escB(String(sub))}">${escB(String(sub))}</div>` : ''}
    </div>`;
}

function renderBrain() {
  const host = $b('#brain-body');
  if (!host) return;
  const st = BRAIN_STATE.status;

  if (BRAIN_STATE.loading && !st) {
    host.innerHTML = '<div class="text-slate-500 text-sm py-10 text-center">Lendo o cérebro do agente…</div>';
    return;
  }
  if (!st) {
    host.innerHTML = '<div class="text-rose-300 text-sm py-10 text-center">Não foi possível ler o estado do cérebro.</div>';
    return;
  }

  const m = st.metrics || {};
  const mem = st.memory || {};
  const prov = st.provider || {};
  const tools = st.tools || {};
  const lastProv = prov.last || (prov.usable && prov.usable[0]) || '—';
  const lastModel = prov.lastModel || '—';
  const totalTokens = (Number(m.tokensIn) || 0) + (Number(m.tokensOut) || 0);

  const cards = [
    brainCard('Provedor de IA (último)', lastProv, lastModel !== '—' ? lastModel : 'modelo não informado', 'brand'),
    brainCard('Chamadas de API', fmtNum(m.calls), `falhas: ${fmtNum(m.failures)} · uptime ${fmtMs(m.uptimeMs)}`, 'violet'),
    brainCard('Tokens (medidos)', totalTokens ? fmtNum(totalTokens) : '—', `entrada ${fmtNum(m.tokensIn)} · saída ${fmtNum(m.tokensOut)}`, 'sky'),
    brainCard('Memória (total)', fmtNum(mem.total), `${Object.keys(mem.counts || {}).length} categorias`, 'emerald'),
    brainCard('Internet', tools.internetEnabled ? 'ON' : 'OFF', `auth: ${tools.internetAuthMode || '—'}`, tools.internetEnabled ? 'emerald' : 'slate'),
    brainCard('n8n', tools.n8nConfigured ? 'configurado' : 'não configurado', tools.n8nConfigured ? 'webhooks prontos' : 'defina N8N_BASE_URL', tools.n8nConfigured ? 'emerald' : 'amber'),
  ].join('');

  // Categorias de memória
  const counts = mem.counts || {};
  const catChips = (mem.categories || []).map(c => {
    const n = Number(counts[c.key] || 0);
    const on = c.enabled !== false;
    return `<button data-brain-cat="${escB(c.key)}" class="px-2 py-1 rounded-md text-[11px] border ${BRAIN_STATE.filterCategory === c.key ? 'border-brand-500/60 bg-brand-600/20 text-brand-200' : 'border-surface-border bg-white/[0.03] text-slate-300'} ${on ? '' : 'opacity-50'}">
      ${escB(c.label || BRAIN_CAT_LABEL[c.key] || c.key)} · <span class="font-bold">${fmtNum(n)}</span></button>`;
  }).join('');

  // Provedores utilizáveis
  const usable = (prov.usable || []);
  const usableChips = (prov.order || []).map(p => {
    const ok = usable.indexOf(p) !== -1;
    return `<span class="px-1.5 py-0.5 rounded text-[10px] ${ok ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-white/[0.03] text-slate-500 border border-surface-border'}" title="${ok ? 'chave/config presente' : 'sem chave/config'}">${escB(p)}</span>`;
  }).join(' ');

  // Eventos (memórias recuperadas / aprendizados)
  const events = Array.isArray(st.events) ? st.events : [];
  const eventRows = events.length ? events.map(ev => {
    const d = ev.data || {};
    let label = ev.kind;
    let detail = '';
    if (ev.kind === 'memory_injected') { label = '🧠 Memórias recuperadas'; detail = `${d.count || 0} item(ns) · projeto ${d.project || '—'}`; }
    else if (ev.kind === 'learned') { label = (d.kind === 'tarefa' ? '🎓 Tarefa registrada' : (d.kind === 'preferencia' ? '⭐ Preferência' : '📌 Correção')); detail = `${d.category || ''} · ${d.title || ''}`; }
    return `<div class="flex items-start gap-2 py-1.5 border-b border-surface-border/50">
      <span class="text-[10px] text-slate-500 font-mono whitespace-nowrap">${escB(fmtTs(ev.ts))}</span>
      <span class="text-[11.5px] text-slate-200 min-w-0"><span class="font-semibold">${escB(label)}</span> · <span class="text-slate-400">${escB(detail)}</span></span>
    </div>`;
  }).join('') : '<div class="text-slate-500 text-[11.5px] py-4 text-center">Nenhum evento medido ainda. Envie uma mensagem ao agente.</div>';

  // Lista de memórias (com filtro por categoria)
  const mems = BRAIN_STATE.memories.filter(r => !BRAIN_STATE.filterCategory || r.category === BRAIN_STATE.filterCategory);
  const memRows = mems.length ? mems.map(r => {
    const title = r.title || '(sem título)';
    const status = r.status || r.validationState || '—';
    return `<div class="rounded-lg border border-surface-border bg-surface-card/50 p-2.5 flex flex-col gap-1" data-mem-row="${escB(r.id)}">
      <div class="flex items-center gap-2 min-w-0">
        <span class="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/25 shrink-0">${escB(BRAIN_CAT_LABEL[r.category] || r.category || '—')}</span>
        <span class="text-[12px] font-semibold text-slate-100 truncate flex-1" title="${escB(title)}">${escB(title)}</span>
        <span class="text-[10px] text-slate-500 shrink-0">${escB(String(status))}</span>
      </div>
      ${r.summary ? `<div class="text-[11px] text-slate-400 line-clamp-2">${escB(String(r.summary).slice(0, 240))}</div>` : ''}
      <div class="flex items-center gap-1.5 pt-0.5">
        <button data-brain-act="edit" data-id="${escB(r.id)}" class="px-2 py-0.5 rounded text-[10.5px] bg-white/5 hover:bg-white/10 border border-white/5 text-slate-300">Editar</button>
        <button data-brain-act="validate" data-id="${escB(r.id)}" class="px-2 py-0.5 rounded text-[10.5px] bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/20 text-emerald-200">Marcar testado</button>
        <button data-brain-act="delete" data-id="${escB(r.id)}" class="px-2 py-0.5 rounded text-[10.5px] bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 text-rose-200 ml-auto">Excluir</button>
      </div>
    </div>`;
  }).join('') : '<div class="text-slate-500 text-[11.5px] py-4 text-center">Nenhuma memória registrada ainda.</div>';

  host.innerHTML = `
    <div class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2 mb-3">${cards}</div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
      <div class="rounded-xl border border-surface-border bg-surface-card/40 p-3">
        <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">Provedores de IA</div>
        <div class="flex flex-wrap gap-1.5 mb-1">${usableChips || '<span class="text-slate-500 text-[11px]">sem provedores detectados</span>'}</div>
        <div class="text-[10.5px] text-slate-500 mt-1">Medido pelas chaves/config presentes. Fallback preservado na ordem acima.</div>
        <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mt-3 mb-2">Estado da memória</div>
        <div class="flex flex-wrap gap-1.5">${catChips}</div>
        <button data-brain-act="clearfilter" class="mt-2 text-[10.5px] text-slate-400 hover:text-white underline">mostrar todas as categorias</button>
      </div>

      <div class="rounded-xl border border-surface-border bg-surface-card/40 p-3">
        <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">Histórico de aprendizados e recuperações</div>
        <div class="max-h-[240px] overflow-auto">${eventRows}</div>
      </div>
    </div>

    <div class="rounded-xl border border-surface-border bg-surface-card/40 p-3 mt-3">
      <div class="flex items-center justify-between mb-2">
        <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Conhecimentos registrados ${BRAIN_STATE.filterCategory ? '· ' + escB(BRAIN_CAT_LABEL[BRAIN_STATE.filterCategory] || BRAIN_STATE.filterCategory) : ''}</div>
        <button data-brain-act="reload" class="text-slate-400 hover:text-white px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/5 text-[10.5px]">Atualizar</button>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-2">${memRows}</div>
    </div>
  `;

  host.dataset.rendered = '1';
}

async function brainReload() {
  BRAIN_STATE.busy = true;
  try {
    const [status, list] = await Promise.all([
      brainFetch(`${BRAIN_API}/status?events=50`),
      brainFetch(`${MEM_API}/list?limit=80`).catch(() => ({ ok: true, records: [] })),
    ]);
    BRAIN_STATE.status = status;
    BRAIN_STATE.memories = Array.isArray(list.records) ? list.records : (Array.isArray(list.items) ? list.items : []);
  } finally {
    BRAIN_STATE.busy = false;
  }
}

async function brainOnClick(e) {
  const catBtn = e.target.closest('[data-brain-cat]');
  if (catBtn) {
    const k = catBtn.getAttribute('data-brain-cat');
    BRAIN_STATE.filterCategory = (BRAIN_STATE.filterCategory === k) ? '' : k;
    renderBrain();
    return;
  }
  const btn = e.target.closest('[data-brain-act]');
  if (!btn) return;
  const act = btn.getAttribute('data-brain-act');
  if (act === 'reload') {
    BRAIN_STATE.loading = true; renderBrain();
    try { await brainReload(); } catch (err) { brainToast(err.message, 'err'); }
    BRAIN_STATE.loading = false; renderBrain();
    return;
  }
  if (act === 'clearfilter') { BRAIN_STATE.filterCategory = ''; renderBrain(); return; }
  const id = btn.getAttribute('data-id');
  if (!id) return;
  try {
    if (act === 'delete') {
      if (!confirm('Excluir esta memória? Esta ação não pode ser desfeita.')) return;
      await brainFetch(`${MEM_API}/record/${encodeURIComponent(id)}`, { method: 'DELETE', body: {} });
      brainToast('Memória excluída.', 'ok');
    } else if (act === 'validate') {
      await brainFetch(`${MEM_API}/record/${encodeURIComponent(id)}/validate`, { method: 'POST', body: { status: 'Testado' } });
      brainToast('Memória marcada como Testado.', 'ok');
    } else if (act === 'edit') {
      const rec = BRAIN_STATE.memories.find(r => r.id === id);
      const title = prompt('Novo título:', rec ? (rec.title || '') : '');
      if (title == null) return;
      const summary = prompt('Resumo (correção do conhecimento):', rec ? (rec.summary || '') : '');
      if (summary == null) return;
      await brainFetch(`${MEM_API}/record/${encodeURIComponent(id)}`, { method: 'PUT', body: { title, summary } });
      brainToast('Memória atualizada.', 'ok');
    }
    await brainReload();
    renderBrain();
  } catch (err) {
    brainToast(err.message || 'Falha na operação.', 'err');
  }
}

/* ---------------- hooks da aba (chamados por public/app.js) ---------------- */
window.__brainOnTabOpen = function () {
  try {
    BRAIN_STATE.loading = true; renderBrain();
    brainReload().then(() => { BRAIN_STATE.loading = false; renderBrain(); startBrainPolling(); })
      .catch(() => { BRAIN_STATE.loading = false; renderBrain(); startBrainPolling(); });
  } catch (e) { console.error('[brain] open erro:', e); }
};
window.__brainOnTabClose = function () { stopBrainPolling(); };

/* Refresca quando o agente injeta memória ou aprende algo (eventos WS) */
window.__brainOnEvent = function () {
  if (!BRAIN_STATE.inited) return;
  try { if (BRAIN_STATE.status && document.getElementById('brain-body')) { brainReload().then(() => renderBrain()).catch(() => {}); } } catch {}
};

function startBrainPolling() {
  stopBrainPolling();
  BRAIN_STATE.inited = true;
  BRAIN_STATE.pollTimer = setInterval(() => {
    const panel = document.getElementById('brain-panel');
    if (!panel || panel.classList.contains('hidden')) return;
    brainReload().then(() => renderBrain()).catch(() => {});
  }, 15000);
}
function stopBrainPolling() {
  if (BRAIN_STATE.pollTimer) { clearInterval(BRAIN_STATE.pollTimer); BRAIN_STATE.pollTimer = null; }
}

document.addEventListener('click', brainOnClick);
