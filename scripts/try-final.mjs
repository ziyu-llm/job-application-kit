#!/usr/bin/env node
// 在真插件里走一遍「定稿用到填网申」：给两个岗位各存一份定稿 → 改「我的资料」→ 看提醒 → 两张网申表同时填，核对附件和经历。逐条写过不过。
//
//   npm run try-final -- [--no-build] [--light]
//
// 网申表是本机的虚构页面（scripts/overlay/apply.html），断网，不花钱。截图在 private/shot/19/。在 Claude Code 里跑要关掉沙箱。
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { launch, sleep, until } from './overlay/chrome.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'); const out = join(root, 'private/shot/19'); mkdirSync(out, { recursive: true });
if (!process.argv.includes('--no-build')) { if (spawnSync('npx', ['wxt', 'build'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] }).status) process.exit(1); }
const theme = process.argv.includes('--light') ? 'light' : 'dark';
let failed = 0; const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '过    ' : '不过  '}${name}${ok || detail === '' ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`); };

const work = mkdtempSync(join(tmpdir(), 'intoai-final-')); const entry = join(work, 'seed.ts');
writeFileSync(entry, `export { pivot as profile } from '${root}/tests/fixtures/personas/pivot';`);
const bundle = await build({ root, configFile: false, logLevel: 'error', build: { write: false, lib: { entry, formats: ['es'] } } });
const seedFile = join(work, 'seed.mjs'); writeFileSync(seedFile, [bundle].flat()[0].output[0].code); const profile = structuredClone((await import(seedFile)).profile);
const resume = readFileSync(join(root, 'tests/fixtures/resumes/data.zh.pdf')).toString('base64'); profile.resumes.zh.file = { id: 'default', name: '默认简历.pdf', type: 'application/pdf' };
const withPhone = (phone) => ({ ...profile, fields: profile.fields.map((f) => f.section === 'basic' && f.key === 'phone' ? { ...f, value: phone } : f) });
// 简历照原文排（ADR 0012）：改资料不提醒重新生成，重新导入了简历才提醒。这里模拟重新导入一份多了一行的简历，电话也换了
const reimported = (extra) => { const p = withPhone('139-0000-0001'); return { ...p, resumes: { ...p.resumes, zh: { ...p.resumes.zh, text: `${p.resumes.zh.text}\n${extra}` } } }; };

// 「工作内容」换成多行的框，一整段才放得进
const form = readFileSync(join(root, 'scripts/overlay/apply.html'), 'utf8').replace('const field = (name) => `', "const field = (name) => /内容|描述/.test(name) ? `<label>${name}<textarea></textarea></label>` : `");
const server = createServer((_request, reply) => { reply.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); reply.end(form); }); await new Promise((ok) => server.listen(0, ok)); const base = `http://localhost:${server.address().port}`;
const job = (id, company) => ({ id, company, role: 'AI 应用开发工程师', lang: 'zh', stage: 'applying', createdAt: '2026-12-10T00:00:00Z', applyUrl: `${base}/apply/${id}`, jd: { id: `jd:${id}`, kind: 'jd', lang: 'zh', text: '负责大模型应用的效果评测。' }, interviewNotes: [] });
const chrome = await launch(join(root, '.output/chrome-mv3'), { theme, profile, 'resumeFile:default': resume, packs: [job('a', '栖桐科技'), job('b', '砚湖智能')], settings: { apiKey: null } }, { size: '1440,900', hosts: 'MAP * ~NOTFOUND , EXCLUDE localhost' });
try {
  const put = (data) => chrome.tools.ev(`chrome.storage.local.set(${JSON.stringify(data)})`); const stored = (key) => chrome.tools.ev(`chrome.storage.local.get(${JSON.stringify(key)}).then(r => r[${JSON.stringify(key)}])`);
  const jobOf = async (id) => (await stored('packs')).find((p) => p.id === id); const hash = (b64) => createHash('sha256').update(Buffer.from(b64, 'base64')).digest('hex');
  const size = (tab, w, h) => tab.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });

  // ---- 改简历页
  const page = await chrome.open(`chrome-extension://${chrome.id}/manager.html`); await page.send('Runtime.enable'); await page.send('Emulation.setFocusEmulationEnabled', { enabled: true }); await size(page, 1440, 900);
  page.on('Page.javascriptDialogOpening', () => void page.send('Page.handleJavaScriptDialog', { accept: true }));
  const go = async (id) => { await page.send('Page.navigate', { url: 'about:blank' }); await until(() => page.ev("location.href === 'about:blank' && document.readyState === 'complete'")); await page.send('Page.navigate', { url: `chrome-extension://${chrome.id}/manager.html#tailor/${id}` }); await until(() => page.ev("!!document.querySelector('.a4 .tx')")); await sleep(500); };
  const press = async (find) => { const p = await page.ev(`(() => { const e = ${find}; if (!e) return null; e.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); if (!p) throw new Error(`没找到：${find}`); for (const type of ['mousePressed', 'mouseReleased']) await page.mouse(type, p[0], p[1]); await sleep(200); };
  const click = (name) => press(`[...document.querySelectorAll('button')].filter(b => b.offsetParent && !b.disabled).findLast(b => b.textContent.trim() === ${JSON.stringify(name)} || b.getAttribute('aria-label') === ${JSON.stringify(name)})`);
  const text = () => page.ev("document.querySelector('.tailor').innerText"); const paper = () => page.ev("document.querySelector('.a4').innerText");
  const add = async (nth, words) => { await press(`document.querySelectorAll('.a4 .tx')[${nth}]`); await page.ev('(() => { const e = document.activeElement; getSelection().collapse(e.firstChild, 0); })()'); await page.send('Input.insertText', { text: words }); await sleep(100); };
  const save = async () => { await click('保存定稿'); check('　　保存定稿', !!await until(async () => (await text()).includes('定稿已保存，'), 15000)); await sleep(500); };
  // 纸上第一句经历
  await go('a'); const bullet = await page.ev("[...document.querySelectorAll('.a4 .tx')].findIndex(e => e.closest('.bu'))");
  await add(bullet, '甲岗位写法，'); await save(); await go('b'); await add(bullet, '乙岗位写法，');
  const gone = profile.fields.filter((f) => f.section === 'experience' && f.lang === 'zh' && f.key === 'company').at(-1).value; await page.ev(`(() => { const e = [...document.querySelectorAll('.a4 .e')].find(e => e.textContent === ${JSON.stringify(gone)}); const r = e.closest('.r'); r.scrollIntoView({ block: 'center', behavior: 'instant' }); r.querySelector('[aria-label^="删除"]').click(); })()`); await sleep(300); check('乙岗位删掉一整段经历', !(await paper()).includes(gone)); await save();
  const before = { a: await jobOf('a'), b: await jobOf('b') }; const bytes = { a: await stored(`resumeFile:${before.a.resumeFile.id}`), b: await stored(`resumeFile:${before.b.resumeFile.id}`) };

  // ---- 资料变了
  await put({ profile: { ...profile, formInfo: { ...profile.formInfo, expectedSalary: '30k' } } }); await go('a'); check('只改期望薪资：不提醒', !(await text()).includes('有更新'));
  await put({ profile: withPhone('139-0000-0001') }); await sleep(800); check('改了电话：改简历页不提醒（简历照原文排）', !(await text()).includes('有更新'));
  await put({ profile: reimported('爱好：徒步') }); check('重新导入了简历：开着的页面也提醒', !!await until(async () => (await text()).includes('导入的简历有更新'))); await page.ev("scrollTo({ top: 0, behavior: 'instant' })"); await page.shot(join(out, `${theme}-1-reminder.png`));
  for (const width of [1000, 760]) { await size(page, width, 900); await sleep(250); check(`　　宽 ${width} 没有横向滚动`, await page.ev('document.documentElement.scrollWidth <= innerWidth')); await page.shot(join(out, `${theme}-1-w${width}.png`)); } await size(page, 1440, 900);
  const after = { a: await jobOf('a'), b: await jobOf('b') }; check('定稿的内容和文件都没变', ['a', 'b'].every((id) => JSON.stringify(after[id].finalResume) === JSON.stringify(before[id].finalResume)) && await stored(`resumeFile:${before.a.resumeFile.id}`) === bytes.a);
  await click('保持不变'); await sleep(600); await go('a'); check('保持不变：刷新后不再提醒', !(await text()).includes('有更新'));

  // ---- 两张网申表同时填
  const says = async (tab) => await Promise.race([(async () => (await chrome.overlay(tab))?.ev("document.querySelector('.popb').innerText.replace(/\\s+/g, ' ')"))().catch(() => ''), sleep(1500)]) ?? ''; const shows = (tab, words, ms = 15000) => until(async () => (await says(tab)).includes(words), ms); const tap = (tab, words) => until(() => chrome.press(tab, words));
  const openForm = async (id) => { const tab = await chrome.open(`${base}/apply/${id}`); await size(tab, 1280, 800); await chrome.icon(tab); await shows(tab, '自动填写这一页'); return tab; };
  const values = (tab) => tab.ev("(() => { const all = [...document.querySelectorAll('section')].map(s => [...s.querySelectorAll('.one')].map(o => [...o.querySelectorAll('input, textarea')].map(i => i.value))); return { base: [...document.querySelectorAll('#page > label > input:not([type=file])')].map(i => i.value), school: all[0], work: all[1], project: all[2] }; })()");
  const sent = (tab) => tab.ev("(async () => { const f = document.querySelector('[name=resume]').files[0]; if (!f) return null; const h = await crypto.subtle.digest('SHA-256', await f.arrayBuffer()); return { name: f.name, hash: [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join('') }; })()");
  const tabs = { a: await openForm('a'), b: await openForm('b'), none: await openForm('none') };
  check('浮窗写明传的是定稿', (await says(tabs.a)).includes('栖桐科技.pdf') && (await says(tabs.a)).includes('此岗位的定稿') && (await says(tabs.b)).includes('砚湖智能.pdf'), await says(tabs.a)); check('没收过的岗位：传默认简历', (await says(tabs.none)).includes('默认简历.pdf'));
  check('印着旧电话：提醒，不拦（导入以后才改的电话）；选过「保持不变」的不提醒', !!await shows(tabs.b, '定稿上仍是旧电话') && !(await says(tabs.a)).includes('旧电话'), await says(tabs.a)); await sleep(400); await tabs.b.shot(join(out, `${theme}-2-overlay-old.png`)); await tabs.a.shot(join(out, `${theme}-3-overlay.png`));
  for (const tab of Object.values(tabs)) { await chrome.raw('Target.activateTarget', { targetId: tab.targetId }); await sleep(300); await tap(tab, '自动填写这一页'); }
  for (const [id, tab] of Object.entries(tabs)) check(`　　${id} 填完`, !!await shows(tab, '已填好', 90000), await says(tab));
  const got = Object.fromEntries(await Promise.all(Object.entries(tabs).map(async ([id, tab]) => [id, { ...await values(tab), file: await sent(tab) }])));
  for (const id of ['a', 'b']) check(`${id}：上传的文件和定稿逐字节相同`, got[id].file?.hash === hash(bytes[id]), got[id].file); check('没收过的：上传默认简历', got.none.file?.hash === hash(resume), got.none.file);
  check('电话都是新的', Object.values(got).every((x) => x.base[2].replace(/\D/g, '').endsWith('13900000001')), Object.values(got).map((x) => x.base[2]));
  // 表里填的每一格，都要在这个岗位的定稿纸面上逐字找得到
  const flat = (words) => words.replace(/\s+/g, ''); const onPaper = (doc) => flat(JSON.stringify(doc)); for (const id of ['a', 'b']) { const doc = onPaper(before[id].finalResume.doc); const cells = [...got[id].school, ...got[id].work, ...got[id].project].flat().flatMap((v) => v.split('\n')).filter(Boolean); check(`${id}：${cells.length} 行经历都在定稿上`, cells.length > 8 && cells.every((v) => doc.includes(flat(JSON.stringify(v).slice(1, -1)))), cells.filter((v) => !doc.includes(flat(JSON.stringify(v).slice(1, -1))))); }
  const body = (id) => JSON.stringify(got[id]); check('各填各的，不串', body('a').includes('甲岗位写法') && !body('a').includes('乙岗位') && body('b').includes('乙岗位写法') && !body('b').includes('甲岗位') && !/甲岗位|乙岗位/.test(body('none')));
  check('定稿里删掉的那段不填，别的岗位照填', !body('b').includes(gone) && body('a').includes(gone) && body('none').includes(gone)); await tabs.b.shot(join(out, `${theme}-4-filled.png`)); check('没点提交', !await tabs.a.ev('window.submitted')); for (const tab of Object.values(tabs)) await tab.close();

  // ---- 重新生成、撤销、换回默认
  await go('b'); await click('重新生成'); await sleep(300); check('重新生成：照新导入的简历排，手动改的替换掉，删掉的那段回来', (await paper()).includes('爱好：徒步') && !(await paper()).includes('乙岗位写法') && (await paper()).includes(gone)); await page.ev("scrollTo({ top: 0, behavior: 'instant' })"); await page.shot(join(out, `${theme}-5-remade.png`));
  await click('撤销'); await sleep(300); check('撤销：都回来了，提醒也回来', (await paper()).includes('乙岗位写法') && !(await paper()).includes('爱好：徒步') && (await text()).includes('导入的简历有更新')); await sleep(600); check('定稿一直没动', JSON.stringify((await jobOf('b')).finalResume) === JSON.stringify(before.b.finalResume));
  await put({ profile: reimported('爱好：徒步、摄影') }); await go('a'); check('又导入了一次：再提醒', (await text()).includes('导入的简历有更新'));
  // 重新生成过建议的，草稿已经换掉，只剩定稿
  await put({ packs: (await stored('packs')).map(({ resumeDraft, ...one }) => (one.id === 'a' ? one : { ...one, ...(resumeDraft ? { resumeDraft } : {}) })) }); await go('a'); check('有定稿、没有草稿：也提醒，纸上照新导入的简历排', (await text()).includes('定稿仍是原来的内容') && (await paper()).includes('爱好：徒步、摄影')); await page.ev("scrollTo({ top: 0, behavior: 'instant' })"); await page.shot(join(out, `${theme}-6-final-old.png`));
  await click('保持不变'); await sleep(600); await go('a'); check('　　保持不变：刷新后不再提醒，定稿没动', !(await text()).includes('定稿仍是原来的内容') && JSON.stringify((await jobOf('a')).finalResume) === JSON.stringify(before.a.finalResume));
  await click('恢复默认简历'); await sleep(500); const plain = await openForm('a'); check('恢复默认后：传默认简历，没有定稿的提醒', (await says(plain)).includes('默认简历.pdf') && !(await says(plain)).includes('仍是旧')); await tap(plain, '自动填写这一页'); await shows(plain, '已填好', 90000); check('　　经历照「我的资料」', !JSON.stringify(await values(plain)).includes('甲岗位') && (await sent(plain))?.hash === hash(resume));
  check('页面没有报错', chrome.problems.length === 0, chrome.problems.slice(0, 3).join(' | '));
} catch (error) { failed++; console.log(`中断：${error.stack}\n${chrome.problems.slice(0, 3).join('\n')}`); } finally { await chrome.close(); server.closeAllConnections(); server.close(); rmSync(work, { recursive: true, force: true }); }
console.log(failed ? `${failed} 项不过` : '全部通过'); process.exitCode = failed ? 1 : 0;
