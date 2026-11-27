// 修复验证：表格横向滚动 / 固定列遮挡 / 英文枚举 / 行高 / 指标卡色块
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9338;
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
  await sleep(2200);
}

/** 量表格：是否横向滚动、行高、末列是否越界 */
const MEASURE = `(() => {
  const body = document.querySelector('.ant-table-body') || document.querySelector('.ant-table-content');
  const table = document.querySelector('.ant-table-content table') || document.querySelector('.ant-table table');
  const row = document.querySelector('.ant-table-tbody tr.ant-table-row');
  const scrollW = body ? body.scrollWidth : 0;
  const clientW = body ? body.clientWidth : 0;
  const ths = [...document.querySelectorAll('.ant-table-thead th')].map(t => t.innerText.trim());
  const cells = row ? [...row.querySelectorAll('td')].map(td => td.innerText.trim().slice(0, 26)) : [];
  return {
    scrollW, clientW,
    needScroll: scrollW > clientW + 1,
    overflowPx: scrollW - clientW,
    tableW: table ? Math.round(table.getBoundingClientRect().width) : 0,
    rowH: row ? Math.round(row.getBoundingClientRect().height) : 0,
    rows: document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length,
    headers: ths,
    firstRow: cells,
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
        if (json.code !== 0) return 'LOGIN_FAIL:' + JSON.stringify(json).slice(0,120);
        localStorage.setItem('rust_oa_auth', JSON.stringify({
          state: { token: json.data.access_token, refreshToken: json.data.refresh_token, user: json.data.user },
          version: 0,
        }));
        return 'LOGIN_OK';
      })()
    `);
    console.log('登录:', login);
    if (!String(login).startsWith('LOGIN_OK')) throw new Error('登录失败');

    // ---------- 工单 1440 ----------
    await go(cdp, '/tickets');
    await cdp.eval(`(() => { const t=[...document.querySelectorAll('.ant-tabs-tab')].find(x=>x.textContent.includes('全部可见')); t?.click(); return !!t; })()`);
    await sleep(1800);
    await waitUntil(cdp, `document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length > 0`, 15000, '工单数据');
    await sleep(500);
    await cdp.shot('fix-tickets-1440.png');
    console.log('工单1440:', JSON.stringify(await cdp.eval(MEASURE), null, 1));

    // ---------- 工单 1366 ----------
    await go(cdp, '/tickets', 1366, 768);
    await cdp.eval(`(() => { const t=[...document.querySelectorAll('.ant-tabs-tab')].find(x=>x.textContent.includes('全部可见')); t?.click(); return !!t; })()`);
    await sleep(1800);
    await waitUntil(cdp, `document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length > 0`, 15000, '工单1366');
    await sleep(500);
    await cdp.shot('fix-tickets-1366.png');
    const t1366 = await cdp.eval(MEASURE);
    console.log('工单1366:', JSON.stringify({ needScroll: t1366.needScroll, overflowPx: t1366.overflowPx, scrollW: t1366.scrollW, clientW: t1366.clientW, rowH: t1366.rowH }));

    // ---------- 项目 1440 ----------
    await go(cdp, '/projects');
    await waitUntil(cdp, `document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length > 0`, 15000, '项目数据');
    await sleep(500);
    await cdp.shot('fix-projects-1440.png');
    const pj = await cdp.eval(MEASURE);
    console.log('项目1440:', JSON.stringify({ needScroll: pj.needScroll, overflowPx: pj.overflowPx, rowH: pj.rowH, headers: pj.headers, firstRow: pj.firstRow }, null, 1));
    // 英文枚举残留检查（页面可见文本里是否有裸枚举）
    const en = await cdp.eval(`(() => {
      const text = document.body.innerText;
      const bad = ['planning','in_progress','self_only','dept_own','following','potential','signed'].filter(w => new RegExp('(^|[^a-z_])' + w + '([^a-z_]|$)').test(text));
      const scopeTag = [...document.querySelectorAll('.ant-tag')].map(t=>t.innerText).find(t=>t.includes('数据范围'));
      return { badWords: bad, scopeTag };
    })()`);
    console.log('项目页英文枚举检查:', JSON.stringify(en));

    // ---------- 仪表盘 ----------
    await go(cdp, '/dashboard');
    await sleep(1500);
    await cdp.shot('fix-dashboard-1440.png');
    const dash = await cdp.eval(`(() => {
      const icons = [...document.querySelectorAll('.metric-icon')].slice(0,4).map(el => {
        const cs = getComputedStyle(el);
        return { bg: cs.backgroundColor, color: cs.color };
      });
      const numFont = document.querySelector('.ant-statistic-content') ? getComputedStyle(document.querySelector('.ant-statistic-content')).fontFamily : null;
      return { icons, numFont };
    })()`);
    console.log('仪表盘指标卡图标:', JSON.stringify(dash, null, 1));

    // ---------- 说明文字对比度 ----------
    await go(cdp, '/customers');
    await sleep(1200);
    const contrast = await cdp.eval(`(() => {
      const el = document.querySelector('.subtle-text');
      const root = getComputedStyle(document.documentElement);
      return {
        tertiary: root.getPropertyValue('--oa-text-tertiary').trim(),
        subtleColor: el ? getComputedStyle(el).color : null,
      };
    })()`);
    console.log('文字色:', JSON.stringify(contrast));
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(600);
  }
}

main().catch((e) => { console.error('验证失败:', e); process.exit(1); });
