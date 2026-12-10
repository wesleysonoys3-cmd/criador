// ============================================================================
//  tiagent_local_fs.js — ACESSO CONTROLADO A ARQUIVOS (ETAPA D)
//
//  Fornece operações de FS APENAS dentro dos diretórios autorizados.
//  Cria backup automático (.tiagent_backups/) antes de sobrescrever/apagar.
//  Bloqueia path traversal, symlinks fora do escopo e operações destrutivas
//  sem confirmação.
//
//  Módulo puro (node:fs/path): depende de uma função isDirAllowed injetada
//  (proveniente do Owner Authority).
// ============================================================================

import fs from 'node:fs/promises';
import fsc from 'node:fs';
import path from 'node:path';

export const FS_VERSION = '1.0.0';

const DANGEROUS_NAMES = new Set(['.git', 'node_modules', '.tiagent_authority']);

// Resolve diretórios autorizados para seus caminhos reais (resolve symlinks
// como /tmp -> /private/tmp no macOS), evitando falsos negativos de escopo.
function resolveAllowedDirs(allowedDirs) {
  const out = [];
  for (const d of allowedDirs || []) {
    const p = path.resolve(String(d));
    try { out.push(fsc.realpathSync(p)); } catch { out.push(p); }
  }
  return out;
}

function resolveSafe(target, allowedDirs) {
  let resolved = path.resolve(String(target || ''));
  // Resolve symlinks do alvo também (ex: /tmp -> /private/tmp no macOS)
  // para comparar no mesmo sistema de coordenadas que os dirs autorizados.
  // Se o alvo ainda não existir (arquivo novo), resolve o diretório pai.
  try {
    resolved = fsc.realpathSync(resolved);
  } catch {
    try {
      const parent = fsc.realpathSync(path.dirname(resolved));
      resolved = path.join(parent, path.basename(resolved));
    } catch { /* usa o resolved original */ }
  }
  const dirs = resolveAllowedDirs(allowedDirs);
  for (const d of dirs) {
    const rel = path.relative(d, resolved);
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
      return { ok: true, resolved, baseDir: d };
    }
  }
  return { ok: false, reason: 'fora_dos_diretorios_autorizados', resolved };
}

// Garante que symlinks não escapem do diretório base.
async function realPathSafe(target, allowedDirs) {
  const dirs = resolveAllowedDirs(allowedDirs);
  try {
    const real = await fs.realpath(target);
    return resolveSafe(real, dirs);
  } catch {
    return resolveSafe(target, dirs);
  }
}

function backupDirFor(baseDir) {
  return path.join(baseDir, '.tiagent_backups');
}

// Cria backup de um arquivo antes de alterá-lo.
async function createBackup(resolved, baseDir) {
  try {
    if (!fsc.existsSync(resolved)) return { ok: true, skipped: 'arquivo_nao_existe' };
    const bDir = backupDirFor(baseDir);
    await fs.mkdir(bDir, { recursive: true });
    const rel = path.relative(baseDir, resolved);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const bkFile = path.join(bDir, rel.replace(/[\\/]/g, '__') + '.' + stamp + '.bak');
    await fs.copyFile(resolved, bkFile);
    return { ok: true, backup: bkFile };
  } catch (e) {
    return { ok: false, reason: 'backup_falhou', error: e && e.message };
  }
}

