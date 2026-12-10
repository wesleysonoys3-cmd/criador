const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const app = require('../server');

// Helper para iniciar servidor de teste temporário
let server;
let baseUrl;

test.before(async () => {
    await new Promise((resolve) => {
        server = http.createServer(app);
        server.listen(0, () => {
            const port = server.address().port;
            baseUrl = `http://127.0.0.1:${port}`;
            resolve();
        });
    });
});

test.after(async () => {
    await new Promise((resolve) => {
        server.close(resolve);
    });
});

test('API Status endpoint', async () => {
    const res = await fetch(`${baseUrl}/api/status`);
    const data = await res.json();
    assert.strictEqual(res.status, 200);
    assert.strictEqual(data.status, 'online');
});

test('API CPU Temp endpoint', async () => {
    const res = await fetch(`${baseUrl}/api/cpu-temp`);
    const data = await res.json();
    assert.strictEqual(res.status, 200);
    assert.strictEqual(data.success, true);
    assert.ok(typeof data.tempCelsius === 'number');
});

test('CRUD Computação - Listar marcos', async () => {
    const res = await fetch(`${baseUrl}/api/computacao`);
    const data = await res.json();
    assert.strictEqual(res.status, 200);
    assert.strictEqual(data.success, true);
    assert.ok(Array.isArray(data.data));
    assert.ok(data.data.length >= 5);
});

test('CRUD Computação - Criar marco com sucesso e erro de validação', async () => {
    // Erro de validação (faltando titulo)
    const resError = await fetch(`${baseUrl}/api/computacao`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ano: 2026, autor: 'Teste', descricao: 'Desc' })
    });
    const dataError = await resError.json();
    assert.strictEqual(resError.status, 400);
    assert.strictEqual(dataError.success, false);

    // Sucesso na criação
    const resSuccess = await fetch(`${baseUrl}/api/computacao`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            titulo: 'Computador Quântico',
            ano: 2025,
            autor: 'Físicos e Engenheiros',
            descricao: 'Uso de qubits para computação em superposição.'
        })
    });
    const dataSuccess = await resSuccess.json();
    assert.strictEqual(resSuccess.status, 201);
    assert.strictEqual(dataSuccess.success, true);
    assert.strictEqual(dataSuccess.data.titulo, 'Computador Quântico');
});

test('CRUD Computação - Buscar por ID, Atualizar e Deletar', async () => {
    // Criar marco para teste de ID/Put/Delete
    const createRes = await fetch(`${baseUrl}/api/computacao`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            titulo: 'Marco Temporário',
            ano: 2000,
            autor: 'Autor X',
            descricao: 'Descrição X'
        })
    });
    const createData = await createRes.json();
    const id = createData.data.id;

    // GET by ID
    const getRes = await fetch(`${baseUrl}/api/computacao/${id}`);
    const getData = await getRes.json();
    assert.strictEqual(getRes.status, 200);
    assert.strictEqual(getData.data.titulo, 'Marco Temporário');

    // PUT (Atualizar)
    const putRes = await fetch(`${baseUrl}/api/computacao/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ titulo: 'Marco Atualizado' })
    });
    const putData = await putRes.json();
    assert.strictEqual(putRes.status, 200);
    assert.strictEqual(putData.data.titulo, 'Marco Atualizado');

    // DELETE (Remover)
    const delRes = await fetch(`${baseUrl}/api/computacao/${id}`, {
        method: 'DELETE'
    });
    const delData = await delRes.json();
    assert.strictEqual(delRes.status, 200);
    assert.strictEqual(delData.success, true);

    // GET 404 após remoção
    const notFoundRes = await fetch(`${baseUrl}/api/computacao/${id}`);
    assert.strictEqual(notFoundRes.status, 404);
});
