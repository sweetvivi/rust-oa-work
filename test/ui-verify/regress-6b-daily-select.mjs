// 新版日报页：打开「项目」下拉，看是否有选项
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.PORT || 9490);
const API = 'http://127.0.0.1:12323/api';
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-remote-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const USER = process.env.USER_NAME || 'wang_sales';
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
await sleep(3200);
cdp.take();

const res = await cdp.eval(`(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const sels = [...document.querySelectorAll('input[id^="rc_select_"]')].map(i => i.closest('[class*="select"]'));
  const log = ['select 输入框数量: ' + sels.length];
  // 逐个打开
  for (let i = 0; i < sels.length; i += 1) {
    const box = sels[i];
    if (!box) continue;
    box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    box.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await sleep(900);
    const dd = [...document.querySelectorAll('[class*="dropdown"]:not([class*="hidden"])')].pop();
    const opts = dd ? [...dd.querySelectorAll('[class*="item-option"]')].map(o => o.innerText.trim()) : [];
    const empty = dd ? (dd.innerText || '').includes('暂无数据') : false;
    log.push('  下拉#' + i + ': 选项=' + opts.length + ' ' + JSON.stringify(opts.slice(0, 6)) + (empty ? ' [暂无数据]' : ''));
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await sleep(300);
  }
  // 点添加明细再试一次
  const add = [...document.querySelectorAll('button')].find(b => /添加明细/.test(b.innerText || ''));
  if (add) { add.click(); await sleep(1200); log.push('已点「添加明细」'); }
  const sels2 = [...document.querySelectorAll('input[id^="rc_select_"]')].map(i => i.closest('[class*="select"]'));
  log.push('添加后 select 数量: ' + sels2.length);
  return log;
})()`);
console.log('用户:', USER);
console.log((res?.__err ? JSON.stringify(res) : (res || []).join('\n')));
const evs = cdp.take();
const bad = [];
for (const e of evs) if (e.method === 'Network.responseReceived' && e.params.response.status >= 400) bad.push(e.params.response.status + ' ' + e.params.response.url.split('/api')[1]);
console.log('失败请求:', [...new Set(bad)].join(' | ') || '（无）');
await cdp.shot(`daily-new-${USER}.png`);
await cdp.send('Browser.close').catch(() => { });
proc.kill();
