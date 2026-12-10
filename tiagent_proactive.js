// ============================================================================
//  PARTE 11 · tiagent_proactive.js — PROACTIVE INTELLIGENCE
//
//  Capacidade proativa: observa sinais REAIS (memória, tarefas, runtime) e
//  produz SUGESTÕES verificáveis — sem executar nada crítico por conta própria.
//
//  Regras do spec (PARTE 11):
//   • Detectar erros recorrentes, tarefas incompletas, falhas de integração.
//   • Sugerir melhorias, oportunidades de automação e ferramentas.
//   • Avisar quando precisar de intervenção.
//   • A iniciativa respeita limites/recursos; NUNCA executa operações externas
//     críticas sem autorização (apenas sugere).
//
//  Módulo PURO: recebe os dados já recuperados (memória, tarefas, sinais de
//  runtime) e devolve sugestões. Não lê estado global nem chama a rede.
// ============================================================================

export const PROACTIVE_VERSION = '1.0.0';

const SEV = { info: 'info', low: 'low', medium: 'medium', high: 'high' };

function _title(it) { return String((it && (it.title || it.summary || it.id)) || '').trim(); }

// Detecta assinaturas de erro RECORRENTES (mesmo erro aparecendo >= minOccurrences).
function detectRecurringErrors(memory, minOccurrences = 2) {
  const items = (memory && Array.isArray(memory.items)) ? memory.items : [];
  const byType = (memory && memory.byType) ? memory.byType : null;
  const out = [];
  for (const it of items) {
    const cat = String(it.category || '').toLowerCase();
    if (cat !== 'erros' && cat !== 'auto_correcao' && !/erro|falh/i.test(_title(it))) continue;
    const occ = Number(it.occurrences || it.count || 1);
    if (occ >= minOccurrences) out.push(it);
  }
  // Também considera o resumo por tipo, quando disponível.
  if (byType && byType.erros && items.every(i => String(i.category).toLowerCase() !== 'erros')) {
    return out;
  }
  return out;
}

export function analyze({ memory = null, tasks = [], signals = {}, minOccurrences = 2, maxSuggestions = 8 } = {}) {
  const suggestions = [];
  const add = (type, severity, message, suggestedAction) => {
    suggestions.push({ type, severity, message: String(message || '').slice(0, 400), suggestedAction: suggestedAction || null, requiresAuthorization: false, executed: false });
  };

  // 1) Erros recorrentes (memória) → sugerir correção definitiva.
  const recurring = detectRecurringErrors(memory, minOccurrences);
  if (recurring.length) {
    add('erro_recorrente', SEV.medium,
      `Detectado erro recorrente em ${recurring.length} registro(s): ${recurring.slice(0, 3).map(_title).join(' · ')}.`,
      'Investigar a causa raiz e aplicar correção definitiva.');
  }

  // 2) Tarefas incompletas → sugerir retomada (NÃO retoma sozinho).
  const pending = (Array.isArray(tasks) ? tasks : []).filter(t => {
    const s = String((t && t.status) || '').toLowerCase();
    return s && !['completed', 'completed_with_errors', 'failed', 'cancelled', 'concluido', 'concluída', 'cancelado'].includes(s);
  });
  if (pending.length) {
    add('tarefa_incompleta', SEV.low,
      `${pending.length} tarefa(s) não concluída(s) registrada(s).`,
      'Retomar ou cancelar explicitamente as tarefas pendentes.');
  }

  // 3) Falhas de integração (sinais de runtime reais).
  const tools = signals.tools || {};
  const unavailable = Array.isArray(tools.unavailable) ? tools.unavailable : [];
  if (unavailable.length) {
    add('integracao_indisponivel', SEV.medium,
      `${unavailable.length} ferramenta(s) indisponível(is): ${unavailable.slice(0, 4).map(u => u.name).join(', ')}.`,
      'Configurar as credenciais/serviços necessários ou usar alternativas disponíveis.');
  }
  if (signals.n8n && signals.n8n.configured === false) {
    add('integracao_indisponivel', SEV.low, 'n8n não está configurado.', 'Configurar N8N_BASE_URL e N8N_API_KEY para habilitar automações.');
  }
  if (signals.browser && signals.browser.available === false) {
    add('integracao_indisponivel', SEV.low, 'Backend de navegador automatizado indisponível.', 'Instalar Playwright/Puppeteer para navegação real.');
  }

  // 4) Oportunidade de automação (tarefas repetidas semelhantes).
  const seen = {};
  for (const t of (Array.isArray(tasks) ? tasks : [])) {
    const k = String((t && (t.objective || t.title)) || '').toLowerCase().replace(/\d+/g, '').slice(0, 60);
    if (!k) continue;
    seen[k] = (seen[k] || 0) + 1;
  }
  const repeated = Object.keys(seen).filter(k => seen[k] >= 3);
  if (repeated.length) {
    add('oportunidade_automacao', SEV.low,
      `${repeated.length} padrão(ões) de tarefa repetido(s) 3+ vezes.`,
      'Avaliar criação de um workflow n8n/automação para este padrão.');
  }

  // 5) Recomendação de ferramenta (quando uma capacidade útil está disponível).
  const available = Array.isArray(tools.available) ? tools.available : [];
  if (available.includes('web_search_authorized') && signals.internetEnabled !== false) {
    add('ferramenta_disponivel', SEV.info, 'Pesquisa web autorizada está disponível.', 'Usar web_search_authorized quando precisar de dados externos atuais.');
  }

  // 6) Intervenção necessária (proprietário ainda sem credencial; provedores em cooldown).
  if (signals.owner && signals.owner.credentialConfigured === false) {
    add('intervencao_necessaria', SEV.medium, 'Nenhuma credencial do proprietário configurada (Owner Authority fail-closed).',
      'Configurar a credencial via OWNER_* no backend para habilitar autorizações.');
  }
  const prov = signals.providers || {};
  if (prov.inCooldown > 0) {
    add('intervencao_necessaria', SEV.low, `${prov.inCooldown} provedor(es) de IA em cooldown temporário.`,
      'Aguardar o cooldown ou verificar cotas/credenciais.');
  }
  if (prov.usable === 0 && prov.total > 0) {
    add('intervencao_necessaria', SEV.high, 'Nenhum provedor de IA utilizável no momento.', 'Verificar as chaves de API dos provedores.');
  }

  const counts = suggestions.reduce((acc, s) => { acc[s.type] = (acc[s.type] || 0) + 1; return acc; }, {});
  return {
    engine: 'PROACTIVE_INTELLIGENCE',
    v: PROACTIVE_VERSION,
    suggestions: suggestions.slice(0, Math.max(1, maxSuggestions)),
    counts,
    total: suggestions.length,
    note: 'Sugestões geradas a partir de sinais reais. Nenhuma ação crítica é executada sem autorização.',
  };
}

export default { PROACTIVE_VERSION, analyze };
