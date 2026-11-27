// UI 巡检：Edge headless + CDP 自动登录，遍历主要页面截图并采集基础度量。
// 仅用于本地检查，不属于业务代码。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9335;
const BASE = 'http://localhost:5273/';
const OUT_DIR = path.resolve(process.cwd());
const PROFILE = path.join(OUT_DIR, '.edge-profile-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGES = [
  ['/dashboard', 'dashboard', '仪表盘'],
  ['/tickets', 'tickets', '工单列表'],
  ['/customers', 'customers', '客户'],
  ['/projects', 'projects', '项目'],
  ['/projects/reports', 'project-reports', '项目日报'],
  ['/sales/reports', 'sales-reports', '销售报表'],
  ['/ai/suppliers', 'suppliers', '供应商'],
  ['/ai/ops', 'ai-ops', '平台运营'],
  ['/system/users', 'users', '用户管理'],
  ['/system/organization', 'organization', '组织架构'],
  ['/system/roles', 'roles', '角色权限'],
  ['/notifications', 'notifications', '通知'],
  ['/profile', 'profile', '个人中心'],
];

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
  }

  close() { this.ws.close(); }
}

async function waitUntil(cdp, expression, timeoutMs = 12000, label = '') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ok = await cdp.eval(expression);
    if (ok) return true;
    await sleep(250);
  }
  throw new Error('等待超时: ' + label);
}

// 采集页面度量：横向溢出、字号过小元素、空态、表格行数、卡片数
const MEASURE = `(() => {
  const de = document.documentElement;
  const overflowX = de.scrollWidth - window.innerWidth;
  const smallFonts = [...document.querySelectorAll('.oa-content *')].filter((el) => {
    if (!el.textContent || el.children.length > 3) return false;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    return fs > 0 && fs < 11.5;
  }).length;
  const tinyGray = [...document.querySelectorAll('.oa-content *')].filter((el) => {
    if (!el.textContent || el.children.length > 2) return false;
    const s = getComputedStyle(el);
    const fs = parseFloat(s.fontSize);
    return fs <= 12 && /rgb\\(1[5-9]\\d, 1[6-9]\\d, 1[7-9]\\d\\)/.test(s.color);
  }).length;
  return {
    path: location.pathname,
    title: document.querySelector('.page-header h1')?.textContent?.trim()
      ?? document.querySelector('.page-header')?.textContent?.trim()?.slice(0, 40) ?? null,
    overflowX,
    bodyScrollH: de.scrollHeight,
    viewportH: window.innerHeight,
    smallFonts,
    tinyGray,
    hasEmpty: !!document.querySelector('.ant-empty, .data-empty'),
    emptyText: document.querySelector('.ant-empty-description, .data-empty')?.textContent?.trim()?.slice(0, 60) ?? null,
    tableRows: document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length,
    cards: document.querySelectorAll('.ant-card, .surface-card, .metric-card').length,
    buttons: document.querySelectorAll('.oa-content button').length,
  };
})()`;

async function main() {
  const edge = spawn(EDGE, [
    '--headless=new', `--remote-debugging-port=${PORT}`, '--disable-gpu',
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
    '--window-size=1440,900', `--user-data-dir=${PROFILE}`, 'about:blank',
  ], { stdio: 'ignore' });

  let cdp;
  const report = [];
  try {
    cdp = new Cdp(await waitCdp());
    await cdp.ready;
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
    });

    await cdp.send('Page.navigate', { url: BASE });
    await waitUntil(cdp, `document.body.innerText.includes('用户名')`, 15000, '登录页出现');
    await sleep(800);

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
    if (login !== 'LOGIN_OK') throw new Error('登录失败');

    await cdp.send('Page.navigate', { url: BASE + 'dashboard' });
    await sleep(2600);
    await waitUntil(cdp, `location.pathname !== '/login' && !!document.querySelector('.ant-layout')`, 20000, '进入工作台');

    for (const [p, slug, cn] of PAGES) {
      await cdp.send('Page.navigate', { url: BASE.replace(/\/$/, '') + p });
      await sleep(2200);
      const m = await cdp.eval(MEASURE);
      await cdp.shot(`audit-${slug}.png`);
      console.log(`${cn.padEnd(6)} ${JSON.stringify(m)}`);
      report.push({ cn, slug, ...m });
    }
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(600);
  }
  fs.writeFileSync(path.join(OUT_DIR, 'audit-report.json'), JSON.stringify(report, null, 2));
}

main().catch((e) => { console.error('巡检失败:', e); process.exit(1); });
