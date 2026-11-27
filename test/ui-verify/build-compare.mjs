// 生成改前/改后并排对比图
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9358;
const OUT_DIR = path.resolve(process.cwd());
const PROFILE = path.join(OUT_DIR, '.edge-profile-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const b64 = (f) => fs.readFileSync(path.join(OUT_DIR, f)).toString('base64');

const before = b64('finance-before.png');
const after = b64('finance-after3.png');

const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body { background:#eef2f7; font-family:"Microsoft YaHei","PingFang SC",system-ui,sans-serif; padding:26px 28px 30px; }
  .head { display:flex; align-items:baseline; gap:14px; margin-bottom:18px; }
  .head h1 { font-size:20px; font-weight:700; color:#111827; letter-spacing:-.01em; }
  .head span { font-size:12px; color:#6f7b8a; }
  .grid { display:grid; grid-template-columns:1fr 1fr; gap:22px; }
  .col { background:#fff; border:1px solid #e2e8f0; border-radius:10px; overflow:hidden; box-shadow:0 2px 10px rgba(15,23,42,.06); }
  .bar { display:flex; align-items:center; gap:10px; padding:10px 14px; border-bottom:1px solid #e2e8f0; }
  .tag { font:700 11px/1 ui-monospace,monospace; padding:4px 8px; border-radius:4px; letter-spacing:.04em; }
  .tag.bad { background:#fee4e2; color:#b42318; }
  .tag.good { background:#dcfae6; color:#067647; }
  .bar strong { font-size:13px; color:#111827; }
  .shot { position:relative; }
  .shot img { display:block; width:100%; }
  .metrics { display:grid; grid-template-columns:repeat(3,1fr); gap:1px; background:#e2e8f0; border-top:1px solid #e2e8f0; }
  .m { background:#fff; padding:9px 12px; }
  .m b { display:block; font:700 15px/1.2 ui-monospace,monospace; color:#111827; }
  .m i { display:block; margin-top:3px; font:400 10.5px/1.3 system-ui,sans-serif; color:#6f7b8a; font-style:normal; }
  .m.warn b { color:#b42318; }
  .m.ok b { color:#067647; }
  .note { margin-top:16px; padding:11px 14px; background:#fff; border:1px solid #e2e8f0; border-left:3px solid #1677ff; border-radius:6px;
          font-size:12px; line-height:1.7; color:#475467; }
  .note b { color:#111827; }
</style></head>
<body>
  <div class="head">
    <h1>平台消耗页 · 改前 / 改后</h1>
    <span>同一账号、同一筛选条件（一月 / 全部拉取失败状态）</span>
  </div>
  <div class="grid">
    <div class="col">
      <div class="bar"><span class="tag bad">BEFORE</span><strong>改前</strong></div>
      <div class="shot"><img src="data:image/png;base64,${before}"></div>
      <div class="metrics">
        <div class="m warn"><b>103px</b><i>行高（被 39 字报错撑开）</i></div>
        <div class="m warn"><b>5 行</b><i>一屏可见</i></div>
        <div class="m warn"><b>$0</b><i>总计（掩盖了全部失败）</i></div>
      </div>
    </div>
    <div class="col">
      <div class="bar"><span class="tag good">AFTER</span><strong>改后</strong></div>
      <div class="shot"><img src="data:image/png;base64,${after}"></div>
      <div class="metrics">
        <div class="m ok"><b>46px</b><i>行高（报错收成 Tag）</i></div>
        <div class="m ok"><b>10 行</b><i>一屏可见</i></div>
        <div class="m ok"><b>全部拉取失败</b><i>总计（红字 + 明确原因）</i></div>
      </div>
    </div>
  </div>
  <div class="note">
    <b>主要改动：</b>名称列 794→200px（同组只显示首行，后续用 〃）· 消费列报错改为「拉取失败」标签 + Tooltip 显示全文 ·
    总计区分「真 $0 / 部分失败 / 全部失败」· 区块标题与表格间距收紧 · 页面总高 4688→2494px（−47%）
  </div>
</body></html>`;

fs.writeFileSync(path.join(OUT_DIR, 'compare-finance.html'), html, 'utf8');
console.log('已生成 compare-finance.html');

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

const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, '--disable-gpu',
  '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
  '--window-size=1520,1000', `--user-data-dir=${PROFILE}`, 'about:blank'], { stdio: 'ignore' });

try {
  const ws = new WebSocket(await waitCdp());
  let id = 0;
  const pending = new Map();
  await new Promise((res, rej) => { ws.addEventListener('open', () => res()); ws.addEventListener('error', rej); });
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const { resolve, reject } = pending.get(m.id); pending.delete(m.id); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => { const i = (id += 1); pending.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 200));
    return r.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1520, height: 1000, deviceScaleFactor: 1, mobile: false });
  const url = 'file:///' + path.join(OUT_DIR, 'compare-finance.html').replace(/\\/g, '/');
  await send('Page.navigate', { url });
  await sleep(2500);

  const size = await evaluate(`(() => {
    const note = document.querySelector('.note');
    const w = document.documentElement.scrollWidth;
    const h = note ? Math.ceil(note.getBoundingClientRect().bottom + 30) : document.documentElement.scrollHeight;
    return { w, h };
  })()`);
  console.log('内容尺寸:', JSON.stringify(size));
  await send('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: 2, mobile: false });
  await sleep(600);

  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(OUT_DIR, 'finance-compare.png'), Buffer.from(shot.data, 'base64'));
  console.log('截图: finance-compare.png');
  ws.close();
} finally {
  edge.kill();
  await sleep(400);
}
