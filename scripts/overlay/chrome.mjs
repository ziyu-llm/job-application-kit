// 真插件测试用的小工具：用 Chrome for Testing 加载打包好的插件，灌虚构数据，经调试端口操作
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) { try { const v = await fn(); if (v) return v; } catch { /* 还没好 */ } }
  return null;
}
function findChrome() {
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  const dirs = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  const found = dirs.flatMap((d) => ['chrome-mac-arm64', 'chrome-mac', 'chrome-mac-x64'].map((a) => join(cache, d, a, 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'))).find(existsSync);
  if (!found) throw new Error('没找到 Chrome for Testing。装一个：npx playwright install chromium');
  return found;
}

export async function launch(built, data, { size = '1280,900', hosts = '' } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'intoai-overlay-')); const ext = join(work, 'ext');
  cpSync(built, ext, { recursive: true });
  writeFileSync(join(ext, 'tools.html'), '<!doctype html><meta charset="utf-8"><title>tools</title>');
  const proc = spawn(findChrome(), ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${join(work, 'profile')}`,
    `--load-extension=${ext}`, `--disable-extensions-except=${ext}`, '--remote-debugging-port=0', '--enable-unsafe-extension-debugging',
    ...(hosts ? [`--host-resolver-rules=${hosts}`] : []), `--window-size=${size}`, 'about:blank'], { stdio: 'ignore' });
  const portFile = join(work, 'profile', 'DevToolsActivePort');
  if (!await until(() => existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n'), 15000)) throw new Error('Chrome 没有启动');
  const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`); await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  let next = 1; const waiting = new Map(); const problems = [];
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    const w = m.id && waiting.get(m.id); if (!w) return;
    waiting.delete(m.id); m.error ? w.bad(new Error(m.error.message)) : w.ok(m.result);
  };
  ws.onclose = () => { for (const w of waiting.values()) w.bad(new Error('Chrome 断开了')); waiting.clear(); };
  const raw = (method, params = {}, sessionId) => new Promise((ok, bad) => { const id = next++; waiting.set(id, { ok, bad });
    // 有的命令 Chrome 永远不回话，15 秒没回就当出错，不干等
    setTimeout(() => { if (waiting.delete(id)) bad(new Error(`${method} 15 秒没有回应 ${JSON.stringify(params).slice(0, 160)}`)); }, 15000).unref();
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  // 同一个页面只连一次：轮询时每次都新连，攒上千个连接以后 Chrome 会慢到像卡死
  const attached = new Map();
  const attach = (targetId) => { if (!attached.has(targetId)) attached.set(targetId, connect(targetId)); return attached.get(targetId); };
  const connect = async (targetId) => {
    const { sessionId } = await raw('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params) => raw(method, params, sessionId);
    const ev = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    return {
      targetId, send, ev,
      close: () => raw('Target.closeTarget', { targetId }),
      shot: async (file) => writeFileSync(file, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')),
      mouse: (type, x, y, buttons = 1) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 }),
    };
  };
  // 点工具栏图标要的是「标签页」那一层的编号，和网页的编号不是同一个。开标签页前后各看一遍就知道是哪个
  const tabIds = async () => (await raw('Target.getTargets', { filter: [{ type: 'tab' }] })).targetInfos.map((t) => t.targetId);
  const open = async (url, newWindow = false) => {
    const before = await tabIds();
    const { targetId } = await raw('Target.createTarget', { url: 'about:blank', newWindow });
    const tab = await attach(targetId); tab.tabTarget = (await tabIds()).find((t) => !before.includes(t)); await tab.send('Page.enable'); await tab.send('Page.navigate', { url });
    await until(() => tab.ev("document.readyState === 'complete'"), 30000);
    return tab;
  };
  const id = [...createHash('sha256').update(realpathSync(ext)).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
  const targets = async () => (await raw('Target.getTargets')).targetInfos;
  const worker = await until(async () => (await targets()).find((t) => t.type === 'service_worker' && t.url.includes(id)), 10000);
  if (!worker) throw new Error('插件没有加载');
  const bg = await attach(worker.targetId); await bg.send('Runtime.enable');
  const tools = await open(`chrome-extension://${id}/tools.html`);
  await tools.ev(`chrome.storage.local.set(${JSON.stringify(data)})`);
  return {
    raw, attach, open, targets, tools, problems, id,
    /** 真的点一下工具栏图标 */
    icon: (tab) => raw('Extensions.triggerAction', { id, targetId: tab.tabTarget }),
    close: async () => { ws.close(); proc.kill(); await sleep(400); rmSync(work, { recursive: true, force: true }); },
  };
}
