// 量 gold / warning 标签在浅色与暗色下的实际色值（fontSizeSM 改后）
import { spawn } from 'node:child_process';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9349;
const BASE = 'http://localhost:5273/';
const PROFILE = path.resolve(process.cwd(), '.edge-profile-' + Date.now());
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
  close() { this.ws.close(); }
}

const READ = `(() => {
  const parse = (c) => { const m = c.match(/[\\d.]+/g); return m ? m.slice(0,4).map(Number) : [0,0,0,1]; };
  const lum = (rgb) => { const [r,g,b]=rgb.map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);}); return 0.2126*r+0.7152*g+0.0722*b; };
  const ratio = (a,b) => { const la=lum(a),lb=lum(b); return Math.round(((Math.max(la,lb)+0.05)/(Math.min(la,lb)+0.05))*100)/100; };
  const hex = (rgb) => '#'+rgb.slice(0,3).map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
  const blend = (fg,bg,a) => fg.slice(0,3).map((v,i)=>bg[i]*(1-a)+v*a);

  const pick = (sel) => {
    const t = document.querySelector(sel);
    if (!t) return null;
    const s = getComputedStyle(t);
    const fg = parse(s.color);
    const bgRaw = parse(s.backgroundColor);
    const bgA = bgRaw.length === 4 ? bgRaw[3] : 1;
    // 半透明底 → 合成到页面底色
    let pageBg = parse(getComputedStyle(document.body).backgroundColor);
    if (pageBg.length === 4 && pageBg[3] < 1) pageBg = [255,255,255,1];
    const bg = bgA < 1 ? blend(bgRaw, pageBg.slice(0,3), bgA) : bgRaw.slice(0,3);
    const eff = fg.length === 4 && fg[3] < 1 ? blend(fg, bg, fg[3]) : fg.slice(0,3);
    return {
      text: t.innerText.trim(),
      fg: hex(eff), bg: hex(bg),
      fontSize: s.fontSize, fontWeight: s.fontWeight,
      contrast: ratio(eff, bg),
    };
  };
  return {
    theme: document.documentElement.getAttribute('data-theme') || 'light',
    gold: pick('.ant-table-tbody .ant-tag-gold'),
    warning: pick('.ant-table-tbody .ant-tag-warning'),
    blue: pick('.ant-table-tbody .ant-tag-blue'),
    defaultTag: pick('.ant-table-tbody .ant-tag:not(.ant-tag-gold):not(.ant-tag-warning):not(.ant-tag-blue)'),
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
      return 'OK';
    })()`);
    if (login !== 'OK') throw new Error('登录失败');

    for (const mode of ['light', 'dark']) {
      await cdp.eval(`localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: '${mode}', accent: 'blue' }, version: 0 })); true`);
      await cdp.send('Page.navigate', { url: BASE + 'system/roles' });
      await sleep(3200);
      console.log('=== ' + mode + ' ===');
      console.log(JSON.stringify(await cdp.eval(READ), null, 1));
    }
    await cdp.eval(`localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: 'light', accent: 'blue' }, version: 0 })); true`);
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(500);
  }
}

main().catch((e) => { console.error('失败:', e); process.exit(1); });
