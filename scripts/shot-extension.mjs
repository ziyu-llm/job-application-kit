#!/usr/bin/env node
// 在真插件里截图：打包 → 灌数据 → 用 Chrome for Testing 加载插件 → 打开插件页面 → 截图。
// 界面验收必须用它（或同等的真插件环境），普通网页 / 假环境截不出插件页特有的问题，
// 例如 Chrome 给所有插件页面自带的 body { font-size: 75% }。
//
//   npm run shot -- [选项] <页面>[@宽度] ...
//
//   页面     插件里的页面和 #地址，例如 manager.html#jobs、manager.html#backup、sidepanel.html@400
//            宽度默认 1280；侧边栏写 @400
//   --seed <文件>   灌进去的数据，格式就是管理页「设置 → 备份」导出的备份文件。
//                  不给就用虚构数据（scripts/shot/make-seed.ts 现生成：虚构人物 + fixtures 里的岗位）
//   --out <目录>    截图放哪，默认 private/shot/
//   --height <像素> 窗口高度，默认 900
//   --theme dark|light|both   深浅色，默认 dark；both 各截一张
//   --proto <参数>  同一尺寸再截一张定稿原型，和插件左右拼在一起（左原型、右插件），例如 --proto 'p=jobs'。
//                  原型在本机 private/prototypes/home/app.html，没有就报错
//   --big           灌大数据：200 个岗位、10 份简历文件（虚构）。看极端情况、测速度用
//   --no-key        不填 API key，看第一次安装的引导。默认填一个假的（不会通，也不要点生成）
//   --drag '<选择器> => <选择器>'  用真鼠标把第一个拖到第二个上，在 --click 之后做
//   --host '<网站> <去哪>'  把一个网站指到别处（可以给多个），看断网和等待时的样子，不会真的请求：
//                  '* ~NOTFOUND' 是断网，'* 10.255.255.1' 是一直没有回应
//   --file '<选择器> => <文件>'  在选文件的框里选一个文件，在 --click 之后做
//   --wait <毫秒>    点完以后再等多久才截图
//   --zoom <倍数>   浏览器放大，例如 1.25、1.5
//   --full          截整页（默认只截一屏）
//   --no-build      不重新打包，直接用现有的 .output/chrome-mv3
//   --click <按钮字>  截图前按顺序点一下（可以给多个）：文字完全相同的按钮；写成 css:<选择器> 就点第一个匹配的元素。
//                  例如面试准备页的抽认卡翻面：--click '进入练习模式 ›' --click '点击翻面'
//
// 已知的坑（2026-11 踩过）：
// - 品牌版 Chrome 不认 --load-extension，所以用 Playwright 缓存里的 Chrome for Testing。
// - 在 Claude Code 的沙箱里 chrome.storage 永远不返回，页面停在「正在读取…」：要关掉沙箱跑。
// - 插件 id 要从目录路径算，不能拿第一个插件后台页（Chrome 自带的组件插件也有），拿错了页面会落到 chrome-error。
// - 侧边栏在这里是当普通标签页打开的，宽度照 400 截；它和真侧边栏的差别（拿不到「当前标签页」）
//   要靠手动验收清单补。
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 参数 ----------
const args = process.argv.slice(2);
const opt = { seed: null, out: join(root, 'private/shot'), height: 900, full: false, build: true, clicks: [], drag: null, key: true, pages: [], themes: ['dark'], proto: null, big: false, zoom: 1, hosts: [], wait: 0, file: null };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--seed') opt.seed = resolve(args[++i]);
  else if (a === '--out') opt.out = resolve(args[++i]);
  else if (a === '--height') opt.height = Number(args[++i]);
  else if (a === '--theme') { const t = args[++i]; opt.themes = t === 'both' ? ['dark', 'light'] : [t]; }
  else if (a === '--proto') opt.proto = args[++i];
  else if (a === '--big') opt.big = true;
  else if (a === '--zoom') opt.zoom = Number(args[++i]);
  else if (a === '--host') opt.hosts.push(args[++i]);
  else if (a === '--file') opt.file = args[++i].split('=>').map((x) => x.trim());
  else if (a === '--wait') opt.wait = Number(args[++i]);
  else if (a === '--full') opt.full = true;
  else if (a === '--no-build') opt.build = false;
  else if (a === '--drag') opt.drag = args[++i].split('=>').map((x) => x.trim());
  else if (a === '--no-key') opt.key = false;
  else if (a === '--click') opt.clicks.push(args[++i]);
  else if (a.startsWith('--')) fail(`不认识的选项：${a}`);
  else opt.pages.push(a);
}
if (!opt.pages.length) fail('用法：npm run shot -- [--seed 备份文件] [--out 目录] [--full] [--no-build] manager.html#jobs sidepanel.html@400');

