#!/usr/bin/env node
// 拿真实网申表试自动填写：打包好的真插件 + 虚构资料 + Chrome for Testing，点一次「自动填写这一页」，看填了什么。
//
//   npm run try-fill -- [--no-build] [--seed 备份文件] [--again] [--pick] [--out 目录] <网申页网址> ...
//
//   --again   填完再点一次，确认不会重复加、不会改已填的
//   --pick    本机先不放简历文件，在侧边栏卡片上现选一份（虚构的）再填
//   --seed    默认用 npm run shot 的虚构数据（private/shot/seed.backup.json，没有就先跑一次 npm run shot）
//
// 绝不提交：网页发出的请求里，除了读数据的（GET、HEAD、OPTIONS，GraphQL 查询，和 Moka 下面列明的几个）一律拦下，拦了几个会打出来。
// Moka 收到简历会自动解析、改写表单：上传也拦在本机，回一份故意解析错的结果，看插件会不会改回来。
// 只用虚构资料。在 Claude Code 里跑要关掉沙箱。
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** Moka 读表单配置、选项也用 POST。只放行这些名字，保存、上传、提交的都不在里面 */
const MOKA_READS = /^https:\/\/app\.mokahr\.com\/api\/outer\/[a-z/-]*\/(get|query|listOptions|listCountryCallingCodes|group-by-job|flat|structure|feature-switches|job|getQuestionDetailList|agent\/info)$/;
const MOKA_PARSE = /^https:\/\/app\.mokahr\.com\/api\/outer\/ats-candidate-extractor\/resume\/uploadAndParse\//;
const MOKA_RESULT = { resumeKey: 'try/resume.pdf', resumeName: 'Resume_zh.pdf', name: '解析错的名字', phone: '13000000000', email: 'parsed@example.com', educationInfo: [{ startDate: '2019-09', endDate: '2023-06', school: '解析错的学校', speciality: '解析错的专业', academicDegree: '本科' }] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const args = process.argv.slice(2);
const opt = { build: true, again: false, pick: false, seed: join(root, 'private/shot/seed.backup.json'), out: join(root, 'private/try-fill'), urls: [] };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--no-build') opt.build = false;
  else if (args[i] === '--again') opt.again = true;
  else if (args[i] === '--pick') opt.pick = true;
  else if (args[i] === '--seed') opt.seed = resolve(args[++i]);
  else if (args[i] === '--out') opt.out = resolve(args[++i]);
  else opt.urls.push(args[i]);
}
const stop = (msg) => { console.error(msg); process.exit(2); };
if (!opt.urls.length) stop('用法：npm run try-fill -- [--no-build] [--again] <网申页网址> ...');
if (!existsSync(opt.seed)) stop(`没有虚构数据 ${opt.seed}，先跑一次 npm run shot -- sidepanel.html@400`);
if (opt.build && spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' }).status !== 0) stop('打包失败');

const work = mkdtempSync(join(tmpdir(), 'jak-fill-'));
const ext = join(work, 'ext');
cpSync(join(root, '.output/chrome-mv3'), ext, { recursive: true });
const { profile } = JSON.parse(readFileSync(opt.seed, 'utf8')).data;
// 上传用的简历也是虚构的。选好文件时网站会马上传，下面的拦截会拦住，所以只看得到文件放进了上传框
const files = {};
for (const lang of ['zh', 'en']) {
  if (opt.pick || !profile.resumes[lang]) continue;
  const id = `try-${lang}`; profile.resumes[lang].file = { id, name: `Resume_${lang}.pdf`, type: 'application/pdf' };
  files[`resumeFile:${id}`] = readFileSync(join(root, `tests/fixtures/resumes/eng.${lang}.pdf`)).toString('base64');
}
writeFileSync(join(ext, 'seed.json'), JSON.stringify({ profile, packs: [], ...files }));
writeFileSync(join(ext, 'seed.html'), '<!doctype html><meta charset="utf-8"><script src="seed.js"></script>');
writeFileSync(join(ext, 'seed.js'), "fetch('seed.json').then((r) => r.json()).then((d) => chrome.storage.local.set(d)).then(() => { document.title = 'seeded'; });");
const cache = join(homedir(), 'Library/Caches/ms-playwright');
const bin = readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()
  .flatMap((d) => ['chrome-mac-arm64', 'chrome-mac', 'chrome-mac-x64'].map((a) => join(cache, d, a, 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'))).find(existsSync);
if (!bin) stop('没找到 Chrome for Testing：npx playwright install chromium');
const chrome = spawn(bin, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${join(work, 'profile')}`, `--load-extension=${ext}`, `--disable-extensions-except=${ext}`, '--remote-debugging-port=0', '--window-size=1280,1000', 'about:blank'], { stdio: 'ignore' });

/** 记下哪个上传框收到了什么文件：很多网站收到后马上把框清空，事后看不到 */
const UPLOADS = `setInterval(() => { for (const e of document.querySelectorAll('input, [class*=display-value]')) { const v = e.value || e.textContent; if (v?.includes('解析错')) (window.__parsed ??= new Set()).add(v.trim()); } }, 100);
document.addEventListener('change', (e) => { if (e.target.type === 'file') (window.__uploads ??= []).push({ box: e.target.id || e.target.name || e.target.closest('[class]')?.className, files: [...e.target.files].map((f) => f.name + ' ' + f.size) }); }, true);
// 请求被拦下就没有上传进度，Greenhouse 会一直停在进度条，所以补一次「传完了」
{ const open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u, ...rest) { this.__cloud = /\\.amazonaws\\.com/.test(u); return open.call(this, m, u, ...rest); };
  XMLHttpRequest.prototype.send = function (body) { if (this.__cloud) setTimeout(() => this.upload.dispatchEvent(new ProgressEvent('progress', { lengthComputable: true, loaded: 1, total: 1 })), 800); return send.call(this, body); }; }`;

let code = 0;
try {
  const portFile = join(work, 'profile/DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
  const cdp = await connect(`ws://127.0.0.1:${port}${path}`);
  const id = [...createHash('sha256').update(realpathSync(ext)).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
  await sleep(1500);
  const seed = await cdp.open(`chrome-extension://${id}/seed.html`);
  await seed.until("document.title === 'seeded'", 15000) || (() => { throw new Error('灌数据失败（要关掉沙箱跑）'); })();
  mkdirSync(opt.out, { recursive: true });
  for (const [i, url] of opt.urls.entries()) {
    console.log(`\n=== ${url}`);
    const blocked = [];
    const page = await cdp.open(url, blocked, UPLOADS);
    // 等表单画完：框的数量 3 秒没再变
    for (let last = -1, quiet = 0, i = 0; i < 40 && quiet < 4; i++) { await sleep(1000); const now = await page.eval("document.querySelectorAll('input, textarea, select').length").catch(() => -1); quiet = now === last && now > 3 ? quiet + 1 : 0; last = now; }
    const tabId = await seed.eval(`chrome.tabs.query({}).then((all) => all.find((t) => t.url === ${JSON.stringify(await page.eval('location.href'))})?.id)`);
    const before = await page.eval(SNAPSHOT());
    // 侧边栏在这里是普通标签页，问「当前标签页」会问到它自己：让它以为当前是网申页
    const panel = await cdp.open(`chrome-extension://${id}/sidepanel.html`, null, `{ const all = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = (q, done) => { const p = q?.active ? chrome.tabs.get(${tabId}).then((t) => [t]) : all(q); return done ? void p.then(done) : p; }; }`);
    const shot = async (name) => writeFileSync(join(opt.out, `${i + 1}-sidebar-${name}.png`), Buffer.from((await panel.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    await panel.send('Emulation.setDeviceMetricsOverride', { width: 400, height: 900, deviceScaleFactor: 2, mobile: false });
    for (let round = 0; round < (opt.again ? 2 : 1); round++) {
      const name = round ? '再填一次' : '自动填写这一页';
      if (!await panel.until(`[...document.querySelectorAll('button')].some((b) => b.textContent === ${JSON.stringify(name)} && !b.disabled)`, 15000)) throw new Error(`侧边栏没有「${name}」：${await panel.eval('document.body.innerText')}`);
      if (opt.pick && !round) {
        const card = () => panel.eval("document.querySelector('.autofill div')?.textContent");
        await panel.until("document.querySelector('.autofill')?.textContent.includes('还没有选')", 5000); console.log(`选之前：「${await card()}」`); await shot('0-pick');
        const pdf = readFileSync(join(root, 'tests/fixtures/resumes/eng.en.pdf')).toString('base64');
        await panel.eval(`{ const box = document.querySelector('.autofill input[type=file]'); const all = new DataTransfer(); all.items.add(new File([Uint8Array.from(atob('${pdf}'), (c) => c.charCodeAt(0))], 'Resume_picked.pdf', { type: 'application/pdf' })); box.files = all.files; box.dispatchEvent(new Event('change', { bubbles: true })); }`);
        await panel.until("document.querySelector('.autofill')?.textContent.includes('将上传简历')", 5000); console.log(`选之后：「${await card()}」`);
      }
      if (!round) await shot('1-ready');
      const start = Date.now();
      await panel.eval(`[...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(name)}).click()`);
      if (!round) { await sleep(700); await shot('2-filling'); }
      const done = await panel.until("[...document.querySelectorAll('button')].some((b) => b.textContent === '再填一次')", 120000);
      console.log(`${round ? '第二次' : '第一次'}：${done ? `${((Date.now() - start) / 1000).toFixed(1)} 秒` : '超时'}，侧边栏显示「${await panel.eval("document.querySelector('.autofill div')?.textContent")}」`);
      if (!round) await shot('3-done');
      const after = await page.eval(SNAPSHOT());
      const lines = after.map((f) => `${f.value ? (before.find((b) => b.key === f.key)?.value === f.value ? '原有' : '填了') : '空着'}  ${f.label}${f.value ? ` = ${f.value.replace(/\n/g, '⏎').slice(0, 70)}` : ''}`);
      console.log(lines.join('\n'));
      const parsed = await page.eval('[...(window.__parsed ?? [])].join("、")'); if (parsed) console.log(`网站解析出来、出现过的错内容：${parsed}`);
      console.log(`放进上传框的文件：${(await page.eval('JSON.stringify(window.__uploads ?? [])'))}`);
    }
    const file = join(opt.out, `${i + 1}-${new URL(url).hostname}.png`);
    const { cssContentSize: size } = await page.send('Page.getLayoutMetrics');
    writeFileSync(file, Buffer.from((await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1280, height: Math.min(size.height, 6000), scale: 1 } })).data, 'base64'));
    console.log(`拦下的请求：${blocked.length ? [...new Set(blocked)].join('；') : '无'}\n网页地址没变：${(await page.eval('location.href')).split(/[?#]/)[0] === url.split(/[?#]/)[0]}\n截图：${file}`);
    await panel.close(); await page.close();
  }
} catch (e) { console.error(`失败：${e.message}`); code = 1; } finally {
  chrome.kill(); await sleep(300); rmSync(work, { recursive: true, force: true });
}
process.exit(code);

/** 网页上看得见的框现在各是什么内容。故意不用插件自己的读法，免得插件看错了这里也跟着错 */
function SNAPSHOT() {
  return `[...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=search]:not([role=combobox])), textarea, select, button[aria-haspopup=listbox], div[role=combobox], div[class*=picker][class$=month-label]')].filter((e) => e.getClientRects().length && !e.closest('[aria-hidden=true]') && !e.matches('[class*=hidden-input], [style*="z-index: -1000"]') && !(e.matches('div') && [...e.querySelectorAll('input')].some((i) => i.getClientRects().length))).map((e, i) => {
    const moka = e.closest('[class*=apply-field-]')?.querySelector('[class*=title-]')?.innerText;
    const label = (moka && (moka + ' · ' + e.placeholder) || e.labels?.[0]?.innerText || e.closest('[class*=form-item]:has(label), .ud-formily-item:has(label)')?.querySelector('label')?.innerText || e.getAttribute('aria-label') || document.getElementById(e.getAttribute('aria-labelledby'))?.innerText || e.placeholder || e.name || '?').replace(/\\s+/g, ' ').slice(0, 60);
    let value = e.tagName === 'SELECT' ? e.selectedOptions[0]?.text ?? '' : e.matches('button, div') ? e.innerText.replace(/^(请选择|YYYY.?MM)$/, '') : e.value;
    if (!value) value = e.closest('.ud__select')?.querySelector('.ud__select__selector__selectItem')?.innerText ?? (e.closest('[class*=Select-container]')?.querySelector('[class*=display-value]') ?? e.closest('.el-select')?.querySelector('.el-select__placeholder:not(.is-transparent)'))?.innerText ?? '';
    if (!value && e.getAttribute('role') === 'combobox') value = e.closest('[class*=control]')?.querySelector('[class*=single]')?.innerText ?? '';
    return { key: e.id || label + i, label, value };
  })`;
}
async function connect(url) {
  const ws = new WebSocket(url); await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = () => bad(new Error('连不上调试端口')); });
  let next = 1; const waiting = new Map(); const heard = [];
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (!m.id) return heard.forEach((h) => h(m)); const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.bad(new Error(m.error.message)) : w.ok(m.result); };
  const raw = (method, params = {}, sessionId) => new Promise((ok, bad) => { const id = next++; waiting.set(id, { ok, bad }); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  // 各开一个窗口：放在同一个窗口里，网页会变成后台标签页，计时器被浏览器放慢，测出来的时间不准
  return { async open(target, blocked = null, early = null) {
    const { targetId } = await raw('Target.createTarget', { url: 'about:blank', newWindow: true });
    const { sessionId } = await raw('Target.attachToTarget', { targetId, flatten: true });
    const send = (m, p) => raw(m, p, sessionId);
    if (blocked) {
      heard.push((m) => {
        if (m.sessionId !== sessionId || m.method !== 'Fetch.requestPaused') return;
        const { requestId, request } = m.params;
        const reads = ['GET', 'HEAD', 'OPTIONS'].includes(request.method) || (/graphql/i.test(request.url) && /"query"\s*:\s*"\s*(query|fragment)/.test(request.postData ?? '') && !/mutation/i.test(request.postData ?? '')) || MOKA_READS.test(request.url);
        if (!reads) blocked.push(`${request.method} ${new URL(request.url).hostname}`);
        // 往云存储传简历：不放出去，在本机假装传成功，才看得到网站收下以后的样子
        if (request.method === 'POST' && /\.amazonaws\.com$/.test(new URL(request.url).hostname)) return void send('Fetch.fulfillRequest', { requestId, responseCode: 201, responseHeaders: [{ name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Content-Type', value: 'application/xml' }], body: Buffer.from('<?xml version="1.0" encoding="UTF-8"?><PostResponse><Location>https://example.com/resume.pdf</Location><Bucket>example</Bucket><Key>resume.pdf</Key><ETag>"0"</ETag></PostResponse>').toString('base64') }).catch(() => {});
        if (request.method === 'POST' && MOKA_PARSE.test(request.url)) return void sleep(1500).then(() => send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify({ code: 0, codeType: 0, data: MOKA_RESULT })).toString('base64') })).catch(() => {});
        void send(reads ? 'Fetch.continueRequest' : 'Fetch.failRequest', reads ? { requestId } : { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
      });
      await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    }
    await send('Page.enable');
    if (early) await send('Page.addScriptToEvaluateOnNewDocument', { source: early });
    await send('Page.navigate', { url: target });
    const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? '网页报错'); return r.result.value; };
    return { send, eval: evaluate, close: () => raw('Target.closeTarget', { targetId }),
      until: async (expression, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { if (await evaluate(expression).catch(() => false)) return true; } return false; } };
  } };
}
