#!/usr/bin/env node
// 在真插件里试浮窗：开关、拖动、刷新后重新出现、多标签页、恶意网页、放不了的网页。数据全是虚构的。
//
//   npm run try-overlay              本机测试网页，逐条写「过 / 不过」，有一条不过就以 1 退出
//   npm run try-overlay -- --fill    只试自动填写：三个标签页各填各的、填到一半关掉 / 刷新 / 跳转 / 断网 / 更新插件。加 --shots 给每种状态截图
//   npm run try-overlay -- --job     只试一键收岗位、匹配度：模型是假的，不花钱。加 --shots 截图
//   npm run try-overlay -- --ask     只试开放题、点框填框：模型是假的，不花钱。加 --shots 截图
//   npm run try-overlay -- --shots   另外给三种内容各截深浅色一张，存 private/shot/overlay/
//   npm run try-overlay -- --sites '<网址>' '<网址>'   真招聘网站：比打开前后网页的排版，看关掉后留没留东西。只看不点
//
// 先 npm run build。在 Claude Code 里要关掉沙箱跑（见 shot-extension.mjs 开头）
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep, until } from './overlay/chrome.mjs';
import { checkJobs } from './overlay/job-check.mjs';
import { checkQuestions } from './overlay/question-check.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2); const shots = args.includes('--shots'); const onlyFill = args.includes('--fill'); const onlyJob = args.includes('--job'); const onlyAsk = args.includes('--ask'); const sites = args.includes('--sites') ? args.filter((a) => /^https?:/.test(a)) : [];
const out = join(root, 'private/shot/overlay'); mkdirSync(out, { recursive: true });
const { profile, packs, radar } = JSON.parse(readFileSync(join(root, 'private/shot/seed.backup.json'), 'utf8')).data;
// 上传用的简历也是虚构的
profile.resumes.zh.file = { id: 'try-zh', name: '虚构简历.pdf', type: 'application/pdf' };
if (profile.formInfo) delete profile.formInfo.expectedSalary; // 留一项缺的，看提醒
const resume = readFileSync(join(root, 'tests/fixtures/resumes/eng.zh.pdf')).toString('base64');
const seed = { 'resumeFile:try-zh': resume, profile, packs, radar, settings: { apiKey: null }, theme: 'dark' };

let failed = 0;
const check = (name, ok, seen) => { if (!ok) failed++; console.log(`${ok ? '过  ' : '不过'}  ${name}${seen === undefined ? '' : `  → ${typeof seen === 'string' ? seen : JSON.stringify(seen)}`}`); };

const hostile = readFileSync(join(root, 'scripts/overlay/hostile.html'), 'utf8');
const apply = readFileSync(join(root, 'scripts/overlay/apply.html'), 'utf8');
const askPage = readFileSync(join(root, 'scripts/overlay/questions.html'), 'utf8');
const trap = readFileSync(join(root, 'scripts/overlay/trap.html'), 'utf8');
const embed = `<!doctype html><meta charset="utf-8"><title>嵌进来的表</title><form onsubmit="return false">${['姓名', '邮箱', '手机'].map((n) => `<label style="display:block">${n}<input name="${n}"></label>`).join('')}</form><script>setInterval(() => parent.postMessage({ who: decodeURIComponent(location.search.slice(1)), values: [...document.querySelectorAll('input')].map((i) => i.value) }, '*'), 200)</script>`;
const jobPage = readFileSync(join(root, 'scripts/overlay/job.html'), 'utf8');
const plain = '<!doctype html><meta charset="utf-8"><title>普通网页</title><body style="font:16px sans-serif"><h1>普通网页</h1><input id="typing"><p style="height:2400px">很长的内容</p>';
const server = createServer((request, reply) => {
  if (request.url.startsWith('/never')) return; // 一直不回话的脚本
  const headers = { 'content-type': 'text/html; charset=utf-8' };
  if (request.url.startsWith('/coep')) { headers['cross-origin-embedder-policy'] = 'require-corp'; headers['cross-origin-opener-policy'] = 'same-origin'; }
  if (request.url.startsWith('/csp')) headers['content-security-policy'] = "default-src 'none'; frame-src 'none'; style-src 'unsafe-inline'";
  reply.writeHead(200, headers); reply.end(request.url.startsWith('/hostile') ? hostile : request.url.startsWith('/trap') ? trap : request.url.startsWith('/embed') ? embed : request.url.startsWith('/apply') ? apply : request.url.startsWith('/ask') ? askPage : request.url.startsWith('/job-stuck') ? `${jobPage}<script src="/never.js"></script>` : request.url.startsWith('/job') ? jobPage : plain);
});
await new Promise((ok) => server.listen(0, ok));
const base = `http://localhost:${server.address().port}`;
const chrome = await launch(join(root, '.output/chrome-mv3'), seed);
const { open, icon, tools, attach, targets } = chrome;
await sleep(500);

