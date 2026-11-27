// 在线上页面执行真实操作，抓取请求体与结果
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.PORT || 9385);
const API = 'http://127.0.0.1:12323/api';
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-remote-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const USER = process.env.USER_NAME || 'demo_user';
const PASS = (process.env.OA_TEST_PASS || '');
const PAGE = process.env.PAGE || 'daily';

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
    this.ws = new WebSocket(url); this.id = 0; this.pending = new Map(); this.events = [];
    this.ready = new Promise((res, rej) => { this.ws.addEventListener('open', () => res()); this.ws.addEventListener('error', rej); });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) { const { resolve, reject } = this.pending.get(m.id); this.pending.delete(m.id); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); return; }
      if (m.method) this.events.push(m);
    });
  }
  send(method, params = {}) { const id = (this.id += 1); return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expression) { const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) return { __err: JSON.stringify(r.exceptionDetails).slice(0, 300) }; return r.result?.value; }
  async shot(n) { const r = await this.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n), Buffer.from(r.data, 'base64')); }
  take() { const e = this.events; this.events = []; return e; }
}

const lr = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: USER, password: PASS }) });
const lj = await lr.json();
if (!lj?.data?.access_token) { console.log('登录失败', lj); process.exit(1); }

const proc = spawn(EDGE, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const cdp = new Cdp(await waitCdp());
await cdp.ready;
await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Network.enable');
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

await cdp.send('Page.navigate', { url: BASE + 'login' });
await sleep(1800);
await cdp.eval(`localStorage.setItem('rust_oa_auth', ${JSON.stringify(JSON.stringify({ state: { token: lj.data.access_token, refreshToken: lj.data.refresh_token, user: lj.data.user }, version: 0 }))}); true`);
await cdp.send('Page.navigate', { url: BASE + PAGE });
await sleep(3200);
cdp.take();

const result = await cdp.eval(`(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const setVal = (el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const clickText = (re) => {
    const b = [...document.querySelectorAll('button')].find(x => re.test((x.innerText || '').replace(/\\s+/g, '')));
    if (b) { b.click(); return true; } return false;
  };
  const log = [];

  // 1) 主输入框（工作内容/事由等）
  const ta = document.querySelector('textarea');
  const mainInput = ta || [...document.querySelectorAll('input.ant-input')].find(i => (i.placeholder || '').length > 3);
  if (mainInput) { setVal(mainInput, '[测试]自动化流程验证 ' + new Date().toISOString().slice(11, 19)); log.push('已填写: ' + (mainInput.placeholder || 'textarea')); }
  else log.push('未找到主输入框');

  // 2) 点提交类按钮
  let clicked = false;
  for (const re of [/提交日报/, /提交/, /保存/, /申请/, /新增/, /创建/]) {
    if (clickText(re)) { clicked = true; log.push('点击: ' + re); break; }
  }
  if (!clicked) log.push('未找到提交按钮');

  await sleep(1500);
  // 处理二次确认弹窗
  const ok = [...document.querySelectorAll('.ant-modal button, .ant-popconfirm button')].find(b => /确定|确认|提交|是/.test(b.innerText || ''));
  if (ok) { ok.click(); log.push('确认弹窗'); await sleep(2500); }

  const toast = (document.querySelector('.ant-message')?.innerText || '').replace(/\\n/g, ' ').slice(0, 80);
  const errs = [...document.querySelectorAll('.ant-form-item-explain-error')].map(e => e.innerText).slice(0, 3);
  return { log, toast, errs, url: location.href };
})()`);

await sleep(1200);
const evs = cdp.take();
const posts = [];
for (const e of evs) {
  if (e.method === 'Network.requestWillBeSent') {
    const req = e.params.request;
    if (req.url.includes('/api/') && req.method !== 'GET') posts.push({ url: req.url.split('/api')[1], method: req.method, body: (req.postData || '').slice(0, 400) });
  }
  if (e.method === 'Network.responseReceived' && e.params.response.status >= 400) {
    posts.push({ url: e.params.response.url.split('/api')[1], status: e.params.response.status });
  }
}
console.log('页面:', PAGE, '用户:', USER);
console.log('动作:', JSON.stringify(result, null, 1));
console.log('请求:', JSON.stringify(posts, null, 1));
await cdp.shot(`act-${PAGE.replace(/\//g, '-')}-${USER}.png`);
await cdp.send('Browser.close').catch(() => { });
proc.kill();
