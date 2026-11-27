// 触发一次「生成」汇总，验证 AI 调用是否成功或降级；抓接口响应体
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9543;
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-gen-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0; this.pending = new Map(); this.events = []; this.bodies = [];
    this.ready = new Promise((res, rej) => { this.ws.addEventListener('open', () => res()); this.ws.addEventListener('error', rej); });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); return; }
      if (m.method === 'Network.responseReceived' && m.params.response.url.includes('/api/summaries')) {
        const rid = m.params.requestId, url = m.params.response.url.replace(BASE, '/'), st = m.params.response.status;
        this.send('Network.getResponseBody', { requestId: rid })
          .then((r) => this.bodies.push({ url, st, body: (r.body || '').slice(0, 1200) }))
          .catch(() => { });
      }
      if (m.method) this.events.push(m);
    });
  }
  send(method, params = {}) { const id = (this.id += 1); return new Promise((res, rej) => { this.pending.set(id, { resolve: res, reject: rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(e) { const r = await this.send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) return { __err: JSON.stringify(r.exceptionDetails).slice(0, 400) }; return r.result?.value; }
}
async function cdpUrl() {
  for (let i = 0; i < 200; i += 1) {
    try { const res = await fetch(`http://127.0.0.1:${PORT}/json/list`); if (res.ok) { const l = await res.json(); const p = l.find((t) => t.type === 'page'); if (p?.webSocketDebuggerUrl) return p.webSocketDebuggerUrl; } } catch { }
    await sleep(200);
  }
  throw new Error('CDP 未就绪');
}

const child = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--window-size=1440,1000', '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });

try {
  const cdp = new Cdp(await cdpUrl());
  await cdp.ready;
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Network.enable');
  await cdp.send('Page.navigate', { url: BASE + 'login' }); await sleep(2000);
  const lr = await fetch(BASE + 'api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: (process.env.OA_TEST_PASS || '') }) });
  const lj = await lr.json();
  await cdp.eval(`localStorage.setItem('rust_oa_auth', JSON.stringify({ state: { token: ${JSON.stringify(lj.data.access_token)}, refreshToken: ${JSON.stringify(lj.data.refresh_token)}, user: ${JSON.stringify(JSON.stringify(lj.data.user))} }, version: 0 })); true`);

  await cdp.send('Page.navigate', { url: BASE + 'summaries' });
  await sleep(4500);

  // 进入「总公司」明细
  await cdp.eval(`(() => { const e=[...document.querySelectorAll('a,button,span,div')].filter(x=>(x.innerText||'').trim()==='查看明细')[0]; e&&e.click(); return !!e; })()`);
  await sleep(3500);

  // 找「生成」按钮
  const before = await cdp.eval(`(() => {
    return [...document.querySelectorAll('button,a,span')].map(e=>(e.innerText||'').trim()).filter(t=>t==='生成'||t==='重新生成').length;
  })()`);
  console.log('生成按钮数量:', before);

  cdp.events.length = 0; cdp.bodies.length = 0;
  const clk = await cdp.eval(`(() => {
    const els = [...document.querySelectorAll('button,a,span')].filter(e => (e.innerText||'').trim() === '生成');
    if (!els.length) return 'not-found';
    els[0].click();
    return 'clicked:' + els.length;
  })()`);
  console.log('点击:', clk);

  // 等 AI 生成：轮询最多 90s，出现新汇总或请求结束就停
  const t0 = Date.now();
  let done = false;
  while (Date.now() - t0 < 90000) {
    await sleep(3000);
    const st = await cdp.eval(`(() => {
      const txt = document.body.innerText || '';
      const busy = txt.includes('生成中') || !!document.querySelector('.ant-btn-loading, .ant-spin-spinning');
      const hasDegrade = txt.includes('降级');
      return { busy, hasDegrade, len: txt.length };
    })()`);
    if (st && !st.busy && cdp.bodies.length > 0) { done = true; break; }
  }
  console.log('等待结束, 耗时(s):', Math.round((Date.now() - t0) / 1000), 'done=', done);

  console.log('\n=== /api/summaries 响应体 ===');
  cdp.bodies.forEach((b) => {
    console.log(`\n[${b.st}] ${b.url}`);
    console.log('  ', b.body.replace(/\s+/g, ' ').slice(0, 900));
  });

  const view = await cdp.eval(`(() => {
    const rows = [...document.querySelectorAll('.ant-table-tbody tr')].map(tr => [...tr.children].map(td=>(td.innerText||'').replace(/\\n/g,' ').trim()));
    return { rows, alerts: [...document.querySelectorAll('.ant-alert, .ant-message-notice')].map(e=>e.innerText.replace(/\\n/g,' ').trim()) };
  })()`);
  console.log('\n=== 表格与提示 ===');
  console.log(JSON.stringify(view, null, 1));

  const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(OUT, 'ai-gen.png'), Buffer.from(shot.data, 'base64'));
  console.log('\n截图: ai-gen.png');
  cdp.ws.close();
} finally {
  child.kill(); await sleep(500);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch { }
}
