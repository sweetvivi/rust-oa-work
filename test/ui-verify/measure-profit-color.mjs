// 暗色下利润列配色实测：颜色、对比度、截图
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9350;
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
  async shot(name, clip) {
    const params = { format: 'png' };
    if (clip) params.clip = { ...clip, scale: 2 };
    const r = await this.send('Page.captureScreenshot', params);
    fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(r.data, 'base64'));
    console.log('截图:', name);
  }
  close() { this.ws.close(); }
}

const MEASURE = `(() => {
  const parse = (c) => { const m = c.match(/[\\d.]+/g); return m ? m.slice(0,3).map(Number) : [0,0,0]; };
  const lum = (rgb) => { const [r,g,b]=rgb.map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);}); return 0.2126*r+0.7152*g+0.0722*b; };
  const ratio = (a,b) => { const la=lum(a),lb=lum(b); return Math.round(((Math.max(la,lb)+0.05)/(Math.min(la,lb)+0.05))*100)/100; };
  const hex = (rgb) => '#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');

  // 找利润列（表头含"利润"）
  const ths = [...document.querySelectorAll('.ant-table-thead th')];
  const idx = ths.findIndex(th => th.innerText.includes('利润'));
  if (idx < 0) return { error: '没找到利润列', headers: ths.map(t=>t.innerText.trim()) };

  const rows = [...document.querySelectorAll('.ant-table-tbody tr.ant-table-row')];
  const out = [];
  for (const r of rows.slice(0, 6)) {
    const td = r.querySelectorAll('td')[idx];
    if (!td) continue;
    const span = td.querySelector('span') || td;
    const s = getComputedStyle(span);
    const fg = parse(s.color);
    // 向上找不透明背景
    let bg = [24,24,27], node = td;
    while (node) {
      const ps = getComputedStyle(node);
      const m = ps.backgroundColor.match(/[\\d.]+/g);
      if (m && (m.length === 3 || parseFloat(m[3]) > 0.9)) { bg = m.slice(0,3).map(Number); break; }
      node = node.parentElement;
    }
    out.push({ text: td.innerText.trim(), fg: hex(fg), bg: hex(bg), contrast: ratio(fg, bg), fontSize: s.fontSize, fontWeight: s.fontWeight });
  }
  return { theme: document.documentElement.getAttribute('data-theme'), pageBg: getComputedStyle(document.body).backgroundColor, profitCells: out };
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
      return 'OK';
    })()`);
    if (login !== 'OK') throw new Error('登录失败');

    for (const mode of ['light', 'dark']) {
      await cdp.eval(`localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: '${mode}', accent: 'blue' }, version: 0 })); true`);
      await cdp.send('Page.navigate', { url: BASE + 'sales/reports' });
      await sleep(3400);
      // 留在「分组报表」：红绿配色在这一列
      await cdp.eval(`(() => { const t=[...document.querySelectorAll('.ant-tabs-tab')].find(x=>x.textContent.includes('分组报表')); t?.click(); return !!t; })()`);
      await sleep(1800);
      console.log('=== ' + mode + ' ===');
      console.log(JSON.stringify(await cdp.eval(MEASURE), null, 1));
      // 直接验证三个语义 class 在当前主题下的计算色（不受数据正负限制）
      const cls = await cdp.eval(`(() => {
        const box = document.createElement('div');
        box.style.cssText = 'position:fixed;left:-9999px;top:0';
        const mk = (c) => { const s = document.createElement('span'); s.className = c; s.textContent = c; box.appendChild(s); return s; };
        const g = mk('oa-num-good'), w = mk('oa-num-warn'), b = mk('oa-num-bad');
        document.body.appendChild(box);
        const out = {
          theme: document.documentElement.getAttribute('data-theme'),
          good: getComputedStyle(g).color,
          warn: getComputedStyle(w).color,
          bad: getComputedStyle(b).color,
        };
        box.remove();
        return out;
      })()`);
      console.log('语义类计算色:', JSON.stringify(cls));
      await cdp.shot('sales-profit-' + mode + '.png');

      // 再切到订单明细，确认这一列也上色了
      await cdp.eval(`(() => { const t=[...document.querySelectorAll('.ant-tabs-tab')].find(x=>x.textContent.includes('订单明细')); t?.click(); return !!t; })()`);
      await sleep(1800);
      console.log('--- 订单明细 ---');
      console.log(JSON.stringify(await cdp.eval(MEASURE), null, 1));
      if (mode === 'dark') await cdp.shot('sales-orders-dark.png');
    }

    // 暗色下放大利润列
    await cdp.eval(`localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: 'dark', accent: 'blue' }, version: 0 })); true`);
    await cdp.send('Page.navigate', { url: BASE + 'sales/reports' });
    await sleep(3200);
    const clip = await cdp.eval(`(() => {
      const ths = [...document.querySelectorAll('.ant-table-thead th')];
      const idx = ths.findIndex(th => th.innerText.includes('利润'));
      if (idx < 0) return null;
      const th = ths[idx];
      const r = th.getBoundingClientRect();
      return { x: Math.max(0, r.left - 90), y: Math.max(0, r.top - 40), width: r.width + 160, height: 320 };
    })()`);
    if (clip) await cdp.shot('sales-profit-dark-zoom.png', clip);

    await cdp.eval(`localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: 'light', accent: 'blue' }, version: 0 })); true`);
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(500);
  }
}

main().catch((e) => { console.error('失败:', e); process.exit(1); });
