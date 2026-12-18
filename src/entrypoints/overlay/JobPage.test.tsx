// @vitest-environment happy-dom
// 浮窗里一键收岗位、后台生成匹配度。岗位、人物都是虚构的；真网页在 scripts/try-job.mjs 里试
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { eng } from '../../../tests/fixtures/personas/eng';
import { NoResumeError, type EngineApi, type Job, type JobPageRead } from '../../contracts';
import { readJobs, writeJobs, writeProfile, writeSettings } from '../../storage';
import { rememberApplyTab } from '../../storage/apply-tabs';
import { runMatch } from '../../storage/match-run';
import type { PanelConnection } from './connection';
import { matchFixture } from '../../../tests/fixtures/match';
import { jobOnPage } from './usePage';
import { Overlay } from './Overlay';

const JD = '岗位职责\n负责园区导览机器人的语音识别服务，把识别延迟压到可用范围\n任职要求\n熟悉 Python，做过语音或文本方向的课程项目';
const OTHER = '岗位职责\n负责渡轮班次的需求预测，每周更新一次\n任职要求\n熟悉 SQL，能说明预测为什么不准，愿意和调度员一起复盘';
const nothing: JobPageRead = { jd: null, role: '', company: '', selection: '', jobLike: false, blank: false };
let host: HTMLDivElement; let root: Root; let url: string;
/** 各个框架里读到什么，0 是最外层 */
let reads: Record<number, JobPageRead>; let form: boolean;
const buildMatch = vi.fn<EngineApi['buildMatch']>(); const created = vi.fn(async (_tab: { url: string }) => ({}));
const connection = {
  frames: async () => Object.keys(reads).map(Number), readJob: async (_tab: number, frame: number) => reads[frame] ?? null,
  ask: async () => form ? { type: 'FORM_SCANNED', scan: { adders: [], fields: ['邮箱', '姓名'].map(label => ({ fieldToken: label, label, placeholder: '', name: '', tag: 'input', inputType: 'text', maxLength: null, options: null, section: null, block: 0, value: '' })) } } : null,
} as unknown as PanelConnection;
const wait = (ms = 30) => act(async () => { await new Promise(done => setTimeout(done, ms)); });
const show = async () => { await act(async () => { root.render(<Overlay tabId={7} connection={connection} />); }); await wait(); };
const reopen = async () => { act(() => root.unmount()); root = createRoot(host); await show(); };
const body = () => host.querySelector('.popb')!.textContent!;
const find = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('button, a')].find(one => one.textContent === text || one.getAttribute('aria-label') === text)!;
const click = async (text: string) => { await act(async () => { find(text).click(); }); await wait(); };
const job = (extra: Partial<Job> = {}) => ({ id: 'one', company: '星野科技', role: '语音算法工程师', lang: 'zh', stage: 'collected', createdAt: '2026-12-01T00:00:00Z', interviewNotes: [], jd: { id: 'jd:one', kind: 'jd', lang: 'zh', text: JD, url: 'https://jobs.example.com/7' }, ...extra }) as Job;
const result = { company: '星野科技', role: '语音算法工程师', summary: matchFixture() };

