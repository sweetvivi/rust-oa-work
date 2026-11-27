// 分角色遍历各自菜单页面，统计 4xx 与页面报错
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.PORT || 9450);
const API = 'http://127.0.0.1:12323/api';
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-remote-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PLAN = {
  mgr_tech: ['dashboard','customers','tickets','opportunities','sales/reports','daily','daily/review','leave','projects','summaries','system/users','system/organization'],
  mgr_sales: ['dashboard','customers','tickets','opportunities','sales/reports','daily','daily/review','leave','projects','summaries','system/users','system/organization'],
  wang_sales: ['dashboard','customers','opportunities','sales/reports','daily','leave'],
  liu_pm: ['dashboard','tickets','daily','leave','projects','summaries'],
  chen_support: ['dashboard','tickets','daily','leave'],
  regress_role_test: ['dashboard','customers','tickets','daily','leave','projects'],
  hr_li: ['dashboard','leave','system/users','system/organization'],
};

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
  async eval(e) { const r = await this.send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) return { __err: JSON.stringify(r.exceptionDetails).slice(0, 150) }; return r.result?.value; }
  take() { const e = this.events; this.events = []; return e; }
}

const proc = spawn(EDGE, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const cdp = new Cdp(await waitCdp());
await cdp.ready;
await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Network.enable');
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

const summary = [];
for (const [user, pages] of Object.entries(PLAN)) {
  const lr = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: (process.env.OA_TEST_PASS || '') }) });
  const lj = await lr.json();
  await cdp.send('Page.navigate', { url: BASE + 'login' });
  await sleep(1500);
  await cdp.eval(`localStorage.setItem('rust_oa_auth', ${JSON.stringify(JSON.stringify({ state: { token: lj.data.access_token, refreshToken: lj.data.refresh_token, user: lj.data.user }, version: 0 }))}); true`);
  console.log(`\n--- ${user} ---`);
  for (const p of pages) {
    cdp.take();
    await cdp.send('Page.navigate', { url: BASE + p });
    await sleep(2300);
    const evs = cdp.take();
    const bad = [];
    for (const e of evs) if (e.method === 'Network.responseReceived' && e.params.response.status >= 400) bad.push(e.params.response.status + ' ' + e.params.response.url.split('/api')[1]);
    const toasts = await cdp.eval(`[...document.querySelectorAll('.ant-message-notice-content')].map(x=>x.innerText.trim())`);
    const ov = await cdp.eval(`document.documentElement.scrollWidth > window.innerWidth + 1`);
    summary.push({ user, page: p, bad: [...new Set(bad)], toasts, ov });
    const flag = bad.length ? '✗ ' + [...new Set(bad.map(x => x.split(' ')[0]))].join(',') : '✓';
    console.log(`  ${p.padEnd(22)} ${flag}${toasts.length ? '  提示: ' + toasts.join(' / ').slice(0, 70) : ''}${ov ? '  横向溢出' : ''}`);
  }
}
fs.writeFileSync(path.join(OUT, 'remote-roles-sweep.json'), JSON.stringify(summary, null, 1));
await cdp.send('Browser.close').catch(() => { });
proc.kill();
