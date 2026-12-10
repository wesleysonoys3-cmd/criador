// ============================================================================
//  FASE 3 · tiagent_cie.js — TIAgente Central Intelligence Engine
//  (PARTE 2 do spec master)
//
//  Cérebro central que COORDENA a inteligência do sistema. NÃO reimplementa
//  nada: delega para os motores já existentes (sem módulos duplicados):
//    - agent_orchestrator.js  → classificação de intenção, requisitos, plano
//    - rc28_decision_engine.js → decisão (12 campos / heurística) + reflexão
//    - rc29_autonomy_core.js   → verificação de objetivo e stall (supervisão)
//
//  6 engines (A..F):
//    A. INTENT_UNDERSTANDING  → understandIntent()
//    B. REASONING             → reason()
//    C. PLANNING              → plan()
//    D. DECISION              → decide()
//    E. EXECUTION_SUPERVISOR  → supervise()
//    F. REFLECTION            → reflect()
//  Composição operacional: think() → trace verificável (plano + justificativas)
//
//  Regra do spec: "O raciocínio deve ser operacional e verificável. Não é
//  necessário expor pensamentos internos privados. O usuário deverá receber
//  planos, justificativas resumidas, ações e resultados."
// ============================================================================

import * as Orch from './agent_orchestrator.js';
import {
  rc28DecideNext,
  analyzeAndDecide,
  diagnoseFailureAndUpdateHypotheses
} from './rc28_decision_engine.js';
import * as RC29 from './rc29_autonomy_core.js';

export const CIE_VERSION = '1.0.0';
export const CIE_ENGINES = Object.freeze([
  'INTENT_UNDERSTANDING',
  'REASONING',
  'PLANNING',
  'DECISION',
  'EXECUTION_SUPERVISOR',
  'REFLECTION'
]);

const BUILD_INTENTS = new Set([
  'BUILD_FULL_APP', 'BUILD_MINIMAL_APP', 'BUILD_INTEGRATION', 'BUILD_TOOLING',
  'BUILD_LANDING', 'BUILD_API', 'IMPLEMENTACAO_COMPLETA', 'SOLICITACAO_EXECUCAO',
  'CONTINUACAO_TAREFA'
]);

// ---------------------------------------------------------------------------
//  A. INTENT UNDERSTANDING
//  Combina o classificador heurístico (Orch) com os sinais de contexto.
//  Se a confiança for baixa e houver um analisador LLM disponível, refina a
//  decisão via LLM — logo NÃO depende exclusivamente de palavras-chave.
// ---------------------------------------------------------------------------
export async function understandIntent({ text, context = null, llmAnalyzeFn = null, confidenceThreshold = 0.7 } = {}) {
  const raw = String(text || '').trim();
  const cls = (typeof Orch.classifyUserIntent === 'function')
    ? Orch.classifyUserIntent(raw, context || null)
    : { intent: 'INDEFINIDO', confidence: 0, shouldBuild: false, reason: 'classificador_indisponivel' };

  const requirements = (typeof Orch.extractGoalRequirements === 'function')
    ? Orch.extractGoalRequirements({ objetivo: raw, existingStack: (context && context.tecnologias) || null })
    : null;

  let refined = null;
  const lowConfidence = Number(cls.confidence || 0) < Number(confidenceThreshold || 0.7);
  if (lowConfidence && typeof llmAnalyzeFn === 'function') {
    try {
      const out = await Promise.resolve().then(() => llmAnalyzeFn({ objective: raw, heuristic: cls, context }));
      if (out && typeof out === 'object' && out.intent) {
        refined = {
          intent: String(out.intent),
          confidence: Number.isFinite(out.confidence) ? out.confidence : 0.6,
          shouldBuild: out.shouldBuild === true || BUILD_INTENTS.has(String(out.intent)),
          reason: 'llm_refine:' + String(out.reason || 'sem_motivo')
        };
      }
    } catch { refined = null; }
  }

  const final = refined || {
    intent: cls.intent,
    confidence: Number(cls.confidence || 0),
    shouldBuild: cls.shouldBuild === true,
    reason: String(cls.reason || 'heuristica')
  };

  return {
    engine: 'INTENT_UNDERSTANDING',
    v: CIE_VERSION,
    text: raw.slice(0, 500),
    intent: final.intent,
    confidence: final.confidence,
    shouldBuild: final.shouldBuild === true,
    reason: final.reason,
    refinedByLlm: Boolean(refined),
    requirements
  };
}

