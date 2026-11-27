// 抓线上所有 JS chunk，在全部 chunk 里核对功能关键词
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9522;
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-chunk-' + Date.now());
const CHUNK_DIR = path.join(OUT, '.chunks');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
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
        return;
      }
      if (m.method) this.events.push(m);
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
    if (r.exceptionDetails) return { __err: JSON.stringify(r.exceptionDetails).slice(0, 200) };
    return r.result?.value;
  }
}

async function cdpUrl() {
  for (let i = 0; i < 200; i += 1) {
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

const child = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--window-size=1440,900', '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });

try {
  const cdp = new Cdp(await cdpUrl());
  await cdp.ready;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Page.navigate', { url: BASE + 'login' });
  await sleep(2500);

  const lr = await fetch(BASE + 'api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: (process.env.OA_TEST_PASS || '') }),
  });
  const lj = await lr.json();
  await cdp.eval(`localStorage.setItem('rust_oa_auth', JSON.stringify({ state: { token: ${JSON.stringify(lj.data.access_token)}, refreshToken: ${JSON.stringify(lj.data.refresh_token)}, user: ${JSON.stringify(JSON.stringify(lj.data.user))} }, version: 0 })); true`);

  // 遍历所有页面，触发全部懒加载 chunk
  const pages = ['dashboard', 'customers', 'tickets', 'opportunities', 'sales/reports', 'daily', 'daily/review',
    'leave', 'projects', 'summaries', 'system/users', 'system/organization', 'system/roles', 'system/time',
    'system/sound', 'system/agent', 'system/summary-ai', 'ai/ops', 'ai/ops/finance', 'ai/ops/topup',
    'ai/suppliers', 'ai/channels', 'approvals', 'notifications', 'profile'];
  for (const p of pages) {
    await cdp.send('Page.navigate', { url: BASE + p });
    await sleep(1400);
  }

  const js = [...new Set(cdp.events
    .filter((e) => e.method === 'Network.requestWillBeSent')
    .map((e) => e.params.request.url)
    .filter((u) => u.includes('/assets/') && u.endsWith('.js')))];
  console.log('=== 抓到的 JS 文件数:', js.length);

  fs.rmSync(CHUNK_DIR, { recursive: true, force: true });
  fs.mkdirSync(CHUNK_DIR, { recursive: true });
  let total = 0;
  for (const u of js) {
    const name = u.split('/').pop();
    const buf = Buffer.from(await (await fetch(u)).arrayBuffer());
    fs.writeFileSync(path.join(CHUNK_DIR, name), buf);
    total += buf.length;
  }
  console.log('  总大小', (total / 1024 / 1024).toFixed(2), 'MB');

  cdp.ws.close();
} finally {
  child.kill();
  await sleep(500);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch { }
}
