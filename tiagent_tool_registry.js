// ============================================================================
//  FASE 6 · tiagent_tool_registry.js — TOOL REGISTRY (PARTE 7 do spec master)
//
//  Registro CENTRAL de ferramentas. Cada ferramenta informa:
//    • Nome            • Descrição           • Capacidades
//    • Parâmetros       • Permissões necessárias
//    • Limitações       • Estado de disponibilidade (REAL, derivado do runtime)
//
//  Regra do spec: "O agente deverá consultar as ferramentas realmente
//  disponíveis antes de prometer uma operação. Não criar integrações fictícias.
//  Não afirmar que tem acesso à internet se não houver uma ferramenta funcional."
//
//  Módulo PURO: recebe as DECLARAÇÕES reais (server.js: TOOL_DECLARATIONS) e um
//  CONTEXTO de runtime; NÃO duplica definições — apenas enriquece com metadados
//  e calcula disponibilidade a partir de sinais reais (env/estado).
// ============================================================================

export const TOOL_REGISTRY_VERSION = '1.0.0';

// Metadados estáticos por ferramenta (capacidades, permissões, limitações, risco).
// `availability(ctx)` recebe o contexto real e devolve { available, reason }.
const TOOL_METADATA = {
  read_file: {
    capabilities: ['filesystem:read'],
    permissions: [],
    limitations: ['Leitura restrita ao diretório de trabalho (workspace).'],
    risk: 'low',
    availability: () => ({ available: true, reason: 'ok' }),
  },
  write_file: {
    capabilities: ['filesystem:write'],
    permissions: ['filesystem:write'],
    limitations: ['Confina a escrita ao workspace; cria subdiretórios automaticamente.'],
    risk: 'medium',
    availability: () => ({ available: true, reason: 'ok' }),
  },
  delete_file: {
    capabilities: ['filesystem:delete'],
    permissions: ['filesystem:delete'],
    limitations: ['Operação destrutiva; confina ao workspace.'],
    risk: 'high',
    availability: () => ({ available: true, reason: 'ok' }),
  },
  run_command: {
    capabilities: ['shell:exec'],
    permissions: ['shell:exec'],
    limitations: ['Timeout máximo 300s; cwd confinado ao workspace.'],
    risk: 'high',
    availability: (ctx) => (ctx && ctx.shell && ctx.shell.enabled === false)
      ? { available: false, reason: 'shell_desabilitado' }
      : { available: true, reason: 'ok' },
  },
  list_dir: {
    capabilities: ['filesystem:read'],
    permissions: [],
    limitations: ['Profundidade máxima 5.'],
    risk: 'low',
    availability: () => ({ available: true, reason: 'ok' }),
  },
  state_get: {
    capabilities: ['state:read'],
    permissions: [],
    limitations: ['Requer Estado Central (RC27) inicializado para o projeto.'],
    risk: 'low',
    availability: () => ({ available: true, reason: 'ok' }),
  },
  state_patch: {
    capabilities: ['state:write'],
    permissions: ['state:write'],
    limitations: ['Merge atômico; arrays mesclados por id.'],
    risk: 'low',
    availability: () => ({ available: true, reason: 'ok' }),
  },
  task_list: {
    capabilities: ['task:read'],
    permissions: [],
    limitations: ['Lista apenas tarefas do plano do Estado Central.'],
    risk: 'low',
    availability: () => ({ available: true, reason: 'ok' }),
  },
  task_update: {
    capabilities: ['task:write'],
    permissions: ['task:write'],
    limitations: ['Atualiza status de tarefa do plano.'],
    risk: 'low',
    availability: () => ({ available: true, reason: 'ok' }),
  },
  web_request_ask_authorization: {
    capabilities: ['internet:authorize'],
    permissions: ['internet'],
    limitations: ['Exige aprovação explícita do proprietário (modal Sim/Não ou Owner Authority).'],
    risk: 'medium',
    availability: (ctx) => (ctx && ctx.internet && ctx.internet.enabled)
      ? { available: true, reason: 'ok' }
      : { available: false, reason: 'NETWORK_OUTBOUND_ENABLED=off' },
  },
  web_search_authorized: {
    capabilities: ['internet:search'],
    permissions: ['internet', 'owner_authority:scope'],
    limitations: ['Requer scopeId autorizado e whitelist de domínios.'],
    risk: 'medium',
    availability: (ctx) => {
      if (!ctx || !ctx.internet || !ctx.internet.enabled) return { available: false, reason: 'NETWORK_OUTBOUND_ENABLED=off' };
      if (ctx.internet.webSearch !== true) return { available: false, reason: 'NETWORK_OUTBOUND_TOOL_WEB_SEARCH=off' };
      return { available: true, reason: 'ok' };
    },
  },
  web_fetch_authorized: {
    capabilities: ['internet:fetch'],
    permissions: ['internet', 'owner_authority:scope'],
    limitations: ['Requer scopeId autorizado e whitelist de domínios.'],
    risk: 'medium',
    availability: (ctx) => {
      if (!ctx || !ctx.internet || !ctx.internet.enabled) return { available: false, reason: 'NETWORK_OUTBOUND_ENABLED=off' };
      if (ctx.internet.webFetch !== true) return { available: false, reason: 'NETWORK_OUTBOUND_TOOL_WEB_FETCH=off' };
      return { available: true, reason: 'ok' };
    },
  },
  browser_open: {
    capabilities: ['internet:browse'],
    permissions: ['internet', 'owner_authority:scope'],
    limitations: ['Depende de backend de navegador; respeita whitelist e autorização.'],
    risk: 'medium',
    availability: (ctx) => {
      if (!ctx || !ctx.browser || ctx.browser.available !== true) return { available: false, reason: 'browser_backend_indisponivel' };
      return { available: true, reason: 'ok' };
    },
  },
  browser_get_page_info: {
    capabilities: ['internet:browse'],
    permissions: ['internet', 'owner_authority:scope'],
    limitations: ['Depende de backend de navegador.'],
    risk: 'medium',
    availability: (ctx) => {
      if (!ctx || !ctx.browser || ctx.browser.available !== true) return { available: false, reason: 'browser_backend_indisponivel' };
      return { available: true, reason: 'ok' };
    },
  },
  run_tests: {
    capabilities: ['tests:run'],
    permissions: ['shell:exec'],
    limitations: ['Executa a suíte de testes do projeto; confina ao workspace.'],
    risk: 'medium',
    availability: () => ({ available: true, reason: 'ok' }),
  },
  rollback_to_checkpoint: {
    capabilities: ['state:rollback'],
    permissions: ['state:write'],
    limitations: ['Restaura Estado Central a partir de um checkpoint existente.'],
    risk: 'medium',
    availability: () => ({ available: true, reason: 'ok' }),
  },
  security_audit_and_autofix: {
    capabilities: ['security:audit', 'security:autofix'],
    permissions: ['security:autofix', 'owner_authority:scope'],
    limitations: ['Auto-fix exige autorização; testes ativos respeitam escopo aprovado.'],
    risk: 'high',
    availability: (ctx) => (ctx && ctx.security && ctx.security.available === true)
      ? { available: true, reason: 'ok' }
      : { available: false, reason: 'servico_seguranca_indisponivel' },
  },
  decision_engine_status: {
    capabilities: ['engine:status'],
    permissions: [],
    limitations: ['Somente leitura do estado do motor RC28.'],
    risk: 'low',
    availability: () => ({ available: true, reason: 'ok' }),
  },
  n8n_list_workflows: {
    capabilities: ['n8n:read'],
    permissions: ['n8n'],
    limitations: ['Requer N8N_BASE_URL + N8N_API_KEY configurados.'],
    risk: 'medium',
    availability: (ctx) => (ctx && ctx.n8n && ctx.n8n.configured === true)
      ? { available: true, reason: 'ok' }
      : { available: false, reason: 'n8n_nao_configurado' },
  },
  n8n_run_workflow: {
    capabilities: ['n8n:run'],
    permissions: ['n8n:exec', 'owner_authority:scope'],
    limitations: ['Executa workflow externo; exige autorização.'],
    risk: 'high',
    availability: (ctx) => (ctx && ctx.n8n && ctx.n8n.configured === true)
      ? { available: true, reason: 'ok' }
      : { available: false, reason: 'n8n_nao_configurado' },
  },
  n8n_get_execution: {
    capabilities: ['n8n:read'],
    permissions: ['n8n'],
    limitations: ['Requer n8n configurado.'],
    risk: 'low',
    availability: (ctx) => (ctx && ctx.n8n && ctx.n8n.configured === true)
      ? { available: true, reason: 'ok' }
      : { available: false, reason: 'n8n_nao_configurado' },
  },
};