// ---------------------------------------------------------------------------
//  B. REASONING
//  Avalia o objetivo de forma operacional e verificável: o que sabemos, o que
//  falta, quais ferramentas/recursos serão necessários e qual o próximo passo.
//  Deriva TUDO de dados reais (intenção + requisitos + contexto) — sem inventar.
// ---------------------------------------------------------------------------
export function reason({ objective, intent = null, context = null, toolsAvailable = null } = {}) {
  const req = (intent && intent.requirements) || null;
  const det = (req && req.detection) || {};
  const considerations = [];

  if (det.needsPersistence) considerations.push('Persistência de dados detectada — prever banco/arquivos e validação server-side.');
  if (det.needsAuth) considerations.push('Autenticação detectada — prever login, sessão e controle de acesso.');
  if (det.needsInternet) considerations.push('Acesso à internet detectado — necessária autorização do proprietário (Owner Authority).');
  if (det.needsWhatsApp) considerations.push('Integração WhatsApp — depende de internet + credenciais externas.');
  if (det.needsPayment) considerations.push('Integração de pagamentos — depende de internet + credenciais de provedor.');

  const toolsCount = Array.isArray(toolsAvailable) ? toolsAvailable.length : null;
  if (toolsCount != null) considerations.push(`Ferramentas disponíveis no Tool Registry: ${toolsCount}.`);

  const objectivesKnows = (intent && intent.shouldBuild) ? 'objetivo de construção de artefato' : 'objetivo conversacional/informativo';
  const summary = `Objetivo interpretado como ${objectivesKnows} (intent=${intent ? intent.intent : 'n/a'}, conf=${intent ? intent.confidence : 'n/a'}).`;

  const nextStep = (intent && intent.shouldBuild)
    ? (det.needsInternet ? 'PEDIR_AUTORIZACAO_INTERNET' : 'QUEBRAR_PLANO_TAREFAS')
    : 'RESPONDER_CHAT';

  return {
    engine: 'REASONING',
    v: CIE_VERSION,
    summary,
    considerations,
    unknowns: [],
    needsInternet: !!det.needsInternet,
    needsPersistence: !!det.needsPersistence,
    nextStep
  };
}

// ---------------------------------------------------------------------------
//  C. PLANNING
//  Transforma o objetivo em plano estruturado com etapas/dependências.
//  Delega 100% para agent_orchestrator (buildAutonomousTaskPlan + topoSortTasks).
// ---------------------------------------------------------------------------
export function plan({ objective = '', requirements = null, projectSlug = 'default', stack = null, needsPersistence = false } = {}) {
  const tasksRaw = (typeof Orch.buildAutonomousTaskPlan === 'function')
    ? Orch.buildAutonomousTaskPlan({ requirements, needsPersistence, projectSlug, stack, analysis: null })
    : [];
  const topo = (typeof Orch.topoSortTasks === 'function')
    ? Orch.topoSortTasks(tasksRaw)
    : { ok: true, sorted: tasksRaw, cycleNodes: [] };
  const tasks = topo.ok ? topo.sorted : tasksRaw;
  return {
    engine: 'PLANNING',
    v: CIE_VERSION,
    tasks,
    tasksCount: Array.isArray(tasks) ? tasks.length : 0,
    hasCycle: !topo.ok,
    cycleNodes: topo.cycleNodes || [],
    completionCriteria: 'Todas as tarefas funcionais com status "completed" + validação real (§19) antes de concluir.'
  };
}

// ---------------------------------------------------------------------------
//  D. DECISION
//  Escolhe ferramentas/agentes/estratégia conforme o estado atual.
//  Delega ao decision engine do RC28 (adaptive → 12 campos; senão heurística).
// ---------------------------------------------------------------------------
export function decide({ state = null, objetivo = '', opts = {} } = {}) {
  const mode = String(opts.engineMode || (state && state.decisionEngine && state.decisionEngine.mode) || 'heuristic').toLowerCase();
  if (mode === 'adaptive' && typeof analyzeAndDecide === 'function') {
    const d = analyzeAndDecide({
      objetivo,
      estadoAtual: state,
      engineMode: 'adaptive',
      confidenceThreshold: opts.confidenceThreshold,
      llmAnalyzeFn: opts.llmAnalyzeFn || null,
      step: opts.step,
      maxCycles: opts.maxCycles,
      rc24Bridge: opts.rc24Bridge || null
    });
    return { engine: 'DECISION', v: CIE_VERSION, mode: 'adaptive', ...(d || {}) };
  }
  const d = (typeof rc28DecideNext === 'function') ? rc28DecideNext(state, opts) : { action: 'HUMAN_REVIEW', reason: 'decision_engine_indisponivel' };
  return { engine: 'DECISION', v: CIE_VERSION, mode: 'heuristic', ...(d || {}) };
}

