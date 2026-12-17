#!/usr/bin/env node
// 拿真实网申表试自动填写：打包好的真插件 + 虚构资料 + Chrome for Testing，点图标打开浮窗，点一次「自动填写这一页」，看填了什么。
//
//   npm run try-fill -- [--no-build] [--seed 备份文件] [--again] [--pick] [--final] [--out 目录] <网申页网址> ...
//
//   --again   填完再点一次，确认不会重复加、不会改已填的
//   --pick    本机先不放简历文件，在浮窗里现选一份（虚构的）再填
//   --final   每个网址当成收过的岗位，带一份在简历上改过的定稿：第一句经历前加「定稿写法」，传定稿那个文件
//   --seed    默认用 npm run shot 的虚构数据（private/shot/seed.backup.json，没有就先跑一次 npm run shot）
//
// 绝不提交：网页发出的请求里，除了读数据的（GET、HEAD、OPTIONS，GraphQL 查询，和 Moka 下面列明的几个）一律拦下，拦了几个会打出来。
// Moka 收到简历会自动解析、改写表单：上传也拦在本机，回一份故意解析错的结果，看插件会不会改回来。
// 只用虚构资料。在 Claude Code 里跑要关掉沙箱。
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { launch, sleep, until } from './overlay/chrome.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** Moka 读表单配置、选项也用 POST。只放行这些名字，保存、上传、提交的都不在里面 */
const MOKA_READS = /^https:\/\/app\.mokahr\.com\/api\/outer\/[a-z/-]*\/(get|query|listOptions|listCountryCallingCodes|group-by-job|flat|structure|feature-switches|job|getQuestionDetailList|agent\/info)$/;
const MOKA_PARSE = /^https:\/\/app\.mokahr\.com\/api\/outer\/ats-candidate-extractor\/resume\/uploadAndParse\//;
const MOKA_RESULT = { resumeKey: 'try/resume.pdf', resumeName: 'Resume_zh.pdf', name: '解析错的名字', phone: '13000000000', email: 'parsed@example.com', educationInfo: [{ startDate: '2019-09', endDate: '2023-06', school: '解析错的学校', speciality: '解析错的专业', academicDegree: '本科' }] };
const args = process.argv.slice(2);
const opt = { build: true, again: false, pick: false, final: false, seed: join(root, 'private/shot/seed.backup.json'), out: join(root, 'private/try-fill'), urls: [] };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--no-build') opt.build = false;
  else if (args[i] === '--again') opt.again = true;
  else if (args[i] === '--pick') opt.pick = true;
  else if (args[i] === '--final') opt.final = true;
  else if (args[i] === '--seed') opt.seed = resolve(args[++i]);
  else if (args[i] === '--out') opt.out = resolve(args[++i]);
  else opt.urls.push(args[i]);
}
const stop = (msg) => { console.error(msg); process.exit(2); };
if (!opt.urls.length) stop('用法：npm run try-fill -- [--no-build] [--again] <网申页网址> ...');
if (!existsSync(opt.seed)) stop(`没有虚构数据 ${opt.seed}，先跑一次 npm run shot -- sidepanel.html@400`);
if (opt.build && spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' }).status !== 0) stop('打包失败');

const { profile } = JSON.parse(readFileSync(opt.seed, 'utf8')).data;
// 上传用的简历也是虚构的。选好文件时网站会马上传，下面的拦截会拦住，所以只看得到文件放进了上传框
const files = {};
for (const lang of ['zh', 'en']) {
  if (opt.pick || !profile.resumes[lang]) continue;
  const id = `try-${lang}`; profile.resumes[lang].file = { id, name: `Resume_${lang}.pdf`, type: 'application/pdf' };
  files[`resumeFile:${id}`] = readFileSync(join(root, `tests/fixtures/resumes/eng.${lang}.pdf`)).toString('base64');
}
const packs = [];
if (opt.final) {
  const bundle = await build({ root, configFile: false, logLevel: 'error', build: { write: false, lib: { entry: join(root, 'src/contracts/index.ts'), formats: ['es'] } } });
  const { startDraft } = await import(`data:text/javascript;base64,${Buffer.from([bundle].flat()[0].output[0].code).toString('base64')}`);
  opt.urls.forEach((url, n) => {
    const lang = /mokahr/.test(url) ? 'zh' : 'en'; const draft = startDraft(profile, lang); const id = `final-${n}`;
    const line = draft.doc.sections.flatMap((s) => ['experience', 'project'].includes(s.section) ? s.items : []).find((x) => x.kind !== 'entry'); line.text = `${lang === 'zh' ? '定稿写法：' : 'Final wording: '}${line.text}`;
    files[`resumeFile:${id}`] = files[`resumeFile:try-${lang}`];
    packs.push({ id, company: '虚构公司', role: '虚构岗位', lang, stage: 'applying', createdAt: '2026-12-16T00:00:00Z', applyUrl: url, jd: { id: `jd:${id}`, kind: 'jd', lang, text: '虚构岗位描述' }, interviewNotes: [], resumeFile: { id, name: `Final_${lang}.pdf`, type: 'application/pdf' }, resumeDraft: draft, finalResume: { doc: draft.doc, basis: draft.basis, fileId: id, savedAt: '2026-12-16T00:00:00Z' } });
  });
}
const chrome = await launch(join(root, '.output/chrome-mv3'), { profile, packs, overlay: true, theme: 'dark', ...files }, { size: '1280,1000' });

/** 记下哪个上传框收到了什么文件：很多网站收到后马上把框清空，事后看不到 */
const UPLOADS = `setInterval(() => { for (const e of document.querySelectorAll('input, [class*=display-value]')) { const v = e.value || e.textContent; if (v?.includes('解析错')) (window.__parsed ??= new Set()).add(v.trim()); } }, 100);
document.addEventListener('change', (e) => { if (e.target.type === 'file') (window.__uploads ??= []).push({ box: e.target.id || e.target.name || e.target.closest('[class]')?.className, files: [...e.target.files].map((f) => f.name + ' ' + f.size) }); }, true);
// 请求被拦下就没有上传进度，Greenhouse 会一直停在进度条，所以补一次「传完了」
{ const open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u, ...rest) { this.__cloud = /\\.amazonaws\\.com/.test(u); return open.call(this, m, u, ...rest); };
  XMLHttpRequest.prototype.send = function (body) { if (this.__cloud) setTimeout(() => this.upload.dispatchEvent(new ProgressEvent('progress', { lengthComputable: true, loaded: 1, total: 1 })), 800); return send.call(this, body); }; }`;

let code = 0;
try {
  mkdirSync(opt.out, { recursive: true });
  for (const [i, url] of opt.urls.entries()) {
    console.log(`\n=== ${url}`);
    const blocked = [];
    const page = await chrome.open(url, true, (tab) => guard(tab, blocked)); await page.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    // 等表单画完：框的数量 3 秒没再变
    for (let last = -1, quiet = 0, i = 0; i < 40 && quiet < 4; i++) { await sleep(1000); const now = await page.ev("document.querySelectorAll('input, textarea, select').length").catch(() => -1); quiet = now === last && now > 3 ? quiet + 1 : 0; last = now; }
    const before = await page.ev(SNAPSHOT());
    // 全程走浮窗：真的点工具栏图标，真鼠标点浮窗里的按钮
    await chrome.icon(page);
    const text = async () => (await chrome.overlay(page))?.ev("document.querySelector('.popb').innerText.replace(/\\s+/g, ' ')");
    const shot = async (name) => writeFileSync(join(opt.out, `${i + 1}-overlay-${name}.png`), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    for (let round = 0; round < (opt.again ? 2 : 1); round++) {
      const name = round ? '再填一次' : '自动填写这一页';
      if (opt.pick && !round) {
        await until(async () => (await text())?.includes('尚未选择文件'), 8000); console.log(`选之前：「${await text()}」`); await shot('0-pick');
        const picked = join(chrome.work, 'Resume_picked.pdf'); copyFileSync(join(root, 'tests/fixtures/resumes/eng.en.pdf'), picked);
        if (!await chrome.pick(page, '选择简历文件', picked)) throw new Error('点「选择」没有打开文件框');
        await until(async () => (await text())?.includes('Resume_picked.pdf'), 5000); console.log(`选之后：「${await text()}」`);
      }
      if (!round) { await until(async () => (await text())?.includes(name), 15000); await sleep(600); await shot('1-ready'); }
      const start = Date.now();
      if (!await until(() => chrome.press(page, name), 15000)) throw new Error(`浮窗里没有「${name}」：${await text()}`);
      if (!round) { await sleep(700); await shot('2-filling'); }
      await sleep(100);
      const done = await until(async () => /已填好|必填项未填|填写中断|没有可自动填写的框/.test(await text()), 120000);
      console.log(`${round ? '第二次' : '第一次'}：${done ? `${((Date.now() - start) / 1000).toFixed(1)} 秒` : '超时'}，浮窗显示「${await text()}」`);
      if (!round) await shot('3-done');
      const after = await page.ev(SNAPSHOT());
      const lines = after.map((f) => `${f.value ? (before.find((b) => b.key === f.key)?.value === f.value ? '原有' : '填了') : '空着'}  ${f.label}${f.value ? ` = ${f.value.replace(/\n/g, '⏎').slice(0, 70)}` : ''}`);
      console.log(lines.join('\n'));
      const parsed = await page.ev('[...(window.__parsed ?? [])].join("、")'); if (parsed) console.log(`网站解析出来、出现过的错内容：${parsed}`);
      console.log(`放进上传框的文件：${(await page.ev('JSON.stringify(window.__uploads ?? [])'))}`);
    }
    // 整页截图前关掉浮窗，免得挡住表单
    await chrome.icon(page); await sleep(400);
    const file = join(opt.out, `${i + 1}-${new URL(url).hostname}.png`);
    const { cssContentSize: size } = await page.send('Page.getLayoutMetrics');
    writeFileSync(file, Buffer.from((await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1280, height: Math.min(size.height, 6000), scale: 1 } })).data, 'base64'));
    console.log(`拦下的请求：${blocked.length ? [...new Set(blocked)].join('；') : '无'}\n网页地址没变：${(await page.ev('location.href')).split(/[?#]/)[0] === url.split(/[?#]/)[0]}\n截图：${file}`);
    await page.close();
  }
} catch (e) { console.error(`失败：${e.message}`); code = 1; } finally {
  await chrome.close();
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
/** 拦住一切不是读数据的请求，再放进记录上传的脚本 */
async function guard(tab, blocked) {
  tab.on('Fetch.requestPaused', ({ requestId, request }) => {
    const reads = ['GET', 'HEAD', 'OPTIONS'].includes(request.method) || (/graphql/i.test(request.url) && /"query"\s*:\s*"\s*(query|fragment)/.test(request.postData ?? '') && !/mutation/i.test(request.postData ?? '')) || MOKA_READS.test(request.url);
    if (!reads) blocked.push(`${request.method} ${new URL(request.url).hostname}`);
    // 往云存储传简历：不放出去，在本机假装传成功，才看得到网站收下以后的样子
    if (request.method === 'POST' && /\.amazonaws\.com$/.test(new URL(request.url).hostname)) return tab.send('Fetch.fulfillRequest', { requestId, responseCode: 201, responseHeaders: [{ name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Content-Type', value: 'application/xml' }], body: Buffer.from('<?xml version="1.0" encoding="UTF-8"?><PostResponse><Location>https://example.com/resume.pdf</Location><Bucket>example</Bucket><Key>resume.pdf</Key><ETag>"0"</ETag></PostResponse>').toString('base64') }).catch(() => {});
    if (request.method === 'POST' && MOKA_PARSE.test(request.url)) return sleep(1500).then(() => tab.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify({ code: 0, codeType: 0, data: MOKA_RESULT })).toString('base64') })).catch(() => {});
    return tab.send(reads ? 'Fetch.continueRequest' : 'Fetch.failRequest', reads ? { requestId } : { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
  });
  await tab.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: UPLOADS });
}
