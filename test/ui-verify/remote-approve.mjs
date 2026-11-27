// 审批中心：通过第一条待办，验证闭环
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.PORT || 9397);
const API = 'http://127.0.0.1:12323/api';
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-remote-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const USER = process.env.USER_NAME || 'mgr_sales';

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
await cdp.send('Page.navigate', { url: BASE + 'approvals' });
await sleep(3200);
cdp.take();

const dom = await cdp.eval(`(() => ({
  rows: document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length,
  btns: [...document.querySelectorAll('button')].map(b => (b.innerText||'').replace(/\\s+/g,' ').trim()).filter(Boolean).slice(0, 12),
  text: document.body.innerText.slice(0, 500)
}))()`);
console.log('页面状态:', JSON.stringify(dom, null, 1));
await cdp.shot(`approvals-${USER}-before.png`);

const res = await cdp.eval(`(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const log = [];
  const btn = [...document.querySelectorAll('button')].find(b => /通过|同意|批准/.test(b.innerText || ''));
  if (!btn) { log.push('未找到通过按钮'); return { log }; }
  log.push('点击: ' + btn.innerText.trim());
  btn.click();
  await sleep(1200);
  const ta = document.querySelector('.ant-modal textarea, .ant-modal input.ant-input');
  if (ta) {
    const proto = ta.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(ta, '[测试]审批通过');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    log.push('已填审批意见(' + ta.tagName + ')');
  } else log.push('无意见输入框');
  const ok = [...document.querySelectorAll('.ant-modal button')].find(b => /确定|确认|提交|通过/.test(b.innerText || ''));
  if (ok) { ok.click(); log.push('确认弹窗'); }
  await sleep(2500);
  return { log, toast: (document.querySelector('.ant-message')?.innerText || '').replace(/\\n/g, ' ').slice(0, 90) };
})()`);
await sleep(800);
const evs = cdp.take();
const posts = [];
for (const e of evs) {
  if (e.method === 'Network.requestWillBeSent') {
    const r = e.params.request;
    if (r.method !== 'GET' && r.url.includes('/api/')) posts.push({ m: r.method, u: r.url.split('/api')[1], body: (r.postData || '').slice(0, 300) });
  }
  if (e.method === 'Network.responseReceived' && e.params.response.status >= 400) posts.push({ status: e.params.response.status, u: e.params.response.url.split('/api')[1] });
}
console.log('动作:', JSON.stringify(res, null, 1));
console.log('请求:', JSON.stringify(posts, null, 1));
await cdp.shot(`approvals-${USER}-after.png`);
await cdp.send('Browser.close').catch(() => { });
proc.kill();