function fail(msg) {
  console.error(msg);
  process.exit(2);
}
function run(cmd, cmdArgs, env = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
  if (r.status !== 0) fail(`失败：${cmd} ${cmdArgs.join(' ')}`);
}

// ---------- 1. 打包、准备数据 ----------
if (opt.build) run('npm', ['run', 'build']);
const built = join(root, '.output/chrome-mv3');
const protoFile = join(root, 'private/prototypes/home/app.html');
if (opt.proto && !existsSync(protoFile)) fail(`没有原型 ${protoFile}`);
if (!existsSync(join(built, 'manifest.json'))) fail('没找到 .output/chrome-mv3，先 npm run build');

if (!opt.seed) {
  opt.seed = join(root, `private/shot/seed${opt.big ? '-big' : ''}.backup.json`);
  run('npx', ['vitest', 'run', '--config', 'scripts/shot/vitest.config.ts', '--reporter=dot', '--disableConsoleIntercept'], { SEED_OUT: opt.seed, ...(opt.big ? { SEED_BIG: '1' } : {}) });
}
const backup = JSON.parse(readFileSync(opt.seed, 'utf8'));
if (backup?.app !== 'job-application-kit' || !backup.data) fail(`${opt.seed} 不是备份文件`);

// 复制一份插件，加一个灌数据的页面（插件页不允许内联脚本，所以 js 单独一个文件）
const work = mkdtempSync(join(tmpdir(), 'jak-shot-'));
const ext = join(work, 'ext');
cpSync(built, ext, { recursive: true });
const { profile, packs, settings, radar, files, todos } = backup.data;
// radar：岗位雷达的数据（v0.2 起备份里才有）
writeFileSync(join(ext, 'seed.json'), JSON.stringify({ profile, packs, settings: opt.key ? { ...settings, apiKey: 'fixture-only' } : settings, ...(radar ? { radar } : {}), ...(todos ? { todos } : {}), ...Object.fromEntries(Object.entries(files ?? {}).map(([id, data]) => [`resumeFile:${id}`, data])) }));
writeFileSync(join(ext, 'seed.html'), '<!doctype html><meta charset="utf-8"><script src="seed.js"></script>');
writeFileSync(join(ext, 'seed.js'), `
fetch('seed.json').then((r) => r.json())
  .then((data) => chrome.storage.local.clear().then(() => chrome.storage.local.set(data)))
  .then(() => { document.title = 'seeded'; }, (e) => { document.title = 'seed-failed: ' + e; });
`);