export function createLocalFs({ isDirAllowedFn, log = null } = {}) {
  const logger = typeof log === 'function' ? log : () => {};
  const allow = typeof isDirAllowedFn === 'function' ? isDirAllowedFn : () => ({ ok: false, reason: 'no_allow_fn' });

  function getAllowed() {
    try {
      // O OwnerAuthority expõe getAllowedDirs via closure; se não disponível, vazio.
      return allow.__dirs || [];
    } catch { return []; }
  }

  // Lista um diretório autorizado.
  async function listDir(dir, { recursive = false } = {}) {
    const dirs = allow.__getDirs ? allow.__getDirs() : getAllowed();
    const safe = resolveSafe(dir, dirs);
    if (!safe.ok) return safe;
    const real = await realPathSafe(safe.resolved, dirs);
    if (!real.ok) return real;
    try {
      const entries = await fs.readdir(real.resolved, { withFileTypes: true });
      const items = entries.map(e => ({
        name: e.name,
        isDir: e.isDirectory(),
        isFile: e.isFile(),
        size: 0,
        path: path.join(real.resolved, e.name)
      }));
      return { ok: true, dir: real.resolved, items };
    } catch (e) {
      return { ok: false, reason: 'leitura_falhou', error: e.message };
    }
  }

  // Lê um arquivo autorizado.
  async function readFile(file, { encoding = 'utf8', maxBytes = 5 * 1024 * 1024 } = {}) {
    const dirs = allow.__getDirs ? allow.__getDirs() : getAllowed();
    const safe = resolveSafe(file, dirs);
    if (!safe.ok) return safe;
    const real = await realPathSafe(safe.resolved, dirs);
    if (!real.ok) return real;
    try {
      const stat = await fs.stat(real.resolved);
      if (stat.size > maxBytes) return { ok: false, reason: 'arquivo_grande_demais', size: stat.size, maxBytes };
      const content = await fs.readFile(real.resolved, encoding);
      return { ok: true, path: real.resolved, content, size: stat.size };
    } catch (e) {
      return { ok: false, reason: 'leitura_falhou', error: e.message };
    }
  }

  // Cria/sobrescreve arquivo (com backup automático do original).
  async function writeFile(file, content, { encoding = 'utf8', confirm = false } = {}) {
    const dirs = allow.__getDirs ? allow.__getDirs() : getAllowed();
    const safe = resolveSafe(file, dirs);
    if (!safe.ok) return safe;
    if (DANGEROUS_NAMES.has(path.basename(safe.resolved))) {
      return { ok: false, reason: 'arquivo_protegido' };
    }
    const real = await realPathSafe(path.dirname(safe.resolved), dirs);
    if (!real.ok) return real;
    const target = path.join(real.resolved, path.basename(safe.resolved));
    const parent = path.dirname(target);
    const bk = await createBackup(target, real.baseDir);
    try {
      await fs.mkdir(parent, { recursive: true });
      await fs.writeFile(target, content, encoding);
      return { ok: true, path: target, backup: bk.backup || null };
    } catch (e) {
      return { ok: false, reason: 'escrita_falhou', error: e.message };
    }
  }

  // Edita arquivo: substitui old por new (uma ocorrência) — com backup.
  async function editFile(file, oldStr, newStr, { all = false } = {}) {
    const read = await readFile(file);
    if (!read.ok) return read;
    if (!read.content.includes(oldStr)) return { ok: false, reason: 'texto_nao_encontrado' };
    const content = all ? read.content.split(oldStr).join(newStr) : read.content.replace(oldStr, newStr);
    return writeFile(file, content);
  }

  // Cria pasta.
  async function mkdir(dir) {
    const dirs = allow.__getDirs ? allow.__getDirs() : getAllowed();
    const safe = resolveSafe(dir, dirs);
    if (!safe.ok) return safe;
    try {
      await fs.mkdir(safe.resolved, { recursive: true });
      return { ok: true, dir: safe.resolved };
    } catch (e) {
      return { ok: false, reason: 'mkdir_falhou', error: e.message };
    }
  }

  // Copia arquivo/pasta (origem e destino devem estar autorizados).
  async function copy(src, dest) {
    const dirs = allow.__getDirs ? allow.__getDirs() : getAllowed();
    const s = resolveSafe(src, dirs);
    if (!s.ok) return s;
    const d = resolveSafe(dest, dirs);
    if (!d.ok) return d;
    try {
      await fs.cp(s.resolved, d.resolved, { recursive: true });
      return { ok: true, from: s.resolved, to: d.resolved };
    } catch (e) {
      return { ok: false, reason: 'copia_falhou', error: e.message };
    }
  }

  // Move/renomeia.
  async function move(src, dest) {
    const dirs = allow.__getDirs ? allow.__getDirs() : getAllowed();
    const s = resolveSafe(src, dirs);
    if (!s.ok) return s;
    const d = resolveSafe(dest, dirs);
    if (!d.ok) return d;
    try {
      await fs.rename(s.resolved, d.resolved);
      return { ok: true, from: s.resolved, to: d.resolved };
    } catch (e) {
      return { ok: false, reason: 'move_falhou', error: e.message };
    }
  }

  // Apaga arquivo/pasta — OPERAÇÃO DESTRUTIVA: exige confirmação.
  async function remove(target, { confirmed = false } = {}) {
    if (!confirmed) return { ok: false, reason: 'confirmacao_necessaria' };
    const dirs = allow.__getDirs ? allow.__getDirs() : getAllowed();
    const safe = resolveSafe(target, dirs);
    if (!safe.ok) return safe;
    const bk = await createBackup(safe.resolved, safe.baseDir);
    try {
      await fs.rm(safe.resolved, { recursive: true, force: true });
      return { ok: true, path: safe.resolved, backup: bk.backup || null };
    } catch (e) {
      return { ok: false, reason: 'remocao_falhou', error: e.message };
    }
  }

  // Lista backups disponíveis.
  async function listBackups(baseDir) {
    const dirs = allow.__getDirs ? allow.__getDirs() : getAllowed();
    const safe = resolveSafe(baseDir, dirs);
    if (!safe.ok) return safe;
    const bDir = backupDirFor(safe.baseDir);
    try {
      const files = await fs.readdir(bDir);
      return { ok: true, backups: files, dir: bDir };
    } catch {
      return { ok: true, backups: [], dir: bDir };
    }
  }

  return {
    FS_VERSION,
    listDir, readFile, writeFile, editFile,
    mkdir, copy, move, remove, listBackups
  };
}

export default { createLocalFs, FS_VERSION };
