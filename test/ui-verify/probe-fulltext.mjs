// 读已发布汇总全文（降级原因）+ 切周报触发新生成
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9544;
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-ft-' + Date.now());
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
          .then((r) => this.bodies.push({ url, st, body: (r.body || '') }))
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
const shot = async (cdp, name) => {
  const s = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(s.data, 'base64'));
};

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
  await cdp.eval(`(() => { const e=[...document.querySelectorAll('a,button,span,div')].filter(x=>(x.innerText||'').trim()==='查看明细')[0]; e&&e.click(); return !!e; })()`);
  await sleep(3500);

  // 1) 点「查看全文」
  console.log('=== 阶段1：读已发布汇总全文 ===');
  const c1 = await cdp.eval(`(() => {
    const els=[...document.querySelectorAll('a,button,span')].filter(e=>(e.innerText||'').trim()==='查看全文');
    if(!els.length) return 'no-fulltext-btn';
    els[0].click(); return 'clicked:'+els.length;
  })()`);
  console.log('点击查看全文:', c1);
  await sleep(3000);
  const full = await cdp.eval(`(() => {
    const box = document.querySelector('.ant-modal-body, .ant-drawer-body');
    return { hasBox: !!box, text: (box?.innerText||'').slice(0,3000) };
  })()`);
  console.log(JSON.stringify(full, null, 1));
  await shot(cdp, 'fulltext.png');
  // 关闭弹层
  await cdp.eval(`(() => { const b=[...document.querySelectorAll('.ant-modal-close, .ant-drawer-close')][0]; b&&b.click(); return true; })()`);
  await sleep(1200);

  // 2) 切「周报」
  console.log('\n=== 阶段2：切周报并尝试生成 ===');
  cdp.bodies.length = 0;
  const c2 = await cdp.eval(`(() => {
    const tabs=[...document.querySelectorAll('.ant-tabs-tab, .ant-segmented-item, button, div')].filter(e=>(e.innerText||'').trim()==='周报');
    if(!tabs.length) return 'no-week-tab';
    tabs[tabs.length-1].click(); return 'clicked:'+tabs.length;
  })()`);
  console.log('切周报:', c2);
  await sleep(4000);

  const rows = await cdp.eval(`(() => [...document.querySelectorAll('.ant-table-tbody tr')].map(tr=>[...tr.children].map(td=>(td.innerText||'').replace(/\\n/g,' | ').trim())))()`);
  console.log('周报行:', JSON.stringify(rows, null, 1));
  await shot(cdp, 'week-rows.png');

  const gen = await cdp.eval(`(() => {
    const els=[...document.querySelectorAll('button,a,span')].filter(e=>(e.innerText||'').trim()==='生成');
    if(!els.length) return 'no-gen-btn';
    els[0].click(); return 'clicked:'+els.length;
  })()`);
  console.log('点生成:', gen);
  if (gen !== 'no-gen-btn') {
    const t0 = Date.now();
    for (let i = 0; i < 30; i += 1) {
      await sleep(3000);
      const st = await cdp.eval(`(() => { const t=document.body.innerText||''; return { busy: !!document.querySelector('.ant-btn-loading,.ant-spin-spinning'), len: t.length }; })()`);
      if (st && !st.busy) break;
    }
    console.log('生成耗时(s):', Math.round((Date.now() - t0) / 1000));
  }
  console.log('\n=== 周报生成后表格 ===');
  const rows2 = await cdp.eval(`(() => [...document.querySelectorAll('.ant-table-tbody tr')].map(tr=>[...tr.children].map(td=>(td.innerText||'').replace(/\\n/g,' | ').trim())))()`);
  console.log(JSON.stringify(rows2, null, 1));

  console.log('\n=== /api/summaries 响应体 ===');
  cdp.bodies.forEach((b) => { console.log(`\n[${b.st}] ${b.url}`); console.log('  ', b.body.replace(/\s+/g, ' ').slice(0, 1000)); });

  await shot(cdp, 'week-after.png');
  cdp.ws.close();
} finally {
  child.kill(); await sleep(500);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch { }
}
