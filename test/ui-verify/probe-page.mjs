// 通用页面探测：node probe-page.mjs <path> [等待秒数]
// 输出 console 异常、失败请求、页面文本、截图
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9541;
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const TARGET = process.argv[2] || 'summaries';
const WAIT = Number(process.argv[3] || 6) * 1000;
const PROFILE = path.join(OUT, '.edge-pg-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0; this.pending = new Map(); this.events = [];
    this.ready = new Promise((res, rej) => { this.ws.addEventListener('open', () => res()); this.ws.addEventListener('error', rej); });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); return; }
      if (m.method) this.events.push(m);
    });
  }
  send(method, params = {}) { const id = (this.id += 1); return new Promise((res, rej) => { this.pending.set(id, { resolve: res, reject: rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(e) { const r = await this.send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) return { __err: JSON.stringify(r.exceptionDetails).slice(0, 400) }; return r.result?.value; }
}
async function cdpUrl() {
  for (let i = 0; i < 200; i += 1) {
    try { const res = await fetch(`http://127.0.0.1:${PORT}/json/list`); if (res.ok) { const l = await res.json(); const p = l.find((t) => t.type === 'page'); if (p?.webSocketDebuggerUrl) return p.webSocketDebuggerUrl; } } catch { }
    await sleep(200);
  }
  throw new Error('CDP 未就绪');
}

const child = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--window-size=1440,900', '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });

try {
  const cdp = new Cdp(await cdpUrl());
  await cdp.ready;
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Network.enable');
  await cdp.send('Log.enable');
  await cdp.send('Page.navigate', { url: BASE + 'login' }); await sleep(2000);
  const lr = await fetch(BASE + 'api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: (process.env.OA_TEST_PASS || '') }) });
  const lj = await lr.json();
  await cdp.eval(`localStorage.setItem('rust_oa_auth', JSON.stringify({ state: { token: ${JSON.stringify(lj.data.access_token)}, refreshToken: ${JSON.stringify(lj.data.refresh_token)}, user: ${JSON.stringify(JSON.stringify(lj.data.user))} }, version: 0 })); true`);

  cdp.events.length = 0;
  await cdp.send('Page.navigate', { url: BASE + TARGET });
  await sleep(WAIT);

  const bad = cdp.events.filter((e) => e.method === 'Network.responseReceived')
    .filter((e) => e.params.response.url.includes('/api/'))
    .map((e) => ({ s: e.params.response.status, u: e.params.response.url.replace(BASE, '/') }))
    .filter((x) => x.s >= 400);
  const all = [...new Set(cdp.events.filter((e) => e.method === 'Network.responseReceived')
    .filter((e) => e.params.response.url.includes('/api/'))
    .map((e) => `${e.params.response.status} ${e.params.response.url.replace(BASE, '/')}`))];
  const errs = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown')
    .map((e) => e.params.exceptionDetails?.exception?.description || e.params.exceptionDetails?.text).slice(0, 5);
  const logs = cdp.events.filter((e) => e.method === 'Log.entryAdded')
    .map((e) => `${e.params.entry.level}: ${e.params.entry.text}`).slice(0, 10);

  console.log(`=== /${TARGET} ===`);
  console.log('API:', JSON.stringify(all, null, 1));
  console.log('失败:', JSON.stringify(bad));
  console.log('JS 异常:', JSON.stringify(errs, null, 1));
  console.log('浏览器日志:', JSON.stringify(logs, null, 1));

  const txt = await cdp.eval(`(document.body.innerText||'').replace(/\\n{2,}/g,'\\n').slice(0,3000)`);
  console.log('\n=== 正文 ===\n' + txt);

  const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  const f = `pg-${TARGET.replace(/[\\/]/g, '-')}.png`;
  fs.writeFileSync(path.join(OUT, f), Buffer.from(shot.data, 'base64'));
  console.log('\n截图:', f);
  cdp.ws.close();
} finally {
  child.kill(); await sleep(500);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch { }
}
