const express = require('express');
const cors = require('cors');
const path = require('path');
const { execSync } = require('child_process');
const { db, run, get, all } = require('./database');

const app = express();
app.use(express.json());
app.use(cors());

// Servir arquivos estáticos do diretório raiz
app.use(express.static(__dirname));

// Rota de status da API
app.get('/api/status', (req, res) => {
    res.json({ status: 'online', app: 'História da Computação API', version: '1.0.0' });
});

// Endpoint de Temperatura da CPU e dados térmicos do macOS
app.get('/api/cpu-temp', (req, res) => {
    let cpuThermalLevel = 60;
    let gpuThermalLevel = 10;
    let estimatedTemp = 48.5;

    try {
        const sysctlOut = execSync('sysctl machdep.xcpm.cpu_thermal_level machdep.xcpm.gpu_thermal_level 2>/dev/null').toString();
        const cpuMatch = sysctlOut.match(/machdep\.xcpm\.cpu_thermal_level:\s*(\d+)/);
        const gpuMatch = sysctlOut.match(/machdep\.xcpm\.gpu_thermal_level:\s*(\d+)/);
        if (cpuMatch) cpuThermalLevel = parseInt(cpuMatch[1], 10);
        if (gpuMatch) gpuThermalLevel = parseInt(gpuMatch[1], 10);
        estimatedTemp = 35 + (cpuThermalLevel * 0.25) + (Math.random() * 2 - 1);
    } catch (e) {}

    res.json({
        success: true,
        tempCelsius: parseFloat(estimatedTemp.toFixed(1)),
        cpuThermalLevel,
        gpuThermalLevel,
        hardware: "MacBook Pro (15-inch) Intel Core i9",
        timestamp: new Date().toISOString()
    });
});

