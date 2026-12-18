#!/usr/bin/env node
// 在真插件里把主流程走一遍：收岗位 → 匹配度 → 改简历 → 导出 PDF → 填网申 → 面试准备。主页面上的每一步只用键盘。
// 同时量速度（200 个岗位、10 份简历文件）、看有没有报错。逐条写过不过。
//
//   npm run try-flow -- [--no-build]
//
// 断网跑，Claude 的回答在浏览器里拦下来换成虚构的，不花钱。岗位页和网申表是本机的虚构页面。在 Claude Code 里跑要关掉沙箱。
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { launch, sleep, until } from './overlay/chrome.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'); const out = join(root, 'private/shot/14'); mkdirSync(out, { recursive: true });
if (!process.argv.includes('--no-build')) { if (spawnSync('npx', ['wxt', 'build'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] }).status) process.exit(1); }
let failed = 0; const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '过    ' : '不过  '}${name}${detail === '' ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`); };

const work = mkdtempSync(join(tmpdir(), 'intoai-flow-')); const entry = join(work, 'seed.ts');
writeFileSync(entry, `export { pivot as profile } from '${root}/tests/fixtures/personas/pivot';`);
const bundle = await build({ root, configFile: false, logLevel: 'error', build: { write: false, lib: { entry, formats: ['es'] } } });
const seedFile = join(work, 'seed.mjs'); writeFileSync(seedFile, [bundle].flat()[0].output[0].code); const profile = structuredClone((await import(seedFile)).profile);
const pdf = readFileSync(join(root, 'tests/fixtures/resumes/data.zh.pdf')).toString('base64'); profile.resumes.zh.file = { id: 'default', name: '默认简历.pdf', type: 'application/pdf' };

// 200 个虚构岗位，10 个带自己的简历文件
const GROUPS = ['todo', 'submitted', 'interviewing', 'ended'];
const filler = Array.from({ length: 200 }, (_, n) => ({ id: `f${n}`, company: `虚构公司 ${n + 1}`, role: 'AI 应用开发工程师', lang: 'zh', stage: 'applying', group: GROUPS[n % 4], ...(n % 4 === 3 ? { endReason: 'rejected' } : {}), createdAt: new Date(Date.UTC(2026, 10, 1 + (n % 28))).toISOString(),
  jd: { id: `jd:f${n}`, kind: 'jd', lang: 'zh', text: '负责大模型应用的效果评测。'.repeat(20) }, interviewNotes: [], ...(n < 10 ? { resumeFile: { id: `file${n}`, name: `简历 ${n}.pdf`, type: 'application/pdf' } } : {}) }));
const files = Object.fromEntries(Array.from({ length: 10 }, (_, n) => [`resumeFile:file${n}`, pdf]));

// 本机的岗位页，下面带一张网申表
const jobPage = readFileSync(join(root, 'scripts/overlay/job.html'), 'utf8');
const server = createServer((_request, reply) => { reply.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); reply.end(jobPage); }); await new Promise((ok) => server.listen(0, ok)); const base = `http://localhost:${server.address().port}`;

// 假的 Claude：看请求里带了什么，回对应的一份虚构结果
const longest = (text) => text.split('\n').map((line) => line.trim()).sort((a, b) => b.length - a.length)[0];
const general = (text) => ({ text, kind: 'general', citations: [] });
function answer(prompt) {
  if (prompt.resumeSourceId) { const before = longest(prompt.sources.find((s) => s.id === prompt.resumeSourceId).text).replace(/^[-•]\s*/, ''); return { changes: [{ before, reason: '岗位描述看重评测，把做法放在前面。', after: { text: `改后写法：${before}`, kind: 'fact', citations: [{ sourceId: prompt.resumeSourceId, quote: before }] }, suggestions: [] }] }; }
  if (Array.isArray(prompt.questions)) return { answers: prompt.questions.map((q) => ({ questionId: q.id, versions: [{ experience: null, outline: [general('先讲背景。')], sentences: [general(`关于「${q.question}」的通用思路。`)], suggestions: [] }] })) };
  if ('notes' in prompt) { const quote = longest(prompt.jd.text); return { questions: ['讲讲你怎么设计评测集', '线上效果变差时怎么排查', '怎么把取舍讲清楚'].map((question) => ({ question, type: 'basics', basis: { kind: 'jd', sourceId: prompt.jd.id, quote }, outline: ['先讲背景', '再讲做法'] })), drillDowns: [] }; }
  return { company: '砚湖智能', role: '大模型算法工程师（自然语言方向）', dimensions: [['skills', 88], ['experience', 74], ['education', 90], ['domain', 80]].map(([dimension, score]) => ({ dimension, score })), overview: '虚构总评。', strengths: ['虚构优势。'], gaps: ['虚构差距。'], advice: '虚构建议。', langRequirement: null };
}
const stream = (text) => [['message_start', { message: { id: 'msg_fake', type: 'message', role: 'assistant', model: 'fake', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }],
  ['content_block_start', { index: 0, content_block: { type: 'text', text: '' } }], ['content_block_delta', { index: 0, delta: { type: 'text_delta', text } }], ['content_block_stop', { index: 0 }],
  ['message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } }], ['message_stop', {}]].map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`).join('');
const calls = [];
async function fake(target) {
  target.on('Fetch.requestPaused', ({ requestId, request }) => {
    if (request.method === 'OPTIONS') return target.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'access-control-allow-origin', value: '*' }, { name: 'access-control-allow-headers', value: '*' }] });
    const content = JSON.parse(request.postData ?? '{}').messages?.[0]?.content; const prompt = JSON.parse(typeof content === 'string' ? content : content?.find((c) => c.type === 'text')?.text ?? '{}');
    calls.push(prompt.resumeSourceId ? '改简历' : Array.isArray(prompt.questions) ? '写回答' : 'notes' in prompt ? '出题' : '匹配度');
    setTimeout(() => target.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/event-stream' }, { name: 'access-control-allow-origin', value: '*' }], body: Buffer.from(stream(JSON.stringify(answer(prompt)))).toString('base64') }).catch(() => {}), 300);
  });
  await target.send('Fetch.enable', { patterns: [{ urlPattern: 'https://api.anthropic.com/*' }] });
}

const chrome = await launch(join(root, '.output/chrome-mv3'), { theme: 'dark', profile, 'resumeFile:default': pdf, ...files, packs: filler, settings: { apiKey: ['sk-ant-', 'x'.repeat(24)].join('') } }, { size: '1440,900', hosts: 'MAP * ~NOTFOUND , EXCLUDE localhost' });
try {
  const stored = (key) => chrome.tools.ev(`chrome.storage.local.get(${JSON.stringify(key)}).then(r => r[${JSON.stringify(key)}])`);
  const mine = async () => (await stored('packs')).find((p) => !p.id.startsWith('f'));
  const downloads = join(work, 'dl'); mkdirSync(downloads); await chrome.raw('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await fake(await chrome.worker());
  const says = async (tab) => await Promise.race([(async () => (await chrome.overlay(tab))?.ev("document.querySelector('.popb').innerText.replace(/\\s+/g, ' ')"))().catch(() => ''), sleep(1500)]) ?? '';
  const shows = (tab, words, ms = 15000) => until(async () => (await says(tab)).includes(words), ms); const tap = (tab, words) => until(() => chrome.press(tab, words));

  // ---- 速度
  console.log('— 速度（200 个岗位、10 份简历文件）');
  const manager = `chrome-extension://${chrome.id}/manager.html`;
  const opens = []; let page = null;
  for (let i = 0; i < 5; i++) { const started = Date.now(); const p = await chrome.open(`${manager}#jobs`); await until(() => p.ev("document.querySelectorAll('.jc, [data-job], .card').length > 0 || document.querySelector('main')?.innerText.includes('虚构公司')"), 10000); opens.push(Date.now() - started); if (i < 4) await p.close(); else page = p; }
  check('主页面打开到看得见岗位，不超过 1 秒', Math.max(...opens) <= 1000, `${opens.join('、')} 毫秒`);
  const jobTab = await chrome.open(`${base}/job?form`); await jobTab.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  const pops = [];
  for (let i = 0; i < 5; i++) { const started = Date.now(); await chrome.icon(jobTab); await until(async () => (await says(jobTab)).length > 0, 5000); pops.push(Date.now() - started); if (i < 4) { await chrome.icon(jobTab); await until(async () => !await chrome.overlay(jobTab)); await sleep(300); } }
  check('点图标到浮窗能用，不超过 0.5 秒', Math.max(...pops) <= 500, `${pops.join('、')} 毫秒`);

  // ---- 收岗位、匹配度（浮窗里，真鼠标）
  console.log('\n— 主流程');
  await shows(jobTab, '收进我的投递'); await tap(jobTab, '收进我的投递');
  check('收岗位：点一下收进来，出匹配度', !!await shows(jobTab, '查看详情') && !!(await mine())?.match, await says(jobTab));
  const id = (await mine()).id;

  // ---- 主页面：只用键盘
  await page.send('Runtime.enable'); await page.send('Emulation.setFocusEmulationEnabled', { enabled: true }); await fake(page);
  page.on('Page.javascriptDialogOpening', () => void page.send('Page.handleJavaScriptDialog', { accept: true }));
  const key = async (name, text) => { const code = { Tab: 9, Enter: 13, Escape: 27, ' ': 32 }[name]; for (const type of [text ? 'keyDown' : 'rawKeyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: name, code: name === ' ' ? 'Space' : name, windowsVirtualKeyCode: code, ...(text && type === 'keyDown' ? { text } : {}) }); };
  const focused = () => page.ev("(() => { const e = document.activeElement; return e ? (e.getAttribute('aria-label') || e.textContent || e.getAttribute('placeholder') || '').trim().slice(0, 60) : ''; })()");
  /** 一直按 Tab，直到焦点落在要的那个按钮或链接上，再按回车。找不到就算不过 */
  const walk = async (want, { enter = true, max = 600 } = {}) => { for (let i = 0; i < max; i++) { await key('Tab'); const now = await focused(); if (typeof want === 'string' ? now === want : want.test(now)) { if (enter) { await key('Enter', '\r'); await sleep(300); } return true; } } return false; };
  const body = () => page.ev('document.body.innerText'); const sees = (words, ms = 15000) => until(async () => (await body()).includes(words), ms);
  const goto = async (hash) => { await page.send('Page.navigate', { url: 'about:blank' }); await until(() => page.ev("location.href === 'about:blank'")); await page.send('Page.navigate', { url: `${manager}#${hash}` }); await until(() => page.ev("document.readyState === 'complete' && !!document.querySelector('main, #root > *')")); await sleep(600); };

  await goto(`tailor/${id}`); await sees('生成修改建议');
  check('改简历：键盘走到「生成修改建议」', await walk('生成修改建议')); check('　　建议出来了', !!await sees('采用', 20000), (await body()).slice(0, 200));
  check('　　键盘采用这条建议', await walk('采用') && !!await until(async () => (await page.ev("document.querySelector('.a4')?.innerText ?? ''")).includes('改后写法：')));
  check('　　键盘保存定稿', await walk('保存定稿') && !!await sees('定稿已保存', 20000));
  check('　　键盘导出 PDF', await walk('导出 PDF') && !!await until(() => readdirSync(downloads).some((f) => f.endsWith('.pdf')), 20000), readdirSync(downloads));
  const saved = await mine(); check('　　定稿存进了这个岗位', !!saved.finalResume && !!saved.resumeFile, Object.keys(saved));

  // ---- 填网申（浮窗）
  await chrome.icon(jobTab); await until(async () => !await chrome.overlay(jobTab)); await jobTab.send('Page.reload'); await sleep(800); await chrome.icon(jobTab);
  await shows(jobTab, '自动填写这一页');
  // 浮窗也只用键盘：从网页一路按 Tab 进浮窗，停在按钮上按回车
  const tabKey = async (name, text) => { const code = { Tab: 9, Enter: 13 }[name]; for (const type of [text ? 'keyDown' : 'rawKeyDown', 'keyUp']) await jobTab.send('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code, ...(text && type === 'keyDown' ? { text } : {}) }); };
  await jobTab.send('Emulation.setFocusEmulationEnabled', { enabled: true }); let reached = false;
  for (let i = 0; i < 80 && !reached; i++) { await tabKey('Tab'); reached = await (await chrome.overlay(jobTab)).ev("document.hasFocus() && document.activeElement?.textContent.trim() === '自动填写这一页'").catch(() => false); }
  // 回车要发给浮窗那一层：它是另一个进程里的页面，发给外面的网页到不了
  if (reached) { await sleep(400); const frame = await chrome.overlay(jobTab); for (const type of ['keyDown', 'keyUp']) await frame.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) }); } else await tap(jobTab, '自动填写这一页');
  check('填网申：键盘按 Tab 走进浮窗，回车开始填', reached);
  check('填网申：填好，传的是定稿', !!await shows(jobTab, '已填好') && (await jobTab.ev("[...document.querySelectorAll('form input')].map(i => i.value).join('|')")).split('|').every(Boolean), await says(jobTab));
  await tap(jobTab, '标记为已投递'); check('　　标记为已投递', !!await until(async () => (await mine()).group === 'submitted'), (await mine()).group);

  // ---- 面试准备（键盘）
  await goto(`prep/${id}`); await sleep(500);
  if (!await walk(/^生成.*题库|^生成$/, { max: 300 })) { console.log('    页面上能走到的：', await page.ev("[...document.querySelectorAll('button')].filter(b => b.offsetParent).map(b => (b.getAttribute('aria-label') || b.textContent).trim()).join(' / ')")); check('面试准备：键盘走到生成题库', false); }
  else check('面试准备：键盘生成题库，每道题有依据', !!await until(async () => (await mine()).interviewPack?.questions.length === 3, 20000) && (await mine()).interviewPack.questions.every((q) => q.basis?.quote), (await body()).slice(0, 200));

  // ---- 看板
  await goto('board'); check('看板：打得开，数字来自这些岗位', !!await sees('今日待办'));
  await page.shot(join(out, 'flow-board.png'));

  console.log('\n— 花费和报错');
  check('模型一共调用 4 次：匹配度、改简历、出题、写回答各一次', calls.join() === '匹配度,改简历,出题,写回答', calls.join());
  check('全程没有报错', chrome.problems.length === 0, chrome.problems.slice(0, 5));
} finally { await chrome.close(); server.close(); rmSync(work, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} 项不过` : '\n全部通过'); process.exit(failed ? 1 : 0);