// ---------- 2. 启动 Chrome for Testing ----------
function findChrome() {
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  const dirs = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  for (const d of dirs) {
    for (const arch of ['chrome-mac-arm64', 'chrome-mac', 'chrome-mac-x64']) {
      const p = join(cache, d, arch, 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
      if (existsSync(p)) return p;
    }
  }
  fail(`没找到 Chrome for Testing（在 ${cache} 下找 chromium-*）。装一个：npx playwright install chromium`);
}
const profileDir = join(work, 'profile');
const chrome = spawn(findChrome(), [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--user-data-dir=${profileDir}`, `--load-extension=${ext}`, `--disable-extensions-except=${ext}`,
  ...(opt.hosts.length ? [`--host-resolver-rules=${opt.hosts.map((h) => `MAP ${h}`).join(', ')}`] : []),
  '--remote-debugging-port=0', `--window-size=1280,${opt.height}`, 'about:blank',
], { stdio: 'ignore' });

let exitCode = 0;
try {
  // ---------- 3. 连上调试端口 ----------
  const portFile = join(profileDir, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  if (!existsSync(portFile)) throw new Error('Chrome 没有启动（等了 10 秒没有调试端口）');
  const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
  const cdp = await connect(`ws://127.0.0.1:${port}${path}`);

  // 解压加载的插件，id 由插件目录的绝对路径算出来：sha256 的前 32 个十六进制字符，0–f 换成 a–p。
  // （不能直接拿「第一个插件后台页」：Chrome 自带的组件插件也有后台页。）
  const extId = [...createHash('sha256').update(realpathSync(ext)).digest('hex').slice(0, 32)]
    .map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
  let loaded = false;
  for (let i = 0; i < 100 && !loaded; i++) {
    const { targetInfos } = await cdp.send('Target.getTargets');
    loaded = targetInfos.some((t) => t.url.startsWith(`chrome-extension://${extId}/`));
    if (!loaded) await sleep(100);
  }
  if (!loaded) throw new Error('插件没有加载（10 秒内没看到插件的后台页）');

  // ---------- 4. 灌数据 ----------
  const seedTab = await openTab(cdp, `chrome-extension://${extId}/seed.html`, 1280);
  const title = await waitFor(seedTab, 'document.title', (t) => t === 'seeded' || t.startsWith('seed-failed'), 15000);
  if (title !== 'seeded') {
    const { result } = await seedTab.send('Runtime.evaluate', { expression: 'JSON.stringify({href: location.href, title: document.title, storage: typeof chrome?.storage?.local, ready: document.readyState})', returnByValue: true });
    console.error('seed 页面状态：', result.value);
  }
  if (title !== 'seeded') throw new Error(`灌数据失败：${title ?? '15 秒没有返回。在沙箱里跑会这样，要关掉沙箱；页面地址是 chrome-error 的话是插件 id 算错了'}`);
  await cdp.send('Target.closeTarget', { targetId: seedTab.targetId });

  // ---------- 5. 逐页截图 ----------
  mkdirSync(opt.out, { recursive: true });
  const saved = [];
  for (const theme of opt.themes) for (const spec of opt.pages) {
    const [page, w] = spec.split('@');
    const width = Number(w) || 1280;
    // 深浅色存在本机，先写好再打开页面
    const setter = await openTab(cdp, `chrome-extension://${extId}/seed.html`, 400);
    await waitFor(setter, 'document.title', (t) => t === 'seeded', 15000);
    await setter.send('Runtime.evaluate', { expression: `localStorage.setItem('theme', '${theme}'); chrome.storage.local.set({ theme: '${theme}' })`, awaitPromise: true });
    await cdp.send('Target.closeTarget', { targetId: setter.targetId });
    const tab = await openTab(cdp, `chrome-extension://${extId}/${page}`, width);
    // 等到页面有字、并且不再显示「正在读取…」
    const text = await waitFor(tab, 'document.body ? document.body.innerText : ""', (t) => t.trim().length > 0 && !t.includes('正在读取'), 15000);
    if (text == null) console.warn(`警告：${spec} 15 秒内一直在「正在读取…」或者是空白，照样截了`);
    await sleep(600); // 等字体和动画
    for (const target of opt.clicks) {
      const find = target.startsWith('css:')
        ? `document.querySelector(${JSON.stringify(target.slice(4))})`
        : `[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(target)})`;
      const { result } = await tab.send('Runtime.evaluate', { expression: `(() => { const el = ${find}; if (!el) return null; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`, returnByValue: true });
      if (!result.value) throw new Error(`${spec} 上找不到要点的：${target}`);
      // 用真鼠标点：代码触发的 click() 会多出键盘焦点的蓝框，人点的时候没有
      for (const type of ['mousePressed', 'mouseReleased']) await tab.send('Input.dispatchMouseEvent', { type, ...result.value, button: 'left', clickCount: 1 });
      await sleep(400);
    }
    if (opt.drag) {
      const at = async (selector) => {
        const { result } = await tab.send('Runtime.evaluate', { expression: `(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r && { x: r.x + r.width / 3, y: r.y + 30 }; })()`, returnByValue: true });
        if (!result.value) throw new Error(`${spec} 上找不到要拖的：${selector}`);
        return result.value;
      };
      const [from, to] = [await at(opt.drag[0]), await at(opt.drag[1])];
      await tab.send('Input.setInterceptDrags', { enabled: true });
      const started = cdp.once('Input.dragIntercepted');
      await tab.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...from, button: 'left', buttons: 1, clickCount: 1 });
      await tab.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + 12, y: from.y + 4, button: 'left', buttons: 1 });
      const dragged = await Promise.race([started, sleep(3000)]);
      if (!dragged) throw new Error(`${opt.drag[0]} 拖不动`);
      for (const type of ['dragEnter', 'dragOver', 'dragOver', 'drop']) { await tab.send('Input.dispatchDragEvent', { type, ...to, data: dragged.data }); await sleep(100); }
      await tab.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...to, button: 'left', clickCount: 1 });
      await sleep(400);
    }
    if (opt.file) {
      const { root: page0 } = await tab.send('DOM.getDocument');
      const { nodeId } = await tab.send('DOM.querySelector', { nodeId: page0.nodeId, selector: opt.file[0] });
      if (!nodeId) throw new Error(`${spec} 上找不到选文件的框：${opt.file[0]}`);
      await tab.send('DOM.setFileInputFiles', { nodeId, files: [resolve(opt.file[1])] });
      await sleep(600);
    }
    await sleep(opt.wait);
    const metrics = opt.full ? await tab.send('Page.getLayoutMetrics') : null;
    const shot = await tab.send('Page.captureScreenshot', {
      format: 'png',
      ...(metrics ? { captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.ceil(metrics.cssContentSize.height), scale: 1 } } : {}),
    });
    const name = `${page.replace(/\.html/, '').replace(/[^\w-]+/g, '-').replace(/-+$/, '')}-${width}${opt.zoom === 1 ? '' : `-x${opt.zoom}`}${/^manager/.test(page) ? `-${theme}` : ''}.png`;
    const file = join(opt.out, name);
    writeFileSync(file, Buffer.from(shot.data, 'base64'));
    saved.push(file);
    if (opt.proto) {
      const proto = await openTab(cdp, `file://${protoFile}?${opt.proto}&m=${theme}`, width);
      await sleep(900);
      // 藏起原型自己的切换工具
      await proto.send('Runtime.evaluate', { expression: "document.getElementById('sw').style.display='none'" });
      const left = await proto.send('Page.captureScreenshot', { format: 'png' });
      await cdp.send('Target.closeTarget', { targetId: proto.targetId });
      const pair = await openTab(cdp, 'about:blank', width * 2 + 12);
      await pair.send('Runtime.evaluate', { awaitPromise: true, expression: `document.body.style.cssText = 'margin:0;display:flex;gap:12px;background:#f0f'; Promise.all(${JSON.stringify([left.data, shot.data])}.map((d) => { const i = new Image(); i.src = 'data:image/png;base64,' + d; document.body.append(i); return i.decode(); }))` });
      const both = await pair.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(file.replace(/\.png$/, '-vs.png'), Buffer.from(both.data, 'base64'));
      saved.push(file.replace(/\.png$/, '-vs.png'));
      await cdp.send('Target.closeTarget', { targetId: pair.targetId });
    }
    await cdp.send('Target.closeTarget', { targetId: tab.targetId });
  }
  cdp.close();
  console.log(`插件 id：${extId}\n数据：${opt.seed}\n截图：\n  ${saved.join('\n  ')}`);
} catch (e) {
  console.error(`截图失败：${e.message}`);
  exitCode = 1;
} finally {
  chrome.kill();
  await sleep(300);
  rmSync(work, { recursive: true, force: true });
}
process.exit(exitCode);

