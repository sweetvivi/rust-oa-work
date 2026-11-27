// 复核：周期切换是否真生效、公海操作调什么接口、日报提交有无覆盖提示
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9541;
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-q-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0; this.pending = new Map(); this.events = [];
    this.ready = new Promise((res, rej) => { this.ws.addEventListener('open', () => res()); this.ws.addEventListener('error', rej); });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); return; }
      if (m.method) this.events.push(m);
    });
  }
  send(method, params = {}) { const id = (this.id += 1); return new Promise((res, rej) => { this.pending.set(id, { resolve: res, reject: rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(e) { const r = await this.send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r.result?.value; }
  take() { const q = this.events.filter((e) => e.method === 'Network.requestWillBeSent').map((e) => e.params.request); this.events = []; return q; }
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
  await cdp.send('Page.navigate', { url: BASE + 'login' }); await sleep(2200);
  const lr = await fetch(BASE + 'api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: (process.env.OA_TEST_PASS || '') }) });
  const lj = await lr.json();
  await cdp.eval(`localStorage.setItem('rust_oa_auth', JSON.stringify({ state: { token: ${JSON.stringify(lj.data.access_token)}, refreshToken: ${JSON.stringify(lj.data.refresh_token)}, user: ${JSON.stringify(JSON.stringify(lj.data.user))} }, version: 0 })); true`);

  // ---------- A. 汇总页：切换 日报/周报/月报/年报 ----------
  await cdp.send('Page.navigate', { url: BASE + 'summaries' });
  await sleep(3500);
  cdp.take();

  console.log('=== A. 周期 tab 切换 ===');
  for (const label of ['周报', '月报', '年报', '日报汇总']) {
    const clicked = await cdp.eval(`(() => {
      const t = [...document.querySelectorAll('.ant-radio-button-wrapper, .ant-segmented-item, .ant-tabs-tab, button')].find(e => (e.innerText||'').trim() === ${JSON.stringify(label)});
      if (!t) return false; t.click(); return true;
    })()`);
    await sleep(2000);
    const reqs = cdp.take().filter((r) => r.url.includes('/api/summaries'));
    const summary = await cdp.eval(`(() => {
      const el = [...document.querySelectorAll('*')].find(e => /本月|本周|本年|今日/.test((e.innerText||'').slice(0, 40)) && e.children.length === 0);
      const rows = [...document.querySelectorAll('.ant-table-tbody tr.ant-table-row')].slice(0,2).map(r => [...r.children].slice(0,3).map(c => (c.innerText||'').trim()).join('/'));
      return { hint: (el?.innerText || '').trim(), rows };
    })()`);
    console.log(`  点「${label}」(clicked=${clicked})`);
    reqs.forEach((r) => console.log('     ', r.method, r.url.replace(BASE, '/')));
    console.log(`      页面提示: ${summary?.hint || '（无）'}   前2行: ${JSON.stringify(summary?.rows)}`);
  }

  // ---------- B. 商机页：公海操作 ----------
  await cdp.send('Page.navigate', { url: BASE + 'opportunities' });
  await sleep(3500);
  cdp.take();
  const oppInfo = await cdp.eval(`(() => {
    const btns = [...document.querySelectorAll('button, a')].map(b => (b.innerText||'').trim()).filter(Boolean);
    const menus = [...document.querySelectorAll('.ant-table-tbody tr.ant-table-row button')].length;
    return { btns: [...new Set(btns)].slice(0, 20), rowBtns: menus };
  })()`);
  console.log('\n=== B. 商机页按钮 ===');
  console.log('  页面按钮:', JSON.stringify(oppInfo?.btns));
  console.log('  表格行内按钮数:', oppInfo?.rowBtns);

  // 点第一行的操作（可能是"更多"下拉）
  const opened = await cdp.eval(`(() => {
    const row = document.querySelector('.ant-table-tbody tr.ant-table-row');
    if (!row) return 'no-row';
    const btn = row.querySelector('button');
    if (!btn) return 'no-btn';
    btn.click(); return (btn.innerText || btn.getAttribute('aria-label') || 'clicked');
  })()`);
  await sleep(1200);
  const menuItems = await cdp.eval(`(() => [...document.querySelectorAll('.ant-dropdown-menu-item')].map(e => (e.innerText||'').trim()))()`);
  console.log('  点行内按钮:', opened, ' 下拉项:', JSON.stringify(menuItems));

  // 若有「放入公海」则点它，抓请求
  const pool = await cdp.eval(`(() => {
    const it = [...document.querySelectorAll('.ant-dropdown-menu-item')].find(e => /公海/.test(e.innerText || ''));
    if (!it) return false; it.click(); return true;
  })()`);
  if (pool) {
    await sleep(1500);
    // 可能弹确认框
    await cdp.eval(`(() => { const b = [...document.querySelectorAll('.ant-modal button')].find(x => /确定|确认/.test(x.innerText||'')); b && b.click(); return !!b; })()`);
    await sleep(1800);
    const reqs = cdp.take().filter((r) => r.url.includes('/api/opportunit'));
    console.log('  点「放入公海」后请求:');
    reqs.forEach((r) => console.log('     ', r.method, r.url.replace(BASE, '/'), r.postData ? 'body=' + String(r.postData).slice(0, 80) : ''));
  } else {
    console.log('  下拉里没有「公海」相关项');
  }

  // ---------- C. 日报填写页：提交是否有覆盖提示 ----------
  await cdp.send('Page.navigate', { url: BASE + 'daily' });
  await sleep(3500);
  const dailyUI = await cdp.eval(`(() => {
    const t = document.body.innerText || '';
    const hints = t.split('\\n').map(x => x.trim()).filter(x => /已提交|覆盖|重新|修改|再次|保存/.test(x)).slice(0, 12);
    const btns = [...document.querySelectorAll('button')].map(b => (b.innerText||'').trim()).filter(Boolean).slice(0, 15);
    return { hints, btns };
  })()`);
  console.log('\n=== C. 日报填写页 ===');
  console.log('  相关文案:', JSON.stringify(dailyUI?.hints));
  console.log('  按钮:', JSON.stringify(dailyUI?.btns));

  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'r3-daily.png'), Buffer.from(shot.data, 'base64'));

  cdp.ws.close();
} finally {
  child.kill(); await sleep(500);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch { }
}