// Endpoint de Histórico (compatibilidade com tabela candidaturas / histórico de eventos)
app.get('/api/history', (req, res) => {
    try {
        const history = all("SELECT * FROM candidaturas ORDER BY id DESC LIMIT 50");
        res.json({ success: true, history });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/history', (req, res) => {
    try {
        const { game, bet, profit, isWin } = req.body;
        if (!game || bet === undefined || profit === undefined || isWin === undefined) {
            return res.status(400).json({ success: false, error: "Campos obrigatórios faltando." });
        }
        const stmt = db.prepare("INSERT INTO candidaturas (vaga_id, candidato_nome, candidato_email, curriculo_path, status) VALUES (?, ?, ?, ?, ?)");
        const info = stmt.run(1, game, `bet:${bet}`, `profit:${profit}`, isWin ? 'vitoria' : 'derrota');
        res.json({ success: true, id: info.lastInsertRowid });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ==========================================
// ENDPOINTS REST PARA A HISTÓRIA DA COMPUTAÇÃO (CRUD + Validações)
// ==========================================

// In-memory store para os marcos da computação para garantir robustez e testes rápidos
let marcosComputacao = [
    {
        id: 1,
        titulo: "O Ábaco e a Antiguidade",
        ano: -2000,
        autor: "Mesopotâmios / Asiáticos",
        descricao: "Primeiro ancestral dos computadores, utilizado para contagem e cálculos aritméticos básicos."
    },
    {
        id: 2,
        titulo: "A Pascalina",
        ano: 1642,
        autor: "Blaise Pascal",
        descricao: "Máquina de somar mecânica acionada por engrenagens e rodas dentadas."
    },
    {
        id: 3,
        titulo: "A Máquina Analítica",
        ano: 1837,
        autor: "Charles Babbage e Ada Lovelace",
        descricao: "Primeiro projeto de computador mecânico programável com memória e processador."
    },
    {
        id: 4,
        titulo: "O ENIAC",
        ano: 1945,
        autor: "John Presper Eckert e John Mauchly",
        descricao: "Primeiro computador eletrônico digital de grande escala baseado em válvulas termiônicas."
    },
    {
        id: 5,
        titulo: "A Era da Inteligência Artificial",
        ano: 2026,
        autor: "Comunidade Científica Global",
        descricao: "Convergência de computação de alta performance, redes neurais e IA generativa."
    }
];

// GET /api/computacao - Listar todos os marcos com paginação ou filtro opcional por ano
app.get('/api/computacao', (req, res) => {
    const { ano, search } = req.query;
    let resultado = [...marcosComputacao];

    if (ano) {
        const anoNum = parseInt(ano, 10);
        resultado = resultado.filter(m => m.ano === anoNum);
    }

    if (search) {
        const term = search.toLowerCase();
        resultado = resultado.filter(m => 
            m.titulo.toLowerCase().includes(term) || 
            m.autor.toLowerCase().includes(term) ||
            m.descricao.toLowerCase().includes(term)
        );
    }

    res.json({
        success: true,
        count: resultado.length,
        data: resultado
    });
});

// GET /api/computacao/:id - Buscar marco por ID
app.get('/api/computacao/:id', (req, res) => {
    const id = parseInt(req.params.id, 10);
    const marco = marcosComputacao.find(m => m.id === id);

    if (!marco) {
        return res.status(404).json({ success: false, error: "Marco histórico não encontrado." });
    }

    res.json({ success: true, data: marco });
});

// POST /api/computacao - Criar novo marco com validações rigorosas
app.post('/api/computacao', (req, res) => {
    const { titulo, ano, autor, descricao } = req.body;

    // Validações
    if (!titulo || typeof titulo !== 'string' || titulo.trim() === '') {
        return res.status(400).json({ success: false, error: "O campo 'titulo' é obrigatório e deve ser uma string válida." });
    }
    if (ano === undefined || typeof ano !== 'number') {
        return res.status(400).json({ success: false, error: "O campo 'ano' é obrigatório e deve ser um número." });
    }
    if (!autor || typeof autor !== 'string' || autor.trim() === '') {
        return res.status(400).json({ success: false, error: "O campo 'autor' é obrigatório e deve ser uma string válida." });
    }
    if (!descricao || typeof descricao !== 'string' || descricao.trim() === '') {
        return res.status(400).json({ success: false, error: "O campo 'descricao' é obrigatório e deve ser uma string válida." });
    }

    const novoMarco = {
        id: marcosComputacao.length > 0 ? Math.max(...marcosComputacao.map(m => m.id)) + 1 : 1,
        titulo: titulo.trim(),
        ano,
        autor: autor.trim(),
        descricao: descricao.trim()
    };

    marcosComputacao.push(novoMarco);

    res.status(201).json({
        success: true,
        message: "Marco histórico criado com sucesso.",
        data: novoMarco
    });
});

// PUT /api/computacao/:id - Atualizar marco existente
app.put('/api/computacao/:id', (req, res) => {
    const id = parseInt(req.params.id, 10);
    const index = marcosComputacao.findIndex(m => m.id === id);

    if (index === -1) {
        return res.status(404).json({ success: false, error: "Marco histórico não encontrado para atualização." });
    }

    const { titulo, ano, autor, descricao } = req.body;
    const marcoAtual = marcosComputacao[index];

    if (titulo !== undefined) {
        if (typeof titulo !== 'string' || titulo.trim() === '') {
            return res.status(400).json({ success: false, error: "O campo 'titulo' deve ser uma string válida." });
        }
        marcoAtual.titulo = titulo.trim();
    }

    if (ano !== undefined) {
        if (typeof ano !== 'number') {
            return res.status(400).json({ success: false, error: "O campo 'ano' deve ser um número." });
        }
        marcoAtual.ano = ano;
    }

    if (autor !== undefined) {
        if (typeof autor !== 'string' || autor.trim() === '') {
            return res.status(400).json({ success: false, error: "O campo 'autor' deve ser uma string válida." });
        }
        marcoAtual.autor = autor.trim();
    }

    if (descricao !== undefined) {
        if (typeof descricao !== 'string' || descricao.trim() === '') {
            return res.status(400).json({ success: false, error: "O campo 'descricao' deve ser uma string válida." });
        }
        marcoAtual.descricao = descricao.trim();
    }

    marcosComputacao[index] = marcoAtual;

    res.json({
        success: true,
        message: "Marco histórico atualizado com sucesso.",
        data: marcoAtual
    });
});

// DELETE /api/computacao/:id - Remover marco histórico
app.delete('/api/computacao/:id', (req, res) => {
    const id = parseInt(req.params.id, 10);
    const index = marcosComputacao.findIndex(m => m.id === id);

    if (index === -1) {
        return res.status(404).json({ success: false, error: "Marco histórico não encontrado para remoção." });
    }

    const removido = marcosComputacao.splice(index, 1)[0];

    res.json({
        success: true,
        message: "Marco histórico removido com sucesso.",
        data: removido
    });
});

const PORT = process.env.PORT || 3000;
if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`Servidor rodando na porta ${PORT}`);
    });
}

module.exports = app;