// ---------- CDP 小工具（只用 Node 自带的 WebSocket，不装依赖） ----------
function connect(url) {
  return new Promise((ok, bad) => {
    const ws = new WebSocket(url);
    let nextId = 1;
    const waiting = new Map();
    const events = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.method && events.has(msg.method)) { events.get(msg.method)(msg.params); events.delete(msg.method); }
      const w = msg.id && waiting.get(msg.id);
      if (!w) return;
      waiting.delete(msg.id);
      msg.error ? w.bad(new Error(`${w.method}: ${msg.error.message}`)) : w.ok(msg.result);
    };
    const send = (method, params = {}, sessionId) => new Promise((resolveSend, rejectSend) => {
      const id = nextId++;
      waiting.set(id, { ok: resolveSend, bad: rejectSend, method });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
    ws.onopen = () => ok({ send, once: (method) => new Promise((done) => events.set(method, done)), close: () => ws.close() });
    ws.onerror = () => bad(new Error(`连不上 Chrome 调试端口 ${url}`));
  });
}

async function openTab(cdp, url, width) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const tab = { targetId, send: (m, p) => cdp.send(m, p, sessionId) };
  await tab.send('Page.enable');
  await tab.send('Emulation.setDeviceMetricsOverride', { width: Math.round(width / opt.zoom), height: Math.round(opt.height / opt.zoom), deviceScaleFactor: opt.zoom, mobile: false });
  await tab.send('Page.navigate', { url });
  return tab;
}

/** 反复求值直到 ok(值) 为真；超时返回 null */
async function waitFor(tab, expression, ok, timeout) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try {
      const { result } = await tab.send('Runtime.evaluate', { expression, returnByValue: true });
      if (ok(String(result.value ?? ''))) return String(result.value ?? '');
    } catch { /* 页面还在加载 */ }
    await sleep(200);
  }
  return null;
}