function _normalizeParams(params) {
  try {
    const props = (params && params.properties) || {};
    const required = Array.isArray(params && params.required) ? params.required : [];
    return Object.keys(props).map(k => ({
      name: k,
      type: props[k] && props[k].type || 'STRING',
      description: (props[k] && props[k].description) || '',
      required: required.includes(k),
    }));
  } catch { return []; }
}

export function buildToolRegistry({ declarations = [], context = {} } = {}) {
  const tools = [];
  for (const decl of (Array.isArray(declarations) ? declarations : [])) {
    if (!decl || typeof decl.name !== 'string') continue;
    const meta = TOOL_METADATA[decl.name] || {};
    let avail = { available: false, reason: 'sem_metadados_de_disponibilidade' };
    try {
      if (typeof meta.availability === 'function') {
        const r = meta.availability(context);
        if (r && typeof r === 'object') avail = { available: r.available === true, reason: r.reason || (r.available ? 'ok' : 'indisponivel') };
      }
    } catch (e) { avail = { available: false, reason: 'erro_avaliacao_disponibilidade' }; }
    tools.push({
      name: decl.name,
      description: decl.description || '',
      capabilities: Array.isArray(meta.capabilities) ? meta.capabilities.slice() : [],
      parameters: _normalizeParams(decl.parameters),
      permissions: Array.isArray(meta.permissions) ? meta.permissions.slice() : [],
      limitations: Array.isArray(meta.limitations) ? meta.limitations.slice() : [],
      risk: meta.risk || 'medium',
      available: avail.available === true,
      availabilityReason: avail.reason,
    });
  }

  const byName = new Map(tools.map(t => [t.name, t]));

  return {
    version: TOOL_REGISTRY_VERSION,
    context,
    list() { return tools.slice(); },
    get(name) { return byName.get(String(name)) || null; },
    available(name) { const t = byName.get(String(name)); return !!(t && t.available); },
    listAvailable() { return tools.filter(t => t.available).map(t => t.name); },
    listUnavailable() { return tools.filter(t => !t.available).map(t => ({ name: t.name, reason: t.availabilityReason })); },
    permissionsOf(name) { const t = byName.get(String(name)); return t ? t.permissions.slice() : []; },
    stats() {
      return {
        total: tools.length,
        available: tools.filter(t => t.available).length,
        unavailable: tools.filter(t => !t.available).length,
        byRisk: tools.reduce((acc, t) => { acc[t.risk] = (acc[t.risk] || 0) + 1; return acc; }, {}),
      };
    },
    // Resumo textual legível (para prompt / UI): apenas o que ESTÁ disponível.
    describe() {
      const avail = tools.filter(t => t.available);
      const unavail = tools.filter(t => !t.available);
      let out = `Ferramentas disponíveis (${avail.length}/${tools.length}):\n`;
      for (const t of avail) out += `- ${t.name}: ${t.description} [caps: ${t.capabilities.join(',') || 'n/a'}${t.permissions.length ? '; perms: ' + t.permissions.join(',') : ''}]\n`;
      if (unavail.length) {
        out += `Ferramentas INDISPONÍVEIS (não prometer):\n`;
        for (const t of unavail) out += `- ${t.name}: ${t.availabilityReason}\n`;
      }
      return out;
    },
  };
}

export { TOOL_METADATA };
export default { buildToolRegistry, TOOL_REGISTRY_VERSION, TOOL_METADATA };
