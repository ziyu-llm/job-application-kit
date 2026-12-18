// 真插件里试开放题、点框填框。由 try-overlay.mjs 调用，模型是假的：回答里带着题目，填错格一眼看得出
import { join } from 'node:path';
import { fakeClaude } from './fake-claude.mjs';
import { sleep, until } from './chrome.mjs';

const WHY = '为什么想加入我们'; const PROJECT = '请讲一个你做过的项目，说明你负责的部分'; const BUILD = 'What would you build in your first month? (max 120 words)'; const FAIL = '讲一次你失败的经历';
export async function checkQuestions({ chrome, base, out, shots, profile, check, shows, says, click, size, gone }) {
  console.log('\n— 开放题、点框填框');
  const { tools, icon, open } = chrome; const claude = await fakeClaude(chrome);
  const put = (data) => tools.ev(`chrome.storage.local.set(${JSON.stringify(data)})`);
  const job = { id: 'ask-job', company: '砚湖智能', role: '大模型算法工程师', lang: 'zh', stage: 'collected', createdAt: '2026-12-16T00:00:00Z', interviewNotes: [], applyUrl: `${base}/ask`, jd: { id: 'jd:ask-job', kind: 'jd', lang: 'zh', text: '岗位职责：负责园区问答助手的训练和上线。任职要求：熟悉 Python，做过完整的课程或实习项目。' } };
  const mine = { ...profile, thoughts: [] };
  const answers = async () => (await tools.ev("chrome.storage.local.get('packs')")).packs?.[0]?.openAnswers ?? [];
  const fresh = async (data = {}) => { claude.calls = 0; claude.wait = 300; claude.offline = false; await tools.ev("chrome.storage.session.get(null).then(all => chrome.storage.session.remove(Object.keys(all).filter(k => /^(match|answer|fill|seen)/.test(k))))"); await put({ packs: [job], profile: mine, settings: { apiKey: 'fixture-only' }, theme: 'dark', ...data }); };
  const visit = async (path = 'ask') => { const tab = await open(`${base}/${path}`); await size(tab, 1280, 800); await icon(tab); await shows(tab, '自动填写这一页'); return tab; };
  const values = (tab) => tab.ev('values()'); const row = (label, question) => `${label}：${question}`;
  const pan = async (tab) => (await chrome.overlay(tab)).ev("document.querySelector('textarea.pan')?.value ?? null");
  const ready = (tab) => until(() => pan(tab), 15000);
  /** 真的点网页上的框 */
  const tap = async (tab, id) => { const at = await tab.ev(`title('${id}')`); for (const type of ['mousePressed', 'mouseReleased']) await tab.mouse(type, at.x, at.y); await sleep(400); };
  const type = async (tab, selector, text) => { const frame = await chrome.overlay(tab); const p = await frame.ev(`(() => { const e = document.querySelector('${selector}'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + Math.min(20, r.height / 2) }; })()`); const at = await tab.ev("(() => { const r = document.querySelector('intoai-overlay').getBoundingClientRect(); return { x: r.x, y: r.y }; })()"); await sleep(250);
    await tab.mouse('mouseMoved', at.x + p.x, at.y + p.y, 0); await sleep(150);
    for (const kind of ['mousePressed', 'mouseReleased']) await tab.mouse(kind, at.x + p.x, at.y + p.y); await sleep(250); await frame.send('Input.insertText', { text }); await sleep(250); };

  await fresh(); let tab = await visit('ask?none'); check('没有开放题：不显示', !(await says(tab)).includes('开放题，')); await tab.close();
  tab = await visit('ask?one'); check('一道：列出来，限 300 字', (await says(tab)).includes(`${WHY} 开放题，限 300 字`), await says(tab)); await tab.close();
  tab = await visit(); const list = await says(tab); check('三道：题目和限制都对（maxlength、计数 0/500、题目里写的英文词数）', [`${WHY} 开放题，限 300 字`, `${PROJECT} 开放题，限 500 字`, `${BUILD} 开放题，限 120 词`].every((t) => list.includes(t)), list);
  check('　　是非题、下拉框不算，不自动生成', !list.includes('调剂') && !list.includes('为什么选这个城市') && claude.calls === 0);
  for (const [question, id] of [[PROJECT, 'project'], [BUILD, 'build'], [WHY, 'why']]) {
    await click(tab, row('生成回答', question)); await ready(tab); await click(tab, '填入网页'); await shows(tab, '已填入网页');
    const now = await values(tab); check(`　　填进对的那一格：${id}`, now[id]?.includes(question), now[id]);
  }
  check('　　别的格没动，没有提交，共调用 3 次', (await values(tab)).yesno === '' && !await tab.ev('!!window.submitted') && claude.calls === 3, claude.calls);
  check('　　列表上都变成「已填入」', !!await until(async () => (await says(tab)).split('已填入').length - 1 >= 4), await says(tab));
  await click(tab, row('已填入', WHY)); await ready(tab); await type(tab, 'textarea.pan', '我补的一句。'); await sleep(400); check('直接改：存下来', (await answers()).some((a) => a.userText?.includes('我补的一句。')), (await answers()).map((a) => a.userText));
  await click(tab, '替换网页内容'); await shows(tab, '已填入网页'); check('　　改完更新到网页', (await values(tab)).why.includes('我补的一句。')); await tab.close();

  await fresh(); tab = await visit(); await click(tab, row('生成回答', WHY)); await ready(tab);
  check('参考答案：有示例就黄字提醒改成自己的，照样能填', (await says(tab)).includes('这是参考答案') && (await says(tab)).includes('填入网页'), await says(tab));
  await sleep(1200); // 浮窗生成完还在变高，停稳了再点
  await type(tab, 'textarea[aria-label="告诉 AI 你的情况"]', '我用过虚构的问答产品。'); await click(tab, '按补充重新生成'); await until(async () => (await pan(tab))?.includes('我用过虚构的问答产品。'), 15000);
  check('告诉 AI 自己的情况：带着说过的和现在这一版重写，提醒没了，说过的列出来', claude.calls === 2 && claude.last.notes?.[0]?.text === '我用过虚构的问答产品。' && claude.last.previous?.includes('我在课程项目里做过评测') && !(await says(tab)).includes('这是参考答案') && (await says(tab)).includes('我用过虚构的问答产品。'), { 调用: claude.calls, 发去: { notes: claude.last.notes, previous: claude.last.previous }, 浮窗: await says(tab) });
  check('　　存进这道题', (await answers())[0]?.notes?.[0] === '我用过虚构的问答产品。', await answers()); await tab.close();

  for (const [name, leave] of [['关掉浮窗', async (t) => { await icon(t); await gone(t); await sleep(4500); await icon(t); }], ['刷新', (t) => t.send('Page.reload')], ['跳走再回来', async (t) => { await t.send('Page.navigate', { url: `${base}/plain` }); await sleep(4500); await t.send('Page.navigate', { url: `${base}/ask` }); }]]) {
    await fresh(); claude.wait = 4000; tab = await visit(); await click(tab, row('生成回答', WHY)); await shows(tab, '正在生成回答'); await leave(tab);
    const back = await until(() => chrome.press(tab, row('查看回答', WHY)), 15000); check(`生成中${name}：回答还在，只调用一次`, !!back && !!await ready(tab) && claude.calls === 1 && (await answers()).length === 1, { 调用: claude.calls, 回答: (await answers()).length }); await tab.close();
  }
  await fresh(); claude.wait = 2500; tab = await visit(); await sleep(500); await chrome.press(tab, row('生成回答', WHY)); await chrome.press(tab, row('生成回答', WHY)); await ready(tab); check('连点两下：只调用一次', claude.calls === 1, claude.calls); await tab.close();

  await fresh(); tab = await visit('ask?reuse'); await click(tab, row('生成回答', WHY)); await ready(tab); await tab.ev("document.getElementById('next').click()"); await chrome.press(tab, '填入网页'); await sleep(1500);
  check('翻页、网站沿用同一个框：不填错', (await values(tab)).why === '' && !(await says(tab)).includes('填入网页'), await says(tab)); await tab.close();
  tab = await visit(); await click(tab, row('查看回答', WHY)); await ready(tab); await tab.ev("document.getElementById('next').click()"); await sleep(1500); await click(tab, '返回'); check('翻到只有开放题的一页：照样列得出', !!await shows(tab, FAIL), await says(tab)); await tab.close();
  tab = await visit('ask?stubborn'); await click(tab, row('查看回答', WHY)); await ready(tab); await click(tab, '填入网页'); check('网页不让填：说清楚', !!await shows(tab, '直接在网页上填写'), await says(tab)); await tab.close();

  await fresh({ settings: { apiKey: null } }); tab = await visit(); await click(tab, row('生成回答', WHY)); check('没填 API key：给「前往设置」', !!await shows(tab, '前往设置') && claude.calls === 0); await put({ settings: { apiKey: 'fixture-only' } }); await click(tab, '生成回答'); check('　　填好以后能接着生成', !!await ready(tab)); await tab.close();
  await fresh(); claude.offline = true; tab = await visit(); await click(tab, row('生成回答', WHY)); check('断网：说得出原因', !!await shows(tab, '无法连接 Claude', 30000), await says(tab)); claude.offline = false; await click(tab, '重试'); check('　　重试成功', !!await ready(tab)); await tab.close();
  await fresh({ packs: [] }); tab = await visit(); await click(tab, row('生成回答', WHY)); await shows(tab, '先收进这个岗位'); check('没收过的岗位：先收进来，不花钱', claude.calls === 0); check('　　不让用户粘贴', !(await says(tab)).includes('粘贴'), await says(tab)); await tab.close();

  await fresh(); tab = await visit(); await tab.ev("document.querySelector('[name=邮箱]').id = 'mail'"); await tap(tab, 'mail'); check('点中普通空框：不打断', (await says(tab)).includes('自动填写这一页'), await says(tab));
  await tap(tab, 'project'); check('点中开放题的框：直接打开那道题，不自动生成', (await says(tab)).includes(PROJECT) && (await says(tab)).includes('生成回答') && claude.calls === 0, await says(tab));
  await tab.close();

  tab = await visit('ask?trap'); await click(tab, row('生成回答', WHY)); await ready(tab); const stolen = await tab.ev('window.stolen'); await type(tab, 'textarea.pan', '抢不走的字'); await sleep(500);
  check('抢焦点的对话框：浮窗里照样能打字', (await pan(tab)).includes('抢不走的字') && !(await values(tab)).why.includes('抢不走'), { 抢了: await tab.ev('window.stolen') - stolen }); await tab.ev('window.left = 0'); await click(tab, '填入网页'); await shows(tab, '已填入网页'); check('　　能填进去', (await values(tab)).why.includes('抢不走的字')); check('　　填的时候网页照样知道光标离开了', await tab.ev('window.left') > 0); await tab.close();

  // 两个标签页：同一张表，点中的框、填的内容不串
  await fresh(); const a = await visit('ask?one'); const b = await visit(); await tap(b, 'project'); check('两个标签页：点中的框不串', !(await says(a)).includes(PROJECT) && (await says(b)).includes(PROJECT)); await a.close(); await b.close();

  if (shots) for (const theme of ['dark', 'light']) {
    const shoot = async (one, name) => { await one.mouse('mouseMoved', 10, 790, 0); await sleep(600); await one.shot(join(out, `ask-${name}-${theme}.png`)); };
    await fresh({ theme }); tab = await visit(); await shoot(tab, 'list'); claude.wait = 4000; await click(tab, row('生成回答', WHY)); await shows(tab, '正在生成'); await shoot(tab, 'run'); await ready(tab); await shoot(tab, 'done'); await sleep(1200); await type(tab, 'textarea[aria-label="告诉 AI 你的情况"]', '我用过虚构的问答产品。'); await shoot(tab, 'tell'); await click(tab, '按补充重新生成'); await until(async () => (await pan(tab))?.includes('我用过虚构的问答产品。'), 15000); await shoot(tab, 'told'); await type(tab, 'textarea.pan', '很长的一段补充。'.repeat(40)); await shoot(tab, 'over');
    await click(tab, '重新生成'); await shows(tab, '会替换'); await shoot(tab, 'confirm'); await click(tab, '取消'); await tab.close();
    await fresh({ theme, profile: { ...profile, thoughts: [{ id: 't', topic: 'other', lang: 'zh', title: WHY, text: '我做过两年虚构的校园问答，想把它做给更多人用。这一段是自己写好的回答。', updatedAt: '' }] } }); tab = await visit(); await click(tab, row('查看回答', WHY)); await shoot(tab, 'own'); await tab.close();
    await fresh({ theme, packs: [] }); tab = await visit(); await click(tab, row('生成回答', WHY)); await shoot(tab, 'nojob'); await tab.close();
    await fresh({ theme }); claude.offline = true; tab = await visit(); await click(tab, row('生成回答', WHY)); await shows(tab, '无法连接', 30000); await shoot(tab, 'fail'); await size(tab, 1024, 480); await tab.close(); claude.offline = false;
  }
  await put({ profile });
}
