import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';

test('Verifica se index.html e package.json existem na raiz', () => {
  const hasIndex = fs.existsSync('./index.html');
  const hasPackage = fs.existsSync('./package.json');
  assert.strictEqual(hasIndex, true, 'index.html deve existir na raiz');
  assert.strictEqual(hasPackage, true, 'package.json deve existir na raiz');
});

test('Verifica se src/main.js e src/style.css existem', () => {
  const hasMain = fs.existsSync('./src/main.js');
  const hasStyle = fs.existsSync('./src/style.css');
  assert.strictEqual(hasMain, true, 'src/main.js deve existir');
  assert.strictEqual(hasStyle, true, 'src/style.css deve existir');
});