beforeEach(async () => {
  fakeBrowser.reset(); created.mockClear(); buildMatch.mockReset().mockResolvedValue(result); form = false;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  url = 'https://jobs.example.com/7'; reads = { 0: { ...nothing, jd: JD, jobLike: true } };
  // 后台：收到消息马上回话，自己接着跑
  Object.assign(fakeBrowser.runtime, { sendMessage: vi.fn(async (m: { type: string; jobId: string }) => { if (m.type === 'MATCH_RUN') void runMatch(m.jobId, () => ({ buildMatch }) as unknown as EngineApi); }) });
  Object.assign(fakeBrowser.tabs, {
    get: vi.fn(async () => ({ id: 7, url, title: '加入星野' })), create: created, getZoom: vi.fn(async () => 1), onZoomChange: { addListener() {}, removeListener() {} },
    sendMessage: vi.fn(async (_id: number, m: { type: string }) => m.type === 'GET_PAGE_LANG' ? { type: 'PAGE_LANG', url, lang: { lang: 'zh', confidence: 'high' } } : undefined),
  });
  await writeProfile(eng); await writeSettings({ apiKey: 'fixture-only' });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('点一下就收进来，接着出匹配度；能去看详情、改简历', async () => {
  await show(); expect(body()).toContain('加入星野'); expect(body()).not.toContain('星野科技');
  await click('收进我的投递');
  expect((await readJobs())[0]).toMatchObject({ company: '星野科技', stage: 'collected', jd: { text: JD, url, lang: 'zh' }, match: { version: 2 } });
  expect(body()).toContain('语音算法工程师'); expect(body()).toContain('已加入「待投递」'); expect(host.querySelectorAll('[role=meter]')).toHaveLength(4);
  await click('查看详情'); await click('改简历');
  const id = (await readJobs())[0]!.id; expect(created.mock.calls.map(call => call[0].url.split('#')[1])).toEqual([`job/${id}`, `tailor/${id}`]);
});
it('网页自己写明了岗位名、公司名：收之前就显示，收的时候存下来', async () => {
  reads[0] = { ...reads[0]!, role: '语音算法工程师（校招）', company: '星野科技有限公司' }; await show();
  expect(body()).toContain('语音算法工程师（校招）'); expect(body()).toContain('星野科技有限公司');
  await click('收进我的投递'); expect((await readJobs())[0]).toMatchObject({ role: '语音算法工程师（校招）', company: '星野科技有限公司' });
});
it('生成中关掉再打开：还在生成，好了能看到，只调用一次；连点不多收', async () => {
  let finish!: () => void; buildMatch.mockImplementationOnce(() => new Promise(ok => { finish = () => ok(result); }));
  await show(); await act(async () => { find('收进我的投递').click(); find('收进我的投递').click(); }); await wait();
  expect(body()).toContain('正在分析匹配度'); await reopen(); expect(body()).toContain('正在分析匹配度');
  finish(); await wait(); expect(body()).toContain('已加入「待投递」'); expect(host.querySelector('.pmt')).not.toBeNull();
  expect(buildMatch).toHaveBeenCalledTimes(1); expect(await readJobs()).toHaveLength(1);
});
it('没有 key、没有简历：岗位照样收进来，各有下一步；补上以后能接着生成', async () => {
  await writeSettings({ apiKey: null }); await show(); await click('收进我的投递');
  expect(await readJobs()).toHaveLength(1); expect(body()).toContain('填写 API key'); expect(find('前往设置')).toBeTruthy();
  await act(async () => { await writeProfile({ ...eng, resumes: {}, fields: [] }); await writeSettings({ apiKey: 'fixture-only' }); }); await wait();
  buildMatch.mockRejectedValueOnce(new NoResumeError()); await click('生成匹配度'); expect(body()).toContain('导入简历'); await click('去导入'); expect(created.mock.lastCall![0].url).toContain('#resume');
  await act(async () => { await writeProfile(eng); }); await wait(); await click('生成匹配度'); expect(host.querySelector('.pmt')).not.toBeNull();
});
it('断网能重试；中断了也能重试', async () => {
  buildMatch.mockRejectedValueOnce(new Error('无法连接 Claude，请检查网络')); await show(); await click('收进我的投递');
  expect(await readJobs()).toHaveLength(1); expect(body()).toContain('无法连接 Claude'); await click('重试'); expect(host.querySelector('.pmt')).not.toBeNull();
  await writeJobs([job()]); await fakeBrowser.storage.session.set({ 'matchRun:one': { problem: null } }); await reopen(); expect(body()).toContain('生成中断，请重试。');
});
it('收过的岗位页直接显示现有结果；同一个网址换了岗位，按没收过的算', async () => {
  await writeJobs([job({ match: matchFixture() })]); await show(); expect(host.querySelector('.pmt')).not.toBeNull(); expect(find('收进我的投递')).toBeUndefined();
  reads[0] = { ...reads[0]!, jd: OTHER }; await reopen(); expect(find('收进我的投递')).toBeTruthy();
});
it('取不准：不给收，提示选中；选中以后收的是选中的那段', async () => {
  reads[0] = { ...nothing, jobLike: true }; await show(); expect(body()).toContain('选中岗位描述'); expect(find('收进我的投递').disabled).toBe(true);
  reads[0] = { ...reads[0]!, selection: OTHER }; await reopen(); expect(body()).toContain(`已选中 ${OTHER.length} 字`);
  await click('收进我的投递'); expect((await readJobs())[0]?.jd.text).toBe(OTHER);
});
it('一页两个岗位：收了甲，再选中乙也能收；选回甲显示甲', async () => {
  reads[0] = { ...nothing, jobLike: true, selection: JD }; await show(); await click('收进我的投递'); expect(find('收进我的投递')).toBeUndefined();
  buildMatch.mockResolvedValueOnce({ ...result, role: '需求预测工程师' });
  reads[0] = { ...reads[0]!, selection: OTHER }; await reopen(); await click('收进我的投递');
  expect((await readJobs()).map(one => one.jd.text).sort()).toEqual([JD, OTHER].sort()); expect(body()).toContain('需求预测工程师');
  reads[0] = { ...reads[0]!, selection: JD }; await reopen(); expect(body()).toContain('语音算法工程师'); expect(find('收进我的投递')).toBeUndefined();
});
it('投递页和收进来的描述不是同一种语言：还认得是这个岗位', async () => {
  await writeJobs([job()]); await rememberApplyTab('one', 7); url = 'https://jobs.example.com/7/apply'; form = true;
  reads[0] = { ...reads[0]!, jd: 'Responsibilities\nOwn the speech recognition service for our campus guide robots\nRequirements\nComfortable with Python and evaluation work' };
  await show(); expect(body()).toContain('语音算法工程师');
});
it('网址像单个岗位页、内容却读不到：提示选中，不显示无关内容', async () => {
  reads[0] = nothing; url = 'https://jobs.example.com/zh-cn/details/200412345-0351/engineer'; await show(); expect(body()).toContain('未能自动读取');
});
it('别的网页上选中一段，也能收；不选就还是平时的内容', async () => {
  reads[0] = nothing; await show(); expect(find('收进我的投递')).toBeUndefined(); expect(body()).toContain('查询新岗位');
  reads[0] = { ...nothing, selection: JD }; await reopen(); await click('收进我的投递'); expect((await readJobs())[0]?.jd.text).toBe(JD);
});
it('岗位描述在嵌进来的框架里也读得到；两个框架各有一份就不替用户选', async () => {
  reads = { 0: nothing, 4: { ...nothing, jd: JD, jobLike: true } }; await show(); expect(find('收进我的投递').disabled).toBe(false);
  reads[5] = { ...nothing, jd: OTHER, jobLike: true }; await reopen(); expect(find('收进我的投递').disabled).toBe(true);
});
it('能看取到了什么、能改；改完原来的分数作废，要重新生成', async () => {
  await writeJobs([job({ match: matchFixture() })]); await show(); await click('查看岗位描述');
  const box = host.querySelector('textarea')!; expect(box.value).toBe(JD);
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, `${JD}\n加分项：写过测试`); box.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(body()).toContain('保存后需重新生成匹配度'); await click('保存');
  const saved = (await readJobs())[0]!; expect(saved.jd.text).toContain('加分项'); expect(saved.match).toBeUndefined(); expect(saved.jdRead).toBe(JD); expect(find('生成匹配度')).toBeTruthy(); expect(buildMatch).not.toHaveBeenCalled();
});
it('网申表和岗位描述在同一页：多一行能收，收完那一行显示匹配度', async () => {
  form = true; await show(); expect(body()).toContain('自动填写这一页'); await click('收进我的投递');
  expect(body()).toContain('自动填写这一页'); expect(body()).toContain(`匹配度${75}，`); expect(body()).toContain('星野科技，待投递');
});
it('网申表和岗位描述在同一页、还没导入简历：也能先收', async () => {
  form = true; await writeProfile({ resumes: {}, fields: [], thoughts: [], deepNotes: [] }); buildMatch.mockRejectedValueOnce(new NoResumeError());
  await show(); expect(body()).toContain('用于自动填写网申'); await click('收进我的投递'); expect(await readJobs()).toHaveLength(1); expect(body()).toContain('尚未导入简历');
});
it('在从岗位甲打开的标签页里看另一个岗位：不当成甲', async () => {
  await writeJobs([job()]); await rememberApplyTab('one', 7); url = 'https://jobs.example.com/8'; reads[0] = { ...reads[0]!, jd: OTHER }; form = true;
  await show(); expect(body()).not.toContain('语音算法工程师'); expect(find('收进我的投递')).toBeTruthy();
});
it('两个岗位的投递链接一样：从哪个岗位打开的标签页，就算哪个', () => {
  const at = (id: string) => job({ id, applyUrl: 'https://jobs.example.com/apply' });
  const page = { url: 'https://jobs.example.com/apply?step=2', title: '' };
  expect(jobOnPage([at('aa'), at('bb')], page, 7, { bb: 7 })?.id).toBe('bb');
  expect(jobOnPage([at('aa'), at('bb')], page, 7, { bb: 8 })?.id).toBe('aa');
  // 网址更具体的那个仍然优先：在这个标签页里翻到了另一个岗位的投递页
  expect(jobOnPage([job({ id: 'aa', applyUrl: 'https://jobs.example.com/apply/12' }), job({ id: 'bb', applyUrl: 'https://jobs.example.com/apply' })], { url: 'https://jobs.example.com/apply/12', title: '' }, 7, { bb: 7 })?.id).toBe('aa');
});
it('甲在投递页上收的，乙的投递链接也是这一页：从乙打开的标签页、页面上没有描述，算乙（复审发现）', async () => {
  const apply = 'https://jobs.example.com/apply';
  await writeJobs([job({ id: 'aa', role: '语音算法工程师', jd: { ...job().jd, url: apply } }), job({ id: 'bb', role: '渡轮调度分析师', createdAt: '2026-11-01T00:00:00Z', jd: { ...job().jd, text: OTHER, url: 'https://jobs.example.com/b' }, applyUrl: apply })]);
  await rememberApplyTab('bb', 7); url = apply; reads[0] = { ...nothing }; form = true;
  await show(); expect(body()).toContain('渡轮调度分析师'); expect(body()).not.toContain('语音算法工程师');
});
it('Moka 的岗位编号在 # 后面：同一家公司收了两个，不认错', () => {
  const moka = (id: string) => job({ id, jd: { ...job().jd, url: `https://moka.example.com/apply/x/1#/job/${id}` } });
  const page = (hash: string) => ({ url: `https://moka.example.com/apply/x/1${hash}`, title: '' });
  expect(jobOnPage([moka('aa'), moka('bb')], page('#/job/aa/apply'), 7, {})?.id).toBe('aa');
  expect(jobOnPage([moka('aa')], page('#/job/cc/apply'), 7, { aa: 7 })).toBeUndefined();
});
