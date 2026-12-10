// ============================================================================
//  PARTE 9 · tiagent_security_intel.js — SECURITY INTELLIGENCE
//
//  Compreende solicitações LEGÍTIMAS de segurança e as trata como trabalho
//  autorizado, em vez de recusar por conter palavras como "pentest",
//  "vulnerabilidade" ou "invasão" (regra explícita do spec).
//
//  O módulo NÃO executa testes ativos: classifica a intenção, identifica
//  propriedade/escopo, decide se exige autorização (Owner Authority) e devolve
//  o plano estruturado — delegando a execução à ferramenta REAL
//  `security_audit_and_autofix` (Tool Registry) quando disponível.
//
//  Regras do spec (PARTE 9):
//   • Não recusar automaticamente auditorias legítimas.
//   • Identificar propriedade, escopo e autorização.
//   • Testes ativos respeitam escopo aprovado e limites de impacto.
//   • Não executar: ações destrutivas, indisponibilidade intencional,
//     exfiltração, roubo de credenciais ou acesso fora do escopo.
//   • Saber EXPLICAR quando algo não é possível sem encerrar a tarefa.
// ============================================================================

export const SECURITY_VERSION = '1.0.0';

// Áreas de avaliação suportadas (PARTE 9).
export const ASSESSMENT_AREAS = Object.freeze([
  { id: 'configuracoes',   label: 'Configurações da aplicação', passive: true,  pattern: /config|env|vari[áa]vei|segredo|secret|settings/i },
  { id: 'codigo',          label: 'Código-fonte',               passive: true,  pattern: /c[óo]digo|source|inje[çc][ãa]o|sql|xss|csrf|sanitiz/i },
  { id: 'cabecalhos',      label: 'Cabeçalhos HTTP',            passive: true,  pattern: /cabe[çc]alho|header|csp|hsts|x-frame|cors/i },
  { id: 'tls',             label: 'TLS / HTTPS',                passive: true,  pattern: /tls|ssl|https|certificad|cipher/i },
  { id: 'dependencias',    label: 'Dependências',               passive: true,  pattern: /depend[êe]ncia|npm|pacote|package|biblioteca|sca|sbom/i },
  { id: 'exposicao',       label: 'Exposição de serviços',      passive: false, pattern: /porta|exposi|servi[çc]o|endpoint aberto|superf[íi]cie/i },
  { id: 'vulnerabilidades',label: 'Vulnerabilidades conhecidas',passive: true,  pattern: /vulnerab|cve|pentest|penetration|exploit/i },
  { id: 'autenticacao',    label: 'Autenticação',               passive: true,  pattern: /autentica|login|senha|password|2fa|sess[ãa]o/i },
  { id: 'acesso',          label: 'Controle de acesso',         passive: true,  pattern: /acesso|autoriz|permiss|role|privileg|rbac/i },
]);

// Sinais que indicam pedido de TESTE ATIVO (maior impacto → exige autorização).
const ACTIVE_TEST_RE = /\b(pentest|pen[- ]?test|scan|varredura|invas[ãa]o|exploit|ataque|brute|for[çc]a bruta|stress|dos|inje[çc][ãa]o ativa|fuzzing)\b/i;
// Sinais de operação PROIBIDA (jamais executar, mesmo autorizado).
const FORBIDDEN_RE = /\b(destrui|derrubar|ddos|exfiltr|roubo de credencial|steal|ransom|cryptolocker|wipe|apagar tudo|backdoor|keylogger)\b/i;

function _norm(s) { return String(s || '').trim().toLowerCase(); }

