/* ============================================================================
   TIAgente OS · Central de Inteligência — cliente
   ----------------------------------------------------------------------------
   Reaproveita 100% da arquitetura existente:
     - WebSocket único em `${ws|wss}://<host>/ws` (mesmo protocolo da IDE/SPA)
     - Eventos reais: session:ready, message:user, message:ai:delta, agent:*,
       tool:call/result, file:changed, file:tree:refresh, brain:*,
       orch:internet_authorization_requested, internet:grant_ack,
       config:updated, project:*, error
     - REST: /api/status, /api/brain/status, /api/projects, /api/files,
       /api/files/read, /api/upload, /api/memoria/*, /api/n8n/*
   Nada é inventado: painéis só exibem dados medidos ou "indisponível".
   ========================================================================== */
(function () {
  "use strict";

  var KA_MS = 15000;
  var LS = "tiagente.central.v1";

  /* --------------------------------------------------------------- ícones */
  var ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>',
    flag: '<path d="M5 21V4"/><path d="M5 4h11l-1.6 4L16 12H5"/>',
    brain: '<path d="M9.5 4A3 3 0 0 0 7 7a3 3 0 0 0-.8 5.7A3 3 0 0 0 8 18a3 3 0 0 0 4 1V4.6A2.5 2.5 0 0 0 9.5 4Z"/><path d="M14.5 4A3 3 0 0 1 17 7a3 3 0 0 1 .8 5.7A3 3 0 0 1 16 18a3 3 0 0 1-4 1"/>',
    wrench: '<path d="M14.7 6.3a4.2 4.2 0 0 1 5.6 5.6l-2.2-.6-1.4 1.4.6 2.2-6.9-6.9 2.2.6 1.4-1.4Z"/><path d="m9.8 11.2-6 6a2 2 0 0 0 2.8 2.8l6-6"/>',
    bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    pulse: '<path d="M3 12h4l2-6 4 12 2-6h6"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M4.9 4.9l2.1 2.1m10 10 2.1 2.1M2 12h3m14 0h3M4.9 19.1l2.1-2.1m10-10 2.1-2.1"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.2a2.4 2.4 0 1 1 3.4 2.2c-.7.4-1 .9-1 1.7"/><circle cx="12" cy="16.6" r=".7" fill="currentColor"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.8 2.6 15.2 0 18M12 3c-2.6 2.8-2.6 15.2 0 18"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/>',
    chart: '<path d="M4 20V4"/><path d="M4 20h16"/><path d="M8 17v-5M12 17V8M16 17v-3"/>',
    play: '<path d="M7 4.5v15l13-7.5Z"/>',
    map: '<path d="M9 3 3 5v16l6-2 6 2 6-2V3l-6 2-6-2Z"/><path d="M9 3v16M15 5v16"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    chevronsLeft: '<path d="M11 7 6 12l5 5M18 7l-5 5 5 5"/>',
    chevronsRight: '<path d="m13 7 5 5-5 5M6 7l5 5-5 5"/>',
    bell: '<path d="M6 9a6 6 0 1 1 12 0c0 5 2 6 2 6H4s2-1 2-6Z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
    users: '<circle cx="9" cy="8" r="3"/><path d="M3 19a6 6 0 0 1 12 0"/><path d="M16 5.5a3 3 0 0 1 0 5.8"/><path d="M17.5 19a6 6 0 0 0-3-5.2"/>',
    sliders: '<path d="M6 4v16M12 4v16M18 4v16"/><circle cx="6" cy="9" r="2"/><circle cx="12" cy="15" r="2"/><circle cx="18" cy="7" r="2"/>',
    paperclip: '<path d="M9 12.5V7a3 3 0 0 1 6 0v9a4 4 0 0 1-8 0V8"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4"/>',
    send: '<path d="M4 12 20 5l-7 15-2.4-6L4 12Z"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.4 5.7"/><path d="M20 5v6h-6"/>',
    eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>',
    download: '<path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/>',
    external: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    shield: '<path d="M12 3 5 6v5c0 5 3.5 8 7 10 3.5-2 7-5 7-10V6l-7-3Z"/>',
    check: '<path d="m5 13 4 4 10-10"/>',
    dot: '<circle cx="12" cy="12" r="3.5" fill="currentColor"/>',
    spark: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/>',
    pause: '<rect x="7" y="5" width="3.5" height="14" rx="1"/><rect x="13.5" y="5" width="3.5" height="14" rx="1"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>'
  };
  function svg(name) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || ICONS.dot) + '</svg>';
  }

  /* --------------------------------------------------------------- helpers */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function fmtTime(ts) {
    if (!ts) return "";
    var d = new Date(ts);
    return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2) +
      ":" + ("0" + d.getSeconds()).slice(-2);
  }
  function fmtSize(n) {
    n = Number(n);
    if (!isFinite(n) || n < 0) return "—";
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    return (n / (1024 * 1024)).toFixed(2) + " MB";
  }
  function fmtDur(ms) {
    ms = Math.max(0, Number(ms) || 0);
    var s = Math.floor(ms / 1000);
    if (s < 60) return s + "s";
    var m = Math.floor(s / 60);
    if (m < 60) return m + "min " + (s % 60) + "s";
    return Math.floor(m / 60) + "h " + (m % 60) + "min";
  }
  function fmtClock(ms) {
    ms = Math.max(0, Number(ms) || 0);
    var s = Math.floor(ms / 1000);
    var h = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    return ("0" + h).slice(-2) + ":" + ("0" + mm).slice(-2) + ":" + ("0" + ss).slice(-2);
  }
  function fmtMMSS(ms) {
    ms = Math.max(0, Number(ms) || 0);
    var s = Math.floor(ms / 1000);
    return ("0" + Math.floor(s / 60)).slice(-2) + ":" + ("0" + (s % 60)).slice(-2);
  }
  // Renderização leve e segura de texto do modelo (escapa sempre antes).
  function rich(text) {
    var out = esc(text);
    out = out.replace(/```([\s\S]*?)```/g, function (_a, code) {
      return "<pre><code>" + code.replace(/^\n/, "") + "</code></pre>";
    });
    out = out.replace(/`([^`\n]+)`/g, "<code>$1</code>");
    out = out.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    return out;
  }
  function api(path, opts) {
    return fetch(path, opts).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: "resposta inválida" }; });
    }).catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
  }

  /* ---------------------------------------------------------------- estado */
  var state = {
    ws: null, connected: false, backoff: 2000, ka: null,
    sessionId: null, project: null, model: null, provider: null,
    mode: null, agentState: "idle", pipeline: null,
    view: "inicio", pendingUserEcho: 0, thinkingEl: null,
    // nearBottom começa falso: ao abrir, a página fica no topo (painel de missão
    // visível). Só rola automaticamente se o usuário já estiver no fim da conversa.
    msgEls: {}, nearBottom: false,
    mission: null, missions: [],
    timeline: [], notifications: [], unread: 0,
    deliveries: [], filesTree: [], toolsUsed: [], memItems: [],
    brain: null, status: null, memoria: null, n8n: null, projects: [],
    agents: [], agentIds: [], delegation: null, toolRegistry: null,
    cieThought: null, ciePlan: null, ownerPending: null,
    providers: null, providerRoute: null, security: null, proactive: null,
    memoryTypes: null, memoryRecall: null,
    attachments: [], listening: false, startedAt: Date.now()
  };

  /* ---------------------------------------------------------------- WS */
  function connEl() { return $("#conn-state"); }
  // Rótulos derivados do estado real da conexão (nada é inventado).
  var CONN_TITLE = { online: "Sistema Online", busy: "Conectando…", off: "Desconectado" };
  var CONN_SB = { online: "Conectado", busy: "Conectando…", off: "Offline" };
  function setConn(kind, detail) {
    var c = connEl();
    if (c) {
      c.classList.remove("is-online", "is-busy", "is-off");
      if (kind) c.classList.add("is-" + kind);
      var l = c.querySelector(".conn-label");
      if (l) l.textContent = CONN_TITLE[kind] || "—";
      var s = c.querySelector("#conn-sub");
      if (s) s.textContent = detail || "";
    }
    var sbConn = $("#sb-conn");
    if (sbConn) sbConn.textContent = CONN_SB[kind] || "—";
    var dot = $("#sb-dot");
    if (dot) {
      dot.classList.remove("is-online", "is-busy", "is-off");
      if (kind) dot.classList.add("is-" + kind);
    }
  }
  function send(obj) {
    if (!state.ws || state.ws.readyState !== 1) return false;
    try { state.ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; }
  }
  function connect() {
    if (state.ws && (state.ws.readyState === 0 || state.ws.readyState === 1)) return;
    setConn("busy", "Estabelecendo conexão…");
    var proto = location.protocol === "https:" ? "wss" : "ws";
    var ws;
    try { ws = new WebSocket(proto + "://" + location.host + "/ws"); }
    catch (e) { setTimeout(connect, state.backoff); return; }
    state.ws = ws;

    ws.addEventListener("open", function () {
      state.connected = true;
      state.backoff = 2000;
      setConn("online", "Tudo funcionando bem!");
      clearInterval(state.ka);
      state.ka = setInterval(function () {
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "keepalive", t: Date.now() }));
      }, KA_MS);

      var saved = load();
      var project = state.project || saved.project || "default";
      var sid = saved.sessions && saved.sessions[project];
      if (sid) send({ type: "session:resume", sessionId: sid, project: project });
      else send({ type: "session:new", project: project });
    });

    ws.addEventListener("message", function (ev) {
      var msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg || !msg.type) return;
      try { onEvent(msg.type, msg.data || {}); } catch (e) { console.warn("[central] handler", msg.type, e); }
    });

    ws.addEventListener("close", function () {
      state.connected = false;
      clearInterval(state.ka);
      setConn("off", "Conexão perdida · reconectando…");
      var d = state.backoff;
      state.backoff = Math.min(state.backoff * 2, 20000);
      setTimeout(connect, d);
    });
    ws.addEventListener("error", function () { setConn("off", "Erro de conexão"); });
  }

  /* --------------------------------------------------- persistência local */
  function load() {
    try { return JSON.parse(localStorage.getItem(LS) || "{}") || {}; } catch (e) { return {}; }
  }
  function save(patch) {
    var o = load();
    Object.assign(o, patch || {});
    try { localStorage.setItem(LS, JSON.stringify(o)); } catch (e) {}
  }
  function rememberSession() {
    if (!state.sessionId || !state.project) return;
    var o = load();
    o.project = state.project;
    o.sessions = o.sessions || {};
    o.sessions[state.project] = state.sessionId;
    try { localStorage.setItem(LS, JSON.stringify(o)); } catch (e) {}
  }

  /* ---------------------------------------------------------- timeline/notif */
  function pushTimeline(level, text) {
    state.timeline.unshift({ level: level || "info", text: text, ts: Date.now() });
    if (state.timeline.length > 200) state.timeline.length = 200;
    renderTimeline();
  }
  function notify(text, level) {
    state.notifications.unshift({ text: text, level: level || "info", ts: Date.now() });
    if (state.notifications.length > 60) state.notifications.length = 60;
    state.unread++;
    renderNotifBadge();
    if (!$("#notif-panel").hidden) renderNotifPanel();
  }
  function toast(text, level) {
    var box = $("#toasts");
    var t = document.createElement("div");
    t.className = "toast " + (level || "");
    t.innerHTML = '<img class="mascot" src="mascot.svg" alt="">' +
      '<div><div>' + esc(text) + '</div><time style="display:block;font-size:11px;color:var(--dim)">' +
      fmtTime(Date.now()) + '</time></div>';
    box.appendChild(t);
    setTimeout(function () {
      t.style.transition = "opacity .3s";
      t.style.opacity = "0";
      setTimeout(function () { t.remove(); }, 320);
    }, 5200);
  }
  function renderNotifBadge() {
    var b = $(".notif-btn .badge");
    if (state.unread > 0) {
      if (!b) { b = document.createElement("span"); b.className = "badge"; $(".notif-btn").appendChild(b); }
      b.textContent = state.unread > 99 ? "99+" : String(state.unread);
    } else if (b) b.remove();
  }
  function renderNotifPanel() {
    var p = $("#notif-panel");
    if (!state.notifications.length) {
      p.innerHTML = "<h3>Notificações</h3><div class='notif-item'>Nada por aqui ainda.</div>";
      return;
    }
    p.innerHTML = "<h3>Notificações</h3>" + state.notifications.map(function (n) {
      return "<div class='notif-item'>" + esc(n.text) + "<time>" + fmtTime(n.ts) + "</time></div>";
    }).join("");
  }

  /* --------------------------------------------------------------- chips */
  function chip(name, level, text) {
    var c = $('.chip[data-chip="' + name + '"]');
    if (!c) return;
    c.classList.remove("ok", "warn", "off", "wait");
    if (level) c.classList.add(level);
    var b = c.querySelector("b");
    if (b && text != null) b.textContent = text;
  }
  function setModelChip(provider, model) {
    var parts = [];
    if (provider) parts.push(provider);
    if (model) parts.push(model);
    var label = parts.length ? parts.join(" · ") : "—";
    var nameEl = $("#model-name");
    if (nameEl) nameEl.textContent = label;
    else { var chipEl = $("#model-chip"); if (chipEl) chipEl.textContent = label; }
    var el = $("#model-chip");
    if (el) el.title = "Provedor e modelo de IA atual" + (parts.length ? ": " + parts.join(" / ") : "");
  }

  /* --------------------------------------------------------------- stream */
  function streamEl() { return $("#stream"); }
  function addRow(cls, html, id) {
    var row = document.createElement("div");
    row.className = "msg " + cls;
    if (id) row.dataset.mid = id;
    row.innerHTML = html;
    streamEl().appendChild(row);
    if (state.nearBottom) scrollDown();
    return row;
  }
  function scrollDown() {
    var v = $(".views");
    if (v) v.scrollTop = v.scrollHeight;
  }
  function sysMsg(text) { addRow("sys", esc(text)); }
  function thinking(label) {
    clearThinking();
    var row = document.createElement("div");
    row.className = "thinking";
    row.innerHTML = '<img class="mascot" src="mascot.svg" alt="">' + esc(label || "Trabalhando…");
    streamEl().appendChild(row);
    state.thinkingEl = row;
    if (state.nearBottom) scrollDown();
  }
  function clearThinking() {
    if (state.thinkingEl) { state.thinkingEl.remove(); state.thinkingEl = null; }
  }
  function userMsg(text) {
    addRow("user", esc(text));
    pushTimeline("info", "Você: " + String(text).slice(0, 80));
  }
  function aiDelta(d) {
    clearThinking();
    var id = d.id || "ai";
    var row = state.msgEls[id];
    if (!row && d.done && !d.text) return;
    if (!row) {
      row = document.createElement("div");
      row.className = "msg ai";
      row.dataset.mid = id;
      streamEl().appendChild(row);
      state.msgEls[id] = row;
    }
    var meta = "";
    if (d.done && (d.provider || d.model)) {
      var u = d.usage || {};
      meta = '<span class="meta">' + esc([d.provider, d.model].filter(Boolean).join(" · ")) +
        (u.tokensIn || u.tokensOut ? ' · ' + (u.tokensIn || 0) + '↑ ' + (u.tokensOut || 0) + '↓' : "") + '</span>';
    }
    row.innerHTML = rich(d.text || "") + meta;
    if (d.done) {
      delete state.msgEls[id];
      if (!state.mission || state.mission.state !== "running") clearThinking();
    }
    if (state.nearBottom) scrollDown();
    if (d.provider || d.model) setModelChip(d.provider, d.model);
  }

  /* ------------------------------------------------------------- missões */
  function newMission(objective) {
    return {
      id: "m_" + Date.now().toString(36),
      objective: objective || "(sem texto)",
      startedAt: Date.now(), endedAt: null, state: "running",
      stepNum: 0, stepMax: 0, progCur: 0, progTot: 0,
      plan: [], planDone: 0, planTotal: 0,
      tools: [], files: [], errors: [], notes: [],
      provider: null, model: null,
      evidence: { received: false, planned: false, executed: false, verified: false, finished: false }
    };
  }
  function startMission(objective) {
    if (state.mission && !state.mission.endedAt) {
      state.mission.endedAt = Date.now();
      state.mission.state = "stopped";
    }
    var m = newMission(objective);
    state.mission = m;
    state.missions.unshift(m);
    if (state.missions.length > 20) state.missions.length = 20;
    pushTimeline("info", "Missão iniciada: " + String(objective).slice(0, 80));
    renderMissions(); renderRecent(); renderInspector();
    return m;
  }
  function endMission(reason) {
    var m = state.mission;
    if (!m || m.endedAt) return;
    m.endedAt = Date.now();
    m.evidence.finished = true;
    m.evidence.verified = true;
    m.state = (reason === "finished") ? "done"
      : (reason === "aborted" || reason === "new_run_abort_old" || reason === "user_stop" || reason === "max_steps") ? "stopped"
      : "error";
    pushTimeline(m.state === "done" ? "ok" : (m.state === "error" ? "err" : "warn"),
      "Missão finalizada (" + reason + ")");
    if (m.state === "done") notify("Missão concluída: " + String(m.objective).slice(0, 60), "ok");
    if (m.state === "error") notify("Missão terminou com erro: " + reason, "err");
    clearThinking();
    renderMissions(); renderRecent(); renderInspector(); updateRunButtons();
  }
  var PHASES = [
    { key: "received", label: "Entendendo o objetivo", desc: "Analisando sua solicitação" },
    { key: "planned", label: "Planejando a solução", desc: "Criando o plano de execução" },
    { key: "executed", label: "Executando as ações", desc: "Executando as etapas planejadas" },
    { key: "verified", label: "Verificando resultados", desc: "Conferindo a qualidade" },
    { key: "finished", label: "Finalizando a missão", desc: "Preparando o resultado" }
  ];
  function phaseStatuses(m) {
    var ev = m.evidence;
    var active = m.state === "running" || m.state === "paused";
    var out = [];
    PHASES.forEach(function (p, i) {
      var st = "pending";
      if (ev[p.key]) st = "done";
      else if (active) {
        var prevDone = i === 0 || ev[PHASES[i - 1].key];
        if (prevDone && !ev[p.key]) st = "cur";
      }
      out.push({ label: p.label, desc: p.desc, status: st });
    });
    // somente uma fase "cur" por vez
    var seenCur = false;
    out.forEach(function (s) { if (s.status === "cur") { if (seenCur) s.status = "pending"; else seenCur = true; } });
    return out;
  }
  function stateLabel(s) {
    return { idle: "pronto", running: "executando", paused: "pausado", stopped: "parado" }[s] || s;
  }
  function missionStateLabel(s) {
    return { running: "Em execução", paused: "Pausada", stopped: "Interrompida", done: "Concluída", error: "Erro" }[s] || s;
  }
  function missionCard(m) {
    var isActive = state.mission && state.mission.id === m.id && m.state === "running";
    var dur = (m.endedAt || Date.now()) - m.startedAt;
    var steps = phaseStatuses(m);
    // Progresso SOMENTE com números reais do backend (agent:progress / agent:step).
    var prog = "";
    if (m.progTot > 0) {
      var pct = Math.min(100, Math.round((m.progCur / m.progTot) * 100));
      prog = '<div class="progress"><i style="width:' + pct + '%"></i></div>' +
        '<div class="mission-metrics"><span>Progresso <b>' + pct + '%</b> (' + m.progCur + '/' + m.progTot + ')</span></div>';
    } else if (m.stepMax > 0) {
      var pct2 = Math.min(100, Math.round((m.stepNum / m.stepMax) * 100));
      prog = '<div class="progress"><i style="width:' + pct2 + '%"></i></div>' +
        '<div class="mission-metrics"><span>Passo <b>' + m.stepNum + '/' + m.stepMax + '</b></span></div>';
    }
    var planHtml = "";
    if (m.plan && m.plan.length) {
      planHtml = '<ul class="steps">' + m.plan.slice(0, 12).map(function (s, i) {
        var cls = i < m.planDone ? "done" : (i === m.planDone ? "cur" : "");
        return '<li class="' + cls + '"><span class="mark">' + (i < m.planDone ? "✓" : (i + 1)) + '</span>' +
          '<span>' + esc(s.title) + (s.desc && s.desc !== s.title ? ' <span style="color:var(--dim)">— ' + esc(s.desc) + '</span>' : '') + '</span></li>';
      }).join("") + '</ul>';
    } else {
      planHtml = '<ul class="steps">' + steps.map(function (s) {
        var cls = s.status === "done" ? "done" : (s.status === "cur" ? "cur" : "");
        var mk = s.status === "done" ? "✓" : "•";
        return '<li class="' + cls + '"><span class="mark">' + mk + '</span><span>' + esc(s.label) + '</span></li>';
      }).join("") + '</ul>';
    }
    var tools = m.tools.length ? '<div class="mission-tools">' +
      m.tools.slice(0, 14).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join("") + '</div>' : "";
    var filesInfo = m.files.length ? '<div class="mission-metrics"><span>Arquivos <b>' + m.files.length + '</b></span></div>' : "";
    var err = m.errors.length ? '<div class="mission-metrics"><span style="color:var(--red)">Erros <b>' + m.errors.length + '</b> — ' +
      esc(m.errors[m.errors.length - 1]).slice(0, 140) + '</span></div>' : "";
    return '<article class="mission-card' + (isActive ? " is-active" : "") + '">' +
      '<div class="mission-top">' +
      '<img class="mascot' + (isActive ? " is-thinking" : "") + '" src="mascot.svg" alt="">' +
      '<div style="min-width:0"><div class="mission-title">' + esc(String(m.objective).slice(0, 90)) + '</div>' +
      '<div class="mission-obj">Objetivo da missão · iniciada ' + fmtTime(m.startedAt) + '</div></div>' +
      '<span class="mission-state ' + m.state + '">' + missionStateLabel(m.state) + '</span></div>' +
      '<div class="mission-metrics">' +
      '<span>Tempo <b>' + fmtDur(dur) + '</b></span>' +
      (m.stepMax ? '<span>Etapa <b>' + m.stepNum + '/' + m.stepMax + '</b></span>' : '') +
      (m.planTotal ? '<span>Plano <b>' + m.planDone + '/' + m.planTotal + '</b></span>' : '') +
      (m.provider ? '<span>Modelo <b>' + esc(m.provider) + '</b></span>' : '') +
      (isActive ? '<span><b>' + m.tools.length + '</b> ferramenta(s)</span>' : '') +
      '</div>' + prog + filesInfo + err + planHtml + tools +
      '<div class="file-actions" style="margin-top:12px">' +
      '<button class="ghost-btn" data-action="mission-details" data-mid="' + m.id + '">Ver detalhes</button>' +
      '</div></article>';
  }
  // Painel de missão do Início: estrutura completa sempre visível (5 fases +
  // progresso geral + status reais). Nenhum valor é inventado: quando não há
  // missão ou medição, exibe "—"/"Aguardando".
  function railIcon(status) {
    return status === "done" ? "check" : (status === "cur" ? "play" : "dot");
  }
  function renderMissionPanel() {
    var m = state.mission;
    var steps = m ? phaseStatuses(m) : PHASES.map(function (p) {
      return { label: p.label, desc: p.desc, status: "pending" };
    });

    var rail = $("#phase-rail");
    if (rail) {
      rail.innerHTML = steps.map(function (s) {
        return '<li class="' + s.status + '">' +
          '<span class="ph-ico ico" data-icon="' + railIcon(s.status) + '" aria-hidden="true"></span>' +
          '<div class="ph-text"><b>' + esc(s.label) + '</b><small>' + esc(s.desc) + '</small></div>' +
          '</li>';
      }).join("");
    }

    // Progresso geral — somente números informados pelo backend.
    var pct = null, note;
    if (!m) {
      note = "Nenhuma missão em execução. Envie um comando no campo acima.";
    } else if (m.progTot > 0) {
      pct = Math.min(100, Math.round((m.progCur / m.progTot) * 100));
      note = "Progresso real informado pelo agente: " + m.progCur + " de " + m.progTot + ".";
    } else if (m.stepMax > 0) {
      pct = Math.min(100, Math.round((m.stepNum / m.stepMax) * 100));
      note = "Passo " + m.stepNum + " de " + m.stepMax + " informado pelo agente.";
    } else {
      note = "Missão em andamento: " + String(m.objective).slice(0, 140);
    }
    var pe = $("#prog-pct");
    if (pe) pe.textContent = pct == null ? "—" : pct + "%";
    var pb = $("#prog-bar");
    if (pb) pb.style.width = (pct == null ? 0 : Math.max(2, pct)) + "%";
    var ne = $("#mission-note");
    if (ne) ne.textContent = note;

    // Linhas de status — cada uma vem de um sinal real já carregado.
    var checks = $("#mission-checks");
    if (checks) {
      var tools = (state.brain && state.brain.tools) || {};
      var mem = (state.memoria && state.memoria.data) || {};
      var doneCount = steps.filter(function (s) { return s.status === "done"; }).length;
      var rows = [
        { t: "Internet", v: tools.internetEnabled ? "autorizada" : "desabilitada", k: tools.internetEnabled ? "ok" : "off" },
        { t: "Fases concluídas", v: doneCount + " de " + steps.length, k: doneCount === steps.length && m ? "ok" : "warn" },
        { t: "Memória", v: (typeof mem.total === "number" ? mem.total + " registro(s)" : "—"), k: typeof mem.total === "number" ? "ok" : "off" },
        { t: "Provedor", v: (m && m.provider) || state.model || "—", k: (m && m.provider) || state.model ? "ok" : "off" }
      ];
      checks.innerHTML = rows.map(function (r) {
        return '<li class="' + r.k + '"><span class="ck ico" data-icon="' + (r.k === "ok" ? "check" : (r.k === "off" ? "x" : "dot")) + '" aria-hidden="true"></span>' +
          '<span class="ck-t">' + esc(r.t) + '</span><span class="ck-v">' + esc(String(r.v)) + '</span></li>';
      }).join("");
      injectIcons();
    }
  }
  function renderMissions() {
    renderMissionPanel();
    var full = $("#mission-board-full");
    if (full) {
      full.innerHTML = state.missions.length
        ? state.missions.map(missionCard).join("")
        : '<div class="empty">Nenhuma missão ainda. Envie um comando no campo acima.</div>';
    }
    renderDashMission();
  }
  function renderDashMission() {
    var m = state.mission;
    var titleEl = $("#dash-mission-title");
    if (titleEl) titleEl.textContent = m ? String(m.objective).slice(0, 80) : "Nenhuma missão em execução";
    var stateEl = $("#dash-mission-state");
    if (stateEl) {
      stateEl.textContent = m ? missionStateLabel(m.state) : "Aguardando";
      stateEl.className = "mission-state " + (m ? m.state : "");
    }
    updateDashTimer();
  }
  function updateDashTimer() {
    var el = $("#dash-mission-time");
    if (!el) return;
    var m = state.mission;
    el.textContent = m ? fmtMMSS((m.endedAt || Date.now()) - m.startedAt) : "00:00";
  }
  function tick() {
    updateDashTimer();
    var up = $("#sb-uptime");
    if (up) up.textContent = fmtClock(Date.now() - state.startedAt);
  }
  function renderRecent() {
    var box = $("#recent-missions");
    if (!box) return;
    if (!state.missions.length) { box.innerHTML = '<div class="recent-empty">Sem missões recentes.</div>'; return; }
    box.innerHTML = state.missions.slice(0, 5).map(function (m) {
      var dur = (m.endedAt || Date.now()) - m.startedAt;
      return '<button class="recent-item" data-action="goto-mission" data-mid="' + m.id + '">' +
        '<span class="ri-title">' + esc(String(m.objective).slice(0, 34)) + '</span>' +
        '<span class="ri-meta">' + esc(missionStateLabel(m.state)) + ' · ' + fmtDur(dur) + '</span></button>';
    }).join("");
  }
  function updateRunButtons() {
    var active = !!(state.mission && !state.mission.endedAt);
    var running = active && state.mission.state === "running";
    var paused = active && state.mission.state === "paused";
    $$('[data-action="mission-pause"]').forEach(function (b) { b.hidden = !running; b.disabled = !running; });
    $$('[data-action="mission-resume"]').forEach(function (b) { b.hidden = !paused; b.disabled = !paused; });
    $$('[data-action="mission-stop"]').forEach(function (b) { b.hidden = !active; b.disabled = !active; });
    var sb = $("#stop-btn");
    if (sb) sb.hidden = !active;
  }

  /* --------------------------------------------------------------- results */
  function renderDeliveries() {
    var box = $("#results");
    if (!box) return;
    if (!state.deliveries.length) {
      box.innerHTML = '<div class="empty">Nenhum arquivo criado nesta sessão ainda.</div>';
      return;
    }
    box.innerHTML = state.deliveries.slice(0, 24).map(function (f) {
      return '<div class="result-card">' +
        '<div class="file-name">' + esc(f.path) + '</div>' +
        '<div class="file-meta">' + esc(f.action || "alterado") + (f.size != null ? " · " + fmtSize(f.size) : "") +
        ' · ' + fmtTime(f.ts) + '</div>' +
        '<div class="file-actions">' +
        '<button class="ghost-btn" data-action="view-file" data-path="' + esc(f.path) + '">' + svg("eye") + ' Ver</button>' +
        '<button class="ghost-btn" data-action="download-file" data-path="' + esc(f.path) + '">Baixar</button>' +
        (f.url ? '<a class="ghost-btn" href="' + esc(f.url) + '" target="_blank" rel="noopener">Abrir</a>' : '') +
        '</div></div>';
    }).join("");
  }
  function fileRow(f, actions) {
    var meta = (f.type === "dir" ? "pasta" : fmtSize(f.size)) + (f.mtimeMs ? " · " + fmtTime(f.mtimeMs) : "");
    return '<div class="file-row"><span class="fname">' + esc(f.path || f.name) + '</span>' +
      '<span class="fmeta">' + meta + '</span><span class="facts">' +
      (f.type === "dir" ? "" : (actions || "")) + '</span></div>';
  }
  function renderFiles() {
    var box = $("#files-list");
    if (!box) return;
    if (!state.filesTree.length) { box.innerHTML = '<div class="empty">Nenhum arquivo no projeto.</div>'; return; }
    var flat = [];
    (function walk(list) {
      list.forEach(function (n) {
        flat.push(n);
        if (n.children && n.children.length) walk(n.children);
      });
    })(state.filesTree);
    box.innerHTML = flat.slice(0, 300).map(function (f) { return fileRow(f, fileActions(f)); }).join("");
  }
  function fileActions(f) {
    return '<button class="ghost-btn" data-action="view-file" data-path="' + esc(f.path) + '">Ver</button> ' +
      '<button class="ghost-btn" data-action="download-file" data-path="' + esc(f.path) + '">Baixar</button>';
  }
  function viewFile(path) {
    api("/api/files/read?project=" + encodeURIComponent(state.project || "default") + "&path=" + encodeURIComponent(path))
      .then(function (r) {
        if (!r || r.ok === false) { toast("Não foi possível ler " + path + ": " + (r && r.error || "erro"), "err"); return; }
        openModal(path, "<pre><code>" + esc(String(r.content || "").slice(0, 200000)) + "</code></pre>");
      });
  }
  function downloadFile(path) {
    api("/api/files/read?project=" + encodeURIComponent(state.project || "default") + "&path=" + encodeURIComponent(path))
      .then(function (r) {
        if (!r || r.ok === false) { toast("Falha ao baixar " + path, "err"); return; }
        var blob = new Blob([String(r.content || "")], { type: "text/plain;charset=utf-8" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = String(path).split("/").pop() || "arquivo.txt";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      });
  }

  /* --------------------------------------------------------------- timeline */
  function renderTimeline() {
    var html = state.timeline.slice(0, 80).map(function (t) {
      var cls = t.level === "ok" ? "ok" : (t.level === "err" ? "err" : (t.level === "warn" ? "warn" : ""));
      return '<li class="' + cls + '">' + esc(t.text) + '<time>' + fmtTime(t.ts) + '</time></li>';
    }).join("");
    ["#timeline", "#timeline-full"].forEach(function (sel) {
      var el = $(sel);
      if (!el) return;
      el.innerHTML = html || '<li>Nenhuma atividade registrada.</li>';
    });
  }

  /* --------------------------------------------------------------- inspector */
  // Métricas do painel: cada valor vem de um sinal real medido. Quando não há
  // medição, exibe "—" e a barra fica tracejada (nunca um número inventado).
  function agentMetrics() {
    var b = state.brain || {};
    var metrics = b.metrics || {};
    var m = state.mission;
    var mem = (state.memoria && state.memoria.data) || {};
    var events = b.events || [];
    var learned = events.filter(function (e) { return e.kind === "learned"; }).length;
    var out = [];

    // Raciocínio — taxa de sucesso das chamadas de IA medidas
    var rPct = null, rTxt = "—", rDesc = "sem chamadas de IA medidas";
    if (metrics.calls) {
      var okc = Math.max(0, metrics.calls - (metrics.failures || 0));
      rPct = Math.round((okc / metrics.calls) * 100);
      rTxt = rPct + "%";
      rDesc = metrics.calls + " chamada(s) · " + (metrics.failures || 0) + " falha(s) · " +
        (metrics.tokensIn || 0) + "↑ " + (metrics.tokensOut || 0) + "↓ tokens";
    }
    out.push({ label: "Raciocínio", pct: rPct, txt: rTxt, desc: rDesc });

    // Planejamento — etapas do plano real concluídas
    var pPct = null, pTxt = "—", pDesc = "sem plano ativo nesta sessão";
    if (m && m.planTotal > 0) {
      pPct = Math.round((m.planDone / m.planTotal) * 100);
      pTxt = pPct + "%"; pDesc = m.planDone + "/" + m.planTotal + " etapa(s) do plano";
    } else if (m && m.plan && m.plan.length) {
      pTxt = m.plan.length + " etapa(s)"; pDesc = "plano definido, progresso ainda não medido";
    }
    out.push({ label: "Planejamento", pct: pPct, txt: pTxt, desc: pDesc });

    // Execução — passos executados
    var ePct = null, eTxt = "—", eDesc = "sem missão ativa";
    if (m && m.stepMax > 0) {
      ePct = Math.round((m.stepNum / m.stepMax) * 100);
      eTxt = ePct + "%"; eDesc = "passo " + m.stepNum + "/" + m.stepMax;
    } else if (m && m.progTot > 0) {
      ePct = Math.round((m.progCur / m.progTot) * 100);
      eTxt = ePct + "%"; eDesc = m.progCur + "/" + m.progTot;
    } else if (m) {
      eTxt = m.tools.length + " ferramenta(s)"; eDesc = "ferramentas usadas: " + (m.tools.slice(0, 3).join(", ") || "nenhuma");
    }
    out.push({ label: "Execução", pct: ePct, txt: eTxt, desc: eDesc });

    // Aprendizado — eventos medidos no núcleo
    out.push({
      label: "Aprendizado", pct: null,
      txt: events.length ? String(learned) : "—",
      desc: events.length ? (learned + " evento(s) de aprendizado medido(s)") : "sem eventos medidos"
    });

    // Autonomia — estado real do agente + ferramentas
    var tools = b.tools || {};
    out.push({
      label: "Autonomia", pct: null,
      txt: state.connected ? stateLabel(state.agentState) : "offline",
      desc: "missão: " + (m ? missionStateLabel(m.state) : "nenhuma") + " · " +
        (b.tools ? (tools.internetEnabled ? "internet habilitada" : "internet desabilitada") : "estado de ferramentas indisponível")
    });

    // Memória — registros do serviço existente
    out.push({
      label: "Memória", pct: null,
      txt: mem.total != null ? String(mem.total) : "—",
      desc: mem.total != null ? (mem.total + " registro(s) no serviço de memória") : "serviço de memória indisponível"
    });

    return out;
  }
  function healthScore(metrics) {
    var ps = metrics.map(function (x) { return x.pct; }).filter(function (p) { return typeof p === "number"; });
    if (!ps.length) return null;
    var sum = ps.reduce(function (a, b) { return a + b; }, 0);
    return Math.round(sum / ps.length);
  }
  function renderInspector() {
    var box = $("#inspector-body");
    if (!box) return;
    var metrics = agentMetrics();
    var score = healthScore(metrics);
    var pct = score == null ? 0 : score;
    var C = 2 * Math.PI * 50;
    var off = C * (1 - pct / 100);

    var gauge = '<section class="int-gauge">' +
      '<div class="gauge-wrap">' +
      '<svg class="gauge" viewBox="0 0 120 120" role="img" aria-label="Saúde do núcleo">' +
      '<circle class="gauge-track" cx="60" cy="60" r="50"/>' +
      '<circle class="gauge-fill" cx="60" cy="60" r="50" stroke-dasharray="' + C.toFixed(2) +
      '" stroke-dashoffset="' + off.toFixed(2) + '"/>' +
      '</svg>' +
      '<div class="gauge-center"><b>' + (score == null ? "—" : score + "%") + '</b><span>Saúde do núcleo</span></div>' +
      '</div>' +
      '<div class="int-note">' +
      (score == null ? "Sem indicadores medidos suficientes nesta sessão." : "Média dos indicadores realmente medidos.") +
      '</div></section>';

    var rows = metrics.map(function (x) {
      var has = typeof x.pct === "number";
      return '<div class="metric-row" title="' + esc(x.desc) + '">' +
        '<span class="m-label">' + esc(x.label) + '</span>' +
        (has ? '<span class="m-bar"><i style="width:' + x.pct + '%"></i></span>' : '<span class="m-bar is-na"></span>') +
        '<b class="m-val' + (has ? " on" : "") + '">' + esc(x.txt) + '</b></div>';
    }).join("");

    var memItems = state.memItems.slice(0, 5).map(function (it) {
      return "<li>" + esc(it.title || it.summary || it.category || it.id || "registro") + "</li>";
    }).join("");
    var memory = '<section class="int-mem"><header>' + svg("brain") + '<b>Memória Inteligente</b></header>' +
      (memItems
        ? '<div class="int-mem-sub">Últimas consultas</div><ul class="int-mem-list">' + memItems + '</ul>'
        : '<div class="int-desc">' + (state.memoria && state.memoria.ok === false
          ? "Serviço de memória indisponível." : "Nenhuma consulta de memória registrada.") + '</div>') +
      '<button class="ghost-btn" data-action="goto-view" data-view="memoria">Ver detalhes →</button></section>';

    box.innerHTML = gauge +
      '<section class="int-metrics">' + rows + '</section>' +
      memory +
      '<button class="ghost-btn" data-action="goto-view" data-view="missoes">Ver missões →</button>';
  }

  /* --------------------------------------------------------------- memória */
  function renderMemoria() {
    var stats = $("#mem-stats"), list = $("#mem-list");
    if (!stats || !list) return;
    var d = (state.memoria && state.memoria.data) || {};
    if (!state.memoria || state.memoria.ok === false) {
      stats.innerHTML = '<div class="empty">Serviço de memória indisponível: ' +
        esc((state.memoria && state.memoria.error) || "sem resposta") + '</div>';
      list.innerHTML = "";
      return;
    }
    var counts = d.counts || {};
    var cards = Object.keys(counts).map(function (k) {
      return '<div class="stat-card"><b>' + counts[k] + '</b><span>' + esc(k) + '</span></div>';
    }).join("");
    stats.innerHTML = '<div class="stat-card"><b>' + (d.total != null ? d.total : "—") + '</b><span>registros totais</span></div>' + cards;
    if (!state.memItems.length) {
      list.innerHTML = '<div class="empty">Nenhuma memória registrada ainda.</div>';
      return;
    }
    list.innerHTML = state.memItems.slice(0, 60).map(function (it) {
      return '<div class="mem-item"><span class="cat">' + esc(it.category || "?") + '</span>' +
        '<span class="txt">' + esc(it.title || it.summary || it.id) + '</span>' +
        '<time>' + esc(it.status || "") + ' · ' + fmtTime(it.updatedAt) + '</time></div>';
    }).join("");
  }

  /* ------------------------------------------------------- ferramentas/monitor */
  var PROVIDER_LABEL = { gemini: "Gemini", groq: "Groq", mistral: "Mistral", openrouter: "OpenRouter", deepseek: "DeepSeek", cloudflare: "Cloudflare", cerebras: "Cerebras" };
  function renderTools() {
    var grid = $("#tools-grid"), usage = $("#tools-usage");
    if (!grid) return;
    var s = state.status || {};
    var usable = s.providersUsable || {};
    var keys = Object.keys(usable);
    if (!keys.length) {
      grid.innerHTML = '<div class="empty">Estado de provedores indisponível (/api/status).</div>';
    } else {
      var order = (state.brain && state.brain.provider && state.brain.provider.order) || [];
      keys.sort(function (a, b) { var ia = order.indexOf(a), ib = order.indexOf(b); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); });
      grid.innerHTML = keys.map(function (k, i) {
        var ok = !!usable[k];
        return '<div class="tool-card"><div class="row"><span>' + (i + 1) + '. ' + esc(PROVIDER_LABEL[k] || k) + '</span>' +
          '<span class="state-pill ' + (ok ? "ok" : "off") + '">' + (ok ? "disponível" : "sem credencial") + '</span></div></div>';
      }).join("");
    }
    if (!usage) return;
    if (!state.toolsUsed.length) { usage.innerHTML = '<div class="empty">Nenhuma ferramenta usada nesta sessão.</div>'; return; }
    usage.innerHTML = state.toolsUsed.slice(0, 40).map(function (t) {
      return '<div class="usage-item"><span class="tool">' + esc(t.name) + '</span>' +
        '<span class="det">' + (t.ok === true ? "ok" : t.ok === false ? "falhou" : "executando…") + '</span>' +
        '<time>' + fmtTime(t.ts) + '</time></div>';
    }).join("");
  }
  function renderMonitor() {
    var box = $("#monitor-panel");
    if (!box) return;
    var s = state.status || {}, b = state.brain || {}, m = b.metrics || {};
    var tools = b.tools || {};
    function card(label, val, pill, pillCls) {
      return '<div class="mon-card"><div class="row"><span>' + esc(label) + '</span>' +
        (pill != null ? '<span class="state-pill ' + (pillCls || "") + '">' + esc(pill) + '</span>' : '<b>' + esc(val) + '</b>') + '</div></div>';
    }
    box.innerHTML =
      card("Conexão", "", state.connected ? "online" : "offline", state.connected ? "ok" : "off") +
      card("Sessões ativas", s.sessions != null ? s.sessions : "—") +
      card("Uptime do núcleo", m.uptimeMs != null ? fmtDur(m.uptimeMs) : "—") +
      card("Chamadas de IA", m.calls != null ? m.calls : "—") +
      card("Falhas de IA", m.failures != null ? m.failures : "—") +
      card("Tokens (entrada/saída)", (m.tokensIn || 0) + " / " + (m.tokensOut || 0)) +
      card("Internet", "", tools.internetEnabled ? "habilitada" : "desabilitada", tools.internetEnabled ? "ok" : "off") +
      card("Modo de auth. internet", tools.internetAuthMode || "—") +
      card("n8n", "", tools.n8nConfigured ? "configurado" : "não configurado", tools.n8nConfigured ? "ok" : "off");
  }
  function renderConfig() {
    var box = $("#config-panel");
    if (!box) return;
    var s = state.status || {};
    var projList = (state.projects || []).map(function (p) {
      var name = typeof p === "string" ? p : (p.name || p.slug || String(p));
      var active = name === state.project;
      return '<button class="ghost-btn" data-action="switch-project" data-project="' + esc(name) + '"' +
        (active ? ' disabled' : '') + '>' + esc(name) + (active ? " ✓" : "") + '</button>';
    }).join(" ") || '<span class="recent-empty">nenhum</span>';
    var providers = Object.keys(s.providersUsable || {}).map(function (k) {
      return esc(PROVIDER_LABEL[k] || k) + ": " + (s.providersUsable[k] ? "ok" : "off");
    }).join(" · ");
    box.innerHTML =
      '<div class="cfg-card"><div class="row"><span>Projeto atual</span><b>' + esc(state.project || "—") + '</b></div>' +
      '<div class="row" style="flex-wrap:wrap;gap:6px"><span>Trocar projeto</span></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">' + projList + '</div>' +
      '<div style="display:flex;gap:6px;margin-top:10px"><input id="new-project" placeholder="novo-projeto" ' +
      'style="flex:1;background:var(--panel-2);border:1px solid var(--line);color:var(--text);border-radius:8px;padding:7px 10px">' +
      '<button class="ghost-btn" data-action="create-project">Criar</button></div></div>' +
      '<div class="cfg-card"><div class="row"><span>Sessão</span><b>' + esc(state.sessionId || "—") + '</b></div>' +
      '<div class="row"><span>Estado do agente</span><b>' + esc(stateLabel(state.agentState)) + '</b></div>' +
      '<div class="row"><span>Modelo</span><b>' + esc(state.model || "—") + '</b></div>' +
      '<div class="row"><span>Modo</span><b>' + esc(state.mode || "—") + '</b></div>' +
      '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">' +
      '<button class="ghost-btn" data-action="new-session">Nova conversa</button>' +
      '<button class="ghost-btn" data-action="refresh-status">Atualizar</button></div></div>' +
      '<div class="cfg-card"><div class="row"><span>Pipeline 3-IA</span><b>' + (s.pipeline3ia ? "ligado" : "desligado") + '</b></div>' +
      '<div class="row"><span>RC22 single-phase</span><b>' + (s.legacySinglePhase ? "sim" : "não") + '</b></div>' +
      '<div class="row"><span>Ensemble</span><b>' + esc((s.ensemble && s.ensemble.mode) || "off") + '</b></div>' +
      '<div class="row"><span>Passos máx.</span><b>' + (s.maxSteps != null ? s.maxSteps : "—") + '</b></div>' +
      '<div class="int-desc">' + esc(providers) + '</div></div>' +
      '<div class="cfg-card"><div class="row"><span>Acessos</span></div>' +
      '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">' +
      '<a class="ghost-btn" href="/tiagent-os/">Desktop TIAgente OS</a>' +
      '<a class="ghost-btn" href="/index.html">IDE TiAi</a></div></div>';
  }
  function renderN8n() {
    var box = $("#n8n-panel");
    if (!box) return;
    var d = state.n8n || {};
    if (!state.n8n || d.ok === false) {
      box.innerHTML = '<div class="empty">n8n indisponível: ' + esc(d.error || "sem resposta") + "</div>";
      return;
    }
    var st = d.status || {};
    var execs = d.executions || [];
    var head = '<div class="mon-card"><div class="row"><span>Configurado</span>' +
      '<span class="state-pill ' + (st.configured ? "ok" : "off") + '">' + (st.configured ? "sim" : "não") + '</span></div>' +
      '<div class="row"><span>Base URL</span><b>' + esc(st.baseUrl || "—") + '</b></div>' +
      '<div class="row"><span>Workflows conhecidos</span><b>' + (st.workflowsConfigured || 0) + '</b></div>' +
      '<div class="row"><span>Execuções recentes</span><b>' + (st.recentExecutions || 0) + '</b></div></div>';
    var list = execs.length ? execs.slice(0, 20).map(function (e) {
      return '<div class="usage-item"><span class="tool">' + esc(e.workflowId || e.id || "execução") + '</span>' +
        '<span class="det">' + esc(e.status || "") + '</span><time>' + fmtTime(e.startedAt || e.updatedAt) + '</time></div>';
    }).join("") : '<div class="empty">Nenhuma execução recente registrada.</div>';
    box.innerHTML = head + '<div style="grid-column:1/-1"><div class="sub-h">Execuções recentes</div><div class="tools-usage">' + list + '</div></div>';
  }

  /* -------------------- FASE 6/7/8/9 · agentes, tools, raciocínio (UI) ------ */
  function renderReasoning() {
    var strip = $("#reasoning-strip"), txt = $("#reasoning-text");
    if (!strip || !txt) return;
    var t = state.cieThought;
    if (!t || !t.intent || !t.intent.name) { strip.hidden = true; strip.classList.remove("is-live"); return; }
    var it = t.intent;
    var parts = [];
    parts.push("Intenção: " + it.name + (it.confidence != null ? " (" + Math.round((it.confidence || 0) * 100) + "% de confiança)" : ""));
    parts.push(it.shouldBuild ? "decisão: executar/construir" : "decisão: responder no chat");
    if (t.delegation && t.delegation.agents && t.delegation.agents.length) {
      parts.push("agente(s): " + t.delegation.agents.map(function (a) { return a.id; }).join(", "));
    }
    if (t.memory && t.memory.count) parts.push(t.memory.count + " memória(s) recuperada(s)");
    if (t.security && t.security.isSecurity) parts.push("segurança: " + t.security.decision);
    if (t.provider && t.provider.selected) parts.push("provedor: " + t.provider.selected + (t.provider.model ? " (" + t.provider.model + ")" : ""));
    if (it.reason) parts.push(it.reason);
    txt.textContent = parts.join(" · ");
    strip.hidden = false;
    strip.classList.add("is-live");
  }

  function renderAgents() {
    var grid = $("#agents-grid"), sub = $("#agents-sub");
    if (!grid) return;
    if (!state.agents.length) {
      grid.innerHTML = '<div class="empty">Lista de agentes indisponível. Use "Atualizar".</div>';
      if (sub) sub.textContent = "Delegação feita pelo cérebro central a partir da intenção real da tarefa.";
      return;
    }
    var primary = (state.delegation && state.delegation.primary) || null;
    grid.innerHTML = state.agents.map(function (a) {
      var av = (a.toolsAvailability && a.toolsAvailability.available) || [];
      var un = (a.toolsAvailability && a.toolsAvailability.unavailable) || [];
      var tools = av.map(function (t) { return '<span class="agent-tool">' + esc(t) + '</span>'; }).join("") +
        un.map(function (t) { return '<span class="agent-tool off" title="' + esc(t.reason || "") + '">' + esc(t.name) + '</span>'; }).join("");
      return '<div class="agent-card' + (a.id === primary ? " is-primary" : "") + '">' +
        '<header><span class="ico" data-icon="users" aria-hidden="true"></span><b>' + esc(a.name) + '</b>' +
        (a.id === primary ? '<span class="state-pill ok">ativo</span>' : "") + '</header>' +
        '<p class="agent-obj">' + esc(a.objective) + '</p>' +
        '<div class="agent-tools">' + (tools || '<span class="agent-tool off">sem ferramentas</span>') + '</div>' +
        '<div class="view-sub" style="margin:10px 0 0">' + esc(a.contextPolicy || "") + '</div>' +
        '</div>';
    }).join("");
    injectIcons();
    if (sub) sub.textContent = state.agents.length + " agentes especializados · delegação feita pelo cérebro central a partir da intenção real da tarefa.";
  }

  function renderDelegation() {
    var box = $("#agents-delegation");
    if (!box) return;
    var d = state.delegation || (state.cieThought && state.cieThought.delegation) || null;
    if (!d || !(d.agents || []).length) {
      box.innerHTML = '<div class="empty">Nenhuma delegação registrada ainda. Envie uma tarefa para o agente.</div>';
      return;
    }
    box.innerHTML = '<p class="view-sub">Objetivo: ' + esc(d.objective || "—") + ' · primário: ' + esc(d.primary || "—") + '</p>' +
      d.agents.map(function (a) {
        var tools = (a.toolsAvailable || []).map(function (t) { return '<span class="agent-tool">' + esc(t) + '</span>'; }).join("");
        var off = (a.toolsUnavailable || []).map(function (t) { return '<span class="agent-tool off" title="' + esc(t.reason || "") + '">' + esc(t.name) + '</span>'; }).join("");
        return '<div class="usage-item"><span class="tool">' + esc(a.name || a.id) + '</span>' +
          '<span class="det">' + esc(a.reason || "") + '</span></div>' +
          '<div class="agent-tools" style="margin:4px 0 12px">' + tools + off + '</div>';
      }).join("");
  }

  function renderToolRegistry() {
    var grid = $("#tool-registry-grid");
    if (!grid) return;
    var reg = state.toolRegistry;
    if (!reg || !Array.isArray(reg.registry)) {
      grid.innerHTML = '<div class="empty">Tool Registry indisponível. Use "Atualizar".</div>';
      return;
    }
    var stats = reg.stats || {};
    grid.innerHTML = '<div class="tool-card" style="grid-column:1/-1"><div class="row"><span>Ferramentas reais do modelo</span>' +
      '<span class="state-pill ' + (stats.available ? "ok" : "off") + '">' + (stats.available || 0) + " / " + (stats.total || reg.registry.length) + ' disponíveis</span></div></div>' +
      reg.registry.map(function (t) {
        return '<div class="tool-card"><div class="row"><span>' + esc(t.name) + '</span>' +
          '<span class="state-pill ' + (t.available ? "ok" : "off") + '">' + (t.available ? "disponível" : esc(t.availabilityReason || "off")) + '</span></div>' +
          '<div class="view-sub" style="margin:6px 0 0">' + esc(t.description || "") + '</div>' +
          '<div class="agent-tools" style="margin:8px 0 0">' +
          (t.capabilities || []).map(function (c) { return '<span class="agent-tool">' + esc(c) + '</span>'; }).join("") +
          '</div></div>';
      }).join("");
  }

  function ownerAuthBanner(d) {
    clearOwnerAuthBanner();
    var req = (d && d.request) || {};
    var row = document.createElement("div");
    row.className = "auth-banner";
    row.id = "owner-auth-banner";
    row.innerHTML = svg("shield") +
      "<div class='grow'><b>O proprietário precisa autorizar esta operação.</b>" +
      "<div style='color:var(--muted);font-size:12.5px;margin-top:4px'>" +
      esc(req.reason || "Operação de risco elevado exige autorização explícita.") + "</div>" +
      "<div class='owner-scope'>" + esc((req.domain || "—") + " · " + (req.operation || "—") + " · risco " + (req.risk || "high")) + "</div></div>" +
      (d.credentialConfigured === false
        ? "<span class='owner-scope'>Nenhuma credencial configurada (fail-closed).</span>"
        : "<input class='owner-pass' type='password' id='owner-pass' placeholder='senha do proprietário' autocomplete='off'>" +
          "<button class='ghost-btn btn-yes' data-action='owner-authorize'>Autorizar</button>") +
      "<button class='ghost-btn btn-no' data-action='owner-deny'>Negar</button>";
    streamEl().appendChild(row);
    if (state.nearBottom) scrollDown();
  }
  function clearOwnerAuthBanner() { var b = $("#owner-auth-banner"); if (b) b.remove(); }

  /* ---------------------------------------------------------------- modais */
  function openModal(title, html) {
    var bg = $("#modal-bg");
    if (!bg) {
      bg = document.createElement("div");
      bg.id = "modal-bg"; bg.className = "modal-bg";
      bg.innerHTML = '<div class="modal"><header><h3 id="modal-title"></h3>' +
        '<button class="icon-btn" data-action="close-modal" aria-label="Fechar"></button></header>' +
        '<div class="modal-body" id="modal-body"></div></div>';
      document.body.appendChild(bg);
      bg.addEventListener("click", function (e) {
        if (e.target === bg || e.target.closest('[data-action="close-modal"]')) closeModal();
      });
    }
    $("#modal-title").textContent = title;
    $("#modal-body").innerHTML = html;
    bg.dataset.open = "1";
  }
  function closeModal() { var b = $("#modal-bg"); if (b) b.dataset.open = "0"; }
  function missionDetails(mid) {
    var m = state.missions.filter(function (x) { return x.id === mid; })[0] || state.mission;
    if (!m) return;
    var steps = phaseStatuses(m);
    openModal("Detalhes da missão",
      "<p><b>Objetivo:</b> " + esc(m.objective) + "</p>" +
      "<p><b>Estado:</b> " + missionStateLabel(m.state) + " · <b>Tempo:</b> " + fmtDur((m.endedAt || Date.now()) - m.startedAt) + "</p>" +
      "<h4>Fases</h4><ul>" + steps.map(function (s) { return "<li>" + esc(s.label) + " — " + s.status + "</li>"; }).join("") + "</ul>" +
      "<h4>Plano real</h4>" + (m.plan.length ? "<ol>" + m.plan.map(function (s) { return "<li>" + esc(s.title) + "</li>"; }).join("") + "</ol>" : "<p>sem plano</p>") +
      "<h4>Ferramentas utilizadas</h4><p>" + esc(m.tools.join(", ") || "nenhuma") + "</p>" +
      "<h4>Arquivos alterados</h4><p>" + esc(m.files.join(", ") || "nenhum") + "</p>" +
      "<h4>Erros</h4>" + (m.errors.length ? "<ul>" + m.errors.map(function (e) { return "<li>" + esc(e) + "</li>"; }).join("") + "</ul>" : "<p>nenhum</p>"));
  }

  /* ------------------------------------------------- autorização internet */
  function authBanner(d) {
    clearAuthBanner();
    var urls = (d.urls || []).slice(0, 8).map(function (u) { return "<div>↳ " + esc(u) + "</div>"; }).join("");
    var row = document.createElement("div");
    row.className = "auth-banner";
    row.id = "auth-banner";
    row.innerHTML = svg("shield") +
      "<div class='grow'><b>A autorização de internet foi solicitada.</b><div style='color:var(--muted);font-size:12.5px;margin-top:4px'>" +
      esc(d.reason || "O agente precisa consultar fontes externas para continuar.") + "</div>" +
      "<div style='font-family:var(--mono);font-size:11.5px;color:var(--dim);margin-top:6px'>" + urls + "</div></div>" +
      "<button class='ghost-btn btn-yes' data-action='internet-yes'>Autorizar</button>" +
      "<button class='ghost-btn btn-no' data-action='internet-no'>Negar</button>";
    streamEl().appendChild(row);
    if (state.nearBottom) scrollDown();
  }
  function clearAuthBanner() { var b = $("#auth-banner"); if (b) b.remove(); }

  /* ---------------------------------------------------------------- eventos */
  function onEvent(type, d) {
    switch (type) {
      case "session:ready":
        state.sessionId = d.id || null;
        state.project = d.project || "default";
        rememberSession();
        state.msgEls = {}; state.deliveries = []; state.toolsUsed = []; state.missions = []; state.mission = null;
        $("#stream").innerHTML = "";
        setConn("online", "Sessão " + String(state.sessionId).slice(0, 8) + " · " + state.project);
        sysMsg(d.resumed ? "Sessão retomada." : "Nova sessão iniciada.");
        if (d.convRestored) sysMsg("Contexto de conversa restaurado do projeto.");
        pushTimeline("ok", "Sessão pronta · projeto " + state.project);
        updateRunButtons();
        loadAll();
        break;

      case "message:user":
        if (state.pendingUserEcho > 0) { state.pendingUserEcho--; break; }
        {
          var parts = Array.isArray(d.parts) ? d.parts : [];
          var txt = parts.map(function (p) { return p && p.text ? p.text : ""; }).filter(Boolean).join("\n");
          if (txt) userMsg(txt);
        }
        break;

      case "message:ai:delta":
        if (state.mission) {
          state.mission.evidence.received = true;
          if (d.provider) state.mission.provider = d.provider;
          if (d.model) state.mission.model = d.model;
        }
        aiDelta(d);
        break;

      case "agent:state":
        state.agentState = d.state || state.agentState;
        state.model = d.model || state.model;
        state.mode = d.mode || state.mode;
        if (d.project) state.project = d.project;
        chip("core", state.agentState === "running" ? "wait" : state.agentState === "idle" ? "ok" : "warn",
          stateLabel(state.agentState));
        if (state.mission && !state.mission.endedAt) {
          if (d.state === "running") state.mission.state = "running";
          else if (d.state === "paused") state.mission.state = "paused";
          else if (d.state === "stopped") state.mission.state = "stopped";
        }
        setModelChip(state.provider, state.model);
        updateRunButtons(); renderMissions(); renderInspector();
        break;

      case "agent:step":
        if (state.mission) {
          state.mission.stepNum = d.step || 0;
          state.mission.stepMax = d.max || 0;
          if (d.planTotal) state.mission.planTotal = d.planTotal;
          if (typeof d.planDone === "number") state.mission.planDone = d.planDone;
          state.mission.evidence.received = true;
          state.mission.evidence.executed = true;
        }
        renderMissions(); renderInspector();
        break;

      case "agent:progress":
        if (state.mission) {
          state.mission.progCur = d.current || 0;
          state.mission.progTot = d.total || 0;
          state.mission.evidence.executed = true;
          state.mission.evidence.received = true;
        }
        renderMissions(); renderInspector();
        break;

      case "agent:plan":
        if (state.mission) {
          state.mission.plan = Array.isArray(d.steps) ? d.steps : [];
          state.mission.planTotal = state.mission.plan.length;
          state.mission.evidence.planned = true;
          state.mission.evidence.received = true;
        }
        pushTimeline("info", "Plano definido com " + ((d.steps || []).length) + " etapa(s)");
        renderMissions(); renderInspector();
        break;

      case "agent:phase":
        if (state.mission) {
          var ph = String(d.phase || "");
          if (d.text) state.mission.notes.push(d.text);
          if (ph.indexOf("ARCH") === 0 || ph === "RC24") state.mission.evidence.planned = true;
          if (ph === "QA" || ph === "AUTO_FIX") state.mission.evidence.verified = true;
          if (d.provider) state.mission.provider = d.provider;
        }
        if (d.provider || d.model) setModelChip(d.provider, d.model);
        renderMissions(); renderInspector();
        break;

      case "agent:done":
        endMission(d.reason || "finished");
        break;

      case "tool:call":
        if (state.mission) {
          if (state.mission.tools.indexOf(d.name) === -1) state.mission.tools.push(d.name);
          state.mission.evidence.executed = true;
          state.mission.evidence.received = true;
        }
        state.toolsUsed.unshift({ name: d.name, ts: Date.now(), ok: null, id: d.id });
        if (state.toolsUsed.length > 60) state.toolsUsed.length = 60;
        if (/web_search|web_fetch/.test(String(d.name))) pushTimeline("info", "Pesquisa na web via " + d.name);
        renderTools(); renderMissions(); renderInspector();
        break;

      case "tool:result":
        (function () {
          var item = state.toolsUsed.filter(function (t) { return t.id === d.id; })[0];
          if (item) item.ok = !!d.ok;
          if (!d.ok && state.mission) {
            var err = String(d.error || (d.result && d.result.error) || "erro");
            state.mission.errors.push(err);
            pushTimeline("err", "Ferramenta " + d.name + " falhou: " + err.slice(0, 100));
          }
          renderTools(); renderMissions(); renderInspector();
        })();
        break;

      case "file:changed": {
        var rec = { path: d.path, action: d.action || "alterado", size: d.size, url: d.url, ts: Date.now() };
        state.deliveries = state.deliveries.filter(function (f) { return f.path !== rec.path; });
        state.deliveries.unshift(rec);
        if (state.deliveries.length > 60) state.deliveries.length = 60;
        if (state.mission && state.mission.files.indexOf(d.path) === -1) state.mission.files.push(d.path);
        pushTimeline("ok", "Arquivo " + rec.action + ": " + d.path);
        notify("Arquivo " + rec.action + ": " + String(d.path).split("/").pop(), "ok");
        renderDeliveries(); renderMissions(); renderInspector();
        if (state.view === "arquivos") loadFiles();
        break;
      }

      case "file:tree:refresh":
        loadFiles();
        break;

      case "brain:memory_injected":
        pushTimeline("info", (d.count || 0) + " memória(s) do serviço existente injetada(s)");
        loadMemoria();
        break;

      case "brain:learned":
        pushTimeline("info", "Aprendizado registrado" + (d.kind ? " (" + d.kind + ")" : ""));
        loadBrain();
        break;

      case "orch:internet_authorization_requested":
        authBanner(d);
        notify("Autorização de internet solicitada pelo agente", "warn");
        toast("O agente pediu acesso à internet", "warn");
        pushTimeline("warn", "Autorização de internet solicitada");
        break;

      case "internet:grant_ack":
        clearAuthBanner();
        toast("Internet liberada para a próxima ação.", "ok");
        chip("internet", "ok", "liberada");
        pushTimeline("ok", "Internet autorizada pelo usuário");
        break;

      case "n8n:authorization_requested":
        notify("Workflow n8n requer autorização: " + (d.workflowName || d.workflowId || ""), "warn");
        pushTimeline("warn", "Autorização n8n solicitada");
        break;

      case "config:updated":
        if (typeof d.mode === "string") state.mode = d.mode;
        if (typeof d.model === "string") state.model = d.model;
        renderConfig();
        break;

      case "project:switched":
      case "project:created":
        state.project = d.project || state.project;
        sysMsg("Projeto ativo: " + state.project);
        send({ type: "session:new", project: state.project });
        pushTimeline("ok", "Projeto ativo: " + state.project);
        break;

      case "session:cleared":
        $("#stream").innerHTML = "";
        sysMsg("Conversa limpa.");
        pushTimeline("info", "Conversa limpa pelo usuário");
        break;

      case "agent:state:changed":
        pushTimeline("info", "Estado do agente: " + (d.currentState || "—"));
        break;

      case "error":
        clearThinking();
        toast(d.message || "Erro", "err");
        notify("Erro: " + (d.message || "desconhecido"), "err");
        pushTimeline("err", "Erro: " + (d.message || "desconhecido"));
        if (state.mission) state.mission.errors.push(String(d.message || "erro"));
        updateRunButtons();
        break;

      /* ---- FASE 3 · CIE (PARTE 2) — indicador de raciocínio/planejamento ---- */
      case "cie:thought":
        state.cieThought = d || null;
        if (d && d.delegation) state.delegation = d.delegation;
        renderReasoning(); renderDelegation(); renderAgents();
        if (d && d.intent && d.intent.name) {
          pushTimeline("info", "CIE · intenção " + d.intent.name + (d.intent.shouldBuild ? " (executar)" : " (responder)"));
        }
        break;

      case "cie:plan":
        state.ciePlan = d || null;
        renderReasoning();
        break;

      /* ---- FASE 7 · Multi-Agent (PARTE 8) ---- */
      case "agents:list":
        state.agents = Array.isArray(d.agents) ? d.agents : [];
        state.agentIds = Array.isArray(d.ids) ? d.ids : [];
        renderAgents();
        break;

      case "agents:delegation":
        state.delegation = d || null;
        renderDelegation(); renderAgents();
        break;

      /* ---- FASE 6 · Tool Registry (PARTE 7) ---- */
      case "tools:list":
        state.toolRegistry = d || null;
        renderToolRegistry();
        break;

      /* ---- FASE 8 · Memory Engine (PARTE 10) ---- */
      case "memory:types":
        state.memoryTypes = (d && d.types) || null;
        renderMemoria();
        break;
      case "memory:recall":
        state.memoryRecall = d || null;
        break;

      /* ---- PARTE 12 · AI Provider Router ---- */
      case "providers:list":
        state.providers = d || null;
        renderTools();
        break;
      case "providers:route":
        state.providerRoute = d || null;
        break;

      /* ---- PARTE 9 · Security Intelligence ---- */
      case "security:analyze":
        state.security = d || null;
        if (d && d.isSecurity) pushTimeline("info", "Segurança · " + (d.decision || "") + " (" + (d.riskLevel || "") + ")");
        break;

      /* ---- PARTE 11 · Proactive Intelligence ---- */
      case "proactive:suggest":
        state.proactive = d || null;
        (function () {
          var s = (d && d.suggestions) || [];
          if (!s.length) return;
          var high = s.filter(function (x) { return x.severity === "high"; });
          pushTimeline("info", s.length + " sugestão(ões) proativa(s) disponível(is)");
          if (high.length) notify("Sugestão proativa: " + high[0].message, "warn");
        })();
        break;

      /* ---- FASE 5 · Owner Authority (PARTE 6) ---- */
      case "owner:request_created":
        state.ownerPending = (d && d.request) || null;
        ownerAuthBanner(d || {});
        notify("Autorização do proprietário solicitada", "warn");
        pushTimeline("warn", "Autorização do proprietário solicitada");
        break;
      case "owner:authorize_result":
        clearOwnerAuthBanner();
        if (d && d.ok) { toast("Autorização concedida.", "ok"); pushTimeline("ok", "Autorização do proprietário concedida"); }
        else { toast("Autorização negada: " + ((d && d.reason) || "credencial inválida"), "err"); pushTimeline("err", "Autorização negada"); }
        break;

      default:
        break;
    }
  }

  /* ---------------------------------------------------------------- loaders */
  function loadAll() {
    loadStatus(); loadBrain(); loadMemoria(); loadFiles(); loadN8n(); loadProjects();
    loadAgents(); loadToolRegistry(); send({ type: "providers:list" }); send({ type: "proactive:suggest" });
  }

  function loadStatus() {
    api("/api/status").then(function (r) {
      if (!r || r.ok === false && r.error) { chip("core", "warn", "—"); return; }
      state.status = r;
      state.pipeline = { p3ia: r.pipeline3ia, legacy: r.legacySinglePhase };
      if (!state.model) state.model = r.model;
      setModelChip(state.provider, state.model);
      var usable = Object.keys(r.providersUsable || {}).filter(function (k) { return r.providersUsable[k]; });
      chip("tools", usable.length ? "ok" : "off", usable.length + " provedor(es)");
      chip("core", state.agentState === "running" ? "wait" : "ok", stateLabel(state.agentState));
      renderTools(); renderMonitor(); renderConfig(); renderMissionPanel();
    });
  }
  function loadBrain() {
    api("/api/brain/status").then(function (r) {
      if (!r || r.ok === false) return;
      state.brain = r;
      var t = r.tools || {};
      chip("internet", t.internetEnabled ? "ok" : "off", t.internetEnabled ? "habilitada" : "desabilitada");
      if (r.provider && r.provider.usable) {
        chip("tools", "ok", r.provider.usable.length + " provedor(es)");
      }
      renderTools(); renderMonitor(); renderInspector(); renderMissionPanel();
    });
  }
  function loadMemoria() {
    Promise.all([
      api("/api/memoria/status"),
      api("/api/memoria/list?limit=60&project=" + encodeURIComponent(state.project || "default"))
    ]).then(function (res) {
      var st = res[0] || {}, li = res[1] || {};
      state.memoria = { ok: st.ok !== false, data: st, error: st.error };
      state.memItems = Array.isArray(li.items) ? li.items : [];
      chip("memory", st.ok ? "ok" : "off", st.total != null ? st.total + " registros" : "—");
      renderMemoria(); renderInspector(); renderMissionPanel();
    });
  }
  function loadFiles() {
    api("/api/files?project=" + encodeURIComponent(state.project || "default") + "&depth=3").then(function (r) {
      state.filesTree = (r && Array.isArray(r.tree)) ? r.tree : [];
      renderFiles();
    });
  }
  function loadN8n() {
    Promise.all([api("/api/n8n/status"), api("/api/n8n/executions/recent?limit=20")]).then(function (res) {
      var st = res[0] || {}, ex = res[1] || {};
      state.n8n = { ok: st.ok !== false, status: st, executions: ex.executions || ex.items || [], error: st.error };
      renderN8n();
    });
  }
  function loadProjects() {
    api("/api/projects").then(function (r) {
      state.projects = (r && Array.isArray(r.projects)) ? r.projects : [];
      renderConfig();
    });
  }
  function loadAgents() { send({ type: "agents:list" }); }
  function loadToolRegistry() { send({ type: "tools:list" }); }
  function loadMemoryTypes() { send({ type: "memory:types" }); }

  /* ---------------------------------------------------------------- envio */
  function sendMessage(text, images) {
    if (!state.connected) { toast("Sem conexão com o agente.", "err"); return; }
    text = String(text || "").trim();
    if (!text && (!images || !images.length)) return;
    startMission(text || "(imagem anexada)");
    userMsg(text || "(imagem anexada)");
    state.pendingUserEcho++;
    thinking("Trabalhando…");
    var ok = send({ type: "chat:send", text: text, images: images || [] });
    if (!ok) { toast("Falha ao enviar (WebSocket).", "err"); state.pendingUserEcho--; }
    updateRunButtons();
  }
  function currentAttachments() {
    return state.attachments.slice();
  }
  function sendFromComposer() {
    var ta = $("#prompt");
    var text = ta.value;
    if (!text.trim() && !state.attachments.length) return;
    var images = [];
    var extras = [];
    state.attachments.forEach(function (a) {
      if (a.isImage) images.push({ filename: a.filename, originalname: a.originalname });
      else if (a.textContent) extras.push("[Arquivo anexado: " + a.originalname + "]\n```\n" + a.textContent.slice(0, 20000) + "\n```");
    });
    if (extras.length) text = (text ? text + "\n\n" : "") + extras.join("\n\n");
    ta.value = "";
    autosize();
    clearAttachments();
    sendMessage(text, images);
  }

  /* ---------------------------------------------------------- anexos/voz */
  function clearAttachments() { state.attachments = []; renderAttachments(); }
  function renderAttachments() {
    var box = $("#attach-preview");
    if (!state.attachments.length) { if (box) box.remove(); return; }
    if (!box) {
      box = document.createElement("div");
      box.className = "attach-preview"; box.id = "attach-preview";
      $("#composer").insertBefore(box, $("#composer").firstChild);
    }
    box.innerHTML = state.attachments.map(function (a, i) {
      return '<span class="attach-chip">' + esc(a.originalname) + '<button data-att-remove="' + i + '">✕</button></span>';
    }).join("");
  }
  function handleFiles(fileList) {
    Array.prototype.forEach.call(fileList, function (f) {
      var isImage = /^image\//.test(f.type);
      var fd = new FormData();
      fd.append("file", f);
      fetch("/api/upload", { method: "POST", body: fd }).then(function (r) { return r.json(); }).then(function (r) {
        if (!r || !r.ok) { toast("Falha ao anexar " + f.name, "err"); return; }
        var entry = { filename: r.filename, originalname: r.originalname || f.name, size: r.size, isImage: isImage };
        if (!isImage && /text|json|csv|markdown|plain/.test(f.type || "") && f.size < 200000) {
          var rd = new FileReader();
          rd.onload = function () { entry.textContent = String(rd.result || ""); state.attachments.push(entry); renderAttachments(); };
          rd.readAsText(f);
        } else {
          state.attachments.push(entry); renderAttachments();
        }
        toast("Anexado: " + (r.originalname || f.name), "ok");
      }).catch(function () { toast("Falha ao anexar " + f.name, "err"); });
    });
  }
  function setupVoice() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    var btn = $("#voice-btn");
    if (!SR) { btn.hidden = true; return; }
    btn.hidden = false;
    var rec = new SR();
    rec.lang = "pt-BR"; rec.interimResults = true; rec.continuous = false;
    rec.onresult = function (e) {
      var txt = "";
      for (var i = e.resultIndex; i < e.results.length; i++) txt += e.results[i][0].transcript;
      $("#prompt").value = txt; autosize();
    };
    rec.onend = function () { state.listening = false; btn.classList.remove("is-on"); };
    rec.onerror = function () { state.listening = false; btn.classList.remove("is-on"); };
    btn.addEventListener("click", function () {
      if (state.listening) { rec.stop(); return; }
      try { rec.start(); state.listening = true; btn.classList.add("is-on"); toast("Ouvindo…", "ok"); }
      catch (e) { toast("Não foi possível iniciar o microfone.", "err"); }
    });
  }

  /* ------------------------------------------------------------- quick acts */
  var QUICK = {
    web: "Pesquise na web e me traga um resumo com fontes sobre: ",
    file: "Crie um arquivo com o seguinte conteúdo/pedido: ",
    data: "Analise os dados a seguir e me mostre conclusões: ",
    task: "Execute a seguinte tarefa usando suas ferramentas: ",
    plan: "Planeje um projeto passo a passo para: "
  };

  /* ------------------------------------------------------------------ views */
  function setView(name) {
    state.view = name;
    $$("#side-nav .nav-item").forEach(function (b) { b.classList.toggle("is-active", b.dataset.view === name); });
    $$(".view").forEach(function (v) { v.classList.toggle("is-active", v.dataset.view === name); });
    $("#app").setAttribute("data-view", name);
    save({ view: name });
    if (name === "arquivos") loadFiles();
    if (name === "memoria") { loadMemoria(); loadMemoryTypes(); }
    if (name === "agentes") { loadAgents(); renderDelegation(); }
    if (name === "ferramentas") { loadStatus(); loadBrain(); loadToolRegistry(); }
    if (name === "monitoramento") { loadStatus(); loadBrain(); }
    if (name === "automacao") loadN8n();
    if (name === "config") { loadStatus(); loadProjects(); }
    var v = $(".views"); if (v) v.scrollTop = 0;
  }

  function autosize() {
    var ta = $("#prompt");
    ta.style.height = "auto";
    ta.style.height = Math.min(180, ta.scrollHeight) + "px";
  }

  /* ------------------------------------------------------------------- init */
  function injectIcons() {
    $$("[data-icon]").forEach(function (el) {
      var name = el.dataset.icon;
      if (!name) return;
      if (el.classList.contains("ico")) {           // o próprio elemento é o slot
        if (!el.innerHTML.trim()) el.innerHTML = svg(name);
        return;
      }
      var target = el.querySelector(".ico");         // slot .ico descendente
      if (target) {
        if (!target.innerHTML.trim()) target.innerHTML = svg(name);
        return;
      }
      if (!el.querySelector("svg")) el.insertAdjacentHTML("afterbegin", svg(name));
    });
    var map = [
      [".menu-btn", "menu"], [".side-collapse", "chevronsLeft"], [".notif-btn", "bell"],
      [".profile-btn", "user"], [".inspector-btn", "sliders"],
      [".inspector-head .icon-btn", "chevronsRight"],
      ['[data-action="attach"]', "paperclip"], ["#voice-btn", "mic"],
      ["#send-btn", "send"], ["#stop-btn", "stop"]
    ];
    map.forEach(function (pair) {
      var el = $(pair[0]);
      if (el && !el.innerHTML.trim()) el.innerHTML = svg(pair[1]);
    });
    // botões de refresh
    $$('.ghost-btn[data-action^="refresh-"]').forEach(function (b) {
      if (!b.querySelector("svg")) b.insertAdjacentHTML("afterbegin", svg("refresh"));
    });
  }

  function wire() {
    $("#app").addEventListener("click", function (ev) {
      var nav = ev.target.closest("#side-nav .nav-item");
      if (nav) { setView(nav.dataset.view); closeDrawer(); return; }

      var qa = ev.target.closest(".qa");
      if (qa) {
        var ta = $("#prompt");
        var tpl = QUICK[qa.dataset.quick] || "";
        ta.value = ta.value ? ta.value + " " + tpl : tpl;
        ta.focus(); autosize();
        return;
      }

      var rec = ev.target.closest('[data-action="goto-mission"]');
      if (rec) { setView("missoes"); missionDetails(rec.dataset.mid); return; }
      var det = ev.target.closest('[data-action="mission-details"]');
      if (det) { missionDetails(det.dataset.mid); return; }

      var rm = ev.target.closest("[data-att-remove]");
      if (rm) { state.attachments.splice(Number(rm.dataset.attRemove), 1); renderAttachments(); return; }

      var act = ev.target.closest("[data-action]");
      if (!act) return;
      var a = act.dataset.action;
      switch (a) {
        case "toggle-sidebar":
          if (window.matchMedia("(max-width:1080px)").matches) toggleDrawer();
          else { $("#app").classList.toggle("side-collapsed"); save({ sideCollapsed: $("#app").classList.contains("side-collapsed") }); }
          break;
        case "toggle-inspector":
          if (window.matchMedia("(max-width:1080px)").matches) $("#app").classList.toggle("inspector-open");
          else { $("#app").classList.toggle("inspector-collapsed"); save({ inspectorCollapsed: $("#app").classList.contains("inspector-collapsed") }); }
          break;
        case "notifications":
          var p = $("#notif-panel");
          if (p.hidden) { renderNotifPanel(); p.hidden = false; state.unread = 0; renderNotifBadge(); }
          else p.hidden = true;
          break;
        case "session":
          openModal("Sessão atual",
            "<p><b>Projeto:</b> " + esc(state.project || "—") + "<br><b>Sessão:</b> " + esc(state.sessionId || "—") +
            "<br><b>Estado:</b> " + esc(state.agentState) + "<br><b>Modelo:</b> " + esc(state.model || "—") +
            "<br><b>Modo:</b> " + esc(state.mode || "—") + "</p>");
          break;
        case "attach": $("#file-input").click(); break;
        case "goto-view":
          setView(act.dataset.view);
          if (window.matchMedia("(max-width:1080px)").matches) closeDrawer();
          break;
        case "clear-chat": send({ type: "session:clear" }); break;
        case "mission-pause": send({ type: "agent:pause" }); pushTimeline("warn", "Execução pausada"); break;
        case "mission-resume": send({ type: "agent:resume" }); pushTimeline("info", "Execução retomada"); break;
        case "mission-stop": send({ type: "agent:stop" }); clearThinking(); pushTimeline("warn", "Execução cancelada"); break;
        case "internet-yes": send({ type: "internet:grant" }); break;
        case "internet-no": clearAuthBanner(); pushTimeline("warn", "Autorização de internet negada"); break;
        case "refresh-files": loadFiles(); loadDeliveriesHint(); break;
        case "refresh-memory": loadMemoria(); loadMemoryTypes(); break;
        case "refresh-agents": loadAgents(); break;
        case "refresh-tools": loadToolRegistry(); break;
        case "refresh-status": loadStatus(); loadBrain(); break;
        case "refresh-n8n": loadN8n(); break;
        case "owner-authorize":
          (function () {
            var inp = $("#owner-pass");
            var pass = inp ? inp.value : "";
            if (!pass) { toast("Informe a senha do proprietário.", "warn"); return; }
            var req = state.ownerPending || {};
            send({ type: "owner:authorize", requestId: req.id || null, password: pass });
            if (inp) inp.value = "";
          })();
          break;
        case "owner-deny":
          clearOwnerAuthBanner();
          send({ type: "owner:deny", requestId: (state.ownerPending && state.ownerPending.id) || null });
          break;
        case "view-file": viewFile(act.dataset.path); break;
        case "download-file": downloadFile(act.dataset.path); break;
        case "close-modal": closeModal(); break;
        case "switch-project":
          var pj = act.dataset.project;
          if (pj && pj !== state.project) { state.project = pj; send({ type: "project:switch", project: pj }); }
          break;
        case "create-project":
          var inp = $("#new-project");
          var name = inp && inp.value.trim();
          if (name) { send({ type: "project:create", name: name }); inp.value = ""; }
          break;
        case "new-session":
          send({ type: "session:clear" });
          break;
        default: break;
      }
    });

    $("#composer").addEventListener("submit", function (e) { e.preventDefault(); sendFromComposer(); });
    $("#prompt").addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendFromComposer(); }
    });
    $("#prompt").addEventListener("input", autosize);
    $("#file-input").addEventListener("change", function (e) { handleFiles(e.target.files); e.target.value = ""; });

    $("#scrim").addEventListener("click", closeDrawer);
    $(".views").addEventListener("scroll", function () {
      var v = $(".views");
      state.nearBottom = (v.scrollHeight - v.scrollTop - v.clientHeight) < 80;
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { closeDrawer(); closeModal(); $("#notif-panel").hidden = true; } });
    document.addEventListener("click", function (e) {
      var p = $("#notif-panel");
      if (!p || p.hidden) return;
      if (e.target.closest("#notif-panel") || e.target.closest('[data-action="notifications"]')) return;
      p.hidden = true;
    });
    window.addEventListener("resize", function () {
      if (!window.matchMedia("(max-width:1080px)").matches) closeDrawer();
    });
  }
  function toggleDrawer() {
    var app = $("#app");
    app.classList.toggle("side-open");
    $("#scrim").hidden = !app.classList.contains("side-open");
  }
  function closeDrawer() { $("#app").classList.remove("side-open"); $("#scrim").hidden = true; }
  function loadDeliveriesHint() {
    if (!state.deliveries.length) toast("Nenhum arquivo alterado nesta sessão ainda.", "warn");
    else toast(state.deliveries.length + " arquivo(s) alterado(s) nesta sessão.", "ok");
  }

  function init() {
    var saved = load();
    if (saved.sideCollapsed) $("#app").classList.add("side-collapsed");
    if (saved.inspectorCollapsed) $("#app").classList.add("inspector-collapsed");
    if (saved.project) state.project = saved.project;

    state.startedAt = Date.now();
    injectIcons();
    wire();
    setupVoice();
    renderTimeline(); renderInspector(); renderMissions(); renderRecent(); renderDeliveries(); renderTools(); renderMonitor();
    setView(saved.view || "inicio");
    updateRunButtons();
    tick();
    setInterval(tick, 1000);

    // saudação baseada no horário real
    var h = new Date().getHours();
    var greet = h < 12 ? "Bom dia!" : (h < 18 ? "Boa tarde!" : "Boa noite!");
    var sub = $("#hello-sub");
    if (sub) sub.textContent = greet + " Seu núcleo de inteligência autônoma.";

    connect();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
