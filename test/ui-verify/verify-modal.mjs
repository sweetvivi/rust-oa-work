// UI 验证：Edge headless + CDP 自动登录、打开公告弹窗与角色弹窗并截图 + 量取关键尺寸。
// 仅用于本地验证，不属于业务代码。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9333;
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
    console.log('截图已保存:', name);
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
  throw new Error('等待超时: ' + label + ' expr=' + expression);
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

    // 直接导航到工作台，避免 reload 时序问题
    await cdp.send('Page.navigate', { url: BASE + 'dashboard' });
    await sleep(3000);
    try {
      await waitUntil(cdp, `location.pathname !== '/login' && !!document.querySelector('.ant-layout')`, 20000, '进入工作台');
    } catch (err) {
      const diag = await cdp.eval(`({
        url: location.href,
        path: location.pathname,
        ls: (localStorage.getItem('rust_oa_auth') || '').slice(0, 60),
        text: document.body.innerText.slice(0, 160),
      })`);
      console.error('进入工作台失败，现场:', JSON.stringify(diag));
      await cdp.shot('verify-fail.png');
      throw err;
    }
    await sleep(1500);

    // 打开「发布公告」弹窗
    await cdp.eval(`
      (() => {
        const b = [...document.querySelectorAll('button')].find((x) => x.textContent.replace(/\\s/g, '') === '发布公告');
        b?.click();
        return !!b;
      })()
    `);
    await waitUntil(cdp, `!!document.querySelector('.ant-modal-content')`, 8000, '公告弹窗出现');
    await sleep(900);
    await cdp.shot('verify-modal-announce.png');

    const m1 = await cdp.eval(`
      (() => {
        const q = (s) => document.querySelector(s);
        const h = (el) => el ? Math.round(el.getBoundingClientRect().height) : null;
        const cs = (el) => el ? getComputedStyle(el) : null;
        const footer = q('.ant-modal-footer');
        const cancel = footer ? [...footer.querySelectorAll('button')].find((b) => !b.classList.contains('ant-btn-primary')) : null;
        return {
          content: h(q('.ant-modal-content')),
          header: h(q('.ant-modal-header')),
          title: h(q('.ant-modal-title')),
          body: h(q('.ant-modal-body')),
          footer: h(footer),
          titleText: q('.ant-modal-title')?.textContent ?? null,
          titleFontSize: cs(q('.ant-modal-title'))?.fontSize ?? null,
          titleLineHeight: cs(q('.ant-modal-title'))?.lineHeight ?? null,
          footerHtml: footer ? footer.outerHTML.slice(0, 300) : null,
          footerBg: cs(footer)?.backgroundColor ?? null,
          footerMarginTop: cs(footer)?.marginTop ?? null,
          footerPadding: cs(footer)?.padding ?? null,
          cancelBg: cs(cancel)?.backgroundColor ?? null,
          cancelBorder: cs(cancel)?.borderColor ?? null,
          cancelColor: cs(cancel)?.color ?? null,
          contentBg: cs(q('.ant-modal-content'))?.backgroundColor ?? null,
        };
      })()
    `);
    console.log('公告弹窗尺寸:', JSON.stringify(m1, null, 2));

    // 关闭，再开「可发角色」
    await cdp.eval(`document.querySelector('.ant-modal-close')?.click(); true`);
    await sleep(800);
    await cdp.eval(`
      (() => {
        const b = [...document.querySelectorAll('button')].find((x) => x.textContent.replace(/\\s/g, '') === '可发角色');
        b?.click();
        return !!b;
      })()
    `);
    await waitUntil(cdp, `!!document.querySelector('.ant-modal-content')`, 8000, '角色弹窗出现');
    await sleep(900);
    await cdp.shot('verify-modal-roles.png');

    const m2 = await cdp.eval(`
      (() => {
        const q = (s) => document.querySelector(s);
        const h = (el) => el ? Math.round(el.getBoundingClientRect().height) : null;
        return {
          content: h(q('.ant-modal-content')),
          header: h(q('.ant-modal-header')),
          title: h(q('.ant-modal-title')),
          footer: h(q('.ant-modal-footer')),
          titleText: q('.ant-modal-title')?.textContent ?? null,
        };
      })()
    `);
    console.log('角色弹窗尺寸:', JSON.stringify(m2));

    // 验证抽屉：打开「发布日报」抽屉
    await cdp.eval(`document.querySelector('.ant-modal-close')?.click(); true`);
    await sleep(600);
    await cdp.eval(`
      (() => {
        const link = [...document.querySelectorAll('a,button,li,span')].find((x) => x.textContent.replace(/\\s/g, '') === '日报发布');
        link?.click();
        return !!link;
      })()
    `);
    await sleep(2500);
    await cdp.shot('verify-report-page.png');
    const m3 = await cdp.eval(`({
      path: location.pathname,
      title: document.querySelector('.page-header h1')?.textContent ?? null,
      hasDrawer: !!document.querySelector('.ant-drawer'),
    })`);
    console.log('日报页:', JSON.stringify(m3));
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(600);
  }
}

main().catch((e) => { console.error('验证失败:', e); process.exit(1); });
