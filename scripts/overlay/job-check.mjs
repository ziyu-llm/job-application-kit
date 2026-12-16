// 真插件里试「一键收岗位、后台生成匹配度」。由 try-overlay.mjs 调用，模型是假的
import { join } from 'node:path';
import { fakeClaude } from './fake-claude.mjs';
import { sleep, until } from './chrome.mjs';

export async function checkJobs({ chrome, base, out, shots, profile, check, shows, says, click, size, gone }) {
  console.log('\n— 一键收岗位、匹配度');
  const { tools, icon, open } = chrome; const claude = await fakeClaude(chrome);
  const put = (data) => tools.ev(`chrome.storage.local.set(${JSON.stringify(data)})`);
  const jobs = async () => (await tools.ev("chrome.storage.local.get('packs')")).packs ?? [];
  const fresh = async (data = {}) => { claude.calls = 0; claude.wait = 300; claude.offline = false; await tools.ev("chrome.storage.session.get(null).then(all => chrome.storage.session.remove(Object.keys(all).filter(k => k.startsWith('match'))))"); await put({ packs: [], profile, settings: { apiKey: 'fixture-only' }, theme: 'dark', ...data }); };
  const visit = async (path) => { const tab = await open(`${base}/${path}`); await size(tab, 1280, 800); await icon(tab); return tab; };
  const TAKE = '收进我的投递'; const DONE = '已加入「待投递」';

  await fresh(); let tab = await visit('job?1'); await shows(tab, TAKE);
  check('岗位页：显示网页标题和网址，给「收进我的投递」', (await says(tab)).includes('砚湖智能招聘') && (await says(tab)).includes('localhost'), await says(tab));
  await click(tab, TAKE); check('点一下：收进来，接着出匹配度', !!await shows(tab, '查看详情'), await says(tab));
  const [saved] = await jobs(); check('取到的是全文，不带菜单', saved.jd.text.includes('愿意写文档') && saved.jd.text.includes('园区问答助手') && !saved.jd.text.includes('首页') && saved.company === '砚湖智能', saved.jd.text.length);
  await icon(tab); await gone(tab); await icon(tab); check('关掉再打开：直接显示现有结果', !!await shows(tab, '查看详情') && !(await says(tab)).includes(TAKE));
  await tab.ev('swap()'); check('网址不变、换了岗位：按没收过的算', !!await shows(tab, TAKE, 8000), await says(tab)); await tab.close();
  tab = await visit('job?1&utm_source=x'); check('从别的来源点进来：认得出收过', !!await shows(tab, '查看详情')); check('　　一共只调用一次', claude.calls === 1, claude.calls); await tab.close();

  for (const [name, leave] of [['关掉浮窗', async (t) => { await icon(t); await gone(t); await sleep(4500); await icon(t); }], ['刷新', async (t) => { await t.send('Page.reload'); }], ['跳到别的网页再回来', async (t) => { await t.send('Page.navigate', { url: `${base}/plain` }); await sleep(4500); await t.send('Page.navigate', { url: `${base}/job?gone` }); }]]) {
    await fresh(); claude.wait = 4000; tab = await visit('job?gone'); await shows(tab, TAKE); await click(tab, TAKE); await shows(tab, '正在分析匹配度'); await leave(tab);
    check(`生成中${name}：结果还在，只调用一次`, !!await shows(tab, '查看详情', 12000) && claude.calls === 1 && (await jobs()).length === 1, { 调用: claude.calls, 岗位: (await jobs()).length, 显示: await says(tab) }); await tab.close();
  }
  await fresh(); claude.wait = 2500; tab = await visit('job?double'); await shows(tab, TAKE); await sleep(600); await chrome.press(tab, TAKE); await chrome.press(tab, TAKE); await shows(tab, '查看详情');
  check('连点两下：只收一个，只调用一次', claude.calls === 1 && (await jobs()).length === 1, { 调用: claude.calls, 岗位: (await jobs()).length, 显示: await says(tab) }); await tab.close();

  await fresh({ settings: { apiKey: null } }); tab = await visit('job?key'); await shows(tab, TAKE); await click(tab, TAKE); check('没填 API key：照样收进来，给「前往设置」', !!await shows(tab, '前往设置') && (await jobs()).length === 1 && claude.calls === 0, await says(tab));
  await put({ settings: { apiKey: 'fixture-only' } }); await shows(tab, '生成匹配度'); await click(tab, '生成匹配度'); check('　　填好以后接着生成', !!await shows(tab, '查看详情')); await tab.close();
  await fresh({ profile: { resumes: {}, fields: [], thoughts: [], deepNotes: [] } }); tab = await visit('job?resume'); await shows(tab, TAKE); await click(tab, TAKE); check('没导入简历：照样收进来，给「去导入」', !!await shows(tab, '去导入') && (await jobs()).length === 1 && claude.calls === 0, await says(tab)); await tab.close();
  await fresh(); claude.offline = true; tab = await visit('job?offline'); await shows(tab, TAKE); await click(tab, TAKE); check('断网：照样收进来，说得出原因', !!await shows(tab, '无法连接 Claude', 30000) && (await jobs()).length === 1, await says(tab));
  claude.offline = false; await click(tab, '重试'); check('　　重试成功', !!await shows(tab, '查看详情')); await tab.close();

  await fresh(); tab = await visit('job?two'); check('一页两个岗位：不硬收，提示选中', !!await shows(tab, '选中岗位描述') && !await chrome.press(tab, TAKE), await says(tab));
  await tab.ev('select()'); await shows(tab, '已选中'); await click(tab, TAKE); await shows(tab, '查看详情'); check('　　选中一个再收：只有那一个', (await jobs())[0]?.jd.text.includes('园区问答助手') && !(await jobs())[0].jd.text.includes('馆藏'), await says(tab));
  await tab.ev('select(1)'); await shows(tab, TAKE); await click(tab, TAKE); await until(async () => (await jobs()).length === 2); check('　　再选中另一个：也能收', (await jobs()).length === 2 && (await jobs()).some((job) => job.jd.text.includes('馆藏')), await says(tab)); await tab.close();
  await fresh(); tab = await visit('job?late'); check('内容过 2 秒才出来：自己认出来', !!await shows(tab, TAKE)); await tab.close();
  await fresh(); tab = await visit('job-stuck'); check('有个脚本一直下不来：内容出来了就能收', !!await shows(tab, TAKE) && await tab.ev("document.readyState !== 'complete'"), await says(tab)); await tab.close();
  await fresh(); tab = await visit('job?form'); await shows(tab, '自动填写这一页'); await click(tab, TAKE); check('网申表和岗位描述在一页：能收，匹配度显示成一行', !!await shows(tab, '查看详情') && (await says(tab)).includes('自动填写这一页'), await says(tab)); check('　　表单里的字没取进来', !(await jobs())[0].jd.text.includes('邮箱')); await tab.close();

  await fresh(); tab = await visit('job?edit'); await shows(tab, TAKE); await click(tab, TAKE); await shows(tab, '查看详情'); await click(tab, '查看岗位描述'); await sleep(300);
  const frame = await chrome.overlay(tab); await frame.ev("document.querySelector('textarea').focus()"); await frame.send('Input.insertText', { text: '补充：虚构的一行。' }); await sleep(300); await click(tab, '保存');
  check('改了取到的内容：存下来，分数作废等重新生成', !!await until(async () => /智能 生成匹配度/.test(await says(tab))) && (await jobs())[0].jd.text.includes('虚构的一行') && !(await jobs())[0].match && claude.calls === 1, await says(tab)); await tab.close();

  await fresh(); claude.wait = 60000; tab = await visit('job?killed'); await shows(tab, TAKE); await click(tab, TAKE); await shows(tab, '正在分析匹配度');
  await chrome.stopWorker(); check('后台被停掉：说「生成中断」', !!await shows(tab, '生成中断', 15000), await says(tab));
  const anew = await fakeClaude(chrome); anew.wait = 8000; await click(tab, '重试'); await sleep(6500); check('　　点重试：一直显示正在生成，不变回中断', (await says(tab)).includes('正在分析匹配度'), await says(tab)); check('　　　　生成好了', !!await shows(tab, '查看详情'), await says(tab)); await tab.close();
  await fresh(); tab = await visit('job?long'); await size(tab, 340, 480); await shows(tab, TAKE); await click(tab, TAKE); await shows(tab, '查看详情');
  const fits = await (await chrome.overlay(tab)).ev('document.documentElement.scrollWidth <= innerWidth'); check('窄窗口、超长标题：不横向溢出，按钮点得到', fits && await tab.ev("(() => { const r = document.querySelector('intoai-overlay').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()")); if (shots) await tab.shot(join(out, 'job-narrow.png')); await tab.close();

  if (shots) for (const theme of ['dark', 'light']) {
    const again = await fakeClaude(chrome); await fresh({ theme });
    const shoot = async (one, name) => { await one.mouse('mouseMoved', 10, 790, 0); await sleep(600); await one.shot(join(out, `job-${name}-${theme}.png`)); };
    claude.wait = again.wait = 4000; tab = await visit('job?1'); await shows(tab, TAKE); await shoot(tab, 'ready'); await click(tab, TAKE); await shows(tab, '正在分析'); await shoot(tab, 'run'); await shows(tab, '查看详情'); await shoot(tab, 'done');
    await click(tab, '查看岗位描述'); await shoot(tab, 'jd'); await tab.close();
    await fresh({ theme, settings: { apiKey: null } }); tab = await visit('job?1'); await shows(tab, TAKE); await click(tab, TAKE); await shows(tab, '前往设置'); await shoot(tab, 'nokey'); await tab.close();
    await fresh({ theme, profile: { resumes: {}, fields: [], thoughts: [], deepNotes: [] } }); tab = await visit('job?1'); await shows(tab, TAKE); await click(tab, TAKE); await shows(tab, '去导入'); await shoot(tab, 'nores'); await tab.close();
    again.offline = true; await fresh({ theme }); tab = await visit('job?1'); await shows(tab, TAKE); await click(tab, TAKE); await shows(tab, '无法连接', 30000); await shoot(tab, 'fail'); await tab.close(); again.offline = false;
    await fresh({ theme }); tab = await visit('job?two'); await shows(tab, '选中岗位描述'); await shoot(tab, 'pick'); await tab.ev('select()'); await shows(tab, '已选中'); await shoot(tab, 'picked'); await tab.close();
    tab = await visit('job?form'); await shows(tab, '自动填写这一页'); await shoot(tab, 'form'); await click(tab, TAKE); await shows(tab, '查看详情'); await shoot(tab, 'form-done'); await tab.close();
  }
}
