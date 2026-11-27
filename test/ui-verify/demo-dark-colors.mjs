// 暗色硬编码色对比示意：真实页面 + 注入的对比面板
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9351;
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
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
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
    await cdp.eval(`(async () => {
      const res = await fetch('/api/auth/login', { method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ username:'admin', password:'please_change_me_before_first_login' }) });
      const json = await res.json();
      localStorage.setItem('rust_oa_auth', JSON.stringify({ state:{ token:json.data.access_token, refreshToken:json.data.refresh_token, user:json.data.user }, version:0 }));
      localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: 'dark', accent: 'blue' }, version: 0 }));
      return 'ok';
    })()`);

    await cdp.send('Page.navigate', { url: BASE + 'sales/reports' });
    await sleep(3400);

    // 注入对比面板
    await cdp.eval(`(() => {
      const old = document.getElementById('contrast-demo');
      if (old) old.remove();
      const panel = document.createElement('div');
      panel.id = 'contrast-demo';
      panel.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:99999;width:520px;background:#18181b;' +
        'border:1px solid #3f3f46;border-radius:10px;padding:16px 18px;font:13px/1.7 system-ui,sans-serif;color:#f4f4f5;' +
        'box-shadow:0 20px 50px rgba(0,0,0,.6)';
      const row = (label, cur, curC, sug, sugC) => \`
        <div style="display:flex;align-items:center;gap:10px;margin:8px 0">
          <span style="width:86px;color:#a1a1aa;font-size:11px">\${label}</span>
          <span style="color:\${curC};font-family:ui-monospace,monospace;width:120px">\${cur}</span>
          <span style="color:#71717a;font-size:10px">当前 \${curC}</span>
          <span style="color:\${sugC};font-family:ui-monospace,monospace;width:120px;margin-left:auto">\${sug}</span>
          <span style="color:#71717a;font-size:10px">建议 \${sugC}</span>
        </div>\`;
      panel.innerHTML = '<div style="font-weight:700;margin-bottom:4px">暗色背景 #18181b 下的利润色对比</div>' +
        '<div style="color:#71717a;font-size:11px;margin-bottom:10px">左：当前硬编码值（为白底设计）　右：暗色适配值</div>' +
        row('正利润', '¥121,000.00', '#067647', '¥121,000.00', '#3fb950') +
        row('负利润', '¥-18,000.00', '#d92d20', '¥-18,000.00', '#f97066') +
        row('延迟偏高', '2380ms', '#b54708', '2380ms', '#e3a008') +
        '<div style="margin-top:10px;padding-top:10px;border-top:1px solid #3f3f46;color:#a1a1aa;font-size:11px">' +
        '对比度：当前绿 3.50:1 / 红 3.64:1（低于 AA 4.5:1）；建议绿 6.85:1 / 红 6.30:1</div>';
      document.body.appendChild(panel);
      return true;
    })()`);

    await cdp.shot('dark-color-demo.png');
    await cdp.eval(`document.getElementById('contrast-demo')?.remove(); true`);

    await cdp.eval(`localStorage.setItem('rust_oa_theme', JSON.stringify({ state: { mode: 'light', accent: 'blue' }, version: 0 })); true`);
  } finally {
    try { cdp?.close(); } catch { /* noop */ }
    try { edge.kill(); } catch { /* noop */ }
    await sleep(500);
  }
}

main().catch((e) => { console.error('失败:', e); process.exit(1); });
