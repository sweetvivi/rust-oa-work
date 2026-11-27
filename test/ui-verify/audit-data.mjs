// 有数据状态下的页面截图：工单/客户/项目 表格 + 工单详情抽屉 + 窄屏表头。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9337;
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

async function go(cdp, p, w = 1440, h = 900) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: BASE.replace(/\/$/, '') + p });
  await sleep(2400);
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

    await cdp.send('Page.navigate', { url: BASE });
    await waitUntil(cdp, `document.body.innerText.includes('用户名')`, 15000, '登录页');
    await sleep(600);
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
    if (login !== 'LOGIN_OK') throw new Error('登录失败');

    await go(cdp, '/tickets');
    // 默认视角「我部门的」按部门过滤，测试工单发往技术部，需切到「全部可见」
    await cdp.eval(`
      (() => {
        const tab = [...document.querySelectorAll('.ant-tabs-tab')].find((t) => t.textContent.includes('全部可见'));
        tab?.click();
        return !!tab;
      })()
    `);
    await sleep(1600);
    await waitUntil(cdp, `document.querySelectorAll('.ant-table-row').length > 0`, 12000, '工单数据');
    await sleep(600);
    await cdp.shot('data-tickets-1440.png');
    const t1 = await cdp.eval(`({
      rows: document.querySelectorAll('.ant-table-row').length,
      rowH: Math.round(document.querySelector('.ant-table-row')?.getBoundingClientRect().height || 0),
      tableW: Math.round(document.querySelector('.ant-table')?.getBoundingClientRect().width || 0),
      scrollW: document.querySelector('.ant-table-body')?.scrollWidth ?? null,
      needScroll: (document.querySelector('.ant-table-body')?.scrollWidth || 0) > (document.querySelector('.ant-table-body')?.clientWidth || 0),
    })`);
    console.log('工单表格:', JSON.stringify(t1));

    // 工单详情抽屉
    await cdp.eval(`document.querySelector('.ant-table-row')?.dispatchEvent(new MouseEvent('dblclick', {bubbles:true})); true`);
    await sleep(1800);
    await cdp.shot('data-ticket-detail.png');

    await go(cdp, '/tickets', 900, 800);
    await cdp.eval(`
      (() => {
        const tab = [...document.querySelectorAll('.ant-tabs-tab')].find((t) => t.textContent.includes('全部可见'));
        tab?.click();
        return !!tab;
      })()
    `);
    await sleep(1600);
    await waitUntil(cdp, `document.querySelectorAll('.ant-table-row').length > 0`, 12000, '工单窄屏');
    await sleep(600);
    await cdp.shot('data-tickets-900.png');
    const t2 = await cdp.eval(`({
      needScroll: (document.querySelector('.ant-table-body')?.scrollWidth || 0) > (document.querySelector('.ant-table-body')?.clientWidth || 0),
      bodyScrollW: document.querySelector('.ant-table-body')?.scrollWidth ?? null,
      bodyClientW: document.querySelector('.ant-table-body')?.clientWidth ?? null,
    })`);
    console.log('工单 900 宽:', JSON.stringify(t2));

    await go(cdp, '/customers');
    await sleep(800);
    await cdp.shot('data-customers.png');

    await go(cdp, '/projects');
    await sleep(800);
    await cdp.shot('data-projects.png');

    await go(cdp, '/dashboard');
    await sleep(800);
    await cdp.shot('data-dashboard.png');
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(600);
  }
}

main().catch((e) => { console.error('截图失败:', e); process.exit(1); });
