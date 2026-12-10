// ============================================================================
//  FASE 7 · tiagent_agents.js — MULTI-AGENT SYSTEM (PARTE 8 do spec master)
//
//  Arquitetura de agentes ESPECIALIZADOS coordenados pelo cérebro central (CIE).
//  Cada agente possui:
//    • Objetivo definido               • Ferramentas disponíveis
//    • Permissões                      • Contexto isolado (contrato)
//    • Limites                         • Resultado estruturado
//
//  Regra do spec: "Não criar agentes que sejam apenas diferentes prompts sem
//  capacidades operacionais." Por isso cada agente declara as FERRAMENTAS REAIS
//  (do Tool Registry) e PERMISSÕES que efetivamente usa — e o cérebro central
//  (delegate) escolhe o(s) agente(s) a partir da intenção/requisitos reais.
//
//  Módulo PURO. Reaproveita o MESMO vocabulário de agentes do Estado Central
//  (ARCHITECT/DEVELOPER/QA/SECURITY/INTERNET/TEST/ORCHESTRATOR) sem duplicar.
// ============================================================================

export const AGENTS_VERSION = '1.0.0';

// Vocabulário canônico (compatível com tiagent_orc_state_schema TASK_AGENTS).
export const AGENT_IDS = Object.freeze(['DEV', 'SECURITY', 'RESEARCH', 'AUTOMATION', 'DATA', 'SYSTEM']);

const AGENT_DEFS = {
  DEV: {
    id: 'DEV',
    name: 'DEV AGENT',
    objective: 'Programação, arquitetura, depuração, testes e correções de código.',
    tools: ['read_file', 'write_file', 'delete_file', 'list_dir', 'run_command', 'run_tests', 'rollback_to_checkpoint', 'state_get', 'state_patch'],
    permissions: ['filesystem:write', 'shell:exec', 'state:write'],
    limits: { maxRisk: 'high', maxSteps: 25, requireAuthorityAboveRisk: 'critical' },
    contextPolicy: 'isolado por projeto + tarefa; nunca compartilha contexto de outra tarefa.',
    resultSchema: { fields: ['status', 'filesChanged', 'testsRun', 'testsPassed', 'errors'], format: 'json' },
    centralAgents: ['DEVELOPER', 'ARCHITECT'],
    producesBuild: true,
  },
  SECURITY: {
    id: 'SECURITY',
    name: 'SECURITY AGENT',
    objective: 'Auditorias, análise de vulnerabilidades, avaliação de riscos e correções de segurança autorizadas.',
    tools: ['read_file', 'list_dir', 'run_command', 'security_audit_and_autofix', 'state_get'],
    permissions: ['security:audit', 'security:autofix', 'shell:exec'],
    limits: { maxRisk: 'critical', requireAuthorityAboveRisk: 'high', activeTestsScoped: true },
    contextPolicy: 'isolado; testes ativos respeitam escopo aprovado e limites de impacto.',
    resultSchema: { fields: ['status', 'findings', 'severitySummary', 'remediationApplied'], format: 'json' },
    centralAgents: ['SECURITY'],
    producesBuild: false,
  },
  RESEARCH: {
    id: 'RESEARCH',
    name: 'RESEARCH AGENT',
    objective: 'Pesquisa web, investigação, comparação e coleta de informações.',
    tools: ['web_request_ask_authorization', 'web_search_authorized', 'web_fetch_authorized', 'browser_open', 'browser_get_page_info'],
    permissions: ['internet', 'owner_authority:scope'],
    limits: { maxRisk: 'medium', requiresInternetAuthorization: true, whitelistEnforced: true },
    contextPolicy: 'isolado; utiliza apenas scopeId autorizado pelo proprietário.',
    resultSchema: { fields: ['status', 'sources', 'summary', 'citations'], format: 'json' },
    centralAgents: ['INTERNET'],
    producesBuild: false,
  },
  AUTOMATION: {
    id: 'AUTOMATION',
    name: 'AUTOMATION AGENT',
    objective: 'APIs, automações, integrações e processos.',
    tools: ['n8n_list_workflows', 'n8n_run_workflow', 'n8n_get_execution', 'web_fetch_authorized', 'run_command'],
    permissions: ['n8n', 'n8n:exec', 'owner_authority:scope', 'internet'],
    limits: { maxRisk: 'high', requireAuthorityAboveRisk: 'high' },
    contextPolicy: 'isolado; execuções externas exigem autorização.',
    resultSchema: { fields: ['status', 'workflowId', 'executionId', 'result'], format: 'json' },
    centralAgents: ['INTERNET', 'ORCHESTRATOR'],
    producesBuild: false,
  },
  DATA: {
    id: 'DATA',
    name: 'DATA AGENT',
    objective: 'Análise de dados, arquivos, relatórios e bancos de dados.',
    tools: ['read_file', 'list_dir', 'run_command', 'state_get', 'run_tests'],
    permissions: ['filesystem:read', 'shell:exec'],
    limits: { maxRisk: 'medium', noDestructiveWrite: true },
    contextPolicy: 'isolado; análise somente-leitura por padrão.',
    resultSchema: { fields: ['status', 'rows', 'summary', 'reportPath'], format: 'json' },
    centralAgents: ['QA', 'DEVELOPER'],
    producesBuild: false,
  },
  SYSTEM: {
    id: 'SYSTEM',
    name: 'SYSTEM AGENT',
    objective: 'Monitoramento, diagnóstico, infraestrutura e manutenção do TIAgente.',
    tools: ['list_dir', 'read_file', 'run_command', 'decision_engine_status', 'state_get'],
    permissions: ['shell:exec', 'filesystem:read'],
    limits: { maxRisk: 'high', noDestructiveWrite: true },
    contextPolicy: 'isolado; foco em diagnóstico do próprio sistema.',
    resultSchema: { fields: ['status', 'health', 'diagnostics', 'recommendations'], format: 'json' },
    centralAgents: ['ORCHESTRATOR'],
    producesBuild: false,
  },
};

