// 抓线上侧边栏菜单，确认哪些模块有前端入口
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9520;
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-menu-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
}

async function cdpUrl() {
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

const child = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--window-size=1440,900', '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });

try {
  const cdp = new Cdp(await cdpUrl());
  await cdp.ready;
  await cdp.send('Page.enable');
  await cdp.send('Network.enable');
  await cdp.send('Network.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Page.navigate', { url: BASE + 'login' });
  await sleep(2500);

  const lr = await fetch(BASE + 'api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: (process.env.OA_TEST_PASS || '') }),
  });
  const lj = await lr.json();
  await cdp.eval(`localStorage.setItem('rust_oa_auth', JSON.stringify({ state: { token: ${JSON.stringify(lj.data.access_token)}, refreshToken: ${JSON.stringify(lj.data.refresh_token)}, user: ${JSON.stringify(JSON.stringify(lj.data.user))} }, version: 0 })); true`);

  await cdp.send('Page.navigate', { url: BASE + 'dashboard' });
  await sleep(4000);

  // 抓 dashboard 加载期间发出的所有 API 请求
  const reqs = cdp.events.filter((e) => e.method === 'Network.requestWillBeSent').map((e) => e.params.request.url)
    .filter((u) => u.includes('/api/')).map((u) => u.replace(BASE, '/'));
  console.log('=== dashboard 加载期间的 API 请求 ===');
  [...new Set(reqs)].forEach((u) => console.log('  ', u));

  // 定位「公告」所在的 DOM 块
  const annBlock = await cdp.eval(`(() => {
    const all = [...document.querySelectorAll('.ant-card, .ant-col, section, div')]
      .filter(e => (e.innerText || '').includes('公告'));
    if (!all.length) return { found: false };
    // 取最小的那个（包含公告但子元素不再包含）
    const inner = all.filter(e => ![...e.children].some(c => (c.innerText || '').includes('公告')));
    const el = inner[0] || all[0];
    const btns = [...el.querySelectorAll('button, a')].map(b => (b.innerText || '').trim() || b.getAttribute('aria-label') || '(icon)');
    return { found: true, text: (el.innerText || '').slice(0, 400), buttons: btns };
  })()`);
  console.log('\n=== 「公告」所在区块 ===');
  console.log(JSON.stringify(annBlock, null, 1));

  const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'menu-dashboard.png'), Buffer.from(r.data, 'base64'));

  const menu = await cdp.eval(`(() => {
    const s = document.querySelector('.ant-layout-sider') || document.querySelector('aside');
    if (!s) return { err: 'no sider' };
    const items = [...s.querySelectorAll('.ant-menu-item, .ant-menu-submenu-title')].map(e => (e.innerText || '').trim()).filter(Boolean);
    return { items, raw: (s.innerText || '').split('\\n').map(x => x.trim()).filter(Boolean) };
  })()`);

  console.log('=== 侧边栏菜单项 ===');
  for (const it of (menu.items || menu.raw || [])) console.log('  -', it);

  const probe = await cdp.eval(`(() => {
    const t = document.body.innerText || '';
    return { 公告: t.includes('公告'), 报销: t.includes('报销'), 附件: t.includes('附件') };
  })()`);
  console.log('\n=== 当前页是否出现这些字样 ===');
  console.log(' ', JSON.stringify(probe));

  cdp.ws.close();
} finally {
  child.kill();
  await sleep(600);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch { }
}
