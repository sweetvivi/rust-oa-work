// 平台消耗页专项：量化长文本/行高/重复名/空白比例
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9353;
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

const DEEP = `(() => {
  const tables = [...document.querySelectorAll('.ant-table')];
  const out = { tableCount: tables.length, tables: [] };
  for (const t of tables) {
    const rows = [...t.querySelectorAll('.ant-table-tbody tr.ant-table-row')];
    if (!rows.length) { out.tables.push({ rows: 0 }); continue; }
    const rowHeights = rows.slice(0, 8).map(r => Math.round(r.getBoundingClientRect().height));
    const first = rows[0];
    const cells = [...first.querySelectorAll('td')];
    // 名称列重复度
    const names = rows.map(r => r.querySelectorAll('td')[0]?.innerText.trim());
    const uniqNames = new Set(names).size;
    // 列宽
    const widths = cells.map(td => Math.round(td.getBoundingClientRect().width));
    // 长文本检测
    const longCells = [];
    for (const r of rows.slice(0, 8)) {
      [...r.querySelectorAll('td')].forEach((td, i) => {
        const txt = td.innerText.trim();
        if (txt.length > 25) longCells.push({ col: i, len: txt.length, sample: txt.slice(0, 40) });
      });
    }
    // 名称列高度 vs 整行高度（看是否单行就占满整行）
    const nameCell = cells[0];
    out.tables.push({
      rows: rows.length,
      rowHeights,
      avgRowH: Math.round(rowHeights.reduce((a,b)=>a+b,0) / rowHeights.length),
      colWidths: widths,
      nameRepeat: { total: names.length, unique: uniqNames },
      longCells: longCells.slice(0, 5),
      nameCellH: nameCell ? Math.round(nameCell.getBoundingClientRect().height) : null,
    });
  }
  // 总计行
  const totalRow = [...document.querySelectorAll('div')].find(d => d.children.length <= 3 && d.innerText?.trim().startsWith('平台总计'));
  out.totals = totalRow ? {
    text: totalRow.innerText.replace(/\\s+/g, ' '),
    h: Math.round(totalRow.getBoundingClientRect().height),
    fontSize: getComputedStyle(totalRow).fontSize,
  } : null;
  // 两个表格之间的间距
  if (tables.length >= 2) {
    const a = tables[0].getBoundingClientRect();
    const b = tables[1].getBoundingClientRect();
    out.gapBetweenTables = Math.round(b.top - a.bottom);
  }
  return out;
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
    await sleep(4500);
    // 切「一月」
    await cdp.eval(`(() => { const b=[...document.querySelectorAll('.ant-radio-button-wrapper')].find(x=>x.innerText.includes('一月')); b?.click(); return !!b; })()`);
    await sleep(7000);
    console.log(JSON.stringify(await cdp.eval(DEEP), null, 1));
    await cdp.shot('finance-analysis.png');
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(500);
  }
}

main().catch((e) => { console.error('失败:', e); process.exit(1); });
