// 量日报日历的日期数字：字号、颜色、对比度、非本月淡度
import { spawn } from 'node:child_process';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9343;
const BASE = 'http://localhost:5273/';
const PROFILE = path.resolve(process.cwd(), '.edge-profile-' + Date.now());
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

const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, '--disable-gpu',
  '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
  '--window-size=1440,900', `--user-data-dir=${PROFILE}`, 'about:blank'], { stdio: 'ignore' });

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
    if (r.exceptionDetails) return { __error: r.exceptionDetails.exception?.description?.slice(0, 200) };
    return r.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: BASE });
  await sleep(2800);
  await evaluate(`(async () => {
    const res = await fetch('/api/auth/login', { method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ username:'admin', password:'please_change_me_before_first_login' }) });
    const json = await res.json();
    localStorage.setItem('rust_oa_auth', JSON.stringify({ state:{ token:json.data.access_token, refreshToken:json.data.refresh_token, user:json.data.user }, version:0 }));
    return 'ok';
  })()`);
  await send('Page.navigate', { url: BASE + 'projects/reports' });
  await sleep(3800);

  const info = await evaluate(`(() => {
    const inView = document.querySelector('.ant-picker-cell-in-view .ant-picker-calendar-date-value');
    const outView = document.querySelector('.ant-picker-cell:not(.ant-picker-cell-in-view) .ant-picker-calendar-date-value');
    const cs = (el) => el ? getComputedStyle(el) : null;
    const box = (el) => el ? el.getBoundingClientRect() : null;
    const cell = document.querySelector('.ant-picker-cell-in-view');
    const content = document.querySelector('.ant-picker-calendar-date-content');
    const weekHead = document.querySelector('.ant-picker-content th');
    const d = (el) => {
      const s = cs(el); const b = box(el);
      return el ? {
        text: el.textContent.trim(),
        fontSize: s.fontSize,
        fontWeight: s.fontWeight,
        color: s.color,
        opacity: s.opacity,
        parentColor: cs(el.parentElement).color,
        parentOpacity: cs(el.parentElement).opacity,
        w: b ? Math.round(b.width) : null,
        h: b ? Math.round(b.height) : null,
      } : null;
    };
    // 相对亮度与对比度（对白底）
    const lum = (c) => {
      const m = c.match(/\\d+(\\.\\d+)?/g);
      if (!m) return null;
      const [r,g,b] = m.slice(0,3).map(Number).map(v => { v/=255; return v<=0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); });
      return 0.2126*r + 0.7152*g + 0.0722*b;
    };
    const contrast = (c) => { const l = lum(c); return l == null ? null : Math.round(((1.05)/(l+0.05))*100)/100; };

    const vIn = d(inView), vOut = d(outView);
    return {
      本月日期: vIn ? { ...vIn, contrastVsWhite: contrast(vIn.color) } : null,
      非本月日期: vOut ? { ...vOut, contrastVsWhite: contrast(vOut.color), parentContrast: contrast(vOut.parentColor) } : null,
      单元格高度: cell ? Math.round(box(cell).height) : null,
      内容区高度: content ? Math.round(box(content).height) : null,
      表头字号: weekHead ? cs(weekHead).fontSize : null,
      全局fontSize: getComputedStyle(document.body).fontSize,
    };
  })()`);
  console.log(JSON.stringify(info, null, 2));
  ws.close();
} finally {
  edge.kill();
  await sleep(400);
}
