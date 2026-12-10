# TIAgente Site Guardian · Guia de Verificação

Como ativar, conferir e diagnosticar o monitoramento do **Ajeita Aí**.
Nada aqui altera o site — é tudo leitura/observação.

---

## 1. Ativar o serviço 24/7 (uma vez)

Rode no **Terminal do Mac** (o `launchctl` é bloqueado dentro do agente):

```bash
launchctl bootout gui/$(id -u)/com.tiagente.security.monitor 2>/dev/null
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.tiagente.security.monitor.plist
launchctl print gui/$(id -u)/com.tiagente.security.monitor | head -20
```

Na última linha, procure `state = running`. Isso sobe **monitor (Fase 1) + vigia (Fase 2)** juntos,
mesmo com o navegador fechado. Reinicia sozinho se cair (`KeepAlive`).

---

## 2. Credencial de LEITURA do Firebase (para o vigia conectar)

1. Firebase Console → **Configurações do projeto → Contas de serviço → Gerar nova chave privada**.
2. No Google Cloud Console, garanta que o e-mail da conta tenha **apenas**
   `Datastore Viewer` (`roles/datastore.viewer`). Remova papéis amplos (Editor/Owner).
3. Salve o JSON **fora do repositório**, ex.: `~/Documents/ajeitaai-readonly.json`.
4. No `.env` do TiAgente-Security:
   ```
   AJEITAAI_FIREBASE_SERVICE_ACCOUNT_PATH=/Users/tiagosantos/Documents/ajeitaai-readonly.json
   ```
5. Reinicie o serviço:
   ```bash
   launchctl kickstart -k gui/$(id -u)/com.tiagente.security.monitor
   ```

> Enquanto não houver credencial, o vigia fica **DESCONECTADO** e diz isso abertamente.
> Ele nunca finge estar monitorando.

---

## 3. Conferir o estado (leitura)

```bash
# Monitor de disponibilidade (Fase 1)
curl -s http://127.0.0.1:3400/api/monitor/status

# Vigia de cadastros/permissões (Fase 2)
curl -s http://127.0.0.1:3400/api/watcher/status

# Feed consolidado de notificações (Fase 4)
curl -s http://127.0.0.1:3400/api/notifications
```

O que observar:

| Campo | Significa |
|---|---|
| `monitor.running` / `watcher.running` | loop ativo no processo |
| `monitor.stale` / `watcher.stale` | `true` = parou de rodar (problema) |
| `watcher.connected` | `true` = conectado ao Firestore do Ajeita Aí |
| `watcher.credentialConfigured` | `true` = achou a credencial no `.env` |
| `watcher.baselineAt` | preenchido = ponto de partida registrado |
| `summary.up` / `down` | alvos no ar / fora do ar agora |
| `sources.auditedCollections` | coleções de auditoria observadas (Fase 3) |
| `sources.authFailureLogs` | `false` = falhas de login **não** cobertas (precisa Cloud Logging) |
| `events` | histórico recente (cadastros, aprovações, papéis, ações admin) |
| `notifications.unread` | não lidas agora no feed consolidado (Fase 4) |
| `items` | feed: incidentes do monitor + eventos do vigia, do mais recente ao mais antigo |

Forçar uma verificação agora (não altera nada):

```bash
curl -s -X POST http://127.0.0.1:3400/api/monitor/check
curl -s -X POST http://127.0.0.1:3400/api/watcher/check
curl -s -X POST http://127.0.0.1:3400/api/notifications/refresh
```

---

## 4. Onde ficam os registros

- `monitor/monitor.log` — disponibilidade (quedas, recuperações).
- `watcher/watcher.log` — cadastros, aprovações, mudanças de papel.
- `notifications/notifications.log` — itens de alta prioridade do feed (Fase 4).
- `monitor/state.json`, `watcher/state.json`, `notifications/state.json` — último estado conhecido (runtime).

---

## 5. E-mail de alerta (opcional)

Preencha no `.env` e reinicie:

```
MONITOR_ALERT_EMAIL_TO=seu@email.com
SMTP_HOST=smtp.seuprovedor.com
SMTP_PORT=587
SMTP_USER=...
SMTP_PASS=...
SMTP_FROM=...
```

Sem SMTP, os alertas continuam aparecendo no log e em `/api/*/status`.

