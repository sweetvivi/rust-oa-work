// 线上环境端到端：真实登录 + 菜单可见性 + 控制台/网络错误收集
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.PORT || 9370);
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-remote-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ACCTS = [
  ['admin', 'please_change_me_before_first_login'],
  ['mgr_tech', (process.env.OA_TEST_PASS || '')],
  ['mgr_sales', (process.env.OA_TEST_PASS || '')],
  ['wang_sales', (process.env.OA_TEST_PASS || '')],
  ['zhou_sales', (process.env.OA_TEST_PASS || '')],
  ['liu_pm', (process.env.OA_TEST_PASS || '')],
  ['chen_support', (process.env.OA_TEST_PASS || '')],
  ['demo_user', (process.env.OA_TEST_PASS || '')],
  ['hr_li', (process.env.OA_TEST_PASS || '')],
];

async function waitCdp() {
  for (let i = 0; i < 200; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const p = list.find((t) => t.type === 'page');
        if (p?.webSocketDebuggerUrl) return p.webSocketDebuggerUrl;
      }
    } catch { /* not ready */ }
    await sleep(200);
  }
  throw new Error('CDP 未就绪');
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', () => res());
      this.ws.addEventListener('error', rej);
    });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
        return;
      }
      if (m.method) this.events.push(m);
    });
  }
  send(method, params = {}) {
    const id = (this.id += 1);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) return { __err: JSON.stringify(r.exceptionDetails).slice(0, 200) };
    return r.result?.value;
  }
  async shot(name) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
  }
  take() {
    const e = this.events;
    this.events = [];
    return e;
  }
}

const errsOf = (events) => {
  const out = { console: [], http: [] };
  for (const e of events) {
    if (e.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(e.params.type)) {
      out.console.push(e.params.type + ': ' + e.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 160));
    }
    if (e.method === 'Runtime.exceptionThrown') {
      out.console.push('exception: ' + (e.params.exceptionDetails?.exception?.description || '').slice(0, 160));
    }
    if (e.method === 'Network.responseReceived') {
      const { status, url } = e.params.response;
      if (status >= 400) out.http.push(`${status} ${url.replace(BASE.replace(/\/$/, ''), '')}`);
    }
  }
  return out;
};

const proc = spawn(EDGE, [
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1440,900', 'about:blank',
], { stdio: 'ignore' });

const wsUrl = await waitCdp();
const cdp = new Cdp(wsUrl);
await cdp.ready;
await cdp.send('Page.enable');
await cdp.send('Runtime.enable');
await cdp.send('Network.enable');
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

async function login(u, p) {
  await cdp.send('Page.navigate', { url: BASE + 'login' });
  await sleep(2600);
  const ok = await cdp.eval(`(async () => {
    const inputs = [...document.querySelectorAll('input')];
    const setVal = (el, v) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    setVal(inputs[0], ${JSON.stringify(u)});
    setVal(inputs[1], ${JSON.stringify(p)});
    await new Promise(r => setTimeout(r, 200));
    const btn = [...document.querySelectorAll('button')].find(b => b.type === 'submit' || /登\\s*录/.test(b.textContent || ''));
    if (!btn) return 'no-button';
    btn.click();
    return 'clicked';
  })()`);
  await sleep(3200);
  const info = await cdp.eval(`(() => {
    const t = document.body.innerText;
    const menu = [...document.querySelectorAll('.ant-menu-item, .ant-menu-submenu-title')].map(x => (x.innerText||'').trim()).filter(Boolean);
    return { url: location.pathname, menu, toast: (document.querySelector('.ant-message')?.innerText||'').replace(/\\n/g,' ').slice(0,60), textLen: t.length };
  })()`);
  return { ok, ...info };
}

const report = {};
for (const [u, p] of ACCTS) {
  cdp.take();
  const r = await login(u, p);
  const e = errsOf(cdp.take());
  report[u] = { ...r, ...e };
  console.log(`\n--- ${u} ---`);
  console.log('  登录:', r.ok, '→', r.url, '| 提示:', r.toast || '（无）');
  console.log('  菜单:', r.menu.join(' / ') || '（无）');
  if (e.http.length) console.log('  HTTP 异常:', [...new Set(e.http)].join(' | '));
  if (e.console.length) console.log('  控制台:', [...new Set(e.console)].slice(0, 4).join(' | '));
  await cdp.shot(`remote-${u}-dashboard.png`);
}

// 超管遍历关键页面，收集错误
console.log('\n=== 超管遍历页面 ===');
await login('admin', 'please_change_me_before_first_login');
const pages = ['dashboard', 'customers', 'tickets', 'projects', 'projects/reports', 'projects/reports/publish',
  'sales/reports', 'ai/ops', 'ai/ops/finance', 'ai/suppliers', 'system/users', 'system/organization',
  'system/roles', 'system/time', 'system/sound', 'notifications', 'profile'];
const pageErrs = {};
for (const p of pages) {
  cdp.take();
  await cdp.send('Page.navigate', { url: BASE + p });
  await sleep(2600);
  const e = errsOf(cdp.take());
  const info = await cdp.eval(`({ h: document.documentElement.scrollHeight, ov: document.documentElement.scrollWidth > window.innerWidth + 1, txt: (document.querySelector('h1,h2,.page-title')?.innerText||'').slice(0,30), body: document.body.innerText.length })`);
  pageErrs[p] = { ...e, ...info };
  const flag = e.http.length ? 'HTTP:' + [...new Set(e.http.map(x => x.split(' ')[0]))].join(',') : '';
  const cons = e.console.length ? 'CONSOLE:' + e.console.length : '';
  console.log(`  ${p.padEnd(24)} h=${String(info.h).padStart(5)} 溢出=${info.ov ? 'YES' : 'no '}  ${flag} ${cons}`);
}
fs.writeFileSync(path.join(OUT, 'remote-e2e.json'), JSON.stringify({ report, pageErrs }, null, 1));

await cdp.send('Browser.close').catch(() => { });
proc.kill();
console.log('\n完成，结果写入 remote-e2e.json');
