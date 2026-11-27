// UI 验证：Edge headless + CDP 自动登录，打开代表性抽屉并截图 + 量取计算样式。
// 仅用于本地验证，不属于业务代码。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9334;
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

// 读取抽屉的关键计算样式
const MEASURE = `(() => {
  const q = (s) => document.querySelector(s);
  const cs = (el, pe) => el ? getComputedStyle(el, pe) : null;
  const content = q('.ant-drawer-content');
  const header = q('.ant-drawer-header');
  const title = q('.ant-drawer-title');
  const body = q('.ant-drawer-body');
  const footer = q('.ant-drawer-footer');
  const extra = q('.ant-drawer-extra');
  const bar = cs(content, '::before');
  return {
    titleText: title?.textContent ?? null,
    titleFontSize: cs(title)?.fontSize ?? null,
    titleLineHeight: cs(title)?.lineHeight ?? null,
    contentBg: cs(content)?.backgroundColor ?? null,
    contentBgImage: cs(content)?.backgroundImage ?? null,
    hasBar: bar ? bar.content !== 'none' && bar.height !== 'auto' : false,
    barHeight: bar?.height ?? null,
    barBg: bar?.backgroundColor ?? null,
    headerBorderBottom: cs(header)?.borderBottom ?? null,
    headerPaddingTop: cs(header)?.paddingTop ?? null,
    bodyPadding: cs(body)?.padding ?? null,
    footerBorderTop: footer ? cs(footer).borderTop : null,
    extraButtons: extra ? [...extra.querySelectorAll('button')].map((b) => b.textContent.trim()) : [],
  };
})()`;

async function openDrawer(cdp, pagePath, buttonText, shotName) {
  await cdp.send('Page.navigate', { url: BASE.replace(/\/$/, '') + pagePath });
  await sleep(2600);
  const clicked = await cdp.eval(`
    (() => {
      const b = [...document.querySelectorAll('button')].find((x) => x.textContent.replace(/\\s/g, '') === '${buttonText}');
      if (b) b.click();
      return !!b;
    })()
  `);
  if (!clicked) {
    console.warn(`未找到按钮「${buttonText}」 @ ${pagePath}`);
    return null;
  }
  await waitUntil(cdp, `!!document.querySelector('.ant-drawer-open')`, 8000, '抽屉出现');
  await sleep(1000);
  await cdp.shot(shotName);
  return cdp.eval(MEASURE);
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

    await cdp.send('Page.navigate', { url: BASE + 'dashboard' });
    await sleep(3000);
    await waitUntil(cdp, `location.pathname !== '/login' && !!document.querySelector('.ant-layout')`, 20000, '进入工作台');
    await sleep(1200);

    // 1) 发布日报抽屉（540，按钮在 header extra）
    const d1 = await openDrawer(cdp, '/projects/reports/publish', '发布日报', 'verify-drawer-publish.png');
    console.log('发布日报抽屉:', JSON.stringify(d1, null, 2));

    // 关掉
    await cdp.eval(`document.querySelector('.ant-drawer-close')?.click(); true`);
    await sleep(800);

    // 2) 新增客户抽屉（520，extra 取消/保存）
    const d2 = await openDrawer(cdp, '/customers', '新增客户', 'verify-drawer-customer.png');
    console.log('新增客户抽屉:', JSON.stringify(d2, null, 2));

    await cdp.eval(`document.querySelector('.ant-drawer-close')?.click(); true`);
    await sleep(800);

    // 3) 创建项目抽屉（540）
    const d3 = await openDrawer(cdp, '/projects', '创建项目', 'verify-drawer-project.png');
    console.log('创建项目抽屉:', JSON.stringify(d3, null, 2));

    // 4) 验证自定义 .wizard-footer 抽屉底栏规则（当前无数据可点开向导抽屉，注入同构 DOM 校验样式作用域）
    const d4 = await cdp.eval(`
      (() => {
        const body = document.querySelector('.ant-drawer-body');
        if (!body) return null;
        const f = document.createElement('div');
        f.className = 'ant-drawer-footer';
        f.innerHTML = '<div class="wizard-footer"><span>说明文字</span><button class="ant-btn ant-btn-primary">下一步</button></div>';
        body.appendChild(f);
        const wf = f.querySelector('.wizard-footer');
        const sw = getComputedStyle(wf);
        const sf = getComputedStyle(f);
        const btn = f.querySelector('button');
        const sb = getComputedStyle(btn);
        return {
          wizardDisplay: sw.display,
          wizardJustify: sw.justifyContent,
          footerBorderTop: sf.borderTop,
          footerBg: sf.backgroundColor,
          primaryBtnBg: sb.backgroundColor,
        };
      })()
    `);
    console.log('wizard-footer 底栏校验:', JSON.stringify(d4, null, 2));
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(600);
  }
}

main().catch((e) => { console.error('验证失败:', e); process.exit(1); });