// Mapeia cada agente para as capacidades que ele cobre (para delegação pelo CIE).
const AGENT_CAPABILITIES = {
  DEV: ['filesystem:write', 'filesystem:read', 'shell:exec', 'tests:run', 'state:write'],
  SECURITY: ['security:audit', 'security:autofix'],
  RESEARCH: ['internet:search', 'internet:fetch', 'internet:browse'],
  AUTOMATION: ['n8n:read', 'n8n:run'],
  DATA: ['filesystem:read', 'analysis'],
  SYSTEM: ['engine:status', 'diagnostics'],
};

export function listAgents() {
  return AGENT_IDS.map(id => describeAgent(id));
}

export function getAgent(id) {
  const a = AGENT_DEFS[String(id || '').toUpperCase()];
  return a || null;
}

export function describeAgent(id) {
  const a = getAgent(id);
  if (!a) return null;
  return {
    id: a.id,
    name: a.name,
    objective: a.objective,
    capabilities: (AGENT_CAPABILITIES[a.id] || []).slice(),
    tools: a.tools.slice(),
    permissions: a.permissions.slice(),
    limits: Object.assign({}, a.limits),
    contextPolicy: a.contextPolicy,
    resultSchema: a.resultSchema,
  };
}

// Filtra as ferramentas do agente pela DISPONIBILIDADE REAL (Tool Registry).
// Evita prometer operações cuja ferramenta está indisponível (PARTE 7).
export function toolsAvailableFor(id, registry) {
  const a = getAgent(id);
  if (!a) return { available: [], unavailable: [] };
  const available = [];
  const unavailable = [];
  for (const t of a.tools) {
    const okAvail = registry && typeof registry.available === 'function' ? registry.available(t) : true;
    if (okAvail) available.push(t);
    else {
      const info = registry && typeof registry.get === 'function' ? registry.get(t) : null;
      unavailable.push({ name: t, reason: (info && info.availabilityReason) || 'indisponivel' });
    }
  }
  return { available, unavailable };
}

// ---------------------------------------------------------------------------
//  DELEGAÇÃO pelo cérebro central.
//  A partir da intenção/requisitos reais, escolhe o(s) agente(s) apropriado(s)
//  em ordem de prioridade, com justificativa operacional (verificável).
// ---------------------------------------------------------------------------
export function delegate({ objective = '', intent = null, requirements = null, registry = null } = {}) {
  const det = (requirements && requirements.detection) || {};
  const intentName = String((intent && intent.intent) || '');
  const shouldBuild = intent ? intent.shouldBuild === true : false;

  const picks = [];
  const push = (id, reason) => { if (!picks.find(p => p.id === id)) picks.push({ id, name: (AGENT_DEFS[id] || {}).name || id, reason }); };

  if (det.needsSecurity || /SEGURAN|SECURITY|PENTEST|VULNERAB/i.test(objective)) push('SECURITY', 'Requisito/objetivo envolve segurança.');
  if (det.needsInternet || det.needsWhatsApp || det.needsPayment) push('RESEARCH', 'Necessário consultar documentação/externos (internet).');
  if (det.needsPersistence || det.needsAuth || shouldBuild) push('DEV', 'Objetivo de construção/implementação de artefato.');
  if (det.needsAutomation || /N8N|WORKFLOW|AUTOMA|INTEGRA/i.test(objective)) push('AUTOMATION', 'Objetivo envolve automação/integração.');
  if (/ANALIS|DADOS|DATA|RELATOR|CSV|PLANILHA/i.test(objective) || intentName === 'CONSULTA_PROJETO') push('DATA', 'Objetivo envolve análise de dados/arquivos.');

  // Fallbacks: se nada específico, DEV para build; SYSTEM para diagnóstico do sistema.
  if (picks.length === 0) {
    if (shouldBuild) push('DEV', 'Fallback: objetivo de construção sem requisitos específicos.');
    else if (/SISTEMA|HEALTH|DIAGNOSTICO|INFRA/i.test(objective)) push('SYSTEM', 'Fallback: diagnóstico do sistema.');
    else push('SYSTEM', 'Fallback: agente de sistema para diagnóstico/organização.');
  }

  const plan = picks.map(p => {
    const a = getAgent(p.id);
    const tools = registry ? toolsAvailableFor(p.id, registry) : { available: a.tools.slice(), unavailable: [] };
    return {
      id: p.id,
      name: p.name,
      reason: p.reason,
      toolsAvailable: tools.available,
      toolsUnavailable: tools.unavailable,
      permissions: a.permissions.slice(),
      limits: Object.assign({}, a.limits),
      contextPolicy: a.contextPolicy,
      resultSchema: a.resultSchema,
    };
  });

  return {
    engine: 'MULTI_AGENT_DELEGATION',
    v: AGENTS_VERSION,
    objective: String(objective || '').slice(0, 300),
    shouldBuild,
    agents: plan,
    primary: plan.length ? plan[0].id : null,
    note: 'Delegação feita pelo cérebro central (CIE). Cada agente tem contexto isolado e resultado estruturado.',
  };
}

export default { AGENTS_VERSION, AGENT_IDS, listAgents, getAgent, describeAgent, toolsAvailableFor, delegate };