// ---------------------------------------------------------------------------
//  E. EXECUTION SUPERVISOR
//  Acompanha a execução e decide CONTINUE / STOP / REPLAN usando o RC29
//  (verificação de objetivo real + stall) e o histórico de erros da tarefa.
// ---------------------------------------------------------------------------
export function supervise({ task = null, state = null, objective = '' } = {}) {
  const runtime = (RC29.rc29InitRuntime ? RC29.rc29InitRuntime({ objective }) : null);
  const rt = (state && state.autonomyRuntime && typeof state.autonomyRuntime === 'object')
    ? state.autonomyRuntime
    : runtime;

  const taskErrors = Array.isArray(task && task.errors) ? task.errors : [];
  if (taskErrors.length >= 3) {
    return { engine: 'EXECUTION_SUPERVISOR', v: CIE_VERSION, action: 'STOP', reason: `Tarefa acumulou ${taskErrors.length} erros consecutivos — interromper e reformular.`, errors: taskErrors.length };
  }

  const verify = (RC29.rc29VerifyObjectiveAgainstState && state)
    ? RC29.rc29VerifyObjectiveAgainstState(String(objective || ''), state, {
        tarefas: Array.isArray(state.tarefas) ? state.tarefas : [],
        testesResults: Array.isArray(state.testesExecutadosResultados) ? state.testesExecutadosResultados : [],
        qaLastResult: state.qaLastResult || null,
        needsPersistence: state.needsPersistence === true
      })
    : { verified: false, reason: 'sem_state' };

  if (verify && verify.verified === true) {
    return { engine: 'EXECUTION_SUPERVISOR', v: CIE_VERSION, action: 'STOP', reason: 'Objetivo verificado — pode concluir.', verified: true };
  }

  const stall = (RC29.rc29StallTick && rt)
    ? RC29.rc29StallTick({ ...rt, lastVerificationReason: verify.reason || '' }, { hadProgress: false, stallMaxCycles: 12 })
    : null;

  if (stall && stall.stall && stall.stall.status === 'blocked') {
    return { engine: 'EXECUTION_SUPERVISOR', v: CIE_VERSION, action: 'REPLAN', reason: 'Sem progresso — reformular plano.', stalled: true, verifyReason: verify.reason || null };
  }

  return { engine: 'EXECUTION_SUPERVISOR', v: CIE_VERSION, action: 'CONTINUE', reason: 'Execução dentro do esperado.', verifyReason: verify.reason || null };
}

// ---------------------------------------------------------------------------
//  F. REFLECTION
//  Compara resultado obtido × esperado e propõe correções.
//  Delega ao diagnóstico/atualização de hipóteses do decision engine.
// ---------------------------------------------------------------------------
export function reflect({ state = null, expected = null, actual = null, previousDecision = null } = {}) {
  const act = actual && typeof actual === 'object' ? actual : {};
  const success = act.success === true;
  const diag = (typeof diagnoseFailureAndUpdateHypotheses === 'function')
    ? diagnoseFailureAndUpdateHypotheses({
        state,
        previousDecision,
        actualResult: { success, summary: String(act.summary || ''), failReason: act.failReason || null }
      })
    : { patch: {} };
  const gaps = success ? [] : [String(act.failReason || 'resultado_nao_atingiu_o_esperado')];
  return {
    engine: 'REFLECTION',
    v: CIE_VERSION,
    success,
    expected: expected || null,
    actual: act,
    gaps,
    corrections: (diag && diag.patch && Array.isArray(diag.patch.correcoesPropostas)) ? diag.patch.correcoesPropostas : [],
    patch: (diag && diag.patch) || {}
  };
}

// ---------------------------------------------------------------------------
//  Composição: think()
//  Executa A→B→C e devolve um trace operacional verificável + o plano real.
//  As fases D/E/F são expostas acima para uso durante a execução (RC28/RC29).
// ---------------------------------------------------------------------------
export async function think({ objective = '', context = null, projectSlug = 'default', stack = null, toolsAvailable = null, llmAnalyzeFn = null, state = null } = {}) {
  const intent = await understandIntent({ text: objective, context, llmAnalyzeFn });
  const reasoning = reason({ objective, intent, context, toolsAvailable });

  let planning = null;
  if (intent.shouldBuild) {
    const det = (intent.requirements && intent.requirements.detection) || {};
    planning = plan({
      objective,
      requirements: intent.requirements,
      projectSlug,
      stack: stack || (state && state.tecnologias) || null,
      needsPersistence: !!det.needsPersistence
    });
  }

  return {
    engine: 'CENTRAL_INTELLIGENCE_ENGINE',
    v: CIE_VERSION,
    engines: CIE_ENGINES,
    objective: String(objective || '').slice(0, 500),
    intent,
    reasoning,
    planning,
    decision: null, // preenchido durante a execução (RC28)
    supervision: null,
    reflection: null
  };
}

export default { CIE_VERSION, CIE_ENGINES, understandIntent, reason, plan, decide, supervise, reflect, think };
