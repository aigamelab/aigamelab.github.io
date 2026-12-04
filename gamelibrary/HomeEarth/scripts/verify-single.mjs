// 用 CDP 打开本地单文件游戏，等待真实时间渲染，采样帧数并截图
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
const target = process.argv[2] || 'file:///C:/Users/hangsun/Desktop/MiniGameCollection/HomeEarth/小小家园.html';
const out = path.join(os.tmpdir(), 'shots', 'cdp.png');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'he-cdp-'));
const child = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--window-size=900,900',
  '--hide-scrollbars',
  '--allow-file-access-from-files',
  target,
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWs() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* 还没起来 */ }
    await sleep(250);
  }
  throw new Error('Chrome 没起来');
}

const ws = new WebSocket(await getWs());
await new Promise((r) => ws.addEventListener('open', r, { once: true }));

let id = 0;
const pending = new Map();
const logs = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    logs.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    logs.push('EXCEPTION ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
  }
});

const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const mid = ++id;
    pending.set(mid, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result)));
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

await send('Runtime.enable');
await send('Page.enable');
await sleep(6000); // 真实时间跑 6 秒

const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return r.result?.value;
};

const info = await evalJs(`(() => {
  const c = document.getElementById('game');
  window.__frames = window.__frames || 0;
  const t0 = performance.now();
  return new Promise((res) => {
    let n = 0;
    const tick = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(tick); else res({
      framesIn1s: n,
      canvas: c ? [c.width, c.height] : null,
      info: document.getElementById('info').textContent.replace(/\\s+/g, ' ').slice(0, 60),
      overlayShown: document.getElementById('overlay').classList.contains('show'),
      panelText: document.getElementById('panel').innerText.replace(/\\s+/g, ' ').slice(0, 80),
    }); };
    requestAnimationFrame(tick);
  });
})()`);

const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));

// 收起菜单，让游戏真正开始，再采样一次
await evalJs(`(() => { const b = document.getElementById('go'); if (b) b.click(); })()`);
await sleep(3500);
const playing = await evalJs(`(() => ({
  info: document.getElementById('info').textContent.replace(/\\s+/g, ' ').slice(0, 60),
  overlayShown: document.getElementById('overlay').classList.contains('show'),
  enemyDots: document.getElementById('radar').toDataURL().length,
}))()`);
const shot2 = await send('Page.captureScreenshot', { format: 'png' });
const out2 = path.join(os.tmpdir(), 'shots', 'cdp-play.png');
fs.writeFileSync(out2, Buffer.from(shot2.data, 'base64'));

console.log(JSON.stringify({ info, playing, logs, out, out2 }, null, 2));
ws.close();
child.kill();
