// ============================================================================
//  PARTE 12 · tiagent_provider_router.js — AI PROVIDER ROUTER
//
//  Registro AUDITÁVEL e política de roteamento dos provedores de IA.
//  NÃO chama provedores nem duplica a lógica de rede (que permanece em
//  server.js: genAIStream/_openAICompatStream + resiliência/cooldown).
//  Este módulo recebe o CONTEXTO real do runtime e expõe:
//    • Seleção de modelo por tarefa          • Prioridade configurada
//    • Fallback (ordem de alternativas)       • Timeout
//    • Registro de disponibilidade            • Compatibilidade de ferramentas
//
//  Regra do spec (PARTE 12): "Não depender de um único provedor. Não trocar de
//  provedor silenciosamente quando isso comprometer capacidades ou permissões."
//  → o roteamento é EXPLÍCITO: devolve selected + alternatives + reason.
// ============================================================================

export const PROVIDER_ROUTER_VERSION = '1.0.0';

// Perfis de tarefa (seleção de modelo por tarefa). Cada perfil apenas REORDENA
// provedores JÁ disponíveis — nunca inventa provedores nem ignora a ordem base.
export const TASK_PROFILES = Object.freeze(['chat', 'reasoning', 'code', 'tools', 'long_context']);

const TASK_PREFERENCE = {
  chat:         ['gemini', 'groq', 'cerebras', 'mistral', 'cloudflare', 'openrouter', 'deepseek'],
  reasoning:    ['gemini', 'deepseek', 'cerebras', 'groq', 'openrouter', 'mistral', 'cloudflare'],
  code:         ['gemini', 'deepseek', 'cerebras', 'groq', 'mistral', 'openrouter', 'cloudflare'],
  tools:        ['gemini', 'deepseek', 'cerebras', 'groq', 'openrouter', 'mistral', 'cloudflare'],
  long_context: ['gemini', 'openrouter', 'deepseek', 'mistral', 'cerebras', 'groq', 'cloudflare'],
};

function _norm(name) { return String(name || '').trim().toLowerCase(); }

// Constrói o roteador a partir do contexto REAL do runtime (passado pelo server).
export function buildProviderRouter(ctx = {}) {
  const order = Array.isArray(ctx.order) && ctx.order.length
    ? ctx.order.map(_norm)
    : Object.keys(ctx.providers || {}).map(_norm);
  const providersCtx = ctx.providers || {};       // { name: { label, usable, model } }
  const cooldowns = ctx.cooldowns || {};          // { name: { inCooldown, remainingMs, lastError } }
  const toolCapable = ctx.toolCapable || {};      // { name: true|false|null } (null = desconhecido)
  const timeoutMs = Number(ctx.timeoutMs) > 0 ? Number(ctx.timeoutMs) : 90000;

  function entryOf(name) {
    const n = _norm(name);
    const pc = providersCtx[n] || {};
    const cd = cooldowns[n] || {};
    return {
      name: n,
      label: pc.label || n,
      usable: pc.usable === true,
      model: pc.model || null,
      toolCapable: toolCapable[n] === undefined ? null : toolCapable[n],
      priority: order.indexOf(n) < 0 ? 999 : order.indexOf(n),
      inCooldown: cd.inCooldown === true || (cd.remainingMs || 0) > 0,
      cooldownRemainingMs: cd.remainingMs || 0,
      cooldownReason: cd.lastError ? String(cd.lastError).slice(0, 120) : null,
    };
  }

  function list() { return order.map(entryOf); }
  function usable() { return order.filter(n => (providersCtx[n] || {}).usable === true); }

  // Ordena um conjunto de nomes por: preferência de tarefa (se houver) → ordem base.
  function orderForTask(names, task) {
    const pref = TASK_PREFERENCE[_norm(task)] || null;
    const base = names.slice();
    if (!pref) return base;
    return base.sort((a, b) => {
      const ia = pref.indexOf(a), ib = pref.indexOf(b);
      const ra = ia < 0 ? 99 : ia, rb = ib < 0 ? 99 : ib;
      if (ra !== rb) return ra - rb;
      return order.indexOf(a) - order.indexOf(b);
    });
  }

  // Seleciona o provedor para uma tarefa. Verificável e sem troca silenciosa.
  function route({ task = 'chat', requiresTools = false, exclude = [] } = {}) {
    const ex = (Array.isArray(exclude) ? exclude : []).map(_norm);
    const candidates = orderForTask(usable(), task).filter(n => ex.indexOf(n) < 0);

    const blocked = [];
    const eligible = [];
    for (const n of candidates) {
      const e = entryOf(n);
      if (e.inCooldown) { blocked.push({ name: n, reason: 'cooldown' + (e.cooldownRemainingMs ? ` (${Math.round(e.cooldownRemainingMs / 1000)}s)` : '') }); continue; }
      if (requiresTools && e.toolCapable === false) { blocked.push({ name: n, reason: 'sem_suporte_a_ferramentas' }); continue; }
      eligible.push(e);
    }

    const selected = eligible.length ? eligible[0] : null;
    const alternatives = eligible.slice(1).map(e => e.name);
    let reason;
    if (selected) {
      reason = `Selecionado ${selected.name} para tarefa "${task}"` +
        (requiresTools ? ' (requer ferramentas)' : '') +
        `; disponíveis: ${eligible.map(e => e.name).join(', ')}.`;
      if (blocked.length) reason += ' Ignorados: ' + blocked.map(b => `${b.name}(${b.reason})`).join(', ') + '.';
    } else if (!candidates.length) {
      reason = requiresTools ? 'Nenhum provedor disponível com suporte a ferramentas.' : 'Nenhum provedor utilizável configurado.';
    } else {
      reason = 'Nenhum provedor elegível: ' + blocked.map(b => `${b.name}(${b.reason})`).join(', ') + '.';
    }

    return {
      engine: 'PROVIDER_ROUTER',
      v: PROVIDER_ROUTER_VERSION,
      task: _norm(task),
      requiresTools: requiresTools === true,
      selected: selected ? selected.name : null,
      model: selected ? selected.model : null,
      toolCapable: selected ? selected.toolCapable : null,
      alternatives,
      blocked,
      timeoutMs,
      reason,
    };
  }

  function stats() {
    const all = list();
    const u = all.filter(e => e.usable);
    return {
      total: all.length,
      usable: u.length,
      inCooldown: all.filter(e => e.inCooldown).length,
      withTools: all.filter(e => e.toolCapable === true).length,
      order: order.slice(),
      timeoutMs,
    };
  }

  // Resumo textual (para prompt/UI): só o que está REALMENTE disponível.
  function describe() {
    const all = list();
    let out = `Provedores de IA (${usable().length}/${all.length} com credencial):\n`;
    for (const e of all) {
      out += `- ${e.label} (${e.name}): ${e.usable ? 'disponível' : 'sem credencial'}` +
        `${e.model ? `; modelo ${e.model}` : ''}${e.inCooldown ? '; EM COOLDOWN' : ''}` +
        `${e.toolCapable === true ? '; ferramentas: sim' : e.toolCapable === false ? '; ferramentas: não' : ''}\n`;
    }
    return out;
  }

  return {
    version: PROVIDER_ROUTER_VERSION,
    context: { order: order.slice(), timeoutMs },
    list, usable, route, stats, describe,
  };
}

export default { buildProviderRouter, PROVIDER_ROUTER_VERSION, TASK_PROFILES };
