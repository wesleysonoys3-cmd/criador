const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());

const BACKUP_DIR = path.join(__dirname, 'backups');
const SOURCE_DIR = path.join(__dirname, 'data_source');

// Garante diretórios
if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
if (!fs.existsSync(SOURCE_DIR)) {
    fs.mkdirSync(SOURCE_DIR, { recursive: true });
    fs.writeFileSync(path.join(SOURCE_DIR, 'sample.txt'), 'Dados importantes para backup automático.');
}

let history = [];

// Endpoint: Status do sistema
app.get('/api/status', (req, res) => {
    res.json({
        status: 'online',
        sourceDir: SOURCE_DIR,
        backupDir: BACKUP_DIR,
        totalBackups: history.length,
        timestamp: new Date().toISOString()
    });
});

// Endpoint: Executar backup manual
app.post('/api/backup', (req, res) => {
    try {
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const backupName = `backup-${timestamp}.json`;
        const backupPath = path.join(BACKUP_DIR, backupName);

        // Simula backup lendo arquivos da origem
        const files = fs.readdirSync(SOURCE_DIR);
        const backupData = {
            id: Date.now(),
            name: backupName,
            createdAt: new Date().toISOString(),
            filesCount: files.length,
            status: 'success'
        };

        fs.writeFileSync(backupPath, JSON.stringify(backupData, null, 2));
        history.push(backupData);

        res.json({ success: true, message: 'Backup realizado com sucesso!', backup: backupData });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Endpoint: Listar histórico de backups
app.get('/api/history', (req, res) => {
    res.json({ success: true, history });
});

// Interface Web HTML simples
app.get('/', (req, res) => {
    res.send(`
        <!DOCTYPE html>
        <html lang="pt-BR">
        <head>
            <meta charset="UTF-8">
            <title>Sistema de Backup Automático</title>
            <script src="https://cdn.tailwindcss.com"></script>
        </head>
        <body class="bg-gray-100 min-h-screen p-8">
            <div class="max-w-4xl mx-auto bg-white rounded-xl shadow-md p-6">
                <h1 class="text-3xl font-bold text-blue-600 mb-4">📦 Sistema de Backup Automático</h1>
                <p class="text-gray-600 mb-6">Gerencie e monitore seus backups automáticos e manuais em tempo real.</p>
                
                <div class="flex gap-4 mb-6">
                    <button onclick="triggerBackup()" class="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 font-semibold">Executar Backup Agora</button>
                    <button onclick="loadHistory()" class="bg-gray-200 text-gray-800 px-4 py-2 rounded hover:bg-gray-300 font-semibold">Atualizar Histórico</button>
                </div>

                <div id="status" class="mb-6 p-4 bg-blue-50 text-blue-800 rounded">Carregando status...</div>

                <h2 class="text-xl font-bold text-gray-800 mb-3">Histórico de Backups</h2>
                <div id="historyList" class="border rounded divide-y">
                    <div class="p-4 text-gray-500">Nenhum backup registrado ainda.</div>
                </div>
            </div>

            <script>
                async function fetchStatus() {
                    const res = await fetch('/api/status');
                    const data = await res.json();
                    document.getElementById('status').innerText = \`Status: \${data.status} | Total de Backups: \${data.totalBackups} | Origem: \${data.sourceDir}\`;
                }

                async function triggerBackup() {
                    const res = await fetch('/api/backup', { method: 'POST' });
                    const data = await res.json();
                    alert(data.message);
                    loadHistory();
                    fetchStatus();
                }

                async function loadHistory() {
                    fetchStatus();
                    const res = await fetch('/api/history');
                    const data = await res.json();
                    const container = document.getElementById('historyList');
                    if (data.history.length === 0) {
                        container.innerHTML = '<div class="p-4 text-gray-500">Nenhum backup registrado ainda.</div>';
                        return;
                    }
                    container.innerHTML = data.history.map(b => \`
                        <div class="p-4 flex justify-between items-center">
                            <div>
                                <span class="font-semibold text-gray-700">\${b.name}</span>
                                <span class="text-xs text-gray-500 ml-2">\${b.createdAt}</span>
                            </div>
                            <span class="bg-green-100 text-green-800 text-xs px-2.5 py-1 rounded font-semibold">\${b.status}</span>
                        </div>
                    \`).join('');
                }

                loadHistory();
            </script>
        </body>
        </html>
    `);
});

if (require.main === module) {
    const PORT = process.env.PORT || 3000;
    app.listen(PORT, () => {
        console.log(`Servidor rodando na porta ${PORT}`);
    });
}

module.exports = app;
