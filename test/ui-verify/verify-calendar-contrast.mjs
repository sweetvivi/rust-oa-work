// 日历非本月日期浓度验证：算实际合成色与对比度（浅色 + 暗色）
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9345;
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

// 页面内：读三层日期的 font/color/opacity，并合成到实际背景算对比度
const READ = `(() => {
  const parse = (c) => {
    const m = c.match(/[\\d.]+/g);
    return m ? m.slice(0, 4).map(Number) : [0, 0, 0, 1];
  };
  const lumOf = (rgb) => {
    const [r, g, b] = rgb.map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const la = lumOf(a), lb = lumOf(b);
    return Math.round(((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)) * 100) / 100;
  };
  const blend = (fg, bg, alpha) => fg.map((v, i) => Math.round(bg[i] * (1 - alpha) + v * alpha));
  const hex = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');

  const shell = document.querySelector('.oa-calendar-shell');
  const bgColor = shell ? getComputedStyle(shell).backgroundColor : 'rgb(255,255,255)';
  const bg = parse(bgColor).slice(0, 3);

  const pick = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const s = getComputedStyle(el);
    const fg = parse(s.color).slice(0, 3);
    const a = parseFloat(s.opacity);
    const eff = blend(fg, bg, a);
    return {
      text: el.textContent.trim(),
      rawColor: s.color,
      opacity: a,
      effectiveHex: hex(eff),
      contrast: ratio(eff, bg),
      fontSize: s.fontSize,
      fontWeight: s.fontWeight,
    };
  };

  return {
    background: bgColor,
    thisMonth: pick('.ant-picker-cell-in-view .ant-picker-calendar-date-value'),
    otherMonth: pick('.ant-picker-cell:not(.ant-picker-cell-in-view) .ant-picker-calendar-date-value'),
    today: pick('.ant-picker-calendar-date-today .ant-picker-calendar-date-value'),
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

    // 浅色
    await cdp.eval(`localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: 'light', accent: 'blue' }, version: 0 })); true`);
    await cdp.send('Page.navigate', { url: BASE + 'projects/reports' });
    await sleep(3600);
    console.log('=== 浅色 ===');
    console.log(JSON.stringify(await cdp.eval(READ), null, 2));
    await cdp.shot('cal-contrast-light.png');

    // 暗色
    await cdp.eval(`localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: 'dark', accent: 'blue' }, version: 0 })); true`);
    await cdp.send('Page.navigate', { url: BASE + 'projects/reports' });
    await sleep(3600);
    console.log('=== 暗色 ===');
    console.log(JSON.stringify(await cdp.eval(READ), null, 2));
    await cdp.shot('cal-contrast-dark.png');

    // 还原浅色
    await cdp.eval(`localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: 'light', accent: 'blue' }, version: 0 })); true`);
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(500);
  }
}

main().catch((e) => { console.error('验证失败:', e); process.exit(1); });
