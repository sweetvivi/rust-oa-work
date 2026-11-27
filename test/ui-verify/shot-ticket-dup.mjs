// 截取工单详情，标注两处「参与处理」按钮的确切位置
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9346;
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
    if (clip) params.clip = { ...clip, scale: 1 };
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

    // 进工单列表 → 切「全部可见」→ 打开一条详情
    await cdp.send('Page.navigate', { url: BASE + 'tickets' });
    await sleep(2600);
    await cdp.eval(`(() => { const t=[...document.querySelectorAll('.ant-tabs-tab')].find(x=>x.textContent.includes('全部可见')); t?.click(); return !!t; })()`);
    await sleep(1800);
    await waitUntil(cdp, `document.querySelectorAll('.ant-table-tbody tr.ant-table-row').length > 0`, 15000, '工单数据');
    await cdp.eval(`document.querySelector('.ant-table-tbody tr.ant-table-row')?.dispatchEvent(new MouseEvent('dblclick', {bubbles:true})); true`);
    await sleep(2200);

    // 标注两处按钮
    const marks = await cdp.eval(`(() => {
      const btns = [...document.querySelectorAll('.ant-drawer button')].filter(b => b.innerText.trim() === '参与处理');
      const style = (el, color, label, idx) => {
        const r = el.getBoundingClientRect();
        el.style.outline = '3px solid ' + color;
        el.style.outlineOffset = '2px';
        const tag = document.createElement('div');
        tag.textContent = label;
        tag.style.cssText = 'position:fixed;z-index:99999;left:' + r.left + 'px;top:' + (r.top - 26) + 'px;' +
          'background:' + color + ';color:#fff;font:700 12px/1.6 ui-monospace,monospace;padding:1px 7px;border-radius:4px;pointer-events:none';
        document.body.appendChild(tag);
        return { label, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
      };
      const out = [];
      btns.forEach((b, i) => out.push(style(b, i === 0 ? '#d92d20' : '#dc6803', '①②③'[i] + ' 第 ' + (i+1) + ' 个', i)));
      // 也给所在容器标个框
      const banner = document.querySelector('.join-banner');
      if (banner) { banner.style.outline = '2px dashed #d92d20'; banner.style.outlineOffset = '3px'; }
      const actions = document.querySelector('.ticket-actions');
      if (actions) { actions.style.outline = '2px dashed #dc6803'; actions.style.outlineOffset = '3px'; }
      return out;
    })()`);
    console.log('两处按钮位置（视口坐标）:', JSON.stringify(marks, null, 2));

    // 整屏截图
    await cdp.shot('ticket-dup-full.png');

    // 只截上半部分（标注区域），放大细节
    const clip = await cdp.eval(`(() => {
      const banner = document.querySelector('.join-banner');
      const actions = document.querySelector('.ticket-actions');
      if (!banner || !actions) return null;
      const a = banner.getBoundingClientRect();
      const b = actions.getBoundingClientRect();
      const left = Math.min(a.left, b.left) - 24;
      const right = Math.max(a.right, b.right) + 24;
      const top = Math.min(a.top, b.top) - 48;
      const bottom = Math.max(a.bottom, b.bottom) + 28;
      return { x: Math.max(0, left), y: Math.max(0, top), width: right - left, height: bottom - top };
    })()`);
    console.log('裁剪区域:', JSON.stringify(clip));
    if (clip) await cdp.shot('ticket-dup-zoom.png', clip);
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(500);
  }
}

main().catch((e) => { console.error('失败:', e); process.exit(1); });
