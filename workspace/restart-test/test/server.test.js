const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const app = require('../src/server.js');

let server;
let baseUrl;

test.before(async () => {
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const address = server.address();
  baseUrl = `http://localhost:\${address.port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('GET /api/health deve retornar status ok', async () => {
  const res = await fetch(`\${baseUrl}/api/health`);
  const data = await res.json();
  assert.strictEqual(res.status, 200);
  assert.strictEqual(data.status, 'ok');
});

test('GET /api/essay deve retornar exatamente 40 parágrafos', async () => {
  const res = await fetch(`\${baseUrl}/api/essay`);
  const data = await res.json();
  assert.strictEqual(res.status, 200);
  assert.strictEqual(data.totalParagraphs, 40);
  assert.strictEqual(data.paragraphs.length, 40);
});

test('GET /api/essay/paragraph/1 deve retornar o primeiro parágrafo', async () => {
  const res = await fetch(`\${baseUrl}/api/essay/paragraph/1`);
  const data = await res.json();
  assert.strictEqual(res.status, 200);
  assert.strictEqual(data.paragraphNumber, 1);
  assert.match(data.paragraphs ? data.paragraphs[0] : data.text, /história da computação/i);
});

test('GET /api/essay/paragraph/41 (fora do intervalo) deve retornar 404', async () => {
  const res = await fetch(`\${baseUrl}/api/essay/paragraph/41`);
  assert.strictEqual(res.status, 404);
});