/** 这一页上浮窗的内容。多个标签页同时开着时按外面那一页找 */
async function overlays() { return (await targets()).filter((t) => t.type === 'iframe' && t.url.includes('overlay.html')); }
const inside = async (tab) => {
  const mine = (await overlays()).filter((t) => t.parentFrameId === tab.targetId);
  return mine.length ? attach(mine.at(-1).targetId) : null;
};
const ready = (tab) => until(async () => { const f = await inside(tab); return f && await f.ev("document.querySelector('.popb')?.innerText.length > 5 && !document.querySelector('.first') && document.getElementById('root').dataset.visible === 'true'") ? f : null; });
const box = (tab) => tab.ev("(() => { const all = document.querySelectorAll('intoai-overlay'); const r = all[0]?.getBoundingClientRect(); return { n: all.length, ...(r ? { x: r.x, y: r.y, w: r.width, h: r.height } : {}) }; })()");
const gone = (tab) => until(async () => (await box(tab)).n === 0);
const near = (a, b, by = 2) => Math.abs(a - b) <= by;
const spot = (frame, selector) => frame.ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
async function press(tab, frame, selector) {
  const at = await box(tab); const p = await spot(frame, selector);
  for (const type of ['mousePressed', 'mouseReleased']) await tab.mouse(type, at.x + p.x, at.y + p.y);
}
async function drag(tab, dx, dy) {
  const at = await box(tab); const from = { x: at.x + 120, y: at.y + 24 };
  await tab.mouse('mousePressed', from.x, from.y);
  for (let i = 1; i <= 8; i++) { await tab.mouse('mouseMoved', from.x + dx * i / 8, from.y + dy * i / 8); await sleep(20); }
  await tab.mouse('mouseReleased', from.x + dx, from.y + dy); await sleep(250);
  return { before: at, after: await box(tab) };
}
const mains = async () => (await targets()).filter((t) => t.type === 'page' && t.url.includes('manager.html'));
const size = (tab, width, height) => tab.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

// 网页刚好在刷新时问，Chrome 不会回话：等 1.5 秒就算了，下一轮再问
const says = async (tab) => await Promise.race([(async () => (await inside(tab))?.ev("document.querySelector('.popb').innerText.replace(/\\s+/g, ' ')"))().catch(() => ''), sleep(1500)]) ?? '';
const shows = (tab, text, ms = 15000) => until(async () => (await says(tab)).includes(text), ms);
const click = (tab, text, ms = 8000) => until(() => chrome.press(tab, text), ms);
const front = async (tab) => { await chrome.raw('Target.activateTarget', { targetId: tab.targetId }); await sleep(300); };
const openForm = async (path = 'apply') => { const tab = await open(`${base}/${path}`); await size(tab, 1280, 800); await icon(tab); await shows(tab, '自动填写这一页'); return tab; };
/** 已经点了开始，填到第二块时停在这里 */
const halfway = async (tab) => { await click(tab, '自动填写这一页'); await until(() => tab.ev("document.querySelectorAll('.one').length >= 2")); };
const inForm = (tab) => tab.ev('values()');

try {
  const tryJobs = () => checkJobs({ chrome, base, out, shots, profile, check, shows, says, click, size, gone });
  const tryAsk = () => checkQuestions({ chrome, base, out, shots, profile, check, shows, says, click, size, gone });
  if (sites.length) await trySites(); else if (onlyJob) await tryJobs(); else if (onlyAsk) await tryAsk(); else if (onlyFill) { if (shots) await fillStates(); await fill(); } else { await basics(); await manyTabs(); await hostilePage(); await odd(); if (shots) await states(); await tryJobs(); await tryAsk(); await chrome.tools.ev(`chrome.storage.local.set(${JSON.stringify(seed)})`); if (shots) await fillStates(); /* 最后一步会重新加载插件，放最后 */ await fill(); }
  check('插件后台没有报错', chrome.problems.length === 0, chrome.problems);
} catch (error) { console.error(error); failed++; }
finally { await chrome.close(); server.closeAllConnections(); server.close(); }
console.log(failed ? `\n${failed} 条不过` : '\n全部通过');
process.exit(failed ? 1 : 0);

