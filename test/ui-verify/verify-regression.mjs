// 回归检查：改过的页面 + 空态按钮 + 暗色主题
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9341;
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

/** 通用体检：横向溢出、空态按钮、残留英文枚举 */
const HEALTH = `(() => {
  const body = document.querySelector('.ant-table-body') || document.querySelector('.ant-table-content');
  const empty = document.querySelector('.ant-empty');
  const emptyBtn = empty ? empty.querySelector('.ant-btn') : null;
  const text = document.body.innerText;
  const bad = ['planning','in_progress','self_only','dept_own','following','potential','signed','lost']
    .filter(w => new RegExp('(^|[^a-z_])' + w + '([^a-z_]|$)').test(text));
  return {
    tableOverflow: body ? Math.max(0, body.scrollWidth - body.clientWidth) : null,
    pageOverflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    hasEmpty: !!empty,
    emptyText: empty ? empty.innerText.replace(/\\s+/g,' ').slice(0,50) : null,
    emptyHasButton: !!emptyBtn,
    emptyBtnText: emptyBtn ? emptyBtn.innerText.trim() : null,
    badWords: bad,
  };
})()`;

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
    await sleep(500);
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

    // 角色与权限（scopeLabels 改成共享导入后的回归）
    await go(cdp, '/system/roles');
    await sleep(1200);
    await cdp.shot('reg-roles.png');
    const roles = await cdp.eval(`({
      scopeTags: [...document.querySelectorAll('.ant-table-tbody .ant-tag')].map(t=>t.innerText).slice(0,6),
      health: ${HEALTH},
    })`);
    console.log('角色页:', JSON.stringify(roles, null, 1));

    // 用户管理（空态按钮）
    await go(cdp, '/system/users');
    await sleep(1000);
    await cdp.shot('reg-users.png');
    console.log('用户页:', JSON.stringify(await cdp.eval(HEALTH)));

    // 组织架构
    await go(cdp, '/system/organization');
    await sleep(1200);
    await cdp.shot('reg-organization.png');
    console.log('组织架构:', JSON.stringify(await cdp.eval(HEALTH)));

    // 供应商（空态按钮）
    await go(cdp, '/ai/suppliers');
    await sleep(1200);
    await cdp.shot('reg-suppliers.png');
    console.log('供应商页:', JSON.stringify(await cdp.eval(HEALTH)));

    // 客户列表（回归）
    await go(cdp, '/customers');
    await sleep(1000);
    await cdp.shot('reg-customers.png');
    console.log('客户页:', JSON.stringify(await cdp.eval(HEALTH)));

    // 暗色主题仪表盘
    await cdp.eval(`localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: 'dark', accent: 'blue' }, version: 0 })); true`);
    await go(cdp, '/dashboard');
    await sleep(1800);
    await cdp.shot('reg-dashboard-dark.png');
    const dark = await cdp.eval(`(() => {
      const icons = [...document.querySelectorAll('.metric-icon')].slice(0,4).map(el => getComputedStyle(el).backgroundColor);
      const note = document.querySelector('.metric-note');
      const tertiary = getComputedStyle(document.documentElement).getPropertyValue('--oa-text-tertiary').trim();
      return { bg: getComputedStyle(document.body).backgroundColor, iconBgs: icons, noteColor: note ? getComputedStyle(note).color : null, tertiary };
    })()`);
    console.log('暗色仪表盘:', JSON.stringify(dark, null, 1));

    // 恢复浅色
    await cdp.eval(`localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: 'light', accent: 'blue' }, version: 0 })); true`);
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(600);
  }
}

main().catch((e) => { console.error('回归检查失败:', e); process.exit(1); });
