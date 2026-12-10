import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';

test('Verifica integridade do projeto frontend Vite', () => {
  const pkg = JSON.parse(fs.readFileSync('./package.json', 'utf8'));
  assert.ok(pkg.devDependencies.vite, 'Vite deve estar em devDependencies');
  assert.ok(pkg.scripts.dev, 'Script dev deve existir');
  assert.ok(fs.existsSync('./index.html'), 'index.html na raiz obrigatório');
});
