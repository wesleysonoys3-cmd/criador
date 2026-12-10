// ============================================================================
//  FASE 8 · tiagent_memory_engine.js — MEMORY ENGINE (PARTE 10 do spec master)
//
//  Integra a memória ao CÉREBRO CENTRAL (CIE). NÃO é um novo armazenamento:
//  é a camada brain-facing que DELEGA para o serviço de memória já existente
//  (memoria/service.js), sem duplicar registros, arquivos ou regras.
//
//  Responsabilidades:
//    • recall()   → recupera memória RELEVANTE, isolada por projeto (nunca
//                   mistura projetos).
//    • remember() → registra aprendizados nos TIPOS corretos (conversa,
//                   preferências, projetos, conhecimento operacional,
//                   histórico de tarefas, resultados, erros, configurações).
//    • retention()→ controles de retenção.
//
//  Regra do spec: "O agente deverá recuperar informações relevantes sem
//  misturar projetos ou tarefas. Não afirmar que aprendeu algo permanentemente
//  quando apenas utilizou o contexto da conversa."
// ============================================================================

import * as MemoriaSvc from './memoria/service.js';

export const MEMORY_ENGINE_VERSION = '1.0.0';

// Os 8 tipos de memória do spec (PARTE 10) → categoria concreta do serviço.
// `permanent=true` indica aprendizado durável; conversa NÃO é permanente.
export const MEMORY_TYPES = Object.freeze({
  conversa: { category: 'conversa', permanent: false, label: 'Memória de conversa' },
  preferencias: { category: 'preferencias', permanent: true, label: 'Preferências do proprietário' },
  projetos: { category: 'projetos', permanent: true, label: 'Memória de projetos' },
  conhecimento: { category: 'tecnica', permanent: true, label: 'Conhecimento operacional' },
  tarefas: { category: 'tarefas', permanent: true, label: 'Histórico de tarefas' },
  resultados: { category: 'resultados', permanent: true, label: 'Resultados anteriores' },
  erros: { category: 'erros', permanent: true, label: 'Erros recorrentes' },
  configuracoes: { category: 'configuracoes', permanent: true, label: 'Configurações' },
});

// Mapeia cada tipo para a função de registro especializada do serviço (quando houver).
function _registerFor(type, input, owner) {
  switch (type) {
    case 'conversa': return MemoriaSvc.registerConversation(input, owner);
    case 'tarefas': return MemoriaSvc.registerTaskHistory(input, owner);
    case 'resultados': return MemoriaSvc.registerResult(input, owner);
    case 'configuracoes': return MemoriaSvc.registerConfiguration(input, owner);
    default: {
      const t = MEMORY_TYPES[type] || MEMORY_TYPES.conhecimento;
      return MemoriaSvc.register(Object.assign({}, input, { category: t.category }), owner);
    }
  }
}

export function isReady() {
  try { const s = MemoriaSvc.status(); return !!(s && s.ok); } catch { return false; }
}

/**
 * Recupera memória relevante para um objetivo, ISOLADA por projeto.
 * - `project`: escopo do projeto atual (registros de escopo global também entram).
 * - `types`: tipos permitidos (default: todos, exceto 'conversa' que é volátil).
 * Retorna { count, items, byType, text, permanent }.
 */
export function recall({ objective = '', project = null, types = null, limit = 8, track = false } = {}) {
  const allow = Array.isArray(types) && types.length ? new Set(types) : null;
  let res;
  try {
    res = MemoriaSvc.search({ query: String(objective || '').slice(0, 300), project: project || null, limit: Math.max(1, Math.min(50, Number(limit) * 3 || 24)), track });
  } catch { return { count: 0, items: [], byType: {}, text: '', permanent: false }; }
  if (!res || !res.ok || !Array.isArray(res.items)) return { count: 0, items: [], byType: {}, text: '', permanent: false };

  const byCatToType = {};
  for (const [type, def] of Object.entries(MEMORY_TYPES)) if (!byCatToType[def.category]) byCatToType[def.category] = type;

  const items = [];
  for (const it of res.items) {
    const type = byCatToType[it.category] || 'conhecimento';
    if (allow && !allow.has(type)) continue;
    items.push({ id: it.id, type, category: it.category, title: it.title, summary: it.summary, score: it.score });
    if (items.length >= (Number(limit) || 8)) break;
  }

  const byType = {};
  for (const it of items) byType[it.type] = (byType[it.type] || 0) + 1;

  let text = '';
  if (items.length) {
    text = '=== MEMÓRIA RELEVANTE (isolada por projeto) ===\n';
    for (const it of items) text += `- [${(MEMORY_TYPES[it.type] || {}).label || it.type}] ${it.title}\n`;
    text += '=== fim ===\n';
  }

  return {
    count: items.length,
    items,
    byType,
    text,
    // "permanente" só quando há aprendizado durável (exclui conversa).
    permanent: items.some(it => (MEMORY_TYPES[it.type] || {}).permanent === true),
  };
}

/**
 * Registra um aprendizado no tipo especificado.
 * type ∈ conversa|preferencias|projetos|conhecimento|tarefas|resultados|erros|configuracoes
 */
export function remember(type, input = {}, owner = null) {
  const t = String(type || 'conhecimento');
  if (!MEMORY_TYPES[t]) return { ok: false, error: 'tipo_de_memoria_invalido', type: t };
  const data = Object.assign({}, input, { project: input.project || null });
  if (!data.title) return { ok: false, error: 'registro_sem_titulo' };
  try {
    const res = _registerFor(t, data, owner);
    if (res && res.ok) return { ok: true, type: t, permanent: MEMORY_TYPES[t].permanent, updated: !!res.updated, record: res.record };
    return { ok: false, error: (res && res.error) || 'falha_registro', type: t };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e), type: t };
  }
}

// Conveniências tipadas (evitam strings mágicas espalhadas pelo código).
export const rememberConversation = (input, owner) => remember('conversa', input, owner);
export const rememberPreference = (input, owner) => remember('preferencias', input, owner);
export const rememberProject = (input, owner) => remember('projetos', input, owner);
export const rememberKnowledge = (input, owner) => remember('conhecimento', input, owner);
export const rememberTask = (input, owner) => remember('tarefas', input, owner);
export const rememberResult = (input, owner) => remember('resultados', input, owner);
export const rememberError = (input, owner) => remember('erros', input, owner);
export const rememberConfiguration = (input, owner) => remember('configuracoes', input, owner);

/** Controles de retenção (PARTE 10). Delega para o serviço. */
export function retention(opts = {}, owner = null) {
  try { return MemoriaSvc.prune(opts, owner); }
  catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
}

export function types() {
  return Object.entries(MEMORY_TYPES).map(([type, def]) => ({ type, category: def.category, permanent: def.permanent, label: def.label }));
}

export default { MEMORY_ENGINE_VERSION, MEMORY_TYPES, recall, remember, retention, types, isReady };
