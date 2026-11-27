// 全量界面巡检：所有路由 + 度量 + 截图
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.PORT || 9360);
const BASE = 'http://localhost:5273/';
const OUT_DIR = path.resolve(process.cwd());
const PROFILE = path.join(OUT_DIR, '.edge-profile-' + Date.now());
const THEME = process.env.THEME || 'light';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 之前漏掉的页面也补上
const PAGES = [
  ['dashboard', '/dashboard'],
  ['customers', '/customers'],
  ['tickets', '/tickets'],
  ['projects', '/projects'],
  ['project-reports', '/projects/reports'],
  ['publish-report', '/projects/reports/publish'],
  ['sales-reports', '/sales/reports'],
  ['ai-ops', '/ai/ops'],
  ['ai-finance', '/ai/ops/finance'],
  ['ai-topup', '/ai/ops/topup'],
  ['ai-suppliers', '/ai/suppliers'],
  ['users', '/system/users'],
  ['organization', '/system/organization'],
  ['roles', '/system/roles'],
  ['system-time', '/system/time'],
  ['system-sound', '/system/sound'],
  ['profile', '/profile'],
  ['notifications', '/notifications'],
  ['register', '/register'],
  ['notfound', '/nonexistent-page-xyz'],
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
    if (r.exceptionDetails) return { __err: (r.exceptionDetails.exception?.description || '').slice(0, 120) };
    return r.result?.value;
  }
  async shot(name) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(r.data, 'base64'));
  }
  close() { this.ws.close(); }
}

const METRICS = `(() => {
  const de = document.documentElement;
  const small = [...document.querySelectorAll('*')].filter(el => {
    if (!el.children.length && el.textContent?.trim()) {
      const fs = parseFloat(getComputedStyle(el).fontSize);
      return fs < 11.5;
    }
    return false;
  }).length;
  // 极淡文字（对比度极低）
  const parse = (c) => { const m = c.match(/[\\d.]+/g); return m ? m.slice(0,3).map(Number) : null; };
  const lum = (rgb) => { const [r,g,b]=rgb.map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);}); return 0.2126*r+0.7152*g+0.0722*b; };
  let faint = 0;
  for (const el of document.querySelectorAll('*')) {
    if (el.children.length || !el.textContent?.trim()) continue;
    const s = getComputedStyle(el);
    const fg = parse(s.color);
    if (!fg || parseFloat(s.opacity) < 0.5) continue;
    let node = el, bg = [255,255,255];
    while (node) {
      const m = getComputedStyle(node).backgroundColor.match(/[\\d.]+/g);
      if (m && (m.length === 3 || parseFloat(m[3]) > 0.9)) { bg = m.slice(0,3).map(Number); break; }
      node = node.parentElement;
    }
    const la = lum(fg), lb = lum(bg);
    const ratio = (Math.max(la,lb)+0.05)/(Math.min(la,lb)+0.05);
    if (ratio < 3) faint += 1;
  }
  const body = document.querySelector('.ant-table-body') || document.querySelector('.ant-table-content');
  const btns = [...document.querySelectorAll('button')];
  const noLabelBtn = btns.filter(b => !b.innerText.trim() && !b.getAttribute('aria-label') && !b.getAttribute('title')).length;
  const empty = document.querySelector('.ant-empty');
  return {
    title: document.querySelector('.page-header h1, .page-header strong, h1, h2')?.innerText?.trim().slice(0, 20) || null,
    overflowX: Math.max(0, de.scrollWidth - de.clientWidth),
    pageH: de.scrollHeight,
    smallFonts: small,
    faintText: faint,
    tableOverflow: body ? Math.max(0, body.scrollWidth - body.clientWidth) : null,
    hasTable: !!document.querySelector('.ant-table'),
    rows: document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length,
    hasEmpty: !!empty,
    emptyHasAction: empty ? !!empty.querySelector('.ant-btn') : null,
    noLabelButtons: noLabelBtn,
    // 标题层级：统计各字号出现次数，看是否有过小的标题
    h: document.querySelectorAll('h1,h2,h3,h4,h5').length,
  };
})()`;

async function main() {
  const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, '--disable-gpu',
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
    '--window-size=1440,900', `--user-data-dir=${PROFILE}`, 'about:blank'], { stdio: 'ignore' });
  let cdp;
  const results = [];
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
      localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: '${THEME}', accent: 'blue' }, version: 0 }));
      return 'OK';
    })()`);
    if (login !== 'OK') throw new Error('登录失败');

    for (const [name, p] of PAGES) {
      await cdp.send('Page.navigate', { url: BASE.replace(/\/$/, '') + p });
      await sleep(p.includes('finance') || p.includes('topup') ? 5000 : 2600);
      const m = await cdp.eval(METRICS);
      results.push({ name, path: p, ...m });
      console.log(name.padEnd(16), JSON.stringify(m));
      await cdp.shot(`audit2-${THEME}-${name}.png`);
    }
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(500);
  }
  fs.writeFileSync(path.join(OUT_DIR, `audit2-${THEME}.json`), JSON.stringify(results, null, 1), 'utf8');
}

main().catch((e) => { console.error('失败:', e); process.exit(1); });