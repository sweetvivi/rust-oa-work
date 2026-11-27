// 量角色页黄色标签的实际渲染色值与对比度，并截图标注
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9348;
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

async function waitUntil(cdp, expr, timeoutMs = 15000, label = '') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await cdp.eval(expr)) return true;
    await sleep(250);
  }
  throw new Error('等待超时: ' + label);
}

// 对比度计算
const READ = `(() => {
  const parse = (c) => { const m = c.match(/[\\d.]+/g); return m ? m.slice(0,3).map(Number) : [0,0,0]; };
  const lum = (rgb) => {
    const [r,g,b] = rgb.map(v => { v/=255; return v<=0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055,2.4); });
    return 0.2126*r + 0.7152*g + 0.0722*b;
  };
  const ratio = (a,b) => { const la=lum(a), lb=lum(b); return Math.round(((Math.max(la,lb)+0.05)/(Math.min(la,lb)+0.05))*100)/100; };
  const hex = (rgb) => '#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('');

  const tags = [...document.querySelectorAll('.ant-table-tbody .ant-tag')];
  const out = [];
  for (const t of tags) {
    const s = getComputedStyle(t);
    const fg = parse(s.color);
    const bgRaw = parse(s.backgroundColor);
    // 透明底时向上找不透明背景
    let bg = bgRaw, el = t, bgAlpha = 1;
    const m = s.backgroundColor.match(/[\\d.]+/g);
    if (m && m.length === 4) bgAlpha = parseFloat(m[3]);
    let node = t;
    while (bgAlpha < 1 && node && node !== document.documentElement) {
      node = node.parentElement;
      if (!node) break;
      const ps = getComputedStyle(node);
      const pm = ps.backgroundColor.match(/[\\d.]+/g);
      if (pm && (pm.length === 3 || parseFloat(pm[3]) === 1)) { bg = pm.slice(0,3).map(Number); break; }
    }
    out.push({
      text: t.innerText.trim(),
      className: [...t.classList].find(c => c.startsWith('ant-tag-')) || '(默认)',
      fgHex: hex(fg),
      bgHex: hex(bg),
      fontSize: s.fontSize,
      fontWeight: s.fontWeight,
      contrast: ratio(fg, bg),
    });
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

    await cdp.send('Page.navigate', { url: BASE + 'system/roles' });
    await sleep(3200);

    const tags = await cdp.eval(READ);
    console.log('=== 角色页所有表格标签的实测值 ===');
    for (const t of tags) console.log(JSON.stringify(t));

    // 给低于 3:1 的标签加标注框
    await cdp.eval(`(() => {
      const parse = (c) => { const m = c.match(/[\\d.]+/g); return m ? m.slice(0,3).map(Number) : [0,0,0]; };
      const lum = (rgb) => { const [r,g,b]=rgb.map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);}); return 0.2126*r+0.7152*g+0.0722*b; };
      const ratio = (a,b) => { const la=lum(a),lb=lum(b); return ((Math.max(la,lb)+0.05)/(Math.min(la,lb)+0.05)); };
      const tags = [...document.querySelectorAll('.ant-table-tbody .ant-tag')];
      let i = 0;
      for (const t of tags) {
        const s = getComputedStyle(t);
        const fg = parse(s.color);
        const bgM = s.backgroundColor.match(/[\\d.]+/g);
        let bg = bgM ? bgM.slice(0,3).map(Number) : [255,255,255];
        if (ratio(fg, bg) < 4.5) {
          i += 1;
          t.style.outline = '2px solid #d92d20';
          t.style.outlineOffset = '2px';
          const r = t.getBoundingClientRect();
          const tag = document.createElement('div');
          tag.textContent = '⚠ ' + i;
          tag.style.cssText = 'position:fixed;z-index:99999;left:' + r.left + 'px;top:' + (r.top - 18) + 'px;background:#d92d20;color:#fff;font:700 10px/1.5 ui-monospace,monospace;padding:0 5px;border-radius:3px;pointer-events:none';
          document.body.appendChild(tag);
        }
      }
      return i;
    })()`);

    await cdp.shot('roles-tags-full.png');
    // 放大截权限点列区域
    const clip = await cdp.eval(`(() => {
      const cell = [...document.querySelectorAll('.ant-table-tbody td')].find(td => td.querySelector('.ant-tag-gold, .ant-tag-warning'));
      if (!cell) return null;
      const r = cell.getBoundingClientRect();
      return { x: Math.max(0, r.left - 30), y: Math.max(0, r.top - 40), width: r.width + 120, height: r.height * 2.4 };
    })()`);
    console.log('裁剪区:', JSON.stringify(clip));
    if (clip) await cdp.shot('roles-tags-zoom.png', clip);
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(500);
  }
}

main().catch((e) => { console.error('失败:', e); process.exit(1); });
