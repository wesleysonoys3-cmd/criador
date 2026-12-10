# Arquitetura do Sistema de Backup Automático

## 1. Visão Geral
O sistema de backup automático é uma ferramenta desenvolvida em Node.js projetada para realizar cópias de segurança programadas e sob demanda de diretórios de origem para destinos seguros (locais ou remotos simulados), mantendo histórico, logs de execução e integridade dos arquivos.

## 2. Componentes Principais
- **Módulo Core de Backup (`src/backup.js` ou integrado em `server.js`)**:
  - Leitura e compactação (ZIP/tar) de diretórios monitorados.
  - Rotação de backups antigos para economizar espaço em disco.
- **Servidor de Controle & API (`server.js`)**:
  - Endpoints REST para disparar backups manuais (`POST /api/backup`), listar históricos (`GET /api/history`) e verificar status do sistema (`GET /api/status`).
- **Interface Web (Dashboard)**:
  - Painel moderno com Tailwind CSS para monitorar status em tempo real, agendamentos e histórico de logs.

## 3. Plano de Execução das Próximas Tarefas
1. Implementar motor de backup robusto com tratamento de erros.
2. Atualizar servidor Express com rotas de API e interface web integrada.
3. Adicionar testes unitários automatizados para garantir confiabilidade.
4. Validar e empacotar a solução.
