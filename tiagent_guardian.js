// ============================================================================
//  tiagent_guardian.js — GUARDIÃO (ETAPA G)
//
//  Cria checkpoints antes de alterações importantes e registra no histórico
//  de auditoria. Integra com Owner Authority para exigir confirmação em
//  operações destrutivas.
//
//  Operações protegidas:
//    • Escrita/sobrescrita de arquivos (backup automático).
//    • Remoção de arquivos/pastas (exige confirmação).
//    • Execução de comandos de risco médio/alto.
//
//  Módulo puro (node:fs/path): sem dependências externas.
// ============================================================================

import fs from 'node:fs/promises';
import fsc from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const GUARDIAN_VERSION = '1.0.0';

export function createGuardian({ dataDir, log = null } = {}) {
  const dir = dataDir || path.resolve(process.cwd(), 'tiagent_guardian');
  const logger = typeof log === 'function' ? log : () => {};
  const checkpoints = [];

  function ensureDir() {
    if (!fsc.existsSync(dir)) fsc.mkdirSync(dir, { recursive: true });
  }

  function cpId() {
    return 'cp_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex');
  }

  // Cria um checkpoint: faz backup do alvo e registra metadados.
  async function createCheckpoint({ target, operation, reason = '', risk = 'medium', sessionId = null } = {}) {
    ensureDir();
    const id = cpId();
    const ts = Date.now();
    let backup = null;

    if (target && fsc.existsSync(target)) {
      const stat = fsc.statSync(target);
      const bkName = `${id}_${path.basename(target)}`;
      const bkPath = path.join(dir, bkName);
      try {
        if (stat.isDirectory()) {
          await fs.cp(target, bkPath, { recursive: true });
        } else {
          await fs.copyFile(target, bkPath);
        }
        backup = bkPath;
      } catch (e) {
        logger(`[GUARDIAN] backup falhou para ${target}: ${e.message}`);
      }
    }

    const cp = {
      id, ts, target: target || null, operation, reason, risk,
      sessionId: sessionId || null,
      backup,
      restored: false
    };
    checkpoints.push(cp);

    // Persiste o registro do checkpoint.
    try {
      const regFile = path.join(dir, 'checkpoints.json');
      let reg = [];
      if (fsc.existsSync(regFile)) reg = JSON.parse(fsc.readFileSync(regFile, 'utf8'));
      reg.push({ id, ts, target, operation, reason, risk, backup });
      if (reg.length > 500) reg = reg.slice(-500);
      fsc.writeFileSync(regFile, JSON.stringify(reg, null, 2));
    } catch (e) {
      logger(`[GUARDIAN] persistência falhou: ${e.message}`);
    }

    logger(`[GUARDIAN] checkpoint ${id} · ${operation} · ${target || '(sem alvo)'} · risk=${risk}`);
    return { ok: true, id, backup, target, operation, risk };
  }

  // Restaura um checkpoint (cópia do backup de volta ao alvo).
  async function restoreCheckpoint(id) {
    const cp = checkpoints.find(c => c.id === id);
    if (!cp) return { ok: false, reason: 'checkpoint_nao_encontrado' };
    if (!cp.backup || !fsc.existsSync(cp.backup)) return { ok: false, reason: 'backup_indisponivel' };
    try {
      if (fsc.statSync(cp.backup).isDirectory()) {
        await fs.cp(cp.backup, cp.target, { recursive: true });
      } else {
        await fs.copyFile(cp.backup, cp.target);
      }
      cp.restored = true;
      logger(`[GUARDIAN] restaurado ${id} → ${cp.target}`);
      return { ok: true, id, target: cp.target };
    } catch (e) {
      return { ok: false, reason: 'restauracao_falhou', error: e.message };
    }
  }

  function listCheckpoints({ limit = 50 } = {}) {
    return checkpoints.slice(-limit).reverse();
  }

  // Valida se uma operação pode prosseguir (exige confirmação para destrutivas).
  function authorizeOperation({ operation, risk = 'medium', confirmed = false } = {}) {
    const destructive = ['remove', 'delete', 'overwrite', 'exec_high', 'exec_critical'];
    const isDestructive = destructive.includes(operation) || risk === 'critical';
    if (isDestructive && !confirmed) {
      return { ok: false, reason: 'confirmacao_necessaria', operation, risk };
    }
    return { ok: true, operation, risk };
  }

  return {
    GUARDIAN_VERSION,
    createCheckpoint, restoreCheckpoint, listCheckpoints, authorizeOperation
  };
}

export default { createGuardian, GUARDIAN_VERSION };
