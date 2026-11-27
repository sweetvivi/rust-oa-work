// UI 补充巡检：登录页 / 暗色主题 / 窄屏布局。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9336;
const BASE = 'http://localhost:5273/';
const OUT_DIR = path.resolve(process.cwd());
const PROFILE = path.join(OUT_DIR, '.edge-profile-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitCdp() {
  for (let i = 0; i < 150; i += 1) {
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
      }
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
    if (r.exceptionDetails) throw new Error('页面脚本异常: ' + JSON.stringify(r.exceptionDetails));
    return r.result?.value;
  }
  async shot(name) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(r.data, 'base64'));
    console.log('截图:', name);
  }
  close() { this.ws.close(); }
}

async function waitUntil(cdp, expr, timeoutMs = 12000, label = '') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await cdp.eval(expr)) return true;
    await sleep(250);
  }
  throw new Error('等待超时: ' + label);
}

async function main() {
  const edge = spawn(EDGE, [
    '--headless=new', `--remote-debugging-port=${PORT}`, '--disable-gpu',
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
    '--window-size=1440,900', `--user-data-dir=${PROFILE}`, 'about:blank',
  ], { stdio: 'ignore' });

  let cdp;
  try {
    cdp = new Cdp(await waitCdp());
    await cdp.ready;
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    // 1) 登录页（未登录状态）
    await cdp.send('Page.navigate', { url: BASE });
    await waitUntil(cdp, `document.body.innerText.includes('用户名')`, 15000, '登录页');
    await sleep(1200);
    await cdp.shot('audit-login.png');

    // 登录
    const login = await cdp.eval(`
      (async () => {
        const res = await fetch('/api/auth/login', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: 'please_change_me_before_first_login' })
        });
        const json = await res.json();
        if (json.code !== 0) return 'LOGIN_FAIL';
        localStorage.setItem('rust_oa_auth', JSON.stringify({
          state: { token: json.data.access_token, refreshToken: json.data.refresh_token, user: json.data.user },
          version: 0,
        }));
        return 'LOGIN_OK';
      })()
    `);
    console.log('登录:', login);

    // 2) 暗色主题 - 仪表盘
    await cdp.eval(`localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: 'dark', accent: 'blue' }, version: 0 })); true`);
    await cdp.send('Page.navigate', { url: BASE + 'dashboard' });
    await sleep(3000);
    await waitUntil(cdp, `location.pathname !== '/login' && !!document.querySelector('.ant-layout')`, 20000, '工作台');
    await sleep(800);
    await cdp.shot('audit-dashboard-dark.png');

    // 3) 窄屏 1280 - 仪表盘与工单
    await cdp.eval(`localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: 'light', accent: 'blue' }, version: 0 })); true`);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: BASE + 'dashboard' });
    await sleep(2600);
    await cdp.shot('audit-dashboard-1280.png');
    await cdp.send('Page.navigate', { url: BASE + 'tickets' });
    await sleep(2200);
    await cdp.shot('audit-tickets-1280.png');
    const narrow = await cdp.eval(`({
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      vw: window.innerWidth,
    })`);
    console.log('1280 溢出检查:', JSON.stringify(narrow));

    // 4) 平板 900 宽，检查侧栏折叠与表格
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 800, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: BASE + 'tickets' });
    await sleep(2400);
    await cdp.shot('audit-tickets-900.png');
    const tablet = await cdp.eval(`({
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      vw: window.innerWidth,
      siderVisible: !!document.querySelector('.ant-layout-sider') && getComputedStyle(document.querySelector('.ant-layout-sider')).display !== 'none',
      menus: document.querySelectorAll('.ant-menu-item').length,
    })`);
    console.log('900 宽度检查:', JSON.stringify(tablet));
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(600);
  }
}

main().catch((e) => { console.error('巡检失败:', e); process.exit(1); });