---

## 6. Painel admin do Ajeita Aí

O alvo `ajeitaai-admin` está **desativado** (URL pública não confirmada).
Ao confirmar a URL, ative assim:

```bash
curl -s -X PUT http://127.0.0.1:3400/api/monitor/targets \
  -H 'Content-Type: application/json' \
  -d '{"targets":[
    {"id":"ajeitaai-api-health","name":"Ajeita Aí · API /health","url":"https://ajeitaai-api.onrender.com/health","expectJsonOk":true,"enabled":true},
    {"id":"ajeitaai-web","name":"Ajeita Aí · site público","url":"https://ajeitaai.onrender.com","enabled":true},
    {"id":"ajeitaai-admin","name":"Ajeita Aí · painel admin","url":"https://URL-DO-ADMIN","enabled":true}
  ]}'
```

---

## 7. Problemas comuns

- **Porta 3400 fechada / `running:false`** → serviço não subiu. Veja `server.log` e repita o passo 1.
- **`watcher.connected:false`** → credencial ausente/ inválida. Confira o caminho no `.env`
  e se a conta tem `Datastore Viewer`.
- **`stale:true` com `running:true`** → o loop travou; reinicie com `kickstart -k`.
- **Nada rodando após reiniciar o Mac** → repita o passo 1 (o `bootstrap` é por sessão).

---

## 8. O que o vigia observa hoje

**Fase 2 — cadastros e permissões**
- Novos usuários, novos cadastros profissionais, perfis publicados.
- KYC e verificação de identidade: pendências (aguardando aprovação) e decisões.
- Novas concessões de papel `admin`/`moderador` (alerta alto).

**Fase 3 — auditoria administrativa (somente leitura)**
- `admin_audit_logs` — cada ação administrativa (arquivamento, campanhas, configurações,
  suporte, expurgo). Ações de risco (expurgo, alteração de configurações/planos) vêm como **prioridade alta**.
- `identity_audit_logs` — submit/aprovação/rejeição/reenvio/**revogação**/expurgo de identidade.
- `account_deletion_logs` — exclusões de conta.
- `referral_audit_logs` — auditoria de indicações.

## 9. Central de Notificações (Fase 4)

Um **único feed** reúne o que o monitor e o vigia detectam, sem duplicar e sem escrever nas fontes.

- No painel (`http://127.0.0.1:3400`), clique no **sino** no cabeçalho. O número vermelho é o total de não lidas.
- Filtros no modal: **Tudo**, **Não lidas**, **Alta prioridade**. Clicar num item marca-o como lido.
- Itens de alta prioridade (alto/crítico) disparam um **aviso no painel** quando chegam.
- Endpoints (leitura + marcação):
  - `GET /api/notifications` — feed + resumo (aceita `limit`, `unread=1`, `minSeverity`, `source=monitor|watcher`).
  - `POST /api/notifications/read` — marca lidas (`{"ids":[...]}` ou `{"all":true}`).
  - `POST /api/notifications/refresh` — força uma consolidação agora.
- Configuração no `.env`: `NOTIFICATIONS_ENABLED`, `NOTIFICATIONS_REFRESH_MS` (intervalo de consolidação),
  `NOTIFICATIONS_MAX` (tamanho máximo do feed). **É pull-only**: lê monitor e vigia, nunca os altera.

## 10. Limites conhecidos

- **Falhas de autenticação** e **acessos suspeitos de login** **não** estão no Firestore;
  exigem **Cloud Logging** (`roles/logging.viewer`). Há suporte **opcional e dormente**
  para isso: fica **desligado** por padrão e só roda se você definir
  `CLOUDLOG_ENABLED=true`, instalar a lib (`npm i @google-cloud/logging`) e a credencial
  tiver `roles/logging.viewer`. Enquanto desligado, aparece como
  `sources.authFailureLogs:false`. O filtro (`CLOUDLOG_FILTER`) é conservador por padrão e
  **precisa ser validado contra os logs reais** antes de confiar nos alertas — o vigia
  sinaliza o evento para **revisão**, sem afirmar que se trata de falha de login.
- O vigia é **somente leitura**; nunca grava, altera ou apaga nada no Ajeita Aí.
- Correções só acontecem com **autorização** do proprietário (branch → testes → aprovação).
