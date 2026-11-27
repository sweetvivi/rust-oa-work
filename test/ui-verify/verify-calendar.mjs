// 日报日历改后验证：日期字号/字重、非本月颜色、内容区高度、当天高亮
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9344;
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
  async shot(name, full = false) {
    const params = { format: 'png' };
    if (full) { params.captureBeyondViewport = true; }
    const r = await this.send('Page.captureScreenshot', params);
    fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(r.data, 'base64'));
    console.log('截图:', name);
  }
  close() { this.ws.close(); }
}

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

    await cdp.send('Page.navigate', { url: BASE + 'projects/reports' });
    await sleep(3800);

    const info = await cdp.eval(`(() => {
      const val = (sel) => document.querySelector(sel);
      const read = (el) => {
        if (!el) return null;
        const s = getComputedStyle(el);
        return { text: el.textContent.trim(), fontSize: s.fontSize, fontWeight: s.fontWeight, color: s.color };
      };
      const today = document.querySelector('.ant-picker-calendar-date-today .ant-picker-calendar-date-value');
      const inView = document.querySelector('.ant-picker-cell-in-view .ant-picker-calendar-date-value');
      const outView = document.querySelector('.ant-picker-cell:not(.ant-picker-cell-in-view) .ant-picker-calendar-date-value');
      const content = document.querySelector('.ant-picker-calendar-date-content');
      const cell = document.querySelector('.ant-picker-cell-in-view');
      return {
        本月日期: read(inView),
        非本月日期: read(outView),
        当天: read(today),
        内容区高度: content ? Math.round(content.getBoundingClientRect().height) : null,
        单元格高度: cell ? Math.round(cell.getBoundingClientRect().height) : null,
        可见周数: document.querySelectorAll('.ant-picker-content tbody tr').length,
      };
    })()`);
    console.log('日历实测:', JSON.stringify(info, null, 2));

    await cdp.shot('cal-after-1440.png');
    await cdp.shot('cal-after-full.png', true);

    // 窄屏回归
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 800, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: BASE + 'projects/reports' });
    await sleep(3000);
    const narrow = await cdp.eval(`(() => {
      const content = document.querySelector('.ant-picker-calendar-date-content');
      const val = document.querySelector('.ant-picker-cell-in-view .ant-picker-calendar-date-value');
      return {
        内容区高度: content ? Math.round(content.getBoundingClientRect().height) : null,
        日期字号: val ? getComputedStyle(val).fontSize : null,
        pageOverflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      };
    })()`);
    console.log('900 宽:', JSON.stringify(narrow));
    await cdp.shot('cal-after-900.png');
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(500);
  }
}

main().catch((e) => { console.error('验证失败:', e); process.exit(1); });
