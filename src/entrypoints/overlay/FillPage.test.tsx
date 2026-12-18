// @vitest-environment happy-dom
// 浮窗里的自动填写。人物、岗位都是虚构的；网页那一头用假的代替，真的在 scripts/try-overlay.mjs 和 try-fill.mjs 里试
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { eng } from '../../../tests/fixtures/personas/eng';
import { pivot } from '../../../tests/fixtures/personas/pivot';
import { groupOf, setPaperText, startDraft, type Job } from '../../contracts';
import { readJobs, readProfile, saveResumeFile, writeJobs, writeProfile } from '../../storage';
import { rememberApplyTab } from '../../storage/apply-tabs';
import { fillSlot } from '../../storage/fill-tabs';
import type { PanelConnection } from './connection';
import { Overlay } from './Overlay';
import { timing } from './autofill';

// 填完不等网站再改（真插件里等 0.8 秒，见 autofill.ts）；等的那一段另有测试
timing.settle = 0;

type Box = { fieldToken: string; label: string; value?: string; tag?: string; fileLang?: string; section?: string; block?: number };
let host: HTMLDivElement; let root: Root; let connection: PanelConnection;
/** 每个标签页里有哪些框；null 是网页不回话了 */
let pages: Record<number, Box[] | null>; let urls: Record<number, string>; let titles: Record<number, string>;
/** 放一个进来，填写就停在那一格等着 */
let hold: Promise<void> | null;
const wait = (ms: number) => act(async () => { await new Promise(done => setTimeout(done, ms)); });
const show = async (tabId = 7) => { await act(async () => { root.render(<Overlay key={tabId} tabId={tabId} connection={connection} />); }); await wait(20); };
/** 关掉再打开：整个重新加载 */
const reopen = async () => { act(() => root.unmount()); root = createRoot(host); await show(); };
const body = () => host.querySelector('.popb')!.textContent!;
const find = (text: string) => [...host.querySelectorAll<HTMLElement>('button, a')].find(one => one.textContent === text || one.getAttribute('aria-label') === text)!;
const click = async (text: string) => { await act(async () => { find(text).click(); }); await wait(30); };
const filled = (tabId = 7) => pages[tabId]!.filter(box => box.value).length;
const job = (extra: Partial<Job> = {}) => ({ id: 'one', company: '云杉智能', role: '算法工程师', lang: 'zh', stage: 'collected', createdAt: '2026-12-01T00:00:00Z', interviewNotes: [], applyUrl: 'https://jobs.example.com/apply/7', jd: { id: 'jd:one', kind: 'jd', lang: 'zh', text: '虚构岗位描述' }, ...extra }) as Job;
const pick = async (name: string) => {
  const picker = host.querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(picker, 'files', { configurable: true, value: [new File(['x'], name)] });
  await act(async () => { picker.dispatchEvent(new Event('change', { bubbles: true })); }); await wait(30);
};

