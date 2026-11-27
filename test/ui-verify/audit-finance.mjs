// 平台消耗页体检：截图 + 布局度量
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9352;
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

const HEALTH = `(() => {
  const body = document.querySelector('.ant-table-body') || document.querySelector('.ant-table-content');
  const tables = [...document.querySelectorAll('.ant-table')];
  const titles = [...document.querySelectorAll('.ant-typography')].map(t => ({
    text: t.innerText.trim(),
    fontSize: getComputedStyle(t).fontSize,
    fontWeight: getComputedStyle(t).fontWeight,
    marginTop: getComputedStyle(t).marginTop,
  }));
  // 总计那行
  const totalLine = [...document.querySelectorAll('div')].find(d => d.innerText?.startsWith('平台总计'));
  const totals = totalLine ? {
    text: totalLine.innerText.replace(/\\s+/g, ' ').slice(0, 80),
    fontSize: getComputedStyle(totalLine).fontSize,
    strongSize: totalLine.querySelector('strong') ? getComputedStyle(totalLine.querySelector('strong')).fontSize : null,
    strongWeight: totalLine.querySelector('strong') ? getComputedStyle(totalLine.querySelector('strong')).fontWeight : null,
  } : null;
  // 首行数据
  const firstRow = document.querySelector('.ant-table-tbody tr.ant-table-row');
  const firstCells = firstRow ? [...firstRow.querySelectorAll('td')].map(td => ({
    text: td.innerText.trim().slice(0, 24),
    align: getComputedStyle(td).textAlign,
  })) : [];
  return {
    tableCount: tables.length,
    headers: [...document.querySelectorAll('.ant-table-thead th')].map(th => th.innerText.trim()),
    overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    tableOverflow: body ? Math.max(0, body.scrollWidth - body.clientWidth) : null,
    rows: document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length,
    rowH: firstRow ? Math.round(firstRow.getBoundingClientRect().height) : null,
    titles,
    totals,
    firstCells,
  };
})()`;

async function main() {
  const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, '--disable-gpu',
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
    '--window-size=1440,900', `--user-data-dir=${PROFILE}`, 'about:blank'], { stdio: 'ignore' });
  let cdp;
  try {
    cdp = new Cdp(await waitCdp());
    await cdp.ready;
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: BASE });
    await sleep(2800);
    const login = await cdp.eval(`(async () => {
      const res = await fetch('/api/auth/login', { method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ username:'admin', password:'please_change_me_before_first_login' }) });
      const json = await res.json();
      if (json.code !== 0) return 'FAIL';
      localStorage.setItem('rust_oa_auth', JSON.stringify({ state:{ token:json.data.access_token, refreshToken:json.data.refresh_token, user:json.data.user }, version:0 }));
      localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: 'light', accent: 'blue' }, version: 0 }));
      return 'OK';
    })()`);
    if (login !== 'OK') throw new Error('登录失败');

    await cdp.send('Page.navigate', { url: BASE + 'ai/ops/finance' });
    await sleep(5000);
    console.log('=== 浅色 1440 ===');
    console.log(JSON.stringify(await cdp.eval(HEALTH), null, 1));
    await cdp.shot('finance-light.png');

    // 暗色
    await cdp.eval(`localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: 'dark', accent: 'blue' }, version: 0 })); true`);
    await cdp.send('Page.navigate', { url: BASE + 'ai/ops/finance' });
    await sleep(4500);
    await cdp.shot('finance-dark.png');

    // 切「一月」看多日期场景
    await cdp.eval(`localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: 'light', accent: 'blue' }, version: 0 })); true`);
    await cdp.send('Page.navigate', { url: BASE + 'ai/ops/finance' });
    await sleep(4000);
    await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('.ant-radio-button-wrapper')].find(b => b.innerText.includes('一月'));
      btn?.click(); return !!btn;
    })()`);
    await sleep(6000);
    console.log('=== 一月范围 ===');
    console.log(JSON.stringify(await cdp.eval(HEALTH), null, 1));
    await cdp.shot('finance-month.png');
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(500);
  }
}

main().catch((e) => { console.error('失败:', e); process.exit(1); });
