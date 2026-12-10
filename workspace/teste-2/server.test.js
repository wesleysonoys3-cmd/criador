const test = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const app = require('./server');

test('GET /api/status deve retornar status online', async () => {
    const res = await request(app).get('/api/status');
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, 'online');
    assert.ok(res.body.hasOwnProperty('totalBackups'));
});

test('POST /api/backup deve realizar backup com sucesso', async () => {
    const res = await request(app).post('/api/backup');
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, true);
    assert.ok(res.body.backup.hasOwnProperty('name'));
});

test('GET /api/history deve retornar histórico de backups', async () => {
    const res = await request(app).get('/api/history');
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, true);
    assert.ok(Array.isArray(res.body.history));
    assert.ok(res.body.history.length > 0);
});

test('GET / deve retornar a interface web', async () => {
    const res = await request(app).get('/');
    assert.strictEqual(res.statusCode, 200);
    assert.ok(res.text.includes('Sistema de Backup Automático'));
});