beforeEach(async () => {
  fakeBrowser.reset(); hold = null; titles = {};
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  urls = { 7: 'https://jobs.example.com/apply/7', 8: 'https://jobs.example.com/apply/8' };
  pages = Object.fromEntries([7, 8].map(id => [id, [{ fieldToken: 'a', label: '邮箱' }, { fieldToken: 'b', label: '姓名' }]]));
  Object.assign(fakeBrowser.runtime, { sendMessage: vi.fn(async () => undefined) });
  Object.assign(fakeBrowser.tabs, {
    get: vi.fn(async (id: number) => ({ id, url: urls[id], title: titles[id] ?? `虚构网申 ${id}` })), create: vi.fn(async () => ({})),
    sendMessage: vi.fn(async (id: number, message: { type: string }) => message.type === 'GET_PAGE_LANG' ? { type: 'PAGE_LANG', url: urls[id], lang: { lang: 'zh', confidence: 'high' } } : undefined),
    getZoom: vi.fn(async () => 1), onZoomChange: { addListener() {}, removeListener() {} },
  });
  connection = { frames: vi.fn(async () => [0]), readJob: vi.fn(async () => null), ask: vi.fn(async (tab: number, _frame: number, m: { type: string; fieldToken?: string; name?: string; value?: { value: string } }) => {
    if (m.type !== 'SCAN_FORM' && hold) await hold;
    const boxes = pages[tab]; if (!boxes) return null;
    if (m.type === 'SCAN_FORM') return { type: 'FORM_SCANNED', scan: { adders: [], fields: boxes.map(b => ({ placeholder: '', name: '', tag: 'input', inputType: 'text', maxLength: null, options: null, section: null, block: 0, ...b, value: b.value ?? '' })) } };
    boxes.find(b => b.fieldToken === m.fieldToken)!.value = m.type === 'UPLOAD_FILE' ? m.name : m.value!.value;
    return { type: 'FILL_RESULT', ok: true };
  }) } as unknown as PanelConnection;
  await writeProfile(eng);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('没收过的网申页：点一下整页填好，没有「标记为已投递」', async () => {
  await show(); expect(body()).toContain('虚构网申 7'); expect(body()).toContain('jobs.example.com');
  await click('自动填写这一页');
  expect(body()).toContain('已填好'); expect(body()).toContain('请检查后再提交'); expect(filled()).toBe(2); expect(find('标记为已投递')).toBeUndefined();
});

it('收过的岗位：显示岗位名，填好后标记为已投递', async () => {
  await writeJobs([job()]); await show(); expect(body()).toContain('算法工程师'); expect(body()).toContain('云杉智能，待投递');
  expect(find('标记为已投递')).toBeUndefined();
  await click('自动填写这一页'); await click('标记为已投递');
  const saved = (await readJobs())[0]!; expect(groupOf(saved)).toBe('submitted'); expect(saved.progress?.formDoneAt).toBeTruthy();
  expect(body()).toContain('已移到「已投递」'); expect(find('标记为已投递')).toBeUndefined();
});

it('点「打开投递页」开的标签页，网址对不上也认得；网址对得上别的岗位时听网址的', async () => {
  titles[7] = '云杉智能 校园招聘'; await writeJobs([job({ applyUrl: 'https://company.example.com/careers' }), job({ id: 'two', role: '数据工程师', applyUrl: 'https://jobs.example.com/apply/8' })]);
  await rememberApplyTab('one', 7);
  await show(7); expect(body()).toContain('算法工程师'); await rememberApplyTab('one', 8);
  await show(8); expect(body()).toContain('数据工程师');
});

it('两个标签页各填各的', async () => {
  await show(7); await click('自动填写这一页'); expect(filled(7)).toBe(2); expect(filled(8)).toBe(0);
  await show(8); expect(find('自动填写这一页')).toBeTruthy(); expect(body()).toContain('虚构网申 8');
  await show(7); expect(body()).toContain('已填好');
});

it('填到一半浮窗没了：重新打开说「填写中断」，重试只填剩下的', async () => {
  let go = () => {}; hold = new Promise(done => { go = done; });
  await show(); await click('自动填写这一页'); expect(body()).toContain('正在填写'); expect(body()).toContain('0%');
  act(() => root.unmount()); hold = null; go(); await wait(20); expect(filled()).toBe(1);
  root = createRoot(host); await show(); expect(body()).toContain('填写中断');
  vi.mocked(connection.ask).mockClear(); await click('重试'); expect(body()).toContain('已填好'); expect(filled()).toBe(2);
  expect(vi.mocked(connection.ask).mock.calls.filter(([, , m]) => m.type === 'AUTOFILL_FIELD')).toHaveLength(1);
});

it('填到一半网页不回话了：不说成已填好', async () => {
  let go = () => {}; hold = new Promise(done => { go = done; });
  await show(); await click('自动填写这一页'); pages[7] = null; go(); await wait(30);
  expect(body()).toContain('填写中断'); expect(body()).toContain('网页已刷新或跳转'); expect(body()).not.toContain('已填好，');
});

it('能停，停了能继续；关掉再打开还是「已填好」，翻到下一页又能填', async () => {
  let go = () => {}; hold = new Promise(done => { go = done; });
  await show(); await click('自动填写这一页'); await click('停止'); hold = null; go(); await wait(30);
  expect(body()).toContain('已停止'); await click('继续'); expect(body()).toContain('已填好');
  await reopen(); expect(body()).toContain('已填好');
  pages[7] = [{ fieldToken: 'c', label: '姓名' }, { fieldToken: 'd', label: '邮箱' }]; await wait(1300);
  expect(body()).toContain('自动填写这一页');
});

it('资料里一点东西都没有：去导入', async () => {
  await writeProfile({ ...eng, fields: [], formInfo: {}, resumes: {} }); await show();
  expect(body()).toContain('导入简历'); expect(body()).toContain('用于自动填写网申'); await click('去导入');
  expect(vi.mocked(fakeBrowser.tabs.create).mock.calls[0]![0]!.url).toContain('#resume');
});

it('资料里缺的：一两项各一行，多了合成一行', async () => {
  pages[7]!.push({ fieldToken: 'c', label: '期望薪资' }); await show(); await click('自动填写这一页');
  expect(body()).toContain('期望薪资'); expect(body()).toContain('资料中缺少此项'); await click('去补充：期望薪资');
  expect(vi.mocked(fakeBrowser.tabs.create).mock.calls[0]![0]!.url).toContain('#form');
  pages[7] = ['邮箱', '姓名', '期望薪资', '民族', '政治面貌'].map((label, i) => ({ fieldToken: `n${i}`, label })); await wait(1100); await click('自动填写这一页');
  expect(body()).toContain('资料中缺少 3 项'); expect(body()).toContain('期望薪资、民族、政治面貌');
});

it('没收过：换的是资料里的那份；收过：只换这个岗位的，能恢复默认', async () => {
  const file = await saveResumeFile(new File(['x'], '原来的.pdf'));
  await writeProfile({ ...eng, resumes: { ...eng.resumes, zh: { ...eng.resumes.zh!, file } } });
  await show(); expect(body()).toContain('原来的.pdf'); await pick('新的.pdf');
  expect((await readProfile()).resumes.zh!.file!.name).toBe('新的.pdf'); expect(body()).toContain('之后的网申都使用这份');
  await act(async () => { await writeJobs([job()]); }); await wait(20); await pick('专用.pdf');
  expect((await readJobs())[0]!.resumeFile!.name).toBe('专用.pdf'); expect((await readProfile()).resumes.zh!.file!.name).toBe('新的.pdf'); expect(body()).toContain('仅用于此岗位');
  await click('恢复默认'); expect((await readJobs())[0]!.resumeFile).toBeUndefined(); expect(body()).toContain('新的.pdf');
});

it('传过以后又换了文件：说清网页上还是旧的', async () => {
  const file = await saveResumeFile(new File(['x'], '原来的.pdf'));
  await writeProfile({ ...eng, resumes: { ...eng.resumes, zh: { ...eng.resumes.zh!, file } } });
  pages[7]!.push({ fieldToken: 'u', label: '简历', tag: 'file' }); await show(); await click('自动填写这一页');
  expect(body()).toContain('已上传'); await click('再填一次'); expect(body()).toContain('已填好'); expect(body()).toContain('已上传');
  await pick('新的.pdf'); expect(body()).toContain('网页上仍是更换前的文件');
});

it('交完表跳到没有表单的页面：还能标记为已投递', async () => {
  await writeJobs([job({ applyUrl: 'https://jobs.example.com/apply' })]); await rememberApplyTab('one', 7);
  await show(); urls[7] = 'https://jobs.example.com/done'; pages[7] = []; await reopen();
  await wait(3800); expect(body()).toContain('没有可自动填写的框'); expect(find('标记为已投递')).toBeTruthy();
}, 10_000);

it('填的时候切去别的标签页：填完还是「已填好」，不会被填之前看到的样子冲掉', async () => {
  let go = () => {}; hold = new Promise(done => { go = done; });
  await show(); await click('自动填写这一页');
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  // 填的时候冒出新的一格，填完那一眼就和之前不一样了
  pages[7]!.push({ fieldToken: 'c', label: '手机' }, { fieldToken: 'd', label: '期望薪资' }, { fieldToken: 'e', label: '民族' }, { fieldToken: 'f', label: '籍贯' }, { fieldToken: 'g', label: '政治面貌' });
  pages[7]!.splice(0, 0, ...['x', 'y', 'z'].map(fieldToken => ({ fieldToken, label: '学历' }))); hold = null; go(); await wait(1300);
  expect(body()).toContain('已填好'); hidden.mockRestore(); await wait(1300); expect(body()).toContain('已填好');
});

it('从岗位打开的标签页后来去了别家网站：不再当成那个岗位', async () => {
  await writeJobs([job({ applyUrl: 'https://company.example.com/careers' })]); await rememberApplyTab('one', 7);
  await show(); expect(body()).toContain('虚构网申 7'); expect(body()).not.toContain('算法工程师');
});

it('断了以后那一页变成没有网申表的页：重试不说「已填好」', async () => {
  await fillSlot(7).write({ url: urls[7], state: { phase: 'filling', label: '', percent: 40, filled: 3 } });
  await show(); expect(body()).toContain('填写中断'); pages[7] = [{ fieldToken: 'x', label: '为什么想加入我们' }]; await click('重试');
  expect(body()).not.toContain('已填好');
});

it('断了以后自己填完、翻到下一页：不再停在「填写中断」', async () => {
  await fillSlot(7).write({ url: urls[7], state: { phase: 'filling', label: '', percent: 40, filled: 1 } });
  await show(); expect(body()).toContain('填写中断');
  pages[7] = [{ fieldToken: 'c', label: '姓名' }, { fieldToken: 'd', label: '邮箱' }]; await wait(1300);
  expect(find('自动填写这一页')).toBeTruthy();
});

it('传过以后再传没成功：不再写「已上传」', async () => {
  const file = await saveResumeFile(new File(['x'], '原来的.pdf'));
  await writeProfile({ ...eng, resumes: { ...eng.resumes, zh: { ...eng.resumes.zh!, file } } });
  pages[7]!.push({ fieldToken: 'u', label: '简历', tag: 'file' }); await show(); await click('自动填写这一页'); expect(body()).toContain('已上传');
  pages[7]!.at(-1)!.value = ''; const answer = vi.mocked(connection.ask).getMockImplementation()!;
  vi.mocked(connection.ask).mockImplementation(async (tab, frame, m) => m.type === 'UPLOAD_FILE' ? { type: 'FILL_RESULT', ok: false } : answer(tab, frame, m));
  await click('再填一次'); expect(body()).toContain('未确认上传成功'); expect(body()).not.toContain('已上传');
});

it('中文、英文简历分开两个框：两份都传了，不说网页上是旧的；岗位专用的用不上就不显示', async () => {
  const [zh, en, own] = await Promise.all(['中文.pdf', 'English.pdf', '专用.pdf'].map(name => saveResumeFile(new File(['x'], name))));
  await writeProfile({ ...eng, resumes: { zh: { ...eng.resumes.zh!, file: zh }, en: { ...eng.resumes.en!, file: en } } });
  await writeJobs([job({ resumeFile: own })]);
  pages[7]!.push({ fieldToken: 'u', label: '中文简历', tag: 'file', fileLang: 'zh' }, { fieldToken: 'v', label: '英文简历', tag: 'file', fileLang: 'en' });
  await show(); expect(body()).toContain('中文.pdf'); expect(body()).not.toContain('专用.pdf');
  await click('自动填写这一页'); expect(pages[7]!.slice(-2).map(one => one.value)).toEqual(['中文.pdf', 'English.pdf']);
  expect(body()).toContain('已上传'); expect(body()).not.toContain('更换前');
});

it('没有上传框的表填好后换简历：「已填好」和缺资料的提醒都还在', async () => {
  const file = await saveResumeFile(new File(['x'], '原来的.pdf'));
  await writeProfile({ ...eng, resumes: { ...eng.resumes, zh: { ...eng.resumes.zh!, file } } });
  pages[7]!.push({ fieldToken: 'c', label: '期望薪资' }); await show(); await click('自动填写这一页'); await pick('新的.pdf');
  expect(body()).toContain('新的.pdf'); expect(body()).toContain('已填好'); expect(body()).toContain('资料中缺少此项');
});
it('必填项还空着时不说「已填好」：列出是哪几项，在网页上补上就变', async () => {
  pages[7]!.push({ fieldToken: 'c', label: '应聘学科*', required: true } as never);
  await show(); await click('自动填写这一页'); await wait(1200);
  expect(body()).toContain('还有 1 个必填项未填'); expect(body()).toContain('应聘学科'); expect(body()).not.toContain('已填好');
  pages[7]![2]!.value = '数学'; await wait(1200); expect(body()).toContain('已填好');
});

it('有定稿：写明传的是定稿，经历照定稿、电话照最新的；定稿上印着旧电话时提醒，不拦', async () => {
  const draft = startDraft(pivot, 'zh'); const lines = draft.doc.sections.find(one => one.section === 'experience')!.items; const head = lines.find(one => one.kind === 'entry')!;
  const doc = setPaperText(draft.doc, { id: head.id, field: 'role' }, '定稿上的职位'); const resumeFile = await saveResumeFile(new File(['x'], '虚构_云杉智能.pdf'));
  const company = head.kind === 'entry' ? head.org : '';
  await writeProfile(pivot);
  await writeJobs([job({ resumeFile, resumeDraft: { ...draft, doc }, finalResume: { doc, basis: draft.basis, fileId: resumeFile.id, savedAt: '' } })]);
  pages[7] = [{ fieldToken: 'p', label: '手机号' }, ...[['c', '公司名称'], ['t', '职位名称']].map(([fieldToken, label]) => ({ fieldToken: fieldToken!, label: label!, section: 'internship', block: 1 })), { fieldToken: 'u', label: '简历', tag: 'file' }];
  await show(); expect(body()).toContain('虚构_云杉智能.pdf'); expect(body()).toContain('此岗位的定稿'); expect(body()).not.toContain('仍是旧');
  await act(async () => writeProfile({ ...pivot, fields: pivot.fields.map(one => one.section === 'basic' && one.key === 'phone' ? { ...one, value: '139-0000-0001' } : one) })); await wait(30);
  expect(body()).toContain('定稿上仍是旧电话'); expect(find('更新定稿上的电话')).toBeTruthy();
  await click('自动填写这一页'); expect(pages[7]!.map(box => box.value)).toEqual(['13900000001', company, '定稿上的职位', '虚构_云杉智能.pdf']); expect(body()).toContain('已上传'); expect(body()).not.toContain('仍是旧');
});

it('定稿上的时间缺月份：「去补充」打开改简历页，没有定稿才去我的资料', async () => {
  const draft = startDraft(pivot, 'zh'); const head = draft.doc.sections.find(one => one.section === 'experience')!.items.find(one => one.kind === 'entry')!;
  const doc = setPaperText(draft.doc, { id: head.id, field: 'date' }, '2025 – 2026'); const resumeFile = await saveResumeFile(new File(['x'], '定稿.pdf'));
  await writeProfile(pivot); const one = job({ resumeFile, finalResume: { doc, basis: draft.basis, fileId: resumeFile.id, savedAt: '' } }); await writeJobs([one]);
  pages[7] = [['c', '公司名称'], ['s', '开始时间']].map(([fieldToken, label]) => ({ fieldToken: fieldToken!, label: label!, section: 'internship', block: 1, ...(label === '开始时间' ? { inputType: 'month' } : {}) })) as never;
  await show(); await click('自动填写这一页'); expect(body()).toContain('起止时间缺少月份');
  await act(async () => document.querySelector<HTMLElement>('[aria-label^="去补充"]')!.click());
  const { url } = vi.mocked(fakeBrowser.tabs.create).mock.calls[0]![0]!; expect(url).toContain('tailor'); expect(url).toContain(one.id);
});
