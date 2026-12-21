// Dev-only CDP harness for the Tizen inspector (Node 22 built-in WebSocket). Not shipped.
const WS = process.argv[2]; const cmd = process.argv[3] || 'eval'; const arg = process.argv[4];
const ws = new WebSocket(WS); let id = 0; const pending = new Map();
function send(m, p = {}) { const _id = ++id; ws.send(JSON.stringify({ id: _id, method: m, params: p })); return new Promise((r) => pending.set(_id, r)); }
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } });
ws.addEventListener('open', async () => {
  await send('Runtime.enable');
  const TMO = Number(process.env.CDP_TMO || 9000);
  const r = await Promise.race([send('Runtime.evaluate', { expression: arg, returnByValue: true, awaitPromise: true }), new Promise((res) => setTimeout(() => res('__TIMEOUT__'), TMO))]);
  console.log('[eval]', r === '__TIMEOUT__' ? '*** TIMEOUT (frozen?) ***' : JSON.stringify(r?.result?.value ?? r?.result));
  process.exit(0);
});
ws.addEventListener('error', (e) => { console.log('[ws error]', e.message || e); process.exit(1); });
ws.addEventListener('close', () => { console.log('[ws closed]'); process.exit(0); });