async function basics() {
  console.log('\n— 开关、拖动、大小');
  const tab = await open(`${base}/plain`); await size(tab, 1280, 800);
  const times = [];
  for (let i = 0; i < 5; i++) {
    const from = performance.now(); await icon(tab); const f = await ready(tab); times.push(Math.round(performance.now() - from));
    if (!f) break;
    await sleep(500); await icon(tab); await gone(tab);
  }
  check('点图标到能用不超过 500 毫秒（5 次，含测试自己的等待）', times.length === 5 && Math.max(...times) <= 500, times);
  check('再点图标就关，网页上不留东西', (await box(tab)).n === 0);
  await icon(tab); await ready(tab); await sleep(600);
  const at = await box(tab);
  check('默认在右上角', near(at.x, 1280 - 368 - 16, 18) && near(at.y, 16), at);
  await tab.mouse('mousePressed', 300, 500); await tab.mouse('mouseReleased', 300, 500); await sleep(200);
  check('点网页不会关', (await box(tab)).n === 1);
  const d = await drag(tab, -300, 120);
  check('按住顶部能拖，跟手', near(d.after.x, d.before.x - 300) && near(d.after.y, d.before.y + 120), d);
  const far = await drag(tab, 540, 620);
  check('拖不出窗口，停在边上', near(far.after.x + far.after.w, 1272) && near(far.after.y + far.after.h, 792), far.after);
  await size(tab, 700, 400); await sleep(400); const small = await box(tab);
  check('缩小窗口还整个看得见', small.x >= 0 && small.y >= 0 && small.x + small.w <= 700 && small.y + small.h <= 400, small);
  await size(tab, 1024, 640); await sleep(500); const f = await inside(tab);
  const fits = await f.ev("(() => { const b = document.querySelector('.popb'), last = document.querySelector('.cta'); last.scrollIntoView({ block: 'end' }); const r = last.getBoundingClientRect(); return { scrolls: b.scrollHeight > b.clientHeight, button: r.bottom <= b.getBoundingClientRect().bottom + 1, sideways: b.scrollWidth > b.clientWidth }; })()");
  check('1024×640：主按钮够得着，没有横向滚动', fits.button && !fits.sideways, fits);
  await size(tab, 1280, 800); await sleep(300); await drag(tab, -400, -100); const kept = await box(tab);
  check('再拖一次也行', near(kept.x, 504), kept);
  await tab.send('Page.reload'); await ready(tab); await sleep(600); const reloaded = await box(tab);
  check('刷新后自动回来，位置不变', reloaded.n === 1 && near(reloaded.x, kept.x) && near(reloaded.y, kept.y), reloaded);
  await tab.send('Page.navigate', { url: `${base}/next` }); await sleep(600); await ready(tab); await sleep(400); const moved = await box(tab);
  check('跳转后自动回来，位置不变', moved.n === 1 && near(moved.x, kept.x) && near(moved.y, kept.y), moved);
  await press(tab, await inside(tab), '.ib'); check('点 × 关掉', !!await gone(tab));
  await tab.send('Page.reload'); await sleep(1500); check('点过 × 以后，刷新不再出现', (await box(tab)).n === 0);
  await tab.ev('history.back()'); await sleep(1500); check('点过 × 以后，后退也不再出现', (await box(tab)).n === 0);
  await Promise.all([icon(tab), icon(tab), icon(tab)]); await sleep(1500); check('连点 3 下只有 1 个', (await box(tab)).n === 1);
  await icon(tab); await gone(tab); await tab.send('Emulation.clearDeviceMetricsOverride');
  // 浏览器自己的放大，不是模拟出来的
  const tabId = await tools.ev(`chrome.tabs.query({}).then((all) => all.find((t) => t.url?.startsWith('${base}')).id)`);
  await tools.ev(`chrome.tabs.setZoom(${tabId}, 1.5)`); await sleep(300);
  await icon(tab); await ready(tab); await sleep(600); const zoomed = await drag(tab, -150, 90);
  check('放大到 150% 也跟手', near(zoomed.after.x, zoomed.before.x - 150, 3) && near(zoomed.after.y, Math.min(zoomed.before.y + 90, zoomed.after.y), 3), zoomed);
  await tab.shot(join(out, 'zoom-150.png'));
  await tools.ev(`chrome.tabs.setZoom(${tabId}, 1)`); await tab.close();
}

