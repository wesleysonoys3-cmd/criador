// Isola: o modelo configurado (gemini-3.5-flash-lite) travа a resposta?
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash'];
const URL = 'ws://127.0.0.1:3000/ws';

function runOne(model) {
  return new Promise((resolve) => {
    const ws = new WebSocket(URL);
    const t0 = Date.now();
    const ms = () => String(Date.now() - t0).padStart(6);
    let gotDelta = false, gotDone = false, gotErr = null, preview = '';
    const types = [];
    const stop = setTimeout(() => { try { ws.close(); } catch {} resolve({ model, gotDelta, gotDone, gotErr, preview, types, ms: Date.now()-t0 }); }, 30000);
    ws.addEventListener('open', () => { ws.send(JSON.stringify({ type: 'session:new', project: 'default' })); });
    ws.addEventListener('message', (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      types.push(m.type);
      if (m.type === 'session:ready') {
        ws.send(JSON.stringify({ type: 'config:set', mode: 'solo', model, ensemble: false }));
        setTimeout(() => ws.send(JSON.stringify({ type: 'chat:send', text: 'Oi', images: [] })), 200);
      }
      if (m.type === 'message:ai:delta') { gotDelta = true; preview = String(m.data && m.data.text || '').slice(0, 120); }
      if (m.type === 'error') gotErr = String(m.data && m.data.message || '').slice(0, 200);
      if (m.type === 'agent:done') { gotDone = true; clearTimeout(stop); try { ws.close(); } catch {} resolve({ model, gotDelta, gotDone, gotErr, preview, types, ms: Date.now()-t0 }); }
    });
    ws.addEventListener('error', () => { clearTimeout(stop); resolve({ model, gotDelta, gotDone, gotErr: 'WS_ERROR', preview, types, ms: Date.now()-t0 }); });
  });
}

for (const model of MODELS) {
  const r = await runOne(model);
  console.log('\n=== model=' + model + ' ===');
  console.log('delta=' + r.gotDelta + ' done=' + r.gotDone + ' err=' + (r.gotErr || '-') + ' dur=' + r.ms + 'ms');
  console.log('preview: ' + JSON.stringify(r.preview));
  console.log('tipos: ' + r.types.join(','));
}
process.exit(0);
