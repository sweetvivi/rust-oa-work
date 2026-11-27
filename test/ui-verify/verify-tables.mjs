// 最终检查：客户 / 用户 / 渠道 三个含固定列的表格在 1366 与 1440 下是否遮挡
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9342;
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
  }
  close() { this.ws.close(); }
}

async function waitUntil(cdp, expr, timeoutMs = 15000, label = '') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await cdp.eval(expr)) return true;
    await sleep(250);
  }
  throw new Error('等待超时: ' + label);
}

async function go(cdp, p, w, h = 900) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: BASE.replace(/\/$/, '') + p });
  await sleep(2400);
}

const M = `(() => {
  const body = document.querySelector('.ant-table-body') || document.querySelector('.ant-table-content');
  const row = document.querySelector('.ant-table-tbody tr.ant-table-row');
  const fixedCell = document.querySelector('.ant-table-tbody tr.ant-table-row td.ant-table-cell-fix-right');
  const cells = row ? [...row.querySelectorAll('td')] : [];
  // 固定列左边界的相对于表格的位置：若最后一列内容右边界超过固定列左边界，说明被盖住
  let covered = null;
  if (fixedCell && cells.length > 1) {
    const prev = cells[cells.length - 2];
    const fr = fixedCell.getBoundingClientRect();
    const pr = prev.getBoundingClientRect();
    covered = Math.round(pr.right - fr.left);
  }
  return {
    needScroll: body ? body.scrollWidth > body.clientWidth + 1 : null,
    delta: body ? body.scrollWidth - body.clientWidth : null,
    rowH: row ? Math.round(row.getBoundingClientRect().height) : null,
    coveredPx: covered,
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
    await waitUntil(cdp, `document.body.innerText.includes('用户名')`, 15000, '登录页');
    await sleep(500);
    const login = await cdp.eval(`(async () => {
      const res = await fetch('/api/auth/login', { method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ username:'admin', password:'please_change_me_before_first_login' }) });
      const json = await res.json();
      if (json.code !== 0) return 'FAIL';
      localStorage.setItem('rust_oa_auth', JSON.stringify({ state:{ token:json.data.access_token, refreshToken:json.data.refresh_token, user:json.data.user }, version:0 }));
      return 'OK';
    })()`);
    if (login !== 'OK') throw new Error('登录失败');

    for (const [label, p] of [['客户', '/customers'], ['用户', '/system/users'], ['工单', '/tickets'], ['项目', '/projects']]) {
      for (const w of [1366, 1440]) {
        await go(cdp, p, w, 768);
        if (p === '/tickets') {
          await cdp.eval(`(() => { const t=[...document.querySelectorAll('.ant-tabs-tab')].find(x=>x.textContent.includes('全部可见')); t?.click(); return !!t; })()`);
          await sleep(1500);
        }
        try { await waitUntil(cdp, `document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length > 0`, 10000, label + w); } catch { /* 空态跳过 */ }
        await sleep(400);
        const m = await cdp.eval(M);
        console.log(`${label} ${w}:`, JSON.stringify(m));
        if (w === 1366) await cdp.shot(`final-${p.split('/').pop()}-1366.png`);
      }
    }

    // 渠道表（必然横向滚动，确认固定列结构正常无报错）
    await go(cdp, '/channels', 1440, 900);
    await sleep(1800);
    console.log('渠道 1440:', JSON.stringify(await cdp.eval(M)));
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(500);
  }
}

main().catch((e) => { console.error('检查失败:', e); process.exit(1); });
