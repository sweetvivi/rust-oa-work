// 抓取页面 DOM 结构，便于定位表单元素
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.PORT || 9380);
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-remote-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TARGET = process.argv[2] || 'daily';
const USER = process.argv[3] || 'demo_user';
const PASS = process.argv[4] || (process.env.OA_TEST_PASS || '');

async function waitCdp() {
  for (let i = 0; i < 200; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (res.ok) { const l = await res.json(); const p = l.find((t) => t.type === 'page'); if (p?.webSocketDebuggerUrl) return p.webSocketDebuggerUrl; }
    } catch { }
    await sleep(200);
  }
  throw new Error('CDP 未就绪');
}
class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url); this.id = 0; this.pending = new Map();
    this.ready = new Promise((res, rej) => { this.ws.addEventListener('open', () => res()); this.ws.addEventListener('error', rej); });
    this.ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && this.pending.has(m.id)) { const { resolve, reject } = this.pending.get(m.id); this.pending.delete(m.id); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); } });
  }
  send(method, params = {}) { const id = (this.id += 1); return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expression) { const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) return { __err: JSON.stringify(r.exceptionDetails).slice(0, 200) }; return r.result?.value; }
  async shot(n) { const r = await this.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n), Buffer.from(r.data, 'base64')); }
}

const proc = spawn(EDGE, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const cdp = new Cdp(await waitCdp());
await cdp.ready;
await cdp.send('Page.enable'); await cdp.send('Runtime.enable');
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

// 注入会话（登录流程已在 remote-e2e 验证）
const lr = await fetch(BASE + 'api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: USER, password: PASS }) });
const lj = await lr.json();
await cdp.send('Page.navigate', { url: BASE + 'login' });
await sleep(2000);
await cdp.eval(`localStorage.setItem('rust_oa_auth', JSON.stringify({ state: { token: ${JSON.stringify(lj.data.access_token)}, refreshToken: ${JSON.stringify(lj.data.refresh_token)}, user: ${JSON.stringify(JSON.stringify(lj.data.user))} }, version: 0 })); true`);
await sleep(300);
await cdp.send('Page.navigate', { url: BASE + TARGET });
await sleep(3000);

const dom = await cdp.eval(`(() => {
  const btns = [...document.querySelectorAll('button')].map(b => ({ t: (b.innerText||'').replace(/\\s+/g,' ').trim().slice(0,20), cls: b.className.slice(0,60) })).filter(x=>x.t);
  const inputs = [...document.querySelectorAll('input,textarea')].map(i => ({ tag: i.tagName, ph: i.placeholder||'', name: i.name||'', id: i.id||'', cls: i.className.slice(0,40) }));
  const heads = [...document.querySelectorAll('h1,h2,h3,h4,.ant-card-head-title,.ant-drawer-title')].map(x=>(x.innerText||'').trim().slice(0,24)).filter(Boolean);
  return { btns, inputs, heads, text: document.body.innerText.slice(0, 700) };
})()`);
console.log(JSON.stringify(dom, null, 1));
await cdp.shot(`dom-${TARGET.replace(/\//g, '-')}-${USER}.png`);
await cdp.send('Browser.close').catch(() => { });
proc.kill();
