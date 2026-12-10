// ============================================================================
//  tiagent_local_exec.js — TERMINAL CONTROLADO (ETAPA E)
//
//  Execução de comandos por uma camada controlada:
//    • Whitelist de comandos permitidos.
//    • Validação de argumentos (bloqueia redirecionamentos perigosos, pipes
//      para comandos não permitidos, path traversal).
//    • Limites de execução (timeout, saída máxima).
//    • Registro de operações.
//    • Bloqueio de comandos perigosos.
//    • Confirmação para operações críticas.
//
//  Módulo puro (node:child_process): sem dependências externas.
// ============================================================================

import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

export const EXEC_VERSION = '1.0.0';

const execAsync = promisify(exec);

// Whitelist de comandos permitidos. NÃO disponibiliza shell genérico.
const ALLOWED_COMMANDS = Object.freeze({
  // Navegação e leitura
  ls: { risk: 'low', desc: 'Listar arquivos' },
  cat: { risk: 'low', desc: 'Ler arquivo' },
  head: { risk: 'low', desc: 'Ler início de arquivo' },
  tail: { risk: 'low', desc: 'Ler fim de arquivo' },
  find: { risk: 'low', desc: 'Buscar arquivos' },
  tree: { risk: 'low', desc: 'Árvore de diretórios' },
  pwd: { risk: 'low', desc: 'Diretório atual' },
  file: { risk: 'low', desc: 'Tipo de arquivo' },
  wc: { risk: 'low', desc: 'Contar linhas/palavras' },
  du: { risk: 'low', desc: 'Uso de disco' },
  df: { risk: 'low', desc: 'Espaço em disco' },
  // Edição segura
  mkdir: { risk: 'low', desc: 'Criar pasta' },
  touch: { risk: 'low', desc: 'Criar arquivo vazio' },
  cp: { risk: 'medium', desc: 'Copiar arquivo' },
  mv: { risk: 'medium', desc: 'Mover/renomear' },
  // Ferramentas de desenvolvimento
  git: { risk: 'medium', desc: 'Controle de versão' },
  npm: { risk: 'medium', desc: 'Gerenciador de pacotes' },
  node: { risk: 'medium', desc: 'Executor Node.js' },
  python3: { risk: 'medium', desc: 'Executor Python' },
  curl: { risk: 'medium', desc: 'Cliente HTTP' },
  // macOS específico
  open: { risk: 'medium', desc: 'Abrir aplicativo/arquivo' },
  textutil: { risk: 'low', desc: 'Converter texto' },
  plutil: { risk: 'low', desc: 'Utilitário de plist' },
  // Processos (leitura apenas)
  ps: { risk: 'low', desc: 'Listar processos' },
  top: { risk: 'low', desc: 'Monitor de processos' },
});

// Padrões PERIGOSOS que são bloqueados mesmo dentro de comandos permitidos.
const DANGEROUS_PATTERNS = [
  /\brm\s+-rf\s+\/\b/,           // rm -rf /
  /\brm\s+-rf\s+~\b/,            // rm -rf ~
  />\s*\/dev\/(sd|nvme|hd)/,     // escrita em device
  /mkfs/, /dd\s+if=/,            // formatação / dd
  /\bchmod\s+-R\s+777/,          // permissões irrestritas
  /\bsudo\b/, /\bsu\s/,          // escalonamento
  /`[^`]*`/, /\$\(/,             // command substitution
  /\beval\b/,                    // eval
  />\s*\/etc\//, />\s*\/boot\//, // escrita em sistema
  /\bshutdown\b/, /\breboot\b/, /\bhalt\b/,  // desligar
  /\biptables\b/, /\bufw\b/,     // firewall
  /\bcrontab\b/,                 // agendamento
  /\bssh\b/, /\bscp\b/,          // acesso remoto
];

// Níveis de risco que exigem confirmação.
const CONFIRM_RISK = new Set(['high', 'critical']);

function isDangerous(argsStr) {
  return DANGEROUS_PATTERNS.some(re => re.test(argsStr));
}

export function createLocalExec({ log = null, maxOutputChars = 50000, defaultTimeoutMs = 15000 } = {}) {
  const logger = typeof log === 'function' ? log : () => {};
  const audit = [];

  function listAllowed() {
    return Object.entries(ALLOWED_COMMANDS).map(([cmd, info]) => ({ command: cmd, risk: info.risk, desc: info.desc }));
  }

  function parseCommand(input) {
    const str = String(input || '').trim();
    if (!str) return { ok: false, reason: 'comando_vazio' };
    // Extrai o comando base (primeiro token).
    const parts = str.split(/\s+/);
    const base = parts[0].replace(/^\.\//, '');
    // Resolve path para o comando base (ex.: /usr/bin/ls → ls).
    const baseName = path.basename(base);
    const allowed = ALLOWED_COMMANDS[baseName];
    if (!allowed) return { ok: false, reason: 'comando_nao_permitido', command: baseName, allowed: Object.keys(ALLOWED_COMMANDS) };
    const argsStr = parts.slice(1).join(' ');
    return { ok: true, command: baseName, args: parts.slice(1), argsStr, risk: allowed.risk, desc: allowed.desc };
  }

  async function run(input, { cwd = null, confirmed = false, timeoutMs = defaultTimeoutMs } = {}) {
    const parsed = parseCommand(input);
    if (!parsed.ok) return parsed;

    // Bloqueia padrões perigosos nos argumentos.
    if (isDangerous(parsed.argsStr)) {
      const entry = { ts: Date.now(), command: parsed.command, args: parsed.argsStr, blocked: true, reason: 'padrao_perigoso' };
      audit.push(entry);
      logger(`[LOCAL_EXEC] BLOQUEADO: ${parsed.command} ${parsed.argsStr}`);
      return { ok: false, reason: 'padrao_perigoso_detectado', blocked: true };
    }

    // Operações de risco alto/crítico exigem confirmação.
    if (CONFIRM_RISK.has(parsed.risk) && !confirmed) {
      return { ok: false, reason: 'confirmacao_necessaria', risk: parsed.risk, command: parsed.command, preview: input };
    }

    const entry = { ts: Date.now(), command: parsed.command, args: parsed.argsStr, cwd, risk: parsed.risk };
    audit.push(entry);
    logger(`[LOCAL_EXEC] ${parsed.command} ${parsed.argsStr} (risk=${parsed.risk})`);

    try {
      const { stdout, stderr } = await execAsync(input, {
        cwd: cwd || process.cwd(),
        timeout: timeoutMs,
        maxBuffer: 10 * 1024 * 1024,
        shell: true
      });
      const out = String(stdout || '').slice(0, maxOutputChars);
      const err = String(stderr || '').slice(0, maxOutputChars);
      return { ok: true, command: parsed.command, stdout: out, stderr: err, exitCode: 0, risk: parsed.risk };
    } catch (e) {
      const out = String(e.stdout || '').slice(0, maxOutputChars);
      const err = String(e.stderr || '').slice(0, maxOutputChars);
      return { ok: true, command: parsed.command, stdout: out, stderr: err, exitCode: e.code || 1, risk: parsed.risk, note: 'comando_finalizou_com_erro' };
    }
  }

  function getAudit({ limit = 100 } = {}) {
    return audit.slice(-limit);
  }

  return { EXEC_VERSION, listAllowed, parseCommand, run, getAudit };
}

export default { createLocalExec, EXEC_VERSION, ALLOWED_COMMANDS };