async function manyTabs() {
  console.log('\n— 三个标签页');
  const tabs = []; for (const name of ['a', 'b', 'c']) tabs.push(await open(`${base}/${name}`, true));
  await sleep(500); const opened = (await overlays()).length;
  await icon(tabs[0]); await sleep(1200);
  check('只在点的那个标签页出现', (await box(tabs[0])).n === 1 && (await box(tabs[1])).n === 0 && opened === 0);
  await icon(tabs[1]); await icon(tabs[2]); await sleep(1500);
  const before = await box(tabs[2]); await drag(tabs[1], -200, 80); const all = [await box(tabs[0]), await box(tabs[1]), await box(tabs[2])];
  check('拖一个，别的不动', near(all[1].x, before.x - 200) && all[0].x === before.x && all[2].x === before.x, all.map((b) => b.x));
  await icon(tabs[0]); await gone(tabs[0]); check('关一个，别的还在', (await box(tabs[1])).n === 1 && (await box(tabs[2])).n === 1);
  for (const tab of tabs) await tab.close();
}

async function hostilePage() {
  console.log('\n— 恶意测试网页');
  const tab = await open(`${base}/hostile`); await size(tab, 1280, 800);
  await tab.ev('forge()'); await sleep(800);
  check('网页不能自己打开浮窗', (await overlays()).length === 0);
  await tab.ev("document.querySelector('intoai-overlay')?.remove(); document.documentElement.dataset.x = ''");
  await icon(tab); const f = await ready(tab); await sleep(700);
  check('网页的样式影响不到浮窗', await f.ev("getComputedStyle(document.querySelector('.pop')).fontSize") === '14px' && (await box(tab)).w === 368);
  const seen = await tab.ev('read()');
  check('读不到浮窗内容、网址、本机存储', seen.shadow === 'null' && seen.url.startsWith('拒绝') && seen.text.startsWith('拒绝') && seen.storage === 'undefined' && seen.runtime === 'undefined' && !seen.globals.length && !seen.resources.length && !seen.heard.some((text) => text.includes(chrome.id)), seen);
  const tabId = await tools.ev(`chrome.tabs.query({}).then((all) => all.find((t) => t.url?.includes('/hostile')).id)`);
  const denied = await tools.ev(`chrome.scripting.executeScript({ target: { tabId: ${tabId} }, func: () => chrome.storage.local.get(null).then((d) => 'READ ' + Object.keys(d), (e) => 'DENIED ' + e.message) }).then((r) => r[0].result)`);
  check('插件放进网页的脚本也读不到本机存储', denied.startsWith('DENIED'), denied);
  check('网址里的口令已经擦掉', !(await f.ev('location.href')).includes('#'));
  await tab.ev(`embed('chrome-extension://${chrome.id}/overlay.html#guess.dark')`); await sleep(900);
  const embeds = async () => { const found = []; for (const t of await overlays()) { const one = await attach(t.targetId); found.push(await one.ev("document.body?.innerText ?? ''").catch(() => '')); } return found; };
  check('拿固定网址嵌入，看不到资料', (await embeds()).filter(Boolean).length === 1);
  await tab.ev("document.getElementById('embedded').remove()");
  const leaked = await f.ev('location.href'); await tab.ev(`embed(${JSON.stringify(`${leaked}#guess.dark`)})`); await sleep(1200);
  check('就算动态网址漏了，自己嵌入也看不到资料', (await embeds()).filter(Boolean).length === 1, await embeds().then((all) => all.map((t) => t.length)));
  await tab.ev("document.getElementById('embedded').remove()");

  // 拿「我的资料」当靶子：点中会多开一个标签页
const hit = async () => {
    const known = (await mains()).map((t) => t.targetId); await press(tab, await inside(tab), 'footer .u'); await sleep(500);
    const opened = (await mains()).filter((t) => !known.includes(t.targetId));
    // 新标签页会把这一页挤到后台，后台的网页点不到、也不判断看不看得见。关掉它，切回来
    for (const t of opened) await chrome.raw('Target.closeTarget', { targetId: t.targetId });
    await chrome.raw('Target.activateTarget', { targetId: tab.targetId }); await sleep(300);
    return opened.length;
  };
  check('正常时按钮有用', await hit() === 1);
  for (const name of await tab.ev('Object.keys(tricks)')) {
    const before = await box(tab); await tab.ev(`tricks[${JSON.stringify(name)}]()`); await sleep(/整页/.test(name) ? 2500 : 500); const after = await box(tab); const opened = await hit(); await tab.ev('undo()'); await ready(tab); check(`　　复原后还能点`, await hit() === 1);
    const back = after.n === 1 && near(after.x, before.x) && near(after.h, before.h);
    // 整页调透明、加滤镜影响不到浮窗：它在浏览器最上层，用户看得清清楚楚，点击该有效
    const [says, ok] = /外壳/.test(name) ? ['改回来了', back] : /整页/.test(name) ? ['影响不到浮窗，照常能点', opened === 1] : ['点了没用', opened === 0];
    check(`骗点击：${name}（${says}）`, ok, { opened });
  }
  check('复原以后按钮又能用', await hit() === 1);
  await tab.ev('hijack()'); await sleep(1500); const again = await ready(tab);
  check('网页换不掉浮窗里的网页', !!again && (await box(tab)).n === 1);
  await tab.ev("document.querySelector('intoai-overlay').remove()"); await sleep(1500); check('网页删掉浮窗：补回来', (await box(tab)).n === 1);
  await tab.ev("window.fight = setInterval(() => document.querySelector('intoai-overlay')?.remove(), 30)"); await sleep(6000); await tab.ev('clearInterval(fight)'); await sleep(1500);
  check('网页一直删：不再跟它抢', (await box(tab)).n === 0);
  await tab.close();
}

async function odd() {
  console.log('\n— 特别的网页');
  const tab = await open(`${base}/plain`); await size(tab, 1280, 800); await icon(tab); const f = await ready(tab); await sleep(600);
  await f.ev('window.mark = 1');
  await tab.ev("document.body.insertAdjacentHTML('beforeend', '<dialog id=d><p>网站自己的对话框</p></dialog>'); d.showModal()"); await sleep(700);
  const n = (await mains()).length; const inDialog = await inside(tab); await press(tab, inDialog, 'footer .u'); await sleep(600);
  check('网站弹出原生对话框：浮窗还能点，内容没有重新加载', (await mains()).length === n + 1 && await inDialog.ev('window.mark') === 1);
  await chrome.raw('Target.activateTarget', { targetId: tab.targetId }); await sleep(300);
  await tab.ev('d.close()'); await sleep(600); check('对话框关掉：浮窗还在', (await box(tab)).n === 1 && await tab.ev("document.querySelector('intoai-overlay').parentNode === document.documentElement"));
  await tab.ev("document.documentElement.replaceWith(Object.assign(document.createElement('html'), { innerHTML: '<body><h1>换掉了</h1></body>' }))"); await sleep(1500);
  check('网页换掉整个 html：补回来', (await box(tab)).n === 1 && !!await ready(tab)); await tab.close();
  const csp = await open(`${base}/csp`); await icon(csp); check('网页禁止一切 iframe（CSP）也能开', !!await ready(csp)); await csp.close();
  let before = (await mains()).length;
  const coep = await open(`${base}/coep`); await icon(coep); await sleep(4200);
  check('开了 COEP 放不进去：打开主页面，网页上不留东西', (await mains()).length === before + 1 && (await box(coep)).n === 0); await coep.close();
  before = (await mains()).length; const version = await open('chrome://version'); await icon(version); await sleep(800);
  check('Chrome 自带页面：打开主页面', (await mains()).length === before + 1); await version.close();
  const main = await open(`chrome-extension://${chrome.id}/manager.html`); before = (await mains()).length; await icon(main); await sleep(800);
  check('已经在主页面上：不再多开一个', (await mains()).length === before);
}

async function states() {
  console.log('\n— 截图');
  const never = { seen: {}, jobs: [] }; const none = { ...radar, jobs: [] };
  for (const theme of ['dark', 'light']) for (const [name, value] of Object.entries({ latest: radar, first: never, zero: none })) {
    await tools.ev(`chrome.storage.local.set(${JSON.stringify({ radar: value, theme })})`);
    const tab = await open(`${base}/plain`); await size(tab, 1280, 800); await icon(tab); await ready(tab); await sleep(700);
    await tab.shot(join(out, `${name}-${theme}.png`)); await tab.close();
  }
  console.log(`截图在 ${out}`);
}

async function fill() {
  console.log('\n— 自动填写');
  let tab = await openForm(); await click(tab, '自动填写这一页');
  check('点一下填好', !!await shows(tab, '已填好', 30000), await says(tab)); const right = await inForm(tab); const same = async (t) => JSON.stringify(await inForm(t)) === JSON.stringify(right);
  check('教育、实习、项目都加出来了，每一段都有内容，简历放进去了', ['教育经历', '实习经历', '项目经历'].every((k) => right[k].length && right[k].every((one) => one[0])) && right.文件.length === 1, right);
  check('资料里缺的有提醒', (await says(tab)).includes('期望薪资'));
  await click(tab, '再填一次'); await sleep(1500); check('再填一次：没有变化，不重复加', await same(tab) && !!await shows(tab, '已填好'));
  await click(tab, '关闭'); await gone(tab); await icon(tab); check('关掉再打开：还是「已填好」', !!await shows(tab, '已填好'));
  await tab.ev("document.getElementById('next').click()"); check('翻到下一页，网址没变：自己认出来', !!await shows(tab, '自动填写这一页'));
  await click(tab, '自动填写这一页'); await shows(tab, '已填好'); check('下一页也填好', (await inForm(tab)).基本.every(Boolean), await inForm(tab)); await tab.close();

  const tabs = []; for (const n of [1, 2, 3]) tabs.push(await openForm(`apply?${n}`));
  for (const one of tabs) { await front(one); await click(one, '自动填写这一页'); }
  // 后台标签页里的计时器被 Chrome 放慢，等久一点
  const results = []; for (const one of tabs) results.push(!!await shows(one, '已填好', 60000) && await same(one));
  check('3 个标签页同时填，都填对，互不影响', results.every(Boolean), results); for (const one of tabs) await one.close();

  tab = await openForm(); await halfway(tab); await click(tab, '停止'); check('停止', !!await shows(tab, '已停止')); await click(tab, '继续');
  check('停了接着填：填完和一次填完一样', !!await shows(tab, '已填好', 30000) && await same(tab)); await tab.close();

  tab = await openForm(); await halfway(tab); await icon(tab); await gone(tab); await sleep(1500); const stopped = await inForm(tab); await sleep(1500);
  check('填到一半关掉浮窗：停下来', JSON.stringify(stopped) === JSON.stringify(await inForm(tab)) && !await same(tab));
  await icon(tab); check('　　重新打开说「填写中断」', !!await shows(tab, '填写中断'), await says(tab)); await click(tab, '重试');
  check('　　重试填完，不重复加', !!await shows(tab, '已填好', 30000) && await same(tab), await inForm(tab)); await tab.close();

  tab = await openForm(); await halfway(tab); await tab.send('Page.reload'); check('填到一半刷新：浮窗回来，说「填写中断」', !!await shows(tab, '填写中断')); await click(tab, '重试');
  check('　　重试填完', !!await shows(tab, '已填好', 30000) && await same(tab)); await tab.close();

  tab = await openForm('trap'); await click(tab, '自动填写这一页'); await shows(tab, '已填好', 30000); await sleep(800); const trapped = await tab.ev('filled()');
  check('藏起来的框不填：透明、裁掉、没有高度的盒子、挪到页面外；里面一层滚过的照填', trapped.框.sort().join() === ['电话', '姓名', '邮箱'].sort().join(), trapped.框);
  check('嵌进来的别家网站：看得见的照填，藏起来的不填', trapped.小框架.join() === '看得见', trapped.小框架); await tab.close();

  tab = await openForm(); await halfway(tab); await tab.send('Page.navigate', { url: `${base}/apply?next` }); check('填到一半跳到另一张表：可以重新填', !!await shows(tab, '自动填写这一页'));
  await click(tab, '自动填写这一页'); check('　　填好', !!await shows(tab, '已填好', 30000) && await same(tab)); await tab.close();

  tab = await openForm(); await halfway(tab); await tab.send('Network.enable'); await tab.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  check('填到一半断网：照样填完（不联网）', !!await shows(tab, '已填好', 30000) && await same(tab)); await tab.close();

  tab = await openForm(); const opened = await chrome.pick(tab, '更换简历文件', join(root, 'tests/fixtures/resumes/eng.en.pdf')); check('点「更换」能选文件，换好了会显示', opened && !!await shows(tab, 'eng.en.pdf'), await says(tab));
  await tools.ev(`chrome.storage.local.set(${JSON.stringify({ profile, 'resumeFile:try-zh': resume })})`); await tab.close();

  tab = await openForm(); await click(tab, '自动填写这一页'); await shows(tab, '已填好', 30000); check('没点提交', await tab.ev('window.submitted') === undefined);
  // 更新插件：旧浮窗收掉；同一个网页不刷新，再点图标照样能用
  // 用 runtime.reload() 的话，这个测试用的 Chrome 会把插件整个卸掉
  const shell = await tab.ev("(() => { const r = document.querySelector('intoai-overlay').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 60 }; })()");
  await chrome.raw('Extensions.loadUnpacked', { path: join(chrome.work, 'ext') }); await sleep(200);
  // 后台标签页里 2 秒一次的检查会被放慢到一分钟一次：鼠标一移进旧浮窗就得收掉，不然点上去会在插件的 Errors 页记一条「Extension context invalidated」
  await tab.mouse('mouseMoved', 5, 5, 0); await tab.mouse('mouseMoved', shell.x, shell.y, 0); await sleep(300);
  check('更新插件：鼠标一移进旧浮窗马上收掉，不等计时器', !await tab.ev("!!document.querySelector('intoai-overlay')"));
  check('　　旧浮窗自己收掉', !!await gone(tab)); await sleep(1500);
  await front(tab); await tab.ev("document.getElementById('next').click()");
  const again = await until(async () => { await icon(tab); return shows(tab, '自动填写这一页', 4000); }, 12000);
  check('　　早先打开的网页不刷新，再点图标能用', !!again, await says(tab)); await click(tab, '自动填写这一页');
  check('　　也能填好', !!await shows(tab, '已填好') && (await inForm(tab)).基本.every(Boolean)); await tab.close();
}

/** 自动填写的每种样子，深浅色各一张 */
async function fillStates() {
  console.log('\n— 自动填写截图');
  const job = { ...packs[0], id: 'apply-job', company: '砚湖智能', role: '大模型算法工程师（自然语言方向）', lang: 'zh', stage: 'collected', group: undefined, progress: undefined, resumeFile: undefined, applyUrl: `${base}/apply?job` };
  const long = { ...job, id: 'long-job', company: '一家名字特别长的虚构科技（上海）有限责任公司人工智能研究院', role: 'Senior Machine Learning Engineer, 大语言模型推理与服务平台方向（2027 届校园招聘提前批）', applyUrl: `${base}/apply?long` };
  for (const theme of ['dark', 'light']) {
    const put = (data) => tools.ev(`chrome.storage.local.set(${JSON.stringify(data)})`);
    await put({ theme, profile, packs: [...packs, job, long] });
    const shoot = async (tab, name) => { await tab.mouse('mouseMoved', 10, 790, 0); await sleep(500); await tab.shot(join(out, `fill-${name}-${theme}.png`)); };
    let tab = await openForm('apply?job'); await shoot(tab, 'ready'); await halfway(tab); await shoot(tab, 'run');
    await click(tab, '停止'); await shows(tab, '已停止'); await shoot(tab, 'stopped'); await click(tab, '继续'); await shows(tab, '已填好', 30000); await shoot(tab, 'done');
    await click(tab, '标记为已投递'); await shows(tab, '已移到'); await shoot(tab, 'marked'); await tab.close();
    tab = await openForm('apply?long'); await halfway(tab); await tab.send('Page.reload'); await shows(tab, '填写中断'); await shoot(tab, 'fail');
    await tab.ev("document.getElementById('page').innerHTML = '<label>为什么想加入我们<textarea></textarea></label>'"); await tab.close();
    tab = await openForm('apply?long'); await tab.ev("document.querySelector('[name=resume]').accept = '.docx'"); await shows(tab, '网站不接受'); await shoot(tab, 'format');
    await tab.ev("document.getElementById('page').innerHTML = '<label>为什么想加入我们<textarea></textarea></label>'"); await shows(tab, '没有可自动填写的框'); await shoot(tab, 'nothing'); await tab.close();
    tab = await openForm('apply?lost'); await tab.ev("document.querySelector('[name=resume]').addEventListener('change', (e) => { e.target.value = ''; e.target.closest('label').replaceWith('上传失败'); })"); await click(tab, '自动填写这一页'); await shows(tab, '已填好', 30000); console.log(`没传上：${await says(tab)}`); await shoot(tab, 'upload'); await tab.close();
    const noFile = structuredClone(profile); delete noFile.resumes.zh.file; noFile.formInfo = {}; noFile.fields = noFile.fields.map((f) => ['experience', 'education'].includes(f.section) && ['start', 'end'].includes(f.key) ? { ...f, value: f.value.slice(0, 4) } : f); await put({ profile: noFile });
    tab = await openForm('apply?plain'); await tab.ev("document.getElementById('page').insertAdjacentHTML('afterbegin', '<h3>基本信息</h3>' + ['性别', '民族', '政治面貌', '籍贯'].map(field).join('')); document.getElementById('page').insertAdjacentHTML('beforeend', '<h3>教育经历</h3><div><label>学校<input></label><label>结束时间<input type=month></label></div>')"); await sleep(1300);
    await click(tab, '自动填写这一页'); await shows(tab, '已填好', 30000); check('缺的资料多了合成一行', /资料中缺少 \d+ 项/.test(await says(tab)) && (await says(tab)).includes('缺少月份'), await says(tab)); await shoot(tab, 'missing'); await tab.close();
    const onlyEn = structuredClone(profile); delete onlyEn.resumes.zh; await put({ profile: onlyEn }); tab = await openForm('apply?plain'); await shows(tab, '尚未导入'); await shoot(tab, 'noresume'); await tab.close();
    await put({ profile, packs: [{ ...job, resumeFile: { id: 'try-own', name: '岗位专用简历.pdf', type: 'application/pdf' } }], 'resumeFile:try-own': resume }); tab = await openForm('apply?job'); await shows(tab, '仅用于此岗位'); await shoot(tab, 'own');
    await click(tab, '自动填写这一页'); await shows(tab, '已上传', 30000); await chrome.pick(tab, '更换简历文件', join(root, 'tests/fixtures/resumes/eng.zh.pdf')); check('传过以后再换：提醒网页上还是旧的', !!await shows(tab, '更换前的文件')); await shoot(tab, 'replaced'); await tab.close();
    await put({ profile: { resumes: {}, fields: [], thoughts: [], deepNotes: [] } }); tab = await open(`${base}/apply?job`); await size(tab, 1280, 800); await icon(tab); await shows(tab, '导入简历'); await shoot(tab, 'nores'); await tab.close();
  }
  await tools.ev(`chrome.storage.local.set(${JSON.stringify({ profile, packs, theme: 'dark' })})`);
  console.log(`截图在 ${out}`);
}

async function trySites() {
  // 网页上前 1500 个元素的位置、大小、颜色、字号
  const look = "JSON.stringify([...document.querySelectorAll('body *')].slice(0, 1500).map((e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return [e.tagName, r.x, r.y, r.width, r.height, s.color, s.fontSize]; }))";
  for (const url of sites) {
    const host = new URL(url).host; console.log(`\n— ${host}`);
    const tab = await open(url); await size(tab, 1280, 800);
    // 等网页自己加载完：隔 1.5 秒看两次一模一样才开始比，最多等 40 秒
    let before = []; let calm = false; let moving = new Set();
    for (const end = Date.now() + 40000; Date.now() < end && !calm;) { await sleep(1500); const now = JSON.parse(await tab.ev(look).catch(() => '[]')); calm = now.length > 60 && JSON.stringify(now) === JSON.stringify(before); moving = new Set(now.flatMap((one, i) => JSON.stringify(one) === JSON.stringify(before[i]) ? [] : [i])); before = now; }
    if (!calm) console.log(`—     ${moving.size} 个元素自己一直在动（没开浮窗时就这样），不比它们`); const from = performance.now(); await icon(tab); const f = await ready(tab); const took = Math.round(performance.now() - from);
    check('能打开', !!f, `${took} 毫秒`); if (!f) { await tab.close(); continue; }
    await sleep(800); const after = JSON.parse(await tab.ev(look));
    const changed = before.filter((one, i) => !moving.has(i) && JSON.stringify(one) !== JSON.stringify(after[i])).length;
    check(`网页上 ${before.length} 个元素没变`, changed === 0 && before.length === after.length, { changed });
    check('浮窗字号照旧', await f.ev("getComputedStyle(document.querySelector('.pop')).fontSize") === '14px');
    await tab.shot(join(out, `site-${host}.png`));
    const scrolled = await tab.ev("(async () => { const s = [document.scrollingElement, ...document.querySelectorAll('*')].find((e) => e.scrollHeight > e.clientHeight + 100 && /auto|scroll|visible/.test(getComputedStyle(e).overflowY)); if (!s) return '没有可滚动的'; const a = s.scrollTop; s.scrollTop = a + 100; await new Promise((r) => setTimeout(r, 300)); const ok = s.scrollTop !== a; s.scrollTop = a; return ok; })()");
    check('网页能滚动', scrolled !== false, String(scrolled));
    const typed = await tab.ev("(() => { const i = [...document.querySelectorAll('input:not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio]),textarea')].find((e) => e.getBoundingClientRect().width > 40 && !e.disabled && !e.readOnly); if (!i) return false; i.focus(); window.__i = i; window.__old = i.value; return true; })()");
    if (typed) { await tab.send('Input.insertText', { text: '虚构' }); await sleep(200); check('网页输入框能打字', await tab.ev("window.__i.value.includes('虚构')")); }
    else console.log('—     这一页没有能打字的框');
    await icon(tab); check('关掉后不留东西', !!await gone(tab)); await tab.close();
  }
}
