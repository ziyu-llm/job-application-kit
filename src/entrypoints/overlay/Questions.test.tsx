// @vitest-environment happy-dom
// 浮窗里的开放题和点框填框。题目、人物、岗位都是虚构的；真网页那一头在 scripts/try-overlay.mjs 里试
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { eng } from '../../../tests/fixtures/personas/eng';
import type { AnswerAsk, EngineApi, FocusedField, Job, JobPageRead, OpenAnswer, PageQuestion } from '../../contracts';
import { readJobs, updateJobs, writeJobs, writeProfile, writeSettings } from '../../storage';
import { runAnswer } from '../../storage/answer-run';
import type { PanelConnection } from '../sidepanel/connection';
import { Overlay } from './Overlay';

const WHY = '为什么想加入我们'; const PROJECT = '讲一个你做过的项目';
let host: HTMLDivElement; let root: Root; let url: string; let questions: PageQuestion[]; let formOn: boolean; let read: JobPageRead | null;
let heard: ((message: unknown, sender: unknown) => void)[]; let sent: { type: string; ask?: AnswerAsk }[];
const build = vi.fn<EngineApi['buildOpenAnswer']>(); const fill = vi.fn<PanelConnection['fill']>();
const wait = (ms = 30) => act(async () => { await new Promise(done => setTimeout(done, ms)); });
const show = async () => { await act(async () => { root.render(<Overlay tabId={7} connection={connection} />); }); await wait(40); };
const reopen = async () => { act(() => root.unmount()); root = createRoot(host); await show(); };
const body = () => host.querySelector('.popb')!.textContent!;
const find = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('button, a')].find(one => one.textContent === text || one.getAttribute('aria-label') === text)!;
const click = async (text: string) => { expect(find(text), `找不到「${text}」：${body()}`).toBeTruthy(); await act(async () => { find(text).click(); }); await wait(); };
const type = async (label: string, value: string) => {
  const box = host.querySelector<HTMLTextAreaElement>(`[aria-label="${label}"]`)!;
  await act(async () => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value')!.set!.call(box, value); box.dispatchEvent(new Event('input', { bubbles: true })); }); await wait();
};
const editor = () => host.querySelector<HTMLTextAreaElement>('[aria-label="回答"]')!;
const job = (extra: Partial<Job> = {}) => ({ id: 'one', company: '云杉智能', role: '算法工程师', lang: 'zh', stage: 'collected', createdAt: '2026-12-01T00:00:00Z', interviewNotes: [], applyUrl: 'https://jobs.example.com/apply/7', jd: { id: 'jd:one', kind: 'jd', lang: 'zh', text: '虚构岗位描述' }, ...extra }) as Job;
const answer = (question = WHY, extra: Partial<OpenAnswer> = {}) => ({ id: `a:${question}`, question, lang: 'zh', limit: null, sentences: [{ id: 's', text: '生成的虚构回答。', sources: [] }], createdAt: '', ...extra }) as unknown as OpenAnswer;
const ask = (question: string, extra: Partial<PageQuestion> = {}): PageQuestion => ({ fieldToken: question, question, limit: { max: 300, unit: 'chars' }, value: '', ...extra });
const saved = async () => (await readJobs())[0]?.openAnswers ?? [];
const focus = async (field: Partial<FocusedField>, tabId = 7) => { await act(async () => { heard.forEach(one => one({ type: 'FIELD_FOCUSED', url, fieldToken: 'f1', label: '', placeholder: '', name: '', tag: 'input', inputType: 'text', maxLength: null, options: null, ...field }, { tab: { id: tabId }, frameId: 0 })); }); await wait(); };
const connection = {
  frames: async () => [0], readJob: async () => read, fill,
  ask: async (_tab: number, _frame: number, m: { type: string; fieldToken: string; question: string; value: string }) => {
    if (m.type === 'SCAN_FORM') return { type: 'FORM_SCANNED', scan: { adders: [], questions, fields: formOn ? ['邮箱', '姓名'].map(label => ({ fieldToken: label, label, placeholder: '', name: '', tag: 'input', inputType: 'text', maxLength: null, options: null, section: null, block: 0, value: '' })) : [] } };
    const one = questions.find(q => q.fieldToken === m.fieldToken); if (!one || one.question !== m.question) return { type: 'FILL_RESULT', ok: false, error: '网页上的题目已变化，请返回后重新选择' };
    one.value = m.value; return { type: 'FILL_RESULT', ok: true };
  },
} as unknown as PanelConnection;

beforeEach(async () => {
  fakeBrowser.reset(); heard = []; sent = []; url = 'https://jobs.example.com/apply/7'; questions = [ask(WHY), ask(PROJECT, { limit: null })]; formOn = true; read = null;
  build.mockReset().mockImplementation(async ({ question, limit }) => ({ answer: answer(question, { limit }) })); fill.mockReset().mockResolvedValue({ type: 'FILL_RESULT', ok: true });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  Object.assign(fakeBrowser.runtime, { sendMessage: vi.fn(async (m: { type: string; ask?: AnswerAsk }) => { sent.push(m); if (m.type === 'ANSWER_RUN') void runAnswer(m.ask!, () => ({ buildOpenAnswer: build }) as unknown as EngineApi); }), onMessage: { addListener: (one: never) => heard.push(one), removeListener: (one: never) => { heard = heard.filter(old => old !== one); } } });
  Object.assign(fakeBrowser.tabs, {
    get: vi.fn(async () => ({ id: 7, url, title: '虚构网申' })), create: vi.fn(async () => ({})), getZoom: vi.fn(async () => 1), onZoomChange: { addListener() {}, removeListener() {} },
    sendMessage: vi.fn(async (_id: number, m: { type: string }) => m.type === 'GET_PAGE_LANG' ? { type: 'PAGE_LANG', url, lang: { lang: 'zh', confidence: 'high' } } : undefined),
  });
  await writeProfile({ ...eng, thoughts: [] }); await writeSettings({ apiKey: 'fixture-only' }); await writeJobs([job()]);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('打开就列出这一页的开放题和字数限制，不自动生成；0 道时不显示', async () => {
  await show(); expect(body()).toContain(WHY); expect(body()).toContain('开放题，限 300 字'); expect(body()).toContain('开放题，不限字数'); expect(build).not.toHaveBeenCalled();
  questions = []; await reopen(); expect(body()).not.toContain('开放题，'); expect(body()).toContain('自动填写这一页');
});
it('点「生成回答」：后台跑，好了能改、填进对的那一格，回到列表', async () => {
  await show(); await click(`生成回答：${WHY}`); expect(build).toHaveBeenCalledTimes(1); expect(editor().value).toBe('生成的虚构回答。'); expect(body()).toContain('8 / 300 字');
  await type('回答', '我改过的回答'); await wait(350); expect((await saved())[0]!.userText).toBe('我改过的回答');
  await click('填入网页'); expect(questions.map(one => one.value)).toEqual(['我改过的回答', '']); expect(body()).toContain('已填入网页'); await wait(1100); expect(find(`已填入：${WHY}`)).toBeTruthy();
});
it('生成中关掉浮窗再打开：显示正在生成，好了能看，只调用一次', async () => {
  let finish!: () => void; build.mockImplementationOnce(() => new Promise(ok => { finish = () => ok({ answer: answer() }); }));
  await show(); await click(`生成回答：${WHY}`); expect(body()).toContain('正在生成回答'); await reopen(); expect(body()).toContain('正在生成回答');
  await act(async () => finish()); await wait(); expect(find(`查看回答：${WHY}`)).toBeTruthy(); expect(build).toHaveBeenCalledTimes(1);
});
it('改完马上关掉浮窗：改动还在', async () => {
  await writeJobs([job({ openAnswers: [answer()] })]); await show(); await click(`查看回答：${WHY}`); await act(async () => {});
  const box = editor(); await act(async () => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value')!.set!.call(box, '急着关'); box.dispatchEvent(new Event('input', { bubbles: true })); });
  await reopen(); expect((await saved())[0]!.userText).toBe('急着关');
});
it('改过的回答：重新生成前先问；确认了才换，没改过的直接换', async () => {
  await writeJobs([job({ openAnswers: [answer(WHY, { userText: '我写的版本' })] })]); await show(); await click(`查看回答：${WHY}`);
  await click('重新生成'); expect(body()).toContain('重新生成会替换你修改过的内容'); expect(build).not.toHaveBeenCalled(); await click('取消'); expect(editor().value).toBe('我写的版本');
  await click('重新生成'); await click('确认重新生成'); expect(build).toHaveBeenCalledTimes(1); expect(editor().value).toBe('生成的虚构回答。');
  await click('重新生成'); expect(build).toHaveBeenCalledTimes(2);
});
it('自己写好的排最前，能直接填；超出字数会提示', async () => {
  await writeProfile({ ...eng, thoughts: [{ id: 't1', topic: 'other', lang: 'zh', title: WHY, text: '很长'.repeat(160) }] as typeof eng.thoughts }); await show();
  await click(`查看回答：${WHY}`); expect(build).not.toHaveBeenCalled(); expect(body()).toContain('超出 20 字'); expect(body().indexOf('我写的开放题')).toBeLessThan(body().indexOf('生成回答'));
  await click('填入我写的开放题'); expect(questions[0]!.value).toContain('很长');
});
it('缺的内容放「可自行补充」，补了接在最后；有【填：…】不能填', async () => {
  await writeJobs([job({ openAnswers: [answer(WHY, { ask: '你了解的一个具体产品' }), answer(PROJECT, { sentences: [{ id: 's', text: '我做过【填：项目名】。', sources: [] }] as unknown as OpenAnswer['sentences'] })] })]);
  await show(); await click(`查看回答：${WHY}`); expect(body()).toContain('可自行补充'); expect(editor().value).not.toContain('具体产品');
  await type('可自行补充', '我用过它的虚构产品。'); await click('加入回答'); expect(editor().value).toBe('生成的虚构回答。我用过它的虚构产品。');
  await click('返回'); await click(`查看回答：${PROJECT}`); expect(body()).toContain('1 处【填：…】未补充'); expect(find('填入网页').disabled).toBe(true);
});
it('英文按词数', async () => {
  questions = [ask('Why us?', { limit: { max: 3, unit: 'words' } })]; await writeJobs([job({ lang: 'en', openAnswers: [answer('Why us?', { lang: 'en', userText: 'I like small teams' })] })]);
  await show(); expect(body()).toContain('限 3 词'); await click('查看回答：Why us?'); expect(body()).toContain('4 / 3 词，超出 1 词');
});
it('翻页后题目没了：不给填，能复制；框沿用、题目变了：不填错', async () => {
  await writeJobs([job({ openAnswers: [answer()] })]); await show(); await click(`查看回答：${WHY}`); questions = [{ ...ask(PROJECT), fieldToken: WHY }]; await click('填入网页');
  expect(questions[0]!.value).toBe(''); expect(body()).toContain('题目已变化'); await wait(1100); expect(find('填入网页')).toBeUndefined(); expect(find('复制回答')).toBeTruthy();
});
it('没填 API key、断网：有原因和下一步，重试只补这一次', async () => {
  await writeSettings({ apiKey: null }); await show(); await click(`生成回答：${WHY}`); expect(find('前往设置')).toBeTruthy(); await writeSettings({ apiKey: 'fixture-only' }); await wait();
  build.mockRejectedValueOnce(new Error('无法连接 Claude，请检查网络')); await click('生成回答'); expect(body()).toContain('无法连接 Claude'); await click('重试'); expect(editor()).toBeTruthy(); expect(build).toHaveBeenCalledTimes(2);
});
it('没收过的岗位：浮窗里直接收。这一页有描述就收，没有就粘贴，也能选已收进的', async () => {
  await writeJobs([]); await show(); await click(`生成回答：${WHY}`); expect(body()).toContain('先收进这个岗位'); expect(build).not.toHaveBeenCalled(); expect(find('收进我的投递').disabled).toBe(true);
  await type('岗位描述', '负责虚构导览机器人的对话服务，要求熟悉 Python，做过完整的课程项目，能把取舍讲清楚，愿意写文档，和同事一起复盘错例。'); await click('收进我的投递'); await click('生成回答'); expect(editor()).toBeTruthy(); expect((await readJobs())[0]!.jd.text).toContain('虚构导览');
  await writeJobs([job({ applyUrl: 'https://elsewhere.example.com/1' })]); await reopen(); await click(`生成回答：${WHY}`);
  const select = host.querySelector('select')!; await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'one'); select.dispatchEvent(new Event('change', { bubbles: true })); }); await wait(60); expect(body()).not.toContain('先收进这个岗位'); expect((await readJobs())[0]!.applyUrl).toBe(url);
});
it('点中空框：列出能填的，选一条填入；写不进去时留着复制', async () => {
  await show(); await focus({ label: '邮箱' }); const email = eng.fields.find(one => one.key === 'email')!.value; expect(body()).toContain(email);
  fill.mockResolvedValueOnce({ type: 'FILL_RESULT', ok: false, error: '网页没有保留填入的内容，请改用复制' }); const button = [...host.querySelectorAll<HTMLElement>('button')].find(one => one.textContent === '填入')!;
  await act(async () => button.click()); await wait(); expect(fill).toHaveBeenCalledWith(7, 0, 'f1', email); expect(body()).toContain('没有保留'); expect(host.querySelector('[aria-label^="复制："]')).toBeTruthy();
  await focus({ label: '没见过的框', fieldToken: 'f2' }); expect(body()).toContain('未识别此输入框'); await click('在全部资料中查找'); await type('在全部资料中查找', '邮箱'); expect(body()).toContain(email);
  await click('返回'); expect(body()).toContain('自动填写这一页');
});
it('点中开放题的框直接打开那道题；别的标签页、已有内容的框、搜索框不打断', async () => {
  await show(); await focus({ label: PROJECT, tag: 'textarea', questionToken: PROJECT }); expect(host.querySelector('.pq')!.textContent).toBe(PROJECT); expect(build).not.toHaveBeenCalled(); await click('返回');
  await focus({ label: '邮箱' }, 8); await focus({ label: '邮箱', filled: true }); await focus({ label: '搜索职位' }); await focus({ label: '关键词', inputType: 'search' }); expect(host.querySelector('.pq')).toBeNull();
});
it('下拉框：填的是选项', async () => {
  await writeProfile({ ...eng, thoughts: [], fields: [...eng.fields, { ...eng.fields[0]!, id: 'degree', section: 'education', key: 'degree', index: 0, lang: 'zh', value: '硕士研究生' }] as typeof eng.fields }); await show(); const options = ['请选择', '本科', '硕士', '博士']; await focus({ label: '学历', tag: 'select', inputType: null, options }); const button = [...host.querySelectorAll<HTMLElement>('button')].find(one => one.textContent === '填入')!;
  await act(async () => button.click()); await wait(); expect(fill).toHaveBeenCalledWith(7, 0, 'f1', '硕士');
});
it('其他开放题：手动添加题目，看以前的回答；删除能撤销', async () => {
  await writeJobs([job({ openAnswers: [answer('旧题目')] })]); await show(); await click('其他开放题'); expect(body()).toContain('旧题目'); await type('题目', '你的优势是什么（100 字以内）'); await click('生成回答');
  expect(build).toHaveBeenCalledWith(expect.objectContaining({ limit: { max: 100, unit: 'chars' } })); expect(find('复制回答')).toBeTruthy(); await click('返回');
  await click('其他开放题'); await click('查看回答：旧题目'); await click('删除回答'); expect(await saved()).toHaveLength(1); await click('撤销'); expect(await saved()).toHaveLength(2); expect(build).toHaveBeenCalledTimes(1);
});
it('生成时切去改别的：不覆盖别处刚写的内容', async () => {
  let finish!: () => void; await writeJobs([job({ openAnswers: [answer()] })]); await show(); await click(`查看回答：${WHY}`);
  build.mockImplementationOnce(() => new Promise(ok => { finish = () => ok({ answer: answer(WHY, { id: 'new' }) }); })); await click('重新生成');
  await updateJobs(['one'], now => ({ ...now, openAnswers: [answer(WHY, { userText: '别处写的' })] })); await act(async () => finish()); await wait(); expect(body()).toContain('已保留你的版本'); expect(editor().value).toBe('别处写的');
});
it('单行框里的开放题：不自动列，点中后能生成并填进那个框', async () => {
  const title = 'What is your most significant technical achievement?'; await show(); await focus({ label: title }); await click('作为开放题生成回答'); expect(build).not.toHaveBeenCalled(); await click('生成回答'); await click('填入网页');
  expect(fill).toHaveBeenCalledWith(7, 0, 'f1', '生成的虚构回答。'); expect(body()).toContain('已填入网页');
});
it('别的标签页后来改的，离开时不拿旧稿盖掉', async () => {
  await writeJobs([job({ openAnswers: [answer()] })]); await show(); await click(`查看回答：${WHY}`); await type('回答', '这边先改的'); await wait(350);
  await act(async () => { await updateJobs(['one'], now => ({ ...now, openAnswers: [answer(WHY, { userText: '那边后改的' })] })); }); await wait(); expect(editor().value).toBe('那边后改的'); await click('返回'); expect((await saved())[0]!.userText).toBe('那边后改的');
});
it('补了一句没点「加入回答」就填：也带上，存下来', async () => {
  await writeJobs([job({ openAnswers: [answer(WHY, { ask: '一个具体产品' })] })]); await show(); await click(`查看回答：${WHY}`); await type('可自行补充', '补的一句。'); await click('填入网页');
  expect(questions[0]!.value).toBe('生成的虚构回答。补的一句。'); expect((await saved())[0]!.userAddition).toBe('补的一句。');
});
it('粘贴到一半点了别的框：写好的题目还在', async () => {
  await show(); await click('其他开放题'); await type('题目', '写到一半'); await focus({ label: '邮箱' }); await click('返回'); await click('其他开放题'); expect(host.querySelector<HTMLTextAreaElement>('[aria-label="题目"]')!.value).toBe('写到一半');
});
it('旧回答重新生成：照原来的字数限制', async () => {
  await writeJobs([job({ openAnswers: [answer('旧题目', { limit: { max: 200, unit: 'chars' } as never })] })]); await show(); await click('其他开放题'); await click('查看回答：旧题目'); await click('重新生成'); expect(build).toHaveBeenCalledWith(expect.objectContaining({ limit: { max: 200, unit: 'chars' } }));
});
it('两道题标题一样、网站重画过：认不准就只给复制', async () => {
  await writeJobs([job({ openAnswers: [answer('请说明')] })]); questions = [ask('请说明', { fieldToken: 'a' }), ask('请说明', { fieldToken: 'b' })]; await show(); await act(async () => host.querySelectorAll<HTMLElement>('[aria-label="查看回答：请说明"]')[1]!.click()); await wait(); expect(find('填入网页')).toBeTruthy();
  questions = [ask('请说明', { fieldToken: 'c' }), ask('请说明', { fieldToken: 'd' })]; await wait(1100); expect(find('填入网页')).toBeUndefined(); expect(find('复制回答')).toBeTruthy();
});
it('一页只有开放题、没收过岗位：也列出来', async () => {
  formOn = false; await writeJobs([]); await show(); expect(body()).toContain(WHY);
});
