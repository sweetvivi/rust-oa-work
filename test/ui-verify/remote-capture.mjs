// 抓取线上各页面实际调用的接口，并检查页面渲染状态
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.PORT || 9375);
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-remote-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitCdp() {
  for (let i = 0; i < 200; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const p = list.find((t) => t.type === 'page');
        if (p?.webSocketDebuggerUrl) return p.webSocketDebuggerUrl;
      }
    } catch { }
    await sleep(200);
  }
  throw new Error('CDP 未就绪');
}
class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url); this.id = 0; this.pending = new Map(); this.events = [];
    this.ready = new Promise((res, rej) => { this.ws.addEventListener('open', () => res()); this.ws.addEventListener('error', rej); });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) { const { resolve, reject } = this.pending.get(m.id); this.pending.delete(m.id); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); return; }
      if (m.method) this.events.push(m);
    });
  }
  send(method, params = {}) {
    const id = (this.id += 1);
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) return { __err: JSON.stringify(r.exceptionDetails).slice(0, 150) };
    return r.result?.value;
  }
  async shot(n) { const r = await this.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n), Buffer.from(r.data, 'base64')); }
  take() { const e = this.events; this.events = []; return e; }
}

const proc = spawn(EDGE, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const cdp = new Cdp(await waitCdp());
await cdp.ready;
await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Network.enable');
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

async function login(u, p) {
  await cdp.send('Page.navigate', { url: BASE + 'login' });
  await sleep(2500);
  await cdp.eval(`(async () => {
    const inputs=[...document.querySelectorAll('input')];
    const set=(el,v)=>{Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}))};
    set(inputs[0],${JSON.stringify(u)});set(inputs[1],${JSON.stringify(p)});
    await new Promise(r=>setTimeout(r,200));
    [...document.querySelectorAll('button')].find(b=>b.type==='submit'||/登\\s*录/.test(b.textContent||''))?.click();
  })()`);
  await sleep(3000);
}

await login('admin', 'please_change_me_before_first_login');

const pages = ['daily', 'daily/review', 'leave', 'approvals', 'opportunities', 'summaries', 'system/agent', 'system/summary-ai'];
for (const p of pages) {
  cdp.take();
  await cdp.send('Page.navigate', { url: BASE + p });
  await sleep(2800);
  const evs = cdp.take();
  const api = [];
  const bad = [];
  for (const e of evs) {
    if (e.method === 'Network.requestWillBeSent') {
      const u = e.params.request.url;
      if (u.includes('/api/')) api.push(e.params.request.method + ' ' + u.split('/api')[1]);
    }
    if (e.method === 'Network.responseReceived' && e.params.response.status >= 400) {
      bad.push(e.params.response.status + ' ' + e.params.response.url.split('/api')[1]);
    }
  }
  const state = await cdp.eval(`(() => {
    const t = document.body.innerText;
    return { h: document.documentElement.scrollHeight, len: t.length,
      empty: /暂无|没有数据|No Data/.test(t),
      rows: document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length,
      err: (document.querySelector('.ant-alert-error,.ant-result-title')?.innerText||'').slice(0,40) };
  })()`);
  console.log(`\n--- /${p} --- 高度=${state.h} 行数=${state.rows} 空态=${state.empty} 文本=${state.len}`);
  console.log('  接口:', [...new Set(api)].slice(0, 8).join(' | ') || '（无）');
  if (bad.length) console.log('  失败:', [...new Set(bad)].join(' | '));
  if (state.err) console.log('  页面错误:', state.err);
  await cdp.shot(`remote-page-${p.replace(/\//g, '-')}.png`);
}

await cdp.send('Browser.close').catch(() => { });
proc.kill();