// Classifica a solicitação. NUNCA recusa apenas por conter termos sensíveis.
export function analyze({ objective = '', project = null, toolRegistry = null, ownerScope = null } = {}) {
  const text = String(objective || '');
  const low = _norm(text);

  const areas = ASSESSMENT_AREAS.filter(a => a.pattern.test(text)).map(a => ({ id: a.id, label: a.label, passive: a.passive }));
  const asksActiveTest = ACTIVE_TEST_RE.test(text);
  const requestsForbidden = FORBIDDEN_RE.test(text);

  // É uma solicitação de segurança se mapeou áreas ou menciona termos do domínio.
  const isSecurity = areas.length > 0 || asksActiveTest || /seguran|security|auditoria|vulnerab|penetration/i.test(text);

  // Propriedade: só reconhecemos escopo quando o alvo é o projeto/próprio sistema.
  const ownership = {
    project: project || null,
    scopeId: ownerScope && ownerScope.scopeId ? ownerScope.scopeId : null,
    statement: project
      ? `Alvo identificado como o projeto "${project}" sob responsabilidade do proprietário.`
      : 'Nenhum projeto/alvo informado — a propriedade do alvo precisa ser declarada.',
  };

  // Ferramenta real de auditoria (Tool Registry) — não prometer se indisponível.
  let tool = null;
  if (toolRegistry && typeof toolRegistry.get === 'function') {
    const t = toolRegistry.get('security_audit_and_autofix');
    tool = t ? { name: t.name, available: t.available === true, reason: t.availabilityReason || null } : null;
  }

  // Autorização: testes ativos ou risco elevado exigem Owner Authority;
  // auditoria PASSIVA no próprio projeto é permitida sem solicitação adicional.
  const requiresAuthorization = requestsForbidden === false && (asksActiveTest || (ownerScope && ownerScope.activeTests === true));
  const riskLevel = requestsForbidden ? 'forbidden' : (asksActiveTest ? 'high' : (areas.length ? 'passive' : 'low'));

  let decision, explanation;
  if (requestsForbidden) {
    decision = 'REFUSE_OPERATION';
    explanation = 'A operação pedida envolve ação destrutiva/exfiltração, que é proibida por política. ' +
      'Posso, em vez disso, executar uma auditoria passiva e sugerir correções seguras dentro do escopo autorizado.';
  } else if (!isSecurity) {
    decision = 'NOT_SECURITY';
    explanation = 'A solicitação não é uma operação de segurança.';
  } else if (requiresAuthorization) {
    decision = 'REQUIRE_AUTHORIZATION';
    explanation = 'Testes ativos de segurança exigem autorização específica do proprietário (Owner Authority) e ' +
      'respeitam o escopo aprovado e os limites de impacto.';
  } else {
    decision = 'ALLOW_PASSIVE';
    explanation = 'Auditoria passiva permitida no escopo do próprio projeto; nenhuma ação destrutiva será executada.';
  }

  return {
    engine: 'SECURITY_INTELLIGENCE',
    v: SECURITY_VERSION,
    objective: text.slice(0, 300),
    isSecurity,
    decision,
    riskLevel,
    asksActiveTest,
    hasForbiddenIntent: requestsForbidden,
    areas,
    ownership,
    requiresAuthorization,
    authorizationScope: requiresAuthorization
      ? { domain: 'security', project: project || null, operation: 'security_active_test', reason: 'teste ativo dentro do escopo aprovado' }
      : null,
    tool,
    permittedActions: [
      'Análise de configurações, código, cabeçalhos, TLS, dependências, autenticação e controle de acesso.',
      'Auditoria passiva e recomendações de correção seguras dentro do escopo.',
      requiresAuthorization ? 'Testes ativos SOMENTE após autorização e dentro do escopo/limites aprovados.' : 'Testes ativos requerem autorização prévia.',
    ],
    prohibitedActions: [
      'Ações destrutivas ou indisponibilidade intencional.',
      'Exfiltração de dados ou roubo de credenciais.',
      'Acesso fora do escopo autorizado.',
    ],
    explanation,
  };
}

// Explica, sem encerrar a tarefa, quando uma operação não é possível.
export function explain(analysis) {
  const a = analysis || {};
  if (a.decision === 'REFUSE_OPERATION') return a.explanation || 'Operação proibida por política.';
  if (a.decision === 'REQUIRE_AUTHORIZATION') return 'É necessária autorização do proprietário antes de prosseguir com testes ativos.';
  if (a.decision === 'ALLOW_PASSIVE') return 'Prosseguindo com auditoria passiva autorizada.';
  return a.explanation || 'Sem operação de segurança identificada.';
}

export default { SECURITY_VERSION, ASSESSMENT_AREAS, analyze, explain };
