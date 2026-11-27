// 完整日报提交（有项目的用户）：选项目 → 填内容 → 提交
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.PORT || 9396);
const API = 'http://127.0.0.1:12323/api';
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-remote-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const USER = process.env.USER_NAME || 'liu_pm';

async function waitCdp() {
  for (let i = 0; i < 200; i += 1) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/json/list`); if (r.ok) { const l = await r.json(); const p = l.find((t) => t.type === 'page'); if (p?.webSocketDebuggerUrl) return p.webSocketDebuggerUrl; } } catch { }
    await sleep(200);
  }
  throw new Error('CDP 未就绪');
}
class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url); this.id = 0; this.pending = new Map(); this.events = [];
    this.ready = new Promise((res, rej) => { this.ws.addEventListener('open', () => res()); this.ws.addEventListener('error', rej); });
    this.ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && this.pending.has(m.id)) { const { resolve, reject } = this.pending.get(m.id); this.pending.delete(m.id); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); return; } if (m.method) this.events.push(m); });
  }
  send(method, params = {}) { const id = (this.id += 1); return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(e) { const r = await this.send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) return { __err: JSON.stringify(r.exceptionDetails).slice(0, 300) }; return r.result?.value; }
  async shot(n) { const r = await this.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n), Buffer.from(r.data, 'base64')); }
  take() { const e = this.events; this.events = []; return e; }
}

const lr = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: USER, password: (process.env.OA_TEST_PASS || '') }) });
const lj = await lr.json();
const proc = spawn(EDGE, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const cdp = new Cdp(await waitCdp());
await cdp.ready;
await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Network.enable');
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cdp.send('Page.navigate', { url: BASE + 'login' });
await sleep(1800);
await cdp.eval(`localStorage.setItem('rust_oa_auth', ${JSON.stringify(JSON.stringify({ state: { token: lj.data.access_token, refreshToken: lj.data.refresh_token, user: lj.data.user }, version: 0 }))}); true`);
await cdp.send('Page.navigate', { url: BASE + 'daily' });
await sleep(3500);
cdp.take();

const res = await cdp.eval(`(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const setVal = (el, v) => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
  const openSel = async (idx) => {
    const s = document.querySelectorAll('.ant-select')[idx];
    if (!s) return [];
    s.querySelector('.ant-select-selector')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await sleep(800);
    return [...document.querySelectorAll('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')];
  };
  const log = [];
  // 选项目（第二个 select）
  let opts = await openSel(1);
  log.push('项目下拉选项: ' + opts.length + ' → ' + JSON.stringify(opts.slice(0, 3).map(o => o.innerText.trim())));
  if (opts.length) {
    opts[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    opts[0].click();
    log.push('已选第一个项目');
  }
  await sleep(900);
  const inp = [...document.querySelectorAll('input.ant-input')].find(i => (i.placeholder || '').includes('工作内容'));
  if (inp) { setVal(inp, '[测试]自动化日报提交 验证'); log.push('已填内容'); }
  await sleep(400);
  const btn = [...document.querySelectorAll('button')].find(b => /提交日报/.test(b.innerText || ''));
  btn?.click(); log.push('点击提交');
  await sleep(3000);
  return { log, toast: (document.querySelector('.ant-message')?.innerText || '').replace(/\\n/g, ' ').slice(0, 100) };
})()`);
await sleep(800);
const evs = cdp.take();
const posts = [];
for (const e of evs) {
  if (e.method === 'Network.requestWillBeSent') {
    const r = e.params.request;
    if (r.url.includes('/api/') && r.method !== 'GET') posts.push({ m: r.method, u: r.url.split('/api')[1], body: (r.postData || '').slice(0, 500) });
  }
  if (e.method === 'Network.responseReceived' && e.params.response.status >= 400) posts.push({ status: e.params.response.status, u: e.params.response.url.split('/api')[1] });
}
console.log('用户:', USER);
console.log(JSON.stringify(res, null, 1));
console.log('请求:', JSON.stringify([...new Map(posts.map(p => [p.u + p.m + p.status, p])).values()], null, 1));
await cdp.shot(`daily-done-${USER}.png`);
await cdp.send('Browser.close').catch(() => { });
proc.kill();
