// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { FORM_GROUPS, POLITICAL_OPTIONS } from './FormInfoPanel';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { jobFromSelection } from '../sidepanel/model';
import { matchFixture } from '../sidepanel/match.test-fixtures';
import { App } from './App';
import { readJobs, readProfile, writeProfile, writeJobs, readSettings, writeSettings } from '../../storage';
import { algo } from '../../../tests/fixtures/personas/algo';
import { eng } from '../../../tests/fixtures/personas/eng';
import {
  addInterviewNote, backupSummary, changeDecision, findingKey, FORM_INFO_KEYS, FORM_INFO_LABELS, makeBackup,
  managerHash, mockInterviewPrompt, NoResumeError, parseBackup, prepSentenceId, prepVersionSentenceId, profileToSources, progressOf,
  setChangeDecision, sourceId, STORAGE_KEYS, summaryText,
  type AnswerVersion, type Job, type EngineApi, type InterviewPack, type InterviewQuestion, type Profile, type ProfileField, type SourcedSentence, type TailoringResult,
} from '../../contracts';

let host: HTMLDivElement;
let root: Root;
const engineFactory = vi.fn(() => engine);
const engine: EngineApi = {
  buildInterviewPack: vi.fn(), buildTailoring: vi.fn(), buildOpenAnswer: vi.fn(), extractResumeText: vi.fn(async () => ({ ...eng.resumes.zh!, origin: 'pdf' as const, fileName: 'fixture.pdf', warnings: ['PDF 的文字顺序可能乱，请逐项核对'] })),
  splitFields: vi.fn(async () => [eng.fields[0]!]),
  buildMatch: vi.fn(async () => { throw new Error('不应调用'); }), scoreRadarBatch: vi.fn(),
};
function button(text: string) {
  const result = [...host.querySelectorAll('button')].find(b => b.textContent === text);
  if (!result) throw new Error(`没有按钮：${text}`);
  return result;
}
async function click(text: string) { await act(async () => { button(text).click(); }); }
async function clickElement(selector: string) {
  const element = host.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`没有元素：${selector}`);
  await act(async () => element.click());
}
function mockResumeFile(format: 'pdf' | 'docx', read = async () => new ArrayBuffer(0)) {
  const input = host.querySelector<HTMLInputElement>('input[type=file]')!;
  const file = new File([eng.resumes.zh!.text], `fixture.${format}`);
  Object.defineProperty(file, 'arrayBuffer', { value: read });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  return () => act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
}
async function input(label: string, value: string) {
  const element = ([...host.querySelectorAll<HTMLInputElement>('input,textarea,select')].find(e => e.getAttribute('aria-label') === label) ?? [...host.querySelectorAll('label')].find(e => (e.firstElementChild?.tagName === 'SPAN' ? e.firstElementChild.textContent : [...e.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join('')) === label)?.querySelector('input,textarea,select')) as HTMLInputElement;
  if (!element) throw new Error(`没有输入框：${label}`);
  await act(async () => {
    element.focus();
    const prototype = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : element.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}
async function panel(label: string) {
  const nav = host.querySelector(`nav button[aria-label="${label}"]`) as HTMLButtonElement;
  await act(async () => nav.click());
}
async function render() { await act(async () => { root.render(<App engineFactory={engineFactory} />); }); }
async function mount(selected = '简历') { await render(); await panel(selected); }
async function hash(value: string) {
  await act(async () => {
    window.history.replaceState(null, '', value);
    window.dispatchEvent(new Event('hashchange'));
  });
}
beforeEach(() => {
  fakeBrowser.reset(); window.confirm = vi.fn(() => true); vi.clearAllMocks();
  window.history.replaceState(null, '', '/manager.html');
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('管理页交互', () => {
  it('网申常用资料按交接单顺序显示，旧资料为空，输入自动保存，清空删除 key', async () => {
    await writeProfile(eng); await mount('网申常用资料');
    const section = host.querySelector('section[aria-label="网申常用资料"]')!;
    const readLabels = [...section.querySelectorAll('.form-read-item small')];
    expect(readLabels.map(label => label.textContent)).toEqual(FORM_INFO_KEYS.map(key => FORM_INFO_LABELS[key].label));
    expect(section.querySelectorAll('input,select')).toHaveLength(0);
    for (const group of FORM_GROUPS) {
      await clickElement(`[aria-label="编辑${group.title}"]`);
      const controls = [...section.querySelectorAll<HTMLInputElement>('input,select')];
      expect(controls.map(item => item.getAttribute('data-form-key'))).toEqual(group.keys);
      expect(controls.every(item => item.value === '')).toBe(true);
      expect([...section.querySelectorAll('input')].map(item => item.placeholder)).toEqual(group.keys.filter(key => key !== 'gender' && key !== 'politicalStatus').map(key => FORM_INFO_LABELS[key].placeholder));
      await click('好了');
    }
    await clickElement('[aria-label="编辑个人信息"]');
    await input(FORM_INFO_LABELS.firstName.label, 'Yu');
    await input(FORM_INFO_LABELS.lastName.label, 'Zhou');
    expect((await readProfile()).formInfo).toMatchObject({ firstName: 'Yu', lastName: 'Zhou' });
    await input(FORM_INFO_LABELS.firstName.label, ''); await input(FORM_INFO_LABELS.lastName.label, '');
    await input(FORM_INFO_LABELS.gender.label, '女');
    expect((await readProfile()).formInfo).toEqual({ gender: '女' });
    await clickElement('[aria-label="编辑链接"]');
    await input(FORM_INFO_LABELS.linkedin.label, 'https://example.com/profile');
    await clickElement('[aria-label="编辑个人信息"]');
    await input(FORM_INFO_LABELS.gender.label, '');
    expect((await readProfile()).formInfo).toEqual({ linkedin: 'https://example.com/profile' });
    expect(host.querySelector('.mg-main')?.textContent).not.toContain('已保存');
    await act(async () => root.unmount()); root = createRoot(host); await mount('网申常用资料');
    await clickElement('[aria-label="编辑链接"]');
    const link = [...host.querySelectorAll('input')].find(i => i.placeholder === FORM_INFO_LABELS.linkedin.placeholder);
    expect(link?.value).toBe('https://example.com/profile');
  });
  it('检查 key 格式，保存后清空密码框并只展示掩码，重载也不回显', async () => {
    await mount('API key'); await click('保存 key');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('格式不正确');
    expect((await readSettings()).apiKey).toBeNull();
    const dummyKey = ['sk-ant-', 'x'.repeat(24)].join('');
    await input('Claude API key', dummyKey); await click('保存 key');
    expect((await readSettings()).apiKey).toBe(dummyKey);
    expect(host.querySelector('output')?.textContent).toBe('sk-ant-****');
    expect(host.querySelector('input[type=password]')).toBeNull();
    await act(async () => root.unmount()); root = createRoot(host); await mount('API key');
    expect(host.textContent).not.toContain(dummyKey);
    await click('更换 key'); expect((host.querySelector('input[type=password]') as HTMLInputElement).value).toBe('');
  });
  it('粘贴后自动拆字段并可引用，编辑自动保存且不改旧 confirmed，重新识别简历清除手改标记', async () => {
    await writeSettings({ apiKey: 'fixture-only' });
    await mount(); await input('粘贴中文原文', eng.resumes.zh!.text);
    await click('使用这份原文');
    expect(engineFactory).toHaveBeenLastCalledWith({ apiKey: 'fixture-only' });
    expect(engine.splitFields).toHaveBeenCalledOnce();
    expect(engine.splitFields).toHaveBeenCalledWith(expect.objectContaining({ text: eng.resumes.zh!.text }));
    expect(host.textContent).toContain('已识别 1 项内容，请逐项核对');
    expect(host.querySelector('input[type=checkbox]')).toBeNull();
    const originalConfirmed = (await readProfile()).fields[0]?.confirmed;
    expect(profileToSources(await readProfile())).toContainEqual(expect.objectContaining({ text: eng.fields[0]!.value, kind: 'profile_field' }));
    expect(host.querySelector('.resume-sheet input')).toBeNull();
    await clickElement('.resume-read');
    await input('姓名', '简历不存在的名字');
    expect((await readProfile()).fields[0]).toMatchObject({ value: '简历不存在的名字', userEdited: true });
    expect((await readProfile()).fields[0]?.confirmed).toBe(originalConfirmed);
    expect(host.textContent).toContain('已手动修改');
    expect(host.querySelector('.quote blockquote')?.textContent).toContain(eng.fields[0]!.quote);
    expect(profileToSources(await readProfile())).toContainEqual(expect.objectContaining({ kind: 'profile_field', text: '简历不存在的名字' }));
    await act(async () => root.unmount()); root = createRoot(host); await mount();
    await clickElement('.resume-read');
    expect(host.querySelector('input[type=checkbox]')).toBeNull();
    expect(host.textContent).toContain('已手动修改');
    await clickElement('.resume-record > summary');
    await click('重新识别简历');
    expect(host.textContent).not.toContain('已手动修改');
    expect((await readProfile()).fields[0]?.userEdited).toBeUndefined();
  });
  it('旧 confirmed 不影响界面和引用，无勾选框或待确认样式', async () => {
    await writeProfile({ ...eng, fields: [{ ...eng.fields[0]!, confirmed: false }] });
    await mount();
    expect(host.querySelector('input[type=checkbox]')).toBeNull();
    expect(host.querySelector('.pending')).toBeNull();
    expect(host.textContent).not.toContain('待确认');
    expect(profileToSources(await readProfile())).toContainEqual(expect.objectContaining({ text: eng.fields[0]!.value }));
    await clickElement('.resume-read');
    await input('姓名', eng.fields[0]!.value + '（手改）');
    expect((await readProfile()).fields[0]?.confirmed).toBe(false);
    expect(host.textContent).toContain('已手动修改');
  });
  it('另一个管理页改了资料：这边跟着变，在这边再改也不会把那边的盖掉', async () => {
    await writeProfile(eng); await mount(); await clickElement('.resume-read');
    const elsewhere = { ...eng, thoughts: [...eng.thoughts, { id: 'elsewhere', lang: 'zh' as const, topic: 'strength' as const, title: '', text: '另一页写的虚构答案' }] };
    await act(async () => { await writeProfile(elsewhere); });
    await input('姓名', '虚构新名字');
    const stored = await readProfile();
    expect(stored.fields[0]?.value).toBe('虚构新名字');
    expect(stored.thoughts.map(t => t.id)).toContain('elsewhere');
  });
  it('两个管理页从同一份资料出发、这边还没收到通知就改：两处都留下；改回原样也算数', async () => {
    await writeProfile(eng); await mount(); await clickElement('.resume-read');
    const set = fakeBrowser.storage.local.set.bind(fakeBrowser.storage.local);
    // 另一页抢在这一页前面存好，这一页的画面还是旧的
    const elsewhere = { ...eng, thoughts: [...eng.thoughts, { id: 'elsewhere', lang: 'zh' as const, topic: 'strength' as const, title: '', text: '另一页写的虚构答案' }] };
    const field = [...host.querySelectorAll('input')].find(el => el.getAttribute('aria-label') === '姓名')!;
    await act(async () => {
      const other = set({ profile: elsewhere });
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(field, '虚构新名字'); field.dispatchEvent(new Event('input', { bubbles: true }));
      await other;
    });
    let stored = await readProfile();
    expect(stored.fields[0]?.value).toBe('虚构新名字');
    expect(stored.thoughts.map(t => t.id)).toContain('elsewhere');
    await input('姓名', eng.fields[0]!.value);
    stored = await readProfile();
    expect(stored.fields[0]?.value).toBe(eng.fields[0]!.value);
    expect(stored.thoughts.map(t => t.id)).toContain('elsewhere');
  });
  it('未保存 key 时在导入前提醒，仍自动保存粘贴原文并显示导入时间', async () => {
    await mount();
    expect(host.querySelector('.resume-panel > .note')?.textContent).toContain('请先填写 API key');
    expect(engine.splitFields).not.toHaveBeenCalled();
    expect([...host.querySelectorAll('button')].some(b => b.textContent === '保存资料')).toBe(false);
    await input('粘贴中文原文', eng.resumes.zh!.text); await click('使用这份原文');
    const stored = await readProfile();
    expect(stored.resumes.zh?.text).toBe(eng.resumes.zh!.text);
    expect(engine.splitFields).not.toHaveBeenCalled();
    expect(host.querySelector('.resume-sheet [role=alert]')?.textContent).toContain('请先填写 API key');
    expect(host.querySelector<HTMLDetailsElement>('.resume-record')?.open).toBe(false);
    expect(host.querySelector('.resume-record > summary')?.textContent).toBe('导入记录');
    await clickElement('.resume-record > summary');
    expect(host.querySelector<HTMLDetailsElement>('.resume-record')?.open).toBe(true);
    expect(host.querySelector('.resume-card b')?.textContent).toBe('粘贴文字');
    expect(host.querySelector('.resume-card .caption')?.textContent).toContain('导入于');
    expect(host.querySelector('.resume-card time')?.getAttribute('datetime')).toBe(stored.resumes.zh?.importedAt);
  });
  it('简历删除需确认，删除中文简历及中文字段，保留英文和 shared；换一份触发上传', async () => {
    await writeProfile(eng); await mount();
    const fileInput = host.querySelector('input[type=file]') as HTMLInputElement;
    const picker = vi.spyOn(fileInput, 'click'); await click('重新导入简历'); expect(picker).toHaveBeenCalledOnce();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await clickElement('.resume-record > summary');
    await click('删除');
    expect(confirm).toHaveBeenCalledWith('删除中文简历将同时删除对应的中文内容，是否继续？');
    expect((await readProfile()).resumes.zh).toBeDefined();
    confirm.mockReturnValue(true); await click('删除');
    const stored = await readProfile();
    expect(stored.resumes.zh).toBeUndefined(); expect(stored.resumes.en).toEqual(eng.resumes.en);
    expect(stored.fields).toEqual(eng.fields.filter(f => f.lang !== 'zh'));
    expect(stored.fields.some(f => f.lang === 'shared')).toBe(true);
    expect(host.querySelector('.resume-card')?.textContent).toContain('还没导入中文简历');
  });
  it('开放题和深度履历的增删改、语言、归属保存后保留', async () => {
    await mount('开放题'); await click('＋ 添加开放题');
    expect(host.querySelector('[aria-label="题目"]')).toBeNull();
    await input('语言', 'en'); await input('主题', 'other');
    await input('题目', eng.thoughts[1]!.title); await input('答案', eng.thoughts[1]!.text);
    await panel('深度履历'); await click('＋ 添加项目 / 实习');
    await input('项目或实习名称', eng.deepNotes[0]!.title);
    await input('技术栈（用逗号分隔）', ' Go, , Redis ， Docker , ');
    await click('＋ 添加一件事'); await input('这件事是谁做的', 'team');
    await input('事情经过', eng.deepNotes[0]!.items[0]!.text);
    const profile = await readProfile();
    expect(profile.thoughts[0]).toMatchObject({ lang: 'en', topic: 'other', title: eng.thoughts[1]!.title, text: eng.thoughts[1]!.text });
    expect(profile.deepNotes[0]?.techStack).toEqual(['Go', 'Redis', 'Docker']);
    expect(profile.deepNotes[0]?.items[0]).toMatchObject({ ownership: 'team', text: eng.deepNotes[0]!.items[0]!.text });
    await click('删除这件事'); await click('删除项目 / 实习'); await panel('开放题'); await click('删除这道题');
    expect((await readProfile()).thoughts).toEqual([]); expect((await readProfile()).deepNotes).toEqual([]);
  });
  it('岗位列表按时间倒序，打开后只读查看 JD 和 v2 匹配度', async () => {
    const job: Job = {
      id: 'saved', company: '已保存公司', role: '已保存岗位', lang: 'zh', stage: 'collected', createdAt: '2026-11-19T00:00:00Z',
      jd: { id: sourceId.jd('saved'), kind: 'jd', lang: 'zh', text: '岗位完整原文：熟悉 TypeScript' },
      interviewNotes: [], confirmedFindings: [],
      findings: [], match: matchFixture({ jdSourceId: sourceId.jd('saved') }),
    };
    await writeJobs([{ ...job, id: 'older', company: '更早公司', createdAt: '2026-11-01T00:00:00Z' }, job]);
    await mount('我的投递');
    const section = host.querySelector('section[aria-label="我的投递"]')!;
    const rows = [...section.querySelectorAll('.job-open')];
    expect(rows.map(row => row.querySelector('strong')?.textContent)).toEqual(['已保存公司', '更早公司']);
    expect(section.querySelector('.pack-score')?.textContent).toBe('75');
    await act(async () => (rows[0] as HTMLButtonElement).click());
    expect(section.querySelector('.job-match')?.hasAttribute('open')).toBe(false);
    expect(section.querySelector('.match-score')?.textContent).toContain('合适');
    expect(section.querySelector('pre')?.textContent).toBe(job.jd.text);
    expect(section.querySelector('.company-match')?.textContent).toContain(matchFixture().overview);
    expect(section.querySelector('.match-score')?.textContent).toContain('75');
    expect(section.querySelectorAll('[role=meter]')).toHaveLength(4);
    expect(section.querySelector('.company-match')?.textContent).toContain(matchFixture().strengths[0]);
    expect(section.querySelectorAll('.job-detail input,.job-detail textarea')).toHaveLength(0);
    await clickElement('[aria-label="关闭岗位详情"]');
    expect(section.querySelectorAll('.job-open')).toHaveLength(2);
    await clickElement('.job-open');
    expect(engine.buildMatch).not.toHaveBeenCalled();
    const confirm = vi.spyOn(window, 'confirm');
    await click('删除这个岗位');
    expect((await readJobs()).map(p => p.company)).toEqual(['更早公司']);
    expect(section.querySelectorAll('.job-open')).toHaveLength(1);
    expect(confirm).not.toHaveBeenCalled();
  });
  it('别处新增或更新岗位自动显示，删除正打开的岗位后回到列表', async () => {
    await mount('我的投递');
    const saved = { ...jobFromSelection({ type: 'SELECTION_CAPTURED', text: '岗位原文', url: 'https://example.com/job', pageTitle: '', lang: { lang: 'zh', confidence: 'high' } }, 'zh', 'live', '2026-11-20T00:00:00Z'), company: '实时公司', match: matchFixture() };
    await act(async () => { await writeJobs([saved]); });
    const section = host.querySelector('section[aria-label="我的投递"]')!;
    expect(section.querySelector('.job-open')?.textContent).toContain('实时公司');
    await clickElement('.job-open');
    await act(async () => { await writeJobs([{ ...saved, company: '更新公司', match: matchFixture({ overview: '外部更新的总评' }) }]); });
    expect(section.textContent).toContain('更新公司'); expect(section.textContent).toContain('外部更新的总评');
    await act(async () => { await writeJobs([]); });
    expect(section.querySelector('.job-detail')).toBeNull();
    expect(section.textContent).toContain('还没有收进来的岗位');
  });
  it('管理页共用语言冲突提醒，确认后只更新岗位和 JD 的语言', async () => {
    const saved = { ...jobFromSelection({ type: 'SELECTION_CAPTURED', text: '请投递英文简历', url: 'https://example.com/job', pageTitle: '', lang: { lang: 'zh', confidence: 'high' } }, 'zh', 'language', '2026-11-20T00:00:00Z'), company: '语言要求公司', match: matchFixture({ langRequirement: { lang: 'en', quote: '请投递英文简历' } }) };
    await writeJobs([saved]); await mount('我的投递');
    const section = host.querySelector('section[aria-label="我的投递"]')!;
    await clickElement('.job-open');
    expect(section.querySelector('.match-language-reminder')?.textContent).toContain('岗位描述提到需要英文简历');
    await click('改用英文简历');
    expect((await readJobs())[0]).toMatchObject({ lang: 'en', jd: { lang: 'en' }, match: saved.match });
    expect(section.querySelector('.match-language-reminder')).toBeNull();
    expect(engine.buildMatch).not.toHaveBeenCalled();
  });
  it('上传后先读取并保存原文，再自动拆字段到简历纸；读取失败时保留上次资料', async () => {
    await writeProfile(eng); await writeSettings({ apiKey: 'fixture-upload-only' }); await mount();
    const reading = Promise.withResolvers<ArrayBuffer>();
    const splitting = Promise.withResolvers<ProfileField[]>();
    const storedOnSplit = vi.fn();
    vi.mocked(engine.splitFields).mockImplementationOnce(async () => {
      storedOnSplit((await readProfile()).resumes.zh);
      return splitting.promise;
    });
    const upload = mockResumeFile('pdf', () => reading.promise);
    await upload();
    expect(host.querySelector('.resume-reimport')?.textContent).toBe('正在读取简历…');
    expect(engine.splitFields).not.toHaveBeenCalled();
    await act(async () => { reading.resolve(new ArrayBuffer(0)); });
    expect(engineFactory).toHaveBeenLastCalledWith({ apiKey: 'fixture-upload-only' });
    expect(engine.extractResumeText).toHaveBeenCalledWith({ data: expect.any(ArrayBuffer), fileName: 'fixture.pdf', lang: 'zh' });
    const resume = expect.objectContaining({ text: eng.resumes.zh!.text, fileName: 'fixture.pdf', origin: 'pdf' });
    expect(storedOnSplit).toHaveBeenCalledWith(resume);
    expect(engine.splitFields).toHaveBeenCalledExactlyOnceWith(resume);
    expect(host.querySelector('.resume-reimport')?.textContent).toBe('正在识别简历…');
    await act(async () => { splitting.resolve([eng.fields[0]!]); });
    expect(host.querySelector('.resume-sheet .resume-read')?.textContent).toContain(eng.fields[0]!.value);
    expect(host.textContent).toContain('已识别 1 项内容，请逐项核对');
    expect((await readProfile()).fields.filter(f => f.lang === 'zh' || f.lang === 'shared')).toEqual([eng.fields[0]!]);
    expect(host.querySelector('.warning')?.textContent).toContain('PDF 的文字顺序可能乱');
    expect(host.querySelector('pre')?.textContent).toBe(eng.resumes.zh!.text);
    vi.mocked(engine.extractResumeText).mockRejectedValueOnce(new Error('读取失败'));
    await upload();
    expect(host.querySelector('[role=alert]')?.textContent).toBe('读取失败');
    expect(host.querySelector('pre')?.textContent).toBe(eng.resumes.zh!.text);
    expect(engine.splitFields).toHaveBeenCalledTimes(1);
  });
  it('自动字段识别失败时保留已上传原文，在简历纸上显示原因并可直接重试', async () => {
    await writeSettings({ apiKey: 'fixture-upload-only' }); await mount();
    const resume = { ...eng.resumes.zh!, origin: 'docx' as const, fileName: 'fixture.docx' };
    vi.mocked(engine.extractResumeText).mockResolvedValueOnce(resume);
    vi.mocked(engine.splitFields).mockRejectedValueOnce(new Error('Claude 返回的简历内容格式不正确，请重试'));
    await mockResumeFile('docx')();
    expect((await readProfile()).resumes.zh).toEqual(resume);
    expect((await readProfile()).fields).toEqual([]);
    expect(host.querySelector('.resume-sheet .revision-text')?.textContent).toBe(resume.text);
    expect(host.querySelector('.resume-sheet [role=alert]')?.textContent).toBe('Claude 返回的简历内容格式不正确，请重试');
    expect(host.querySelector<HTMLDetailsElement>('.resume-record')?.open).toBe(false);
    const retry = host.querySelector<HTMLButtonElement>('.resume-sheet button')!;
    expect(retry.textContent).toBe('重新识别简历');
    await act(async () => { retry.click(); });
    expect(engine.extractResumeText).toHaveBeenCalledTimes(1);
    expect(engine.splitFields).toHaveBeenCalledTimes(2);
    expect(host.querySelector('.resume-sheet [role=alert]')).toBeNull();
    expect(host.querySelector('.resume-sheet .resume-read')?.textContent).toContain(eng.fields[0]!.value);
  });
  it('目录显示真实状态，并只呈现选中的一个面板', async () => {
    await writeProfile({ ...eng, fields: eng.fields.map((field, index) => ({ ...field, confirmed: index > 1 })), formInfo: { gender: '女', hukou: '上海' } });
    await writeSettings({ apiKey: 'fixture-state' });
    const job = jobFromSelection({ type: 'SELECTION_CAPTURED', text: '岗位', url: 'https://example.com', pageTitle: '', lang: { lang: 'zh', confidence: 'high' } }, 'zh', 'nav', '2026-11-21T00:00:00Z');
    await writeJobs([job]); await mount();
    const nav = host.querySelector('nav')!;
    expect([...nav.querySelectorAll('button')].map(button => button.textContent)).toEqual([
      '新岗位0', '我的投递1', '待投递1', '已投递0', '面试中0', '已结束0',
      expect.stringMatching(/^简历\d+ 处未填$/), '网申常用资料2 / 17', `开放题${eng.thoughts.length} 条`, `深度履历${eng.deepNotes.length} 段`, 'API key已保存', '新岗位设置查 3 家', '备份',
    ]);
    expect(host.querySelector('section[aria-label="简历"]')).not.toBeNull();
    expect(host.querySelector('section[aria-label="开放题"]')).toBeNull();
    await panel('开放题');
    expect(host.querySelector('section[aria-label="简历"]')).toBeNull();
    expect(host.querySelector('section[aria-label="开放题"]')).not.toBeNull();
    expect(host.textContent).toContain('数据仅存本机，自动保存');
    await act(async () => writeJobs([]));
    expect(nav.querySelector('[aria-label="我的投递"]')?.textContent).toBe('我的投递0');
  });

  it('首次打开显示两件事清单；填好 key 并导入简历后清单消失', async () => {
    await act(async () => root.render(<App engineFactory={engineFactory} />));
    expect(host.querySelector('[aria-label="开始使用清单"]')?.textContent).toContain('开始使用前，请完成两项设置');
    expect(host.querySelector('nav [aria-current=page]')?.getAttribute('aria-label')).toBe('API key');
    await input('Claude API key', 'sk-ant-' + 'x'.repeat(24)); await click('保存 key');
    expect(host.querySelector('[aria-label="开始使用清单"]')).not.toBeNull();
    await click('去导入');
    await input('粘贴中文原文', eng.resumes.zh!.text); await click('使用这份原文');
    expect(host.querySelector('[aria-label="开始使用清单"]')).toBeNull();
    await panel('API key'); await click('删除 key');
    expect((await readSettings()).apiKey).toBeNull();
    expect(host.querySelector('input[type=password]')).not.toBeNull();
    expect(host.querySelector('nav [aria-label="API key"]')?.textContent).toContain('未填');
  });

  it('中英文标签只显示各自字段，中英共用字段两边都有', async () => {
    await writeProfile(eng); await mount();
    const paper = () => host.querySelector('.resume-sheet')?.textContent;
    expect(paper()).toContain('周屿'); expect(paper()).not.toContain('Yu Zhou');
    expect(paper()).toContain('yu.zhou@example.com');
    expect(paper()).not.toContain('中英共用');
    await clickElement('.resume-read');
    expect(host.querySelectorAll('.resume-shared-note')).toHaveLength(1);
    expect(host.querySelector('.resume-shared-note')?.textContent).toBe('中英共用：邮箱');
    await click('英文版');
    expect(paper()).toContain('Yu Zhou'); expect(paper()).not.toContain('周屿');
    expect(paper()).toContain('yu.zhou@example.com');
    expect(host.querySelector('[role=tab][aria-selected=true]')?.textContent).toBe('英文版');
    await click('中文版');
    expect(paper()).toContain('周屿');
    expect(engine.splitFields).not.toHaveBeenCalled();
  });

  it('点虚线空项可在纸上补填，保存为本人提供的共用资料', async () => {
    await writeProfile(eng); await mount();
    expect(host.querySelector('.resume-sheet input')).toBeNull();
    await click('＋ 个人网站');
    await input('个人网站', 'https://example.com/portfolio');
    expect(host.querySelector('.quote')?.textContent).toContain('由你手动填写');
    expect((await readProfile()).fields.find(field => field.key === 'website')).toMatchObject({ value: 'https://example.com/portfolio', lang: 'shared', userEdited: true, quote: '' });
    await click('好了');
    expect(host.querySelector('.resume-sheet')?.textContent).toContain('已手动修改');
    await click('英文版');
    expect(host.querySelector('.resume-sheet')?.textContent).toContain('https://example.com/portfolio');
  });

  it('逐段选择教育经历，点进字段才显示该字段的原文出处', async () => {
    const education = [
      { id: 'zh.education.0.school', lang: 'zh' as const, section: 'education' as const, index: 0, key: 'school', value: '东川大学', quote: '东川大学 计算机科学与技术 硕士 2023.09 – 2026.06', confirmed: false },
      { id: 'zh.education.0.degree', lang: 'zh' as const, section: 'education' as const, index: 0, key: 'degree', value: '硕士', quote: '东川大学 计算机科学与技术 硕士 2023.09 – 2026.06', confirmed: true },
      { id: 'zh.education.1.school', lang: 'zh' as const, section: 'education' as const, index: 1, key: 'school', value: '东川大学', quote: '东川大学 软件工程 本科 2019.09 – 2023.06', confirmed: true },
      { id: 'zh.education.1.degree', lang: 'zh' as const, section: 'education' as const, index: 1, key: 'degree', value: '本科', quote: '东川大学 软件工程 本科 2019.09 – 2023.06', confirmed: true },
    ];
    await writeProfile({ ...algo, fields: [algo.fields[0]!, ...education] }); await mount();
    const entries = [...host.querySelectorAll<HTMLButtonElement>('.resume-read')];
    expect(entries.map(button => button.getAttribute('aria-label'))).toEqual(['编辑林知夏', '编辑东川大学，硕士', '编辑东川大学，本科']);
    expect(entries[1]?.textContent).not.toContain('待确认');
    expect(host.querySelector('.detail')).toBeNull();
    await act(async () => entries[1]!.click());
    expect(host.querySelector('.detail')?.textContent).toContain('东川大学，硕士');
    expect(host.querySelector('.detail [aria-label="姓名"]')).toBeNull();
    expect(host.querySelector('.quote blockquote')).toBeNull();
    const school = host.querySelector<HTMLInputElement>('.detail input[aria-label="学校"]')!;
    await act(async () => school.focus());
    expect(host.querySelector('.quote blockquote')?.textContent).toBe(education[0]!.quote);
    await act(async () => entries[2]!.click());
    expect(host.querySelector('.detail')?.textContent).toContain('东川大学，本科');
    expect(host.querySelector('.quote blockquote')).toBeNull();
    expect((host.querySelector('[aria-label="学历"]') as HTMLInputElement).value).toBe('本科');
  });

  it('常用资料的六个分组覆盖全部 17 个 key，每项只出现一次，政治面貌有五个选项', async () => {
    const keys = FORM_GROUPS.flatMap(group => group.keys);
    expect(keys).toEqual([...FORM_INFO_KEYS]);
    expect(new Set(keys).size).toBe(17);
    await mount('网申常用资料');
    const section = host.querySelector('section[aria-label="网申常用资料"]')!;
    expect([...section.querySelectorAll('[role=group]')].map(group => group.getAttribute('aria-label')))
      .toEqual(['个人信息', '籍贯户口', '求职意向', '成绩', '紧急联系人', '链接']);
    expect(section.querySelectorAll('.form-read-item')).toHaveLength(17);
    await clickElement('[aria-label="编辑个人信息"]');
    const politics = section.querySelector<HTMLSelectElement>('[aria-label="政治面貌"]')!;
    expect([...politics.options].filter(option => option.value).map(option => option.value)).toEqual([...POLITICAL_OPTIONS]);
    expect(section.querySelector<HTMLInputElement>('[aria-label="出生日期"]')?.type).toBe('month');
    await input('政治面貌', '中共预备党员');
    expect((await readProfile()).formInfo?.politicalStatus).toBe('中共预备党员');
    await input('政治面貌', '');
    expect((await readProfile()).formInfo).not.toHaveProperty('politicalStatus');
  });

  it('历史下拉值显示为额外选项，改其他字段与重载时都不会丢失', async () => {
    await writeProfile({ ...eng, formInfo: { gender: '暂不透露', politicalStatus: '民主党派成员' } });
    await mount('网申常用资料');
    await clickElement('[aria-label="编辑个人信息"]');
    const get = (label: string) => host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
    expect(get('性别').value).toBe('暂不透露');
    expect(get('政治面貌').selectedOptions[0]?.textContent).toBe('民主党派成员');
    await clickElement('[aria-label="编辑籍贯户口"]'); await input('籍贯', '浙江杭州');
    expect((await readProfile()).formInfo).toMatchObject({ gender: '暂不透露', politicalStatus: '民主党派成员', nativePlace: '浙江杭州' });
    await act(async () => root.unmount()); root = createRoot(host); await mount('网申常用资料');
    await clickElement('[aria-label="编辑个人信息"]');
    expect(get('政治面貌').value).toBe('民主党派成员');
    await input('性别', '女'); await input('政治面貌', '群众');
    expect((await readProfile()).formInfo).toMatchObject({ gender: '女', politicalStatus: '群众' });
  });

  it('出生日期旧格式保持原值并提示，改为有效年月后恢复 month，清空后删除 key', async () => {
    await writeProfile({ ...eng, formInfo: { birthDate: '2002年3月', availableFrom: '随时到岗' } });
    await mount('网申常用资料');
    expect(host.querySelector('[aria-label="求职意向"]')?.textContent).toContain('随时到岗');
    await clickElement('[aria-label="编辑个人信息"]');
    const birth = host.querySelector<HTMLInputElement>('input[aria-label="出生日期"]')!;
    expect(birth.type).toBe('text'); expect(birth.value).toBe('2002年3月');
    expect(birth.closest('label')?.textContent).toContain('旧格式，建议重选');
    expect((await readProfile()).formInfo?.birthDate).toBe('2002年3月');
    await input('民族', '汉族');
    expect((await readProfile()).formInfo?.birthDate).toBe('2002年3月');
    await input('出生日期', '2002-03');
    expect(host.querySelector<HTMLInputElement>('input[aria-label="出生日期"]')?.type).toBe('month');
    expect((await readProfile()).formInfo?.birthDate).toBe('2002-03');
    await input('出生日期', '');
    expect((await readProfile()).formInfo).not.toHaveProperty('birthDate');
  });

  it('开放题与深度履历用折叠摘要显示；展开后编辑不自动收起', async () => {
    await writeProfile(eng); await mount('开放题');
    const thought = host.querySelector<HTMLDetailsElement>('.profile-item')!;
    expect(thought.open).toBe(false);
    expect(thought.querySelector('summary')?.textContent).toContain(eng.thoughts[0]!.title);
    await act(async () => { thought.open = true; thought.dispatchEvent(new Event('toggle')); });
    await input('答案', '我想做把模型变成可靠产品的那一层。');
    expect(thought.open).toBe(true);
    await panel('深度履历');
    const deep = host.querySelector<HTMLDetailsElement>('.profile-item')!;
    expect(deep.open).toBe(false);
    expect(deep.querySelector('summary')?.textContent).toContain(`${eng.deepNotes[0]!.items.length} 件事`);
    expect(deep.querySelector('summary')?.textContent).toContain('Go、MySQL、Redis、Docker');
  });

  it('岗位列表显示投递中 N/3 和三格，详情按保存进度打勾', async () => {
    const base = jobFromSelection({ type: 'SELECTION_CAPTURED', text: '岗位原文', url: 'https://example.com/job', pageTitle: '', lang: { lang: 'zh', confidence: 'high' } }, 'zh', 'steps', '2026-11-21T00:00:00Z');
    await writeJobs([{ ...base, company: '进度公司', stage: 'applying', progress: { resume: 'skipped', applyOpenedAt: '2026-11-21T01:00:00Z' }, match: matchFixture() }]);
    await mount('我的投递');
    expect(host.querySelector('.job-row .pips')?.getAttribute('aria-label')).toBe('投递中 2/3');
    expect(host.querySelectorAll('.job-row .pips i')).toHaveLength(3);
    expect(host.querySelectorAll('.job-row .pips i.on')).toHaveLength(2);
    await clickElement('.job-open');
    const progress = host.querySelector('[aria-label="投递步骤"]')!;
    expect(progress.querySelectorAll('li')).toHaveLength(5);
    expect([...progress.querySelectorAll('[data-complete=true]')].map(step => step.textContent?.replace('✓', ''))).toEqual(['匹配', '改简历已跳过', '去投递']);
    expect(host.querySelector('.job-detail details')?.hasAttribute('open')).toBe(false);
  });

  it.each([
    { applyUrl: 'https://apply.example.com/form', jdUrl: 'https://jobs.example.com/position', expected: 'https://apply.example.com/form' },
    { applyUrl: undefined, jdUrl: 'https://jobs.example.com/position', expected: 'https://jobs.example.com/position' },
  ])('详情打开投递页优先 applyUrl，其次 jd.url，且不写进度：$expected', async ({ applyUrl, jdUrl, expected }) => {
    const base = jobFromSelection({ type: 'SELECTION_CAPTURED', text: '岗位原文', url: jdUrl, pageTitle: '', lang: { lang: 'zh', confidence: 'high' } }, 'zh', 'open', '2026-11-21T00:00:00Z');
    const saved = { ...base, applyUrl };
    await writeJobs([saved]); await mount('我的投递'); await clickElement('.job-open');
    const create = vi.spyOn(browser.tabs, 'create').mockResolvedValue(undefined);
    const open = button('打开投递页');
    await act(async () => open.click());
    expect(create).toHaveBeenCalledWith({ url: expected });
    expect((await readJobs())[0]).toEqual(saved);
    expect((await readJobs())[0]?.progress).toBeUndefined();
  });

  it.each([undefined, 'javascript:alert(1)'])('没有有效投递网址时禁用按钮并说明原因：%s', async url => {
    const saved: Job = { id: 'no-url', company: '无链接公司', role: '岗位', lang: 'zh', stage: 'collected', createdAt: '2026-11-21T00:00:00Z', jd: { id: sourceId.jd('no-url'), kind: 'jd', lang: 'zh', text: '岗位', url }, interviewNotes: [], findings: [], confirmedFindings: [] };
    await writeJobs([saved]); await mount('我的投递'); await clickElement('.job-open');
    const open = button('打开投递页');
    expect(open.disabled).toBe(true);
    expect(host.querySelector('.detail-actions')?.textContent).toContain(url ? '投递链接不是有效的 http / https 网址' : '还没有投递链接');
  });

});


it.each([
  ['basic', ['name', 'city', 'phone', 'email', 'github', 'website']],
  ['education', ['school', 'major', 'degree', 'gpa', 'start', 'end', 'courses']],
  ['experience', ['company', 'title', 'start', 'end', 'description']],
  ['project', ['name', 'role', 'start', 'end', 'link', 'description']],
] as const)('%s 字段不随模型顺序变化，短字段成对且长字段在后', async (section, keys) => {
  const fields: ProfileField[] = [...keys].reverse().map(key => ({
    id: `${section}.${key}`, section, index: 0, key, value: eng.fields[0]!.value,
    quote: eng.fields[0]!.quote, lang: ['phone', 'email', 'github', 'website', 'link'].includes(key) ? 'shared' : 'zh',
  }));
  await writeProfile({ ...eng, fields }); await mount(); await clickElement('.resume-read');
  const cards = [...host.querySelectorAll('.detail .field-card')];
  expect(cards.map(card => card.querySelector('input,textarea')?.id)).toEqual(keys.map(key => `field-${section}.${key}`));
  const longKeys = ['courses', 'description'];
  for (const [index, key] of keys.entries()) {
    const wide = longKeys.includes(key) || (section === 'project' && key === 'link');
    expect(cards[index]?.classList.contains('wide')).toBe(wide);
  }
});

it('只有一个短字段时占整行，不留半边空白', async () => {
  await writeProfile({ ...eng, fields: [eng.fields[0]!] }); await mount(); await clickElement('.resume-read');
  expect(host.querySelector('.detail .field-card')?.classList.contains('wide')).toBe(true);
});

it('多条获奖合在一项目录和一张卡，每条独立编辑保存并显示出处', async () => {
  const awards: ProfileField[] = [0, 1, 2].map(index => ({
    id: `award.${index}`, section: 'award', index, key: 'award', lang: 'zh',
    value: eng.fields[0]!.value, quote: eng.fields[0]!.quote,
  }));
  await writeProfile({ ...eng, fields: awards }); await mount();
  expect(host.querySelectorAll('.resume-read')).toHaveLength(1);
  expect(host.querySelector('.resume-read')?.getAttribute('aria-label')).toBe('编辑获奖情况 · 3 条');
  await clickElement('.resume-read');
  expect(host.querySelectorAll('.detail')).toHaveLength(1);
  expect(host.querySelector('.detail h3')?.textContent).toBe('获奖情况 · 3 条');
  expect(host.querySelectorAll('.detail input')).toHaveLength(3);
  expect(host.querySelector('.detail textarea')).toBeNull();
  expect(host.querySelector('.detail .field-card label')).toBeNull();
  expect([...host.querySelectorAll('.detail input')].map(field => field.getAttribute('aria-label'))).toEqual(['奖项 1', '奖项 2', '奖项 3']);
  expect([...host.querySelectorAll('.field-card')].every(card => card.classList.contains('wide'))).toBe(true);
  const award = host.querySelector<HTMLInputElement>('.detail input')!;
  await act(async () => {
    award.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(award, '手改获奖');
    award.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect((await readProfile()).fields.map(field => field.value)).toEqual(['手改获奖', awards[1]!.value, awards[2]!.value]);
  expect(host.querySelector('.quote blockquote')?.textContent).toBe(awards[0]!.quote);
});


it.each([
  ['basic', ['name', 'phone', 'email', 'website'], ['name', 'website']],
  ['education', ['school', 'major', 'degree', 'start', 'end', 'courses'], ['degree', 'courses']],
  ['experience', ['company', 'start', 'end', 'description'], ['company', 'description']],
  ['project', ['name', 'start', 'end', 'link', 'description'], ['name', 'link', 'description']],
] as const)('%s 缺少配对字段时单项占整行，其余配对不串行', async (section, keys, fullWidth) => {
  const fields: ProfileField[] = [...keys].reverse().map(key => ({
    id: `${section}.${key}`, section, index: 0, key, value: eng.fields[0]!.value,
    quote: eng.fields[0]!.quote, lang: ['phone', 'email', 'website', 'link'].includes(key) ? 'shared' : 'zh',
  }));
  await writeProfile({ ...eng, fields }); await mount(); await clickElement('.resume-read');
  const cards = [...host.querySelectorAll('.detail .field-card')];
  expect(cards.map(card => card.querySelector('input,textarea')?.id)).toEqual(keys.map(key => `field-${section}.${key}`));
  for (const [index, key] of keys.entries()) {
    expect(cards[index]?.classList.contains('wide')).toBe((fullWidth as readonly string[]).includes(key));
  }
});

function jobFixture(id: string, patch: Partial<Job> = {}): Job {
  return {
    id, company: '纸杉科技', role: '后端实习生', lang: 'zh', stage: 'collected', createdAt: '2026-11-22T10:00:00Z',
    jd: { id: sourceId.jd(id), kind: 'jd', lang: 'zh', text: '开发并维护组内服务。', url: 'https://example.com/job' },
    interviewNotes: [], findings: [], confirmedFindings: [], ...patch,
  };
}

const originalRows = [
  '参与内部 LLM 应用平台的后端开发，技术栈为 Go、MySQL、Redis',
  '编写 Docker 部署脚本，供组内测试环境使用',
  '用 LangChain 编排提示词和输出解析，项目在 GitHub 获得 120 个 star',
];
const experienceHeading = '云帆智能 后端开发实习生 2025.07 – 2025.10';
const description = eng.resumes.zh!.text.split(experienceHeading + '\n')[1]!.split('\n\n')[0]!;
const tailorProfile = {
  ...eng,
  fields: [
    ...eng.fields,
    ...Object.entries({ company: '云帆智能', title: '后端开发实习生', start: '2025.07', end: '2025.10', description })
      .map(([key, value]): ProfileField => ({ id: `zh.experience.0.${key}`, section: 'experience', index: 0, key, value, quote: key === 'description' ? description : experienceHeading, lang: 'zh' })),
  ],
};
const tailoringFixture: TailoringResult = {
  lang: 'zh', createdAt: '2026-11-22T12:00:00Z', resumeImportedAt: eng.resumes.zh!.importedAt, perChange: true,
  changes: originalRows.map((before, index) => ({
    id: `change-${index}`, before: '- ' + before, reason: '突出这个岗位需要了解的做法。',
    after: index === 1 ? null : {
      id: `tailor:change-${index}`, text: index === 0 ? '使用 Go、MySQL 和 Redis 参与组内 LLM 平台后端开发' : '用 LangChain 编排提示词与输出解析；项目在 GitHub 获得 120 个 star',
      kind: 'fact', citations: [{ sourceId: sourceId.resume('zh'), quote: before }], placeholder: null,
    },
  })),
};

const projectDescription = [
  '项目概览：用历史客流预测各门店未来七天的客流',
  '技术栈：Python、SQLite',
  '整理门店的历史客流数据',
  '按周生成客流报告',
] as const;

function profileWithProjectDescription(value: string): Profile {
  return {
    ...eng,
    resumes: { ...eng.resumes, zh: { ...eng.resumes.zh!, text: eng.resumes.zh!.text + '\n\n门店客流预测\n' + value } },
    fields: [...eng.fields, {
      id: 'zh.project.0.description', section: 'project', index: 0, key: 'description', lang: 'zh', value, quote: value,
    }],
  };
}

it.each([
  { label: '有列表符号', withBullets: true, rows: [false, false, true, true] },
  { label: '旧数据没有列表符号', withBullets: false, rows: [true, true, true, true] },
])('项目描述分段保留原顺序和列表语义（$label）', async ({ withBullets, rows }) => {
  const value = projectDescription.map((text, index) => withBullets && index > 1 ? '- ' + text : text).join('\n');
  await writeProfile(profileWithProjectDescription(value)); await mount();
  const lines = [...host.querySelectorAll('.resume-project .resume-paragraph, .resume-project [role=listitem]')];
  expect(lines.map(line => line.textContent)).toEqual(projectDescription);
  expect(lines.map(line => line.getAttribute('role') === 'listitem')).toEqual(rows);
  expect(host.querySelector('.resume-project .resume-paragraph')?.closest('[role=list]') ?? null).toBeNull();
  await clickElement('.resume-project .resume-read');
  expect(host.querySelector<HTMLTextAreaElement>('.resume-project textarea')?.value).toBe(value);
});

describe('第 3 轮：我的投递', () => {
  it('首次读取 #jobs/ended，只列已结束；hashchange 打开指定岗位详情或切回资料', async () => {
    await writeProfile(eng);
    await writeJobs([jobFixture('end here', { company: '结束岗位公司', group: 'ended', endReason: 'offer' }), jobFixture('todo')]);
    await hash('#jobs/ended'); await render();
    expect(host.querySelector('nav [aria-current=page]')?.textContent).toBe('已结束1');
    expect(host.querySelectorAll('.job-open')).toHaveLength(1);
    expect(host.querySelector('.job-open')?.textContent).toContain('结束岗位公司');
    await hash('#job/end%20here');
    expect(host.querySelector('.job-detail h2')?.textContent).toBe('结束岗位公司');
    expect(host.querySelector('select[aria-label="岗位进度"] option[value=ended]')?.textContent).toBe('已结束 · 拿到 offer');
    await panel('网申常用资料');
    expect(window.location.hash).toBe('#form');
    expect(host.querySelector('.job-detail')).toBeNull();
    await hash('#does-not-exist');
    expect(host.querySelector('nav [aria-current=page]')?.getAttribute('aria-label')).toBe('简历');
  });

  it('默认折起已结束、待办事项只列三条；搜索、分数排序和同公司按钮可用', async () => {
    const high = matchFixture();
    const low = matchFixture({ dimensions: high.dimensions.map(item => ({ ...item, score: 42 })) });
    await writeJobs([
      jobFixture('high', { role: '平台实习生', createdAt: '2026-11-20T10:00:00Z', match: high, stage: 'applying' }),
      jobFixture('recent', { role: '后端实习生', match: low, stage: 'applying' }),
      jobFixture('closed', { company: '已结束的公司', group: 'ended', endReason: 'withdrawn' }),
      jobFixture('interview', { company: '准备面试的公司', group: 'interviewing' }),
      jobFixture('other', { company: '另一家公司', stage: 'applying', match: high, progress: { resume: 'done' } }),
    ]);
    await mount('我的投递');
    expect(host.querySelectorAll('.next-jobs li')).toHaveLength(3);
    expect(host.querySelector('.next-jobs')?.textContent).toContain('准备面试的公司');
    expect([...host.querySelectorAll('.next-jobs button')].map(item => item.textContent)).toEqual(['去投递页', '改简历', '准备面试']);
    expect(host.querySelectorAll('.job-company-slot')).toHaveLength(host.querySelectorAll('.job-row').length);
    expect(host.querySelectorAll('.job-company-slot:empty')).toHaveLength(2);
    expect(host.querySelector('.job-rows')?.textContent).not.toContain('已结束的公司');
    await click('展开 1 个');
    expect([...host.querySelectorAll('.job-rows')].some(item => item.textContent?.includes('已结束的公司'))).toBe(true);
    await click('同公司 2 个');
    const roles = () => [...host.querySelectorAll('.job-name > span')].map(item => item.textContent);
    expect(roles()).toEqual(['后端实习生', '平台实习生']);
    await input('岗位排序', 'score');
    expect(roles()).toEqual(['平台实习生', '后端实习生']);
    await input('搜索岗位', '平台');
    expect(roles()).toEqual(['平台实习生']);
    await input('搜索岗位', '不存在');
    expect(host.textContent).toContain('没有搜到');
  });

  it('多选批量换到已结束先选理由，不改变其它岗位和投递步骤', async () => {
    const before = [jobFixture('one', { role: '一号实习' }), jobFixture('two', { role: '二号实习', stage: 'applying' }), jobFixture('keep', { role: '保留实习' })];
    await writeJobs(before); await mount('我的投递');
    expect(host.querySelector('.jobs')?.getAttribute('data-picking')).toBe('false');
    await clickElement('input[aria-label="选中 纸杉科技 一号实习"]');
    await clickElement('input[aria-label="选中 纸杉科技 二号实习"]');
    expect(host.querySelector('.jobs')?.getAttribute('data-picking')).toBe('true');
    expect(host.querySelector('[role=toolbar]')?.textContent).toContain('选了 2 个· 移到：');
    await clickElement('.bulk-bar button[data-group=ended]');
    expect(await readJobs()).toEqual(before);
    await click('拿到 offer');
    const after = await readJobs();
    expect(after[0]).toMatchObject({ group: 'ended', endReason: 'offer', stage: 'collected' });
    expect(after[1]).toMatchObject({ group: 'ended', endReason: 'offer', stage: 'applying' });
    expect(after[2]).toEqual(before[2]);
    expect(host.querySelector('nav [aria-label="已结束"]')?.textContent).toBe('已结束2');
    expect(host.querySelector('[role=toolbar]')).toBeNull();
    expect(host.querySelector('.jobs')?.getAttribute('data-picking')).toBe('false');
  });

  it('按保存的步骤和投递组显示进度文案，待办事项可以打开投递网址', async () => {
    const applyOpenedAt = '2026-11-22T10:00:00Z';
    const jobs = [
      jobFixture('new', { role: '未开始' }),
      jobFixture('tailor', { role: '等改简历', stage: 'applying' }),
      jobFixture('go', { role: '等打开投递页', stage: 'applying', progress: { resume: 'done' }, applyUrl: 'https://example.com/apply/go' }),
      jobFixture('fill', { role: '等填网申', stage: 'applying', progress: { resume: 'done', applyOpenedAt }, applyUrl: 'https://example.com/apply/fill' }),
      jobFixture('submitted', { role: '投完了', group: 'submitted' }),
      jobFixture('interview', { role: '有面经', interviewNotes: [{ id: sourceId.interviewNote('interview', 'one'), kind: 'interview_note', lang: 'zh', text: '讲一次项目排查的经历。' }] }),
      jobFixture('ended', { role: '已结束', group: 'ended', endReason: 'rejected' }),
    ];
    await writeJobs(jobs);
    const create = vi.spyOn(browser.tabs, 'create').mockResolvedValue(undefined);
    await mount('我的投递');
    await click('展开 1 个');
    const progress = new Map([...host.querySelectorAll('.job-row')].map(row => [
      row.querySelector('.job-name > span')?.textContent, row.querySelector('.job-step')?.textContent?.trim(),
    ]));
    expect(progress).toEqual(new Map([
      ['未开始', '还没开始'], ['等改简历', '该改简历了'], ['等打开投递页', '简历改好了'], ['等填网申', '网申填到一半'],
      ['投完了', '等待回复'], ['有面经', '已收 1 篇面经'], ['已结束', '没通过'],
    ]));
    expect(host.querySelector('.job-city')).toBeNull();
    await click('继续填网申'); await click('去投递页');
    expect(create).toHaveBeenNthCalledWith(1, { url: 'https://example.com/apply/fill' });
    expect(create).toHaveBeenNthCalledWith(2, { url: 'https://example.com/apply/go' });
    expect(await readJobs()).toEqual(jobs);
    await click('准备面试');
    expect(window.location.hash).toBe('#prep/interview');
  });

  it('岗位下拉换组不解锁步骤；选已结束要选原因', async () => {
    await writeJobs([jobFixture('move')]); await hash('#job/move'); await render();
    await input('岗位进度', 'submitted');
    expect((await readJobs())[0]).toMatchObject({ group: 'submitted', stage: 'collected' });
    expect(host.querySelector('.pack-progress [aria-current=step]')?.textContent).toContain('匹配');
    await input('岗位进度', 'ended');
    expect((await readJobs())[0]?.group).toBe('submitted');
    await click('没通过');
    expect((await readJobs())[0]).toMatchObject({ group: 'ended', endReason: 'rejected', stage: 'collected' });
    expect(host.querySelector('select[aria-label="岗位进度"] option[value=ended]')?.textContent).toBe('已结束 · 没通过');
  });

  it('窄屏目录的开关和选页会更新折叠状态', async () => {
    await mount('我的投递');
    const toggle = host.querySelector('.nav-toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await clickElement('.nav-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await panel('面试中');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(window.location.hash).toBe('#jobs/interviewing');
  });

  it('已经处理过的 hash 事件不会收起目录，真正换页才会收起', async () => {
    const previousUrl = window.location.href;
    await mount('我的投递');
    const toggle = host.querySelector<HTMLButtonElement>('.nav-toggle')!;
    await act(async () => {
      toggle.click();
      window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL: previousUrl, newURL: window.location.href }));
    });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await act(async () => writeJobs([jobFixture('received')]));
    expect(host.querySelector('nav [aria-label="我的投递"]')?.textContent).toBe('我的投递1');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await hash('#jobs/interviewing');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('nav [aria-current=page]')?.getAttribute('aria-label')).toBe('面试中');
  });
});

describe('第 3 轮：管理页改简历', () => {
  async function openTailor(job: Job, profile = tailorProfile) {
    await writeProfile(profile);
    await writeJobs([job]);
    await hash(`#tailor/${job.id}`); await render();
  }
  async function storedJob() {
    return (await readJobs())[0]!;
  }
  function stubClipboard() {
    const write = vi.fn(async () => {});
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(write);
    return write;
  }
  it('直达 #tailor/<id> 不带目录，按字段排成简历纸并写入我要投；使用假 engine 生成清单', async () => {
    const job = jobFixture('apply');
    vi.mocked(engine.buildTailoring).mockResolvedValueOnce({ tailoring: tailoringFixture, findings: [], dropped: 1 });
    await writeSettings({ apiKey: 'fixture-tailor' });
    await openTailor(job);
    expect(host.querySelector('.mg-side')).toBeNull();
    expect(host.querySelector('.revision-sheet .resume-entry-head > strong')?.textContent).toBe('周屿');
    expect(host.querySelector('.revision-sheet .resume-experience .resume-entry-head > strong')?.textContent).toBe('云帆智能');
    expect(host.querySelector('.revision-sheet .resume-dates')?.textContent).toBe('2025.07 – 2025.10');
    expect(host.querySelectorAll('.revision-sheet .resume-bullets [role=listitem]')).toHaveLength(3);
    expect(host.querySelector('.revision-sheet .resume-bullets [role=listitem]')?.textContent).toBe(originalRows[0]);
    expect(host.querySelector('.revision-mark')).toBeNull();
    expect(host.textContent).toContain('还没有改动清单');
    expect(await storedJob()).toMatchObject({ stage: 'applying', progress: { resume: 'todo' } });
    expect(engine.buildTailoring).not.toHaveBeenCalled();
    await click('生成改动清单');
    expect(engine.buildTailoring).toHaveBeenCalledWith({ jd: job.jd, profile: tailorProfile, lang: 'zh' });
    expect((await storedJob()).tailoring).toMatchObject({ perChange: true });
    expect(host.textContent).toContain('有 1 条与原文不符，已移除');
    expect(host.querySelector('.resume-experience .revision-mark del')?.textContent).toBe(originalRows[0]);
    expect(host.querySelector('.revision-mark ins')?.textContent).toBe(tailoringFixture.changes[0]?.after?.text);
    expect(host.querySelector('.revision-cut')?.textContent).toBe('建议删掉');
    expect(host.querySelector('.revision-location')?.textContent).toBe('实习经历，云帆智能');
    expect(host.querySelector('.revision-sources')?.textContent).toBe(`出处：简历原文「${originalRows[0]}」`);
    expect(host.querySelector('.revision-rail')?.textContent).not.toContain('resume:zh');
    expect(host.querySelector('.revision-list button > span:nth-child(2)')?.textContent).toBe(originalRows[0]);
    await click('改完了');
    expect(progressOf(await storedJob()).resume).toBe('done');
    expect(window.location.hash).toBe('#job/apply');
  });

  it('没有拆成字段的改动放在对应经历之后，仍能采用、撤回、拒绝和复制', async () => {
    await openTailor(jobFixture('other', { tailoring: tailoringFixture }));
    const write = stubClipboard();
    const mark = '.revision-sheet .resume-experience .revision-entry + .revision-line [role="button"]';
    expect(host.querySelectorAll(mark)).toHaveLength(1);
    expect(host.querySelector(mark + ' del')?.textContent).toBe(originalRows[2]);
    await clickElement(mark);
    expect(host.querySelector('.revision-location')?.textContent).toBe('实习经历，云帆智能 之后的一行');
    await click('采用');
    expect(host.querySelector(mark)?.getAttribute('data-state')).toBe('accept');
    await click('复制改后全文');
    expect(write).toHaveBeenLastCalledWith(expect.stringContaining(tailoringFixture.changes[2]!.after!.text));
    await click('采用');
    expect(host.querySelector(mark)?.getAttribute('data-state')).toBe('pending');
    await click('不采用');
    expect(host.querySelector(mark)?.getAttribute('data-state')).toBe('reject');
    await click('复制改后全文');
    expect(write).toHaveBeenLastCalledWith(expect.stringContaining('- ' + originalRows[2]));
  });

  it('标题、经历后和纸首的改动按原文定位，右边列表和箭头能滚到对应标记', async () => {
    const heading = 'EDUCATION & HONORS';
    const lines = [
      'Résumé — Nov 2026', 'Yu Zhou', heading, 'Linjiang University of Technology', 'Advisor: Systems Lab', 'Harbor Polytechnic',
      'AWARDS', 'Faculty Prize', 'Hackathon Finalist', 'Awarded by the engineering faculty',
    ];
    const resume = { ...eng.resumes.en!, text: lines.join('\n') };
    const fields = ([
      { section: 'basic', index: 0, key: 'name', value: 'Yu Zhou' },
      { section: 'education', index: 0, key: 'school', value: 'Linjiang University of Technology' },
      { section: 'education', index: 1, key: 'school', value: 'Harbor Polytechnic' },
      { section: 'award', index: 0, key: 'award', value: 'Faculty Prize' },
      { section: 'award', index: 1, key: 'award', value: 'Hackathon Finalist' },
    ] as const).map(({ section, index, key, value }) => ({
      section, index, key, value, lang: 'en', quote: value, id: ['en', section, index, key].join('.'),
    } satisfies ProfileField));
    const changes = [
      [heading, 'EDUCATION'],
      ['Systems Lab', 'Systems Research Lab'],
      ['Nov 2026', 'November 2026'],
      ['by the engineering faculty', 'by the Faculty of Engineering'],
    ].map(([before, text], index): TailoringResult['changes'][number] => ({
      id: 'line-' + index, before: before!, reason: '保留英文简历原有结构。',
      after: { id: 'tailor:line-' + index, kind: 'fact', text: text!, citations: [{ sourceId: sourceId.resume('en'), quote: before! }], placeholder: null },
    }));
    const profile = { ...eng, resumes: { ...eng.resumes, en: resume }, fields };
    await openTailor(jobFixture('original-lines', { tailoring: { ...tailoringFixture, lang: 'en', changes } }), profile);

    const paper = host.querySelector('.revision-sheet')!;
    const titleMark = paper.querySelector('.resume-education > h2 .revision-mark')!;
    expect(titleMark.querySelector('del')?.textContent).toBe(heading);
    expect(titleMark.querySelector('ins')?.textContent).toBe('EDUCATION');
    expect(paper.querySelector('.resume-education > h2')?.textContent).not.toContain('教育经历');
    expect(host.querySelector('.revision-location')?.textContent).toBe('教育经历这一段的标题');
    const after = paper.querySelector('.resume-education .revision-entry + .revision-line')!;
    expect(after.previousElementSibling?.textContent).toContain('Linjiang University of Technology');
    expect(after.nextElementSibling?.textContent).toContain('Harbor Polytechnic');
    expect(after.firstChild?.textContent).toBe('Advisor: ');
    expect(after.querySelector('del')?.textContent).toBe('Systems Lab');
    const top = paper.firstElementChild!;
    expect(top.classList.contains('revision-line')).toBe(true);
    expect(top.querySelector('del')?.textContent).toBe('Nov 2026');
    const award = paper.querySelector('.resume-award .revision-entry + .revision-line')!;
    expect(award.previousElementSibling?.textContent).toContain('Hackathon Finalist');
    expect(award.querySelector('del')?.textContent).toBe('by the engineering faculty');
    expect(paper.querySelector('[aria-label="其它改动"]')).toBeNull();

    const afterScroll = vi.spyOn(after.querySelector('.revision-mark')!, 'scrollIntoView');
    await clickElement('[aria-label="下一条改动"]');
    expect(afterScroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'nearest' });
    expect(host.querySelector('.revision-location')?.textContent).toBe('教育经历，Linjiang University of Technology 之后的一行');
    const titleScroll = vi.spyOn(titleMark, 'scrollIntoView');
    await clickElement('[aria-label="上一条改动"]');
    expect(titleScroll).toHaveBeenCalledOnce();
    const topScroll = vi.spyOn(top.querySelector('.revision-mark')!, 'scrollIntoView');
    await clickElement('.revision-list li:nth-child(3) button');
    expect(topScroll).toHaveBeenCalledOnce();
    expect(host.querySelector('.revision-location')?.textContent).toBe('简历开头');

    await hash('#resume'); await click('英文版');
    expect(host.querySelector('.resume-sheet .resume-education > h2')?.textContent).toBe('教育经历');
    expect(host.querySelector('.resume-sheet .revision-mark')).toBeNull();
  });

  it('每段标题用简历原文写的（含没有改动的段）；原文没小标题的段退回统一叫法；「简历」页不变（任务单 06）', async () => {
    const text = ['孟遥', '求学经历', '溪川大学 软件工程 本科 2022.09 – 2026.06', '实践经历', '木棉科技 前端开发实习生 2025.06 – 2025.09',
      '- 把订单列表页从 jQuery 迁到 React', '雨棚计划 2025.03 – 2025.05', '- 给社区图书角做了借阅小程序'].join('\n');
    const fields = ([
      ['basic', 0, 'name', '孟遥'], ['education', 0, 'school', '溪川大学'],
      ['experience', 0, 'company', '木棉科技'], ['experience', 0, 'description', '- 把订单列表页从 jQuery 迁到 React'],
      ['project', 0, 'name', '雨棚计划'], ['project', 0, 'description', '- 给社区图书角做了借阅小程序'],
    ] as const).map(([section, index, key, value]): ProfileField => ({ id: ['zh', section, index, key].join('.'), section, index, key, value, quote: value, lang: 'zh' }));
    const changes = [{ id: 'own-0', before: '- 把订单列表页从 jQuery 迁到 React', reason: '对上岗位的 React 要求。', after: null }];
    await openTailor(jobFixture('own-headings', { tailoring: { ...tailoringFixture, changes } }), { ...eng, resumes: { zh: { ...eng.resumes.zh!, text } }, fields });
    const titles = () => [...host.querySelectorAll('.resume-sheet .resume-section > h2')].map(item => item.textContent);
    // 实践经历这段有改动，求学经历没有；项目那段原文没有小标题，退回统一叫法
    expect(titles()).toEqual(['求学经历', '实践经历', '项目经历']);
    await hash('#resume'); await render();
    expect(titles()).toEqual(['教育经历', '实习经历', '项目经历']);
  });

  it('没拆出字段时在纸首按原文顺序显示改动，找不到原文的改动不画', async () => {
    const start = '云帆智能';
    const end = '项目经历';
    const changes = [end, start, '原文里从未出现的公司'].map((before, index) => ({
      id: 'unsplit-' + index, before, reason: '精简原文。', after: null,
    }));
    await openTailor(jobFixture('unsplit', { tailoring: { ...tailoringFixture, changes } }), { ...eng, fields: [] });
    const paper = host.querySelector('.revision-sheet')!;
    expect([...paper.children].slice(0, 2).map(line => line.querySelector('del')?.textContent)).toEqual([start, end]);
    expect(paper.textContent).toContain('尚未识别简历');
    expect(paper.textContent).not.toContain(changes[2]!.before);
    expect(paper.querySelector('[aria-label="其它改动"]')).toBeNull();
  });

  it('普通段落能显示修订，跨行修订合并后沿用第一行的列表样式', async () => {
    const [overview, stack, firstBullet, lastBullet] = projectDescription;
    const note = '输出：供每周排班参考';
    const value = [overview, stack, '- ' + firstBullet, '- ' + lastBullet, note].join('\n');
    const changes = [
      { before: '预测各门店未来七天的客流', text: '按门店预测未来七天的客流' },
      { before: `${stack}\n- ${firstBullet}`, text: '用 Python 和 SQLite 整理门店客流数据' },
      { before: `- ${lastBullet}\n${note}`, text: '每周生成客流报告，供排班参考' },
    ].map(({ before, text }, index): TailoringResult['changes'][number] => ({
      id: `project-${index}`, before, reason: '把项目描述写清楚。',
      after: { id: `tailor:project-${index}`, kind: 'fact', text, citations: [{ sourceId: sourceId.resume('zh'), quote: before }], placeholder: null },
    }));
    await openTailor(jobFixture('description', { tailoring: { ...tailoringFixture, changes } }), profileWithProjectDescription(value));
    const section = host.querySelector('.revision-sheet .resume-project')!;
    const paragraphs = section.querySelectorAll('.resume-paragraph');
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]?.querySelector('ins')?.textContent).toBe(changes[0]?.after?.text);
    expect(paragraphs[1]?.querySelector('ins')?.textContent).toBe(changes[1]?.after?.text);
    const bullets = section.querySelectorAll('[role=listitem]');
    expect(bullets).toHaveLength(1);
    expect(bullets[0]?.querySelector('ins')?.textContent).toBe(changes[2]?.after?.text);
    expect(host.querySelector('.revision-sheet [aria-label="其它改动"]')).toBeNull();
  });

  it('句中修订标记与剩余文字同行内排版，Enter 和空格都能选中改动', async () => {
    const prefix = '项目概览：使用历史客流数据训练预测模型，';
    const before = '按周输出各门店未来七天的客流预测与排班建议';
    const after = '根据历史客流变化，每周为各门店生成未来七天逐日的客流预测，并给出对应的人员排班建议';
    const line = `${prefix}${before}；`;
    const profile = {
      ...tailorProfile,
      resumes: { ...tailorProfile.resumes, zh: { ...eng.resumes.zh!, text: eng.resumes.zh!.text.replace(originalRows[0]!, line) } },
      fields: tailorProfile.fields.map(field => field.id === 'zh.experience.0.description'
        ? { ...field, value: description.replace(originalRows[0]!, line), quote: description.replace(originalRows[0]!, line) }
        : field),
    };
    const source = tailoringFixture.changes[0]!;
    await openTailor(jobFixture('inline', { tailoring: {
      ...tailoringFixture,
      changes: [
        tailoringFixture.changes[1]!,
        { ...source, before, after: { ...source.after!, text: after, citations: [{ sourceId: sourceId.resume('zh'), quote: line }] } },
      ],
    } }), profile);
    const first = host.querySelector<HTMLElement>('[role="button"][aria-label="查看第 1 条改动"]')!;
    const second = host.querySelector<HTMLElement>('[role="button"][aria-label="查看第 2 条改动"]')!;
    expect(second.tagName).toBe('SPAN');
    expect(second.tabIndex).toBe(0);
    expect(second.previousSibling?.textContent).toBe(prefix);
    expect(second.querySelector('ins')?.textContent).toBe(after);
    expect(second.nextSibling?.textContent).toBe('；');
    expect(second.getAttribute('aria-pressed')).toBe('false');

    function press(mark: HTMLElement, type: 'keydown' | 'keyup', key: string) {
      mark.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
    }
    await act(async () => { second.focus(); press(second, 'keydown', 'Enter'); });
    expect(second.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('.revision-card h2')?.textContent).toContain('第 2 条');

    await act(async () => { first.focus(); press(first, 'keydown', ' '); });
    expect(first.getAttribute('aria-pressed')).toBe('false');
    await act(async () => press(first, 'keyup', ' '));
    expect(first.getAttribute('aria-pressed')).toBe('true');
    expect(second.getAttribute('aria-pressed')).toBe('false');
  });

  it('相关经历低分时从岗位详情先提醒，可取消且不解锁', async () => {
    const match = matchFixture();
    await writeProfile(eng);
    await writeJobs([jobFixture('low', { match: { ...match, dimensions: match.dimensions.map(item => item.dimension === 'experience' ? { ...item, score: 30 } : item) } })]);
    await hash('#job/low'); await render();
    await click('改简历');
    expect(host.textContent).toContain('继续投递');
    expect((await storedJob()).stage).toBe('collected');
    await click('先不投');
    expect(host.querySelector('.tailor-page')).toBeNull();
    await click('改简历'); await click('继续投递');
    expect(window.location.hash).toBe('#tailor/low');
    expect((await storedJob()).stage).toBe('applying');
    await click('跳过，不改简历');
    expect(progressOf(await storedJob()).resume).toBe('skipped');
  });

  it('采用、不采用、自己改和撤回同步到存储与全文', async () => {
    const write = stubClipboard();
    await openTailor(jobFixture('choices', { tailoring: tailoringFixture }));
    await click('采用');
    expect(button('采用').getAttribute('aria-pressed')).toBe('true');
    await click('采用');
    expect(button('采用').getAttribute('aria-pressed')).toBe('false');
    await click('采用');
    await clickElement('[aria-label="下一条改动"]');
    await click('不采用'); await click('不采用'); await click('不采用');
    await clickElement('[role="button"][aria-label="查看第 3 条改动"]');
    await click('自己改'); await input('改后的文字', '手改后的项目描述'); await click('保存修改');
    expect(host.textContent).toContain('已手动修改');
    expect(host.querySelector('.tailor-counts')?.textContent).toContain('2 采用');
    await click('复制改后全文');
    expect(write).toHaveBeenCalledWith(expect.stringContaining('手改后的项目描述'));
    expect(write).toHaveBeenCalledWith(expect.stringContaining(tailoringFixture.changes[0]!.after!.text));
    expect(write).toHaveBeenCalledWith(expect.stringContaining(originalRows[1]!));
    await click('自己改');
    expect(button('自己改').getAttribute('aria-pressed')).toBe('false');
    await click('复制改后全文');
    expect(write).toHaveBeenLastCalledWith(expect.stringContaining(originalRows[2]!));
  });

  it('被拦下的改动不能采用或复制全文，确认没问题后才可采用', async () => {
    await openTailor(jobFixture('blocked', { tailoring: tailoringFixture, findings: [{ sentenceId: 'tailor:change-0', layer: 3, type: 'meaning_changed', reason: '把参与说成了负责。' }] }));
    expect(host.querySelector('.revision-mark[data-state=blocked] ins')).not.toBeNull();
    expect(host.textContent).toContain('把参与说成了负责。');
    expect(button('采用').disabled).toBe(true);
    expect(button('复制改后全文').disabled).toBe(true);
    await click('确认没问题');
    expect((await storedJob()).confirmedFindings).toEqual(['tailor:change-0:meaning_changed']);
    expect(button('采用').disabled).toBe(false);
    expect(button('复制改后全文').disabled).toBe(false);
    await click('采用');
    const saved = await storedJob();
    expect(changeDecision(saved, saved.tailoring!.changes[0]!)).toBe('accept');
  });

  it('简历换过只显示对得上的改动，重新生成使用新原文', async () => {
    const newResume = { ...eng.resumes.zh!, text: eng.resumes.zh!.text.replace(originalRows[1]!, '').replace(originalRows[2]!, ''), importedAt: '2026-11-23T00:00:00Z' };
    const newProfile = { ...eng, resumes: { ...eng.resumes, zh: newResume } };
    vi.mocked(engine.buildTailoring).mockResolvedValueOnce({ tailoring: { ...tailoringFixture, resumeImportedAt: newResume.importedAt, changes: [tailoringFixture.changes[0]!] }, findings: [], dropped: 0 });
    await writeProfile(newProfile); await writeSettings({ apiKey: 'fixture-tailor' });
    await writeJobs([jobFixture('stale', { tailoring: tailoringFixture })]); await hash('#tailor/stale'); await render();
    expect(host.textContent).toContain('简历已更新');
    expect(host.querySelectorAll('.revision-list li')).toHaveLength(1);
    expect(host.querySelectorAll('.revision-mark')).toHaveLength(1);
    await click('重新生成清单');
    expect(engine.buildTailoring).toHaveBeenCalledWith(expect.objectContaining({ profile: newProfile }));
    expect(host.querySelector('.tailor-stale')).toBeNull();
  });

  it('另一边做的决定实时可见，这边写回时保留别处改的进度和其它岗位', async () => {
    await openTailor(jobFixture('shared', { tailoring: tailoringFixture }));
    const previous = await storedJob();
    const sibling = jobFixture('another');
    await act(async () => writeJobs([setChangeDecision({ ...previous, group: 'submitted' }, 'change-0', 'reject'), sibling]));
    expect(button('不采用').getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('.revision-mark')?.getAttribute('data-state')).toBe('reject');
    await click('采用');
    const saved = await storedJob();
    expect(saved.group).toBe('submitted');
    expect(changeDecision(saved, saved.tailoring!.changes[0]!)).toBe('accept');
    expect((await readJobs())[1]).toEqual(sibling);
  });

  it('缺 key 或所选简历时不调用模型', async () => {
    await writeProfile({ ...eng, resumes: { zh: eng.resumes.zh } });
    await writeJobs([jobFixture('missing')]); await hash('#tailor/missing'); await render();
    await click('生成改动清单');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('请先在管理页填写 API key');
    await input('这次使用的简历', 'en'); await click('生成改动清单');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('英文简历');
    expect(engine.buildTailoring).not.toHaveBeenCalled();
  });
});

describe('面试准备页', () => {
  async function openPrep(job: Job, profile = eng) {
    await writeProfile(profile);
    await writeJobs([job]);
    await hash(managerHash({ page: 'prep', jobId: job.id }));
    await render();
  }

  it('粘贴与删除面经走共用存储，表单错误原样显示并更新篇数', async () => {
    await openPrep(jobFixture('notes'));
    expect(host.querySelector('.mg-side')).toBeNull();
    // 一篇都没收时，收面经的框直接摊开
    expect(host.querySelector('.prep-note-form')?.textContent).toContain('已收 0 篇，最多 10 篇');
    await click('保存面经');
    expect(host.querySelector('[role=alert]')?.textContent).toBe('先选中或粘贴面经文字');
    const noteText = '一面记录\n请介绍一个项目。';
    await input('面经文字', noteText);
    await input('原文链接（可选）', 'https://example.com/notes');
    await click('保存面经');
    const saved = (await readJobs())[0]!;
    expect(saved.group).toBe('interviewing');
    expect(saved.interviewNotes).toEqual([expect.objectContaining({ text: noteText, url: 'https://example.com/notes' })]);
    expect([...host.querySelectorAll('.prep-note-list li')].map(li => li.firstElementChild?.textContent)).toEqual(['一面记录']);
    expect(host.querySelector('.prep-note-list a')?.getAttribute('href')).toBe('https://example.com/notes');
    // 收过以后框收起来，点「＋ 加一篇」再打开
    expect(host.querySelector('.prep-note-form')).toBeNull();
    await click('＋ 加一篇');
    expect(host.querySelector('.prep-note-form')?.textContent).toContain('已收 1 篇，最多 10 篇');
    await input('面经文字', noteText); await click('保存面经');
    expect(host.querySelector('[role=alert]')?.textContent).toBe('这篇面经已经收过了');
    const confirm = vi.mocked(window.confirm);
    confirm.mockReturnValueOnce(false);
    await click('删除');
    expect((await readJobs())[0]?.interviewNotes).toHaveLength(1);
    await click('删除');
    expect(confirm).toHaveBeenCalledWith('删除这篇面经？');
    expect((await readJobs())[0]?.interviewNotes).toEqual([]);
    expect(host.querySelector('.prep-note-list')).toBeNull();
    expect(host.querySelector('.prep-note-form')?.textContent).toContain('已收 0 篇，最多 10 篇');
  });

  it('生成以后按类型摆成卡片墙：依据一行、不放回答思路、参考回答默认收起且不带标签和出处；拦下的原因说人话；仍可复制模拟面试提示词', async () => {
    const match = matchFixture({ gaps: ['暂缺流处理经历'] });
    const base = jobFixture('练习/英文', { lang: 'zh', tailoring: { ...tailoringFixture, lang: 'en' }, match });
    const job = { ...addInterviewNote(base, { text: 'Backend interview\nDescribe a deployment you worked on.', url: 'https://example.com/backend' }, 'basis'), group: 'submitted' as const };
    const note = job.interviewNotes[0]!;
    const history = eng.deepNotes[0]!;
    const item = history.items[2]!;
    const citation = { sourceId: sourceId.deepNote(history.id, item.id), quote: item.text };
    const factId = prepSentenceId('q1', 1);
    const result: Awaited<ReturnType<EngineApi['buildInterviewPack']>> = {
      dropped: 2,
      findings: [
        { sentenceId: factId, layer: 3, type: 'meaning_changed', reason: '需要核对部署脚本的用途。' },
        { sentenceId: prepSentenceId('q1', 2), layer: 2, type: 'missing_citation', reason: '这句被标成「通用知识」，但在说你做过的事，需要出处' },
      ],
      interviewPack: {
        lang: 'en', noteIds: [note.id], createdAt: '2026-11-23T00:00:00Z',
        questions: [
          {
            id: 'q1', type: 'project', question: 'Describe a deployment you worked on.',
            basis: { kind: 'interview_note', sourceId: note.id, quote: 'Describe a deployment you worked on.' },
            outline: ['交代脚本的用途', '说明如何核对效果'],
            answer: [
              { id: factId, kind: 'fact', text: 'I wrote Docker deployment scripts. 【填：验证办法】', citations: [citation], placeholder: '验证办法' },
              { id: prepSentenceId('q1', 2), kind: 'general', text: 'A container packages the application and its dependencies.', citations: [], placeholder: null },
              { id: prepSentenceId('q1', 3), kind: 'company', text: 'The role maintains internal services.', citations: [{ sourceId: job.jd.id, quote: job.jd.text }], placeholder: null },
              { id: prepSentenceId('q1', 4), kind: 'gap', text: 'I have not used stream processing.', citations: [], placeholder: null },
            ],
          },
          { id: 'q2', type: 'gap', question: 'What would you learn first?', basis: { kind: 'gap', sourceId: null, quote: '暂缺流处理经历' }, outline: [], answer: [] },
        ],
        drillDowns: [{ projectId: history.id, projectTitle: history.title, basis: citation, chain: ['What did you write?', 'Why use Docker?', 'What if the test environment changed?'] }],
      },
    };
    const generation = Promise.withResolvers<typeof result>();
    vi.mocked(engine.buildInterviewPack).mockReturnValueOnce(generation.promise);
    await writeSettings({ apiKey: 'fixture-interview-only' });
    await openPrep(job);
    expect(host.querySelector('.prep-strip')?.textContent).not.toContain('模型调用');
    expect(host.querySelector('.prep-page')?.textContent).not.toContain('复制模拟面试提示词');
    expect(host.querySelector('.prep-page')?.textContent).not.toContain('进入练习模式');
    await click('生成面试准备包');
    expect(button('正在生成面试准备包…').disabled).toBe(true);
    await click('正在生成面试准备包…');
    expect(engine.buildInterviewPack).toHaveBeenCalledExactlyOnceWith({ jd: job.jd, notes: [note], gaps: match.gaps, profile: eng, lang: 'en' });
    await act(async () => generation.resolve(result));
    const saved = (await readJobs())[0]!;
    expect(saved).toMatchObject({ group: 'submitted', stage: 'collected', interviewPack: result.interviewPack, findings: result.findings });
    expect(host.querySelector('.prep-feedback')?.textContent).toBe('有 2 道题缺少依据，已移除');
    expect(host.querySelector('.prep-gen')?.textContent).toMatch(/^2 道题 · 1 条项目追问 · 生成于 \d\d-\d\d \d\d:\d\d重新生成$/);

    // 分组：有题的类型组 + 项目追问；组名后面是题数；卡片上不显示题号
    const groups = [...host.querySelectorAll<HTMLElement>('.prep-group')];
    expect(groups.map(group => [group.getAttribute('aria-label'), group.querySelector('.display-count')?.textContent])).toEqual([['项目深挖', '1'], ['你的短板', '1'], ['项目追问', '1']]);
    const card = groups[0]!.querySelector('.prep-card')!;
    expect(card.querySelector('h3')?.textContent).toBe('Describe a deployment you worked on.');
    expect(card.querySelector('.prep-basis')?.textContent).toBe('出自面经：Describe a deployment you worked on.');
    // 2026-12-11 产品负责人定：墙上不放回答思路，只在抽认卡翻面里
    expect(card.querySelector('.prep-outline')).toBeNull();
    expect(card.textContent).not.toContain('交代脚本的用途');
    expect(card.querySelector('.prep-flags')?.textContent).toBe('2 处待核对1 处待补充');
    expect(card.querySelector('.prep-answer')).toBeNull();
    expect(groups[1]!.querySelector('.prep-basis')?.textContent).toBe('差距：暂缺流处理经历');

    // 2026-12-10 产品负责人定：点「看参考回答」打开这道题的抽认卡、直接翻到回答面，墙上的卡片不展开
    // 参考回答：一段话，不带标签和出处；【填：】高亮；被拦下的画波浪线，原因不提「通用知识」
    expect(card.querySelector('.prep-answer-toggle')?.textContent).toBe('看参考回答');
    await act(async () => card.querySelector<HTMLButtonElement>('.prep-answer-toggle')!.click());
    expect(host.querySelector('.prep-flash-count')?.textContent).toBe('全部 · 第 1 / 3 张');
    expect(host.querySelector('.prep-fc-front')).toBeNull();
    const back = host.querySelector<HTMLElement>('.prep-fc-back')!;
    // 还是一段连续的话：在被拦的句子后面断开，原因行插在中间，后面的句子接着往下排
    expect([...back.querySelectorAll('.prep-answer > p')].map(p => p.textContent).join(' ')).toBe(result.interviewPack.questions[0]!.answer.map(sentence => sentence.text).join(' '));
    // 2026-12-11 产品负责人定：被拦下的原因和「确认没问题」紧跟在那句后面
    expect([...back.querySelector('.prep-answer')!.children].map(el => el.className)).toEqual(['prep-answer-run', 'prep-finding', 'prep-answer-run', 'prep-finding', 'prep-answer-run']);
    for (const [index, reason] of ['需要核对部署脚本的用途。', '这句像在说你自己的经历，但没有出处'].entries()) {
      const finding = back.querySelectorAll('.prep-finding')[index]!;
      const sentence = finding.previousElementSibling!.lastElementChild!;
      expect(sentence.querySelector('.prep-blocked')?.textContent).toBe(result.interviewPack.questions[0]!.answer[index]!.text);
      expect(finding.textContent).toBe(`${reason}确认没问题`);
    }
    expect(back.textContent).not.toMatch(/通用知识|关于公司|承认差距|深度履历/);
    expect(back.querySelector('details, blockquote, .prep-kind')).toBeNull();
    expect(back.querySelector('mark.prep-placeholder')?.textContent).toBe('【填：验证办法】');
    expect([...back.querySelectorAll('.prep-blocked')].map(el => el.textContent)).toEqual(['I wrote Docker deployment scripts. 【填：验证办法】', 'A container packages the application and its dependencies.']);
    expect([...back.querySelectorAll('.prep-finding > span')].map(el => el.textContent)).toEqual(['需要核对部署脚本的用途。', '这句像在说你自己的经历，但没有出处']);
    expect(host.querySelector('.prep-page')?.textContent).not.toContain('通用知识');
    // 翻到下一张是正面
    await click('下一题 ›');
    expect(host.querySelector('.prep-fc-front')).not.toBeNull();
    await click('‹ 返回全部题目');
    const wall = () => [...host.querySelectorAll<HTMLElement>('.prep-group')];
    expect(wall()[1]!.querySelector('.prep-flags')).toBeNull();
    await act(async () => wall()[1]!.querySelector<HTMLButtonElement>('.prep-answer-toggle')!.click());
    expect(host.querySelector('.prep-fc-back')?.textContent).toContain('这道题没有生成参考回答');
    await click('‹ 返回全部题目');

    // 追问链在墙上三层全摊开
    expect(wall()[2]!.querySelector('h3')?.textContent).toBe(history.title);
    expect([...wall()[2]!.querySelectorAll('li')].map(el => el.textContent)).toEqual(result.interviewPack.drillDowns[0]!.chain);

    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    await click('复制模拟面试提示词');
    expect(write).toHaveBeenCalledWith(mockInterviewPrompt(saved, eng));
    expect(host.querySelector('[role=status]')?.textContent).toBe('模拟面试提示词已复制。');
    await act(async () => wall()[0]!.querySelector<HTMLButtonElement>('.prep-answer-toggle')!.click());
    await click('确认没问题');
    expect((await readJobs())[0]?.confirmedFindings).toContain(findingKey(result.findings[0]!));
    expect([...host.querySelectorAll('.prep-blocked')].map(el => el.textContent)).toEqual(['A container packages the application and its dependencies.']);
    await click('‹ 返回全部题目');
    expect(host.querySelector('.prep-flags')?.textContent).toBe('1 处待核对1 处待补充');

    // 模拟侧边栏替换了收录的面经。依据照旧显示引句，生成时使用最新列表。
    const latest = (await readJobs())[0]!;
    const changed = addInterviewNote<Job>({ ...latest, interviewNotes: [] }, { text: '另一篇：问了 HTTP 缓存。' }, 'external');
    await act(async () => writeJobs([changed]));
    expect(host.querySelector('.prep-note-change')?.textContent).toBe('生成以后又加了 1 篇、删了 1 篇面经，重新生成后生效');
    expect(host.querySelector('.prep-card .prep-basis')?.textContent).toBe('出自面经：Describe a deployment you worked on.');
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await click('重新生成');
    expect(engine.buildInterviewPack).toHaveBeenCalledTimes(1);
    const replacement = { ...result, dropped: 0, interviewPack: { ...result.interviewPack, noteIds: changed.interviewNotes.map(entry => entry.id), questions: [], drillDowns: [], createdAt: '2026-11-23T01:00:00Z' }, findings: [] };
    vi.mocked(engine.buildInterviewPack).mockResolvedValueOnce(replacement);
    await click('重新生成');
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('覆盖当前面试准备包'));
    expect(engine.buildInterviewPack).toHaveBeenLastCalledWith(expect.objectContaining({ notes: changed.interviewNotes }));
    expect((await readJobs())[0]?.interviewPack).toEqual(replacement.interviewPack);
    expect(host.querySelector('.prep-note-change')).toBeNull();
    expect(host.querySelector('.prep-page')?.textContent).toContain('这次没有生成可用的题目。');
  });

  describe('练习模式', () => {
    const question = (id: string, type: InterviewQuestion['type'], extra: Partial<InterviewQuestion> = {}): InterviewQuestion => ({
      id, type, question: `题目 ${id}`, basis: { kind: 'jd', sourceId: sourceId.jd('flash'), quote: '开发并维护组内服务。' },
      outline: [`${id} 的第一点`, `${id} 的第二点`],
      answer: [{ id: prepSentenceId(id, 1), kind: 'general', text: `${id} 的参考回答。`, citations: [], placeholder: null }], ...extra,
    });
    const pack: InterviewPack = {
      lang: 'zh', noteIds: [], createdAt: '2026-12-10T00:00:00Z',
      questions: [question('q1', 'basics'), question('q2', 'project'), question('q3', 'basics')],
      drillDowns: [{ projectId: 'project.0', projectTitle: '组内服务重构', basis: { sourceId: sourceId.resume('zh'), quote: '重构了组内服务' }, chain: ['做了什么？', '为什么这么拆？', '流量大十倍还行吗？'] }],
    };
    const count = () => host.querySelector('.prep-flash-count')?.textContent;
    const front = () => host.querySelector('.prep-fc-front .prep-fc-q')?.textContent;
    const key = (k: string) => act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); });

    it('右上角从头看全部：第 N / M 张对，正面是题目和一行依据，翻面是回答思路和参考回答，追问链一层一层露出来', async () => {
      await openPrep(jobFixture('flash', { interviewPack: pack }));
      await click('进入练习模式 ›');
      expect(host.querySelector('.prep-group')).toBeNull();
      // 和墙上一样：先项目深挖，再技术基础，最后项目追问
      expect(count()).toBe('全部 · 第 1 / 4 张');
      expect(front()).toBe('题目 q2');
      expect(host.querySelector('.prep-fc-no')?.textContent).toBe('1/ 4');
      expect(host.querySelector('.prep-fc-front .prep-basis')?.textContent).toBe('岗位描述写了：开发并维护组内服务。');
      expect(host.querySelector('.prep-fc')?.textContent).not.toContain('q2 的第一点');
      expect(host.querySelector('.prep-fc')?.textContent).not.toContain('q2 的参考回答');
      expect(button('‹ 上一题').disabled).toBe(true);
      await click('点击翻面');
      expect(host.querySelector('.prep-fc-back .prep-fc-q-small')?.textContent).toBe('题目 q2');
      expect([...host.querySelectorAll('.prep-fc-back h4')].map(h => h.textContent)).toEqual(['回答思路', '参考回答']);
      expect([...host.querySelectorAll('.prep-fc-back .prep-outline li')].map(li => li.textContent)).toEqual(['q2 的第一点', 'q2 的第二点']);
      expect(host.querySelector('.prep-fc-back .prep-answer > p')?.textContent).toBe('q2 的参考回答。');
      await click('翻回题目');
      expect(front()).toBe('题目 q2');
      await key(' ');
      expect(host.querySelector('.prep-fc-back')).not.toBeNull();
      await click('下一题 ›');
      expect(count()).toBe('全部 · 第 2 / 4 张');
      expect(front()).toBe('题目 q1');
      await key('ArrowRight');
      expect(count()).toBe('全部 · 第 3 / 4 张');
      expect(front()).toBe('题目 q3');
      await key('ArrowRight');
      expect(count()).toBe('全部 · 第 4 / 4 张');
      const layers = () => [...host.querySelectorAll('.prep-layers li p')].map(p => p.textContent);
      expect(host.querySelector('.prep-fc-drill .prep-fc-q')?.textContent).toBe('组内服务重构');
      expect(layers()).toEqual(['做了什么？', '……', '……']);
      await click('再追问一层（2 / 3）');
      expect(layers()).toEqual(['做了什么？', '为什么这么拆？', '……']);
      await key(' ');
      expect(layers()).toEqual(['做了什么？', '为什么这么拆？', '流量大十倍还行吗？']);
      expect(host.querySelector('.prep-fc-drill')?.textContent).toContain('追问已结束');
      expect(button('下一个 ›').disabled).toBe(true);
      await key('ArrowLeft');
      expect(front()).toBe('题目 q3');
      await click('‹ 返回全部题目');
      expect(host.querySelectorAll('.prep-group')).toHaveLength(3);
    });

    it('「进入练习模式」只看这一组；点一张卡片从这张开始', async () => {
      await openPrep(jobFixture('flash', { interviewPack: pack }));
      const group = (label: string) => host.querySelector<HTMLElement>(`.prep-group[aria-label="${label}"]`)!;
      await act(async () => group('技术基础').querySelector<HTMLButtonElement>('.prep-group-head button')!.click());
      expect(count()).toBe('技术基础 · 第 1 / 2 张');
      expect(front()).toBe('题目 q1');
      await click('下一题 ›');
      expect(front()).toBe('题目 q3');
      expect(button('下一题 ›').disabled).toBe(true);
      await click('‹ 返回全部题目');
      await act(async () => group('项目追问').querySelector<HTMLButtonElement>('.prep-group-head button')!.click());
      expect(count()).toBe('项目追问 · 第 1 / 1 张');
      await click('‹ 返回全部题目');
      // 点卡片上的题目，或者卡片空白处
      await act(async () => group('技术基础').querySelectorAll<HTMLButtonElement>('.prep-card-q')[1]!.click());
      expect(count()).toBe('全部 · 第 3 / 4 张');
      expect(front()).toBe('题目 q3');
      await click('‹ 返回全部题目');
      await act(async () => group('项目追问').querySelector<HTMLElement>('.prep-card')!.click());
      expect(count()).toBe('全部 · 第 4 / 4 张');
      await click('‹ 返回全部题目');
      // 点「看参考回答」：在「全部」里打开这张，直接是回答面
      await act(async () => group('项目深挖').querySelector<HTMLButtonElement>('.prep-answer-toggle')!.click());
      expect(count()).toBe('全部 · 第 1 / 4 张');
      expect(host.querySelector('.prep-fc-back .prep-answer > p')?.textContent).toBe('q2 的参考回答。');
      await click('下一题 ›');
      expect(front()).toBe('题目 q1');
    });
  });

  it('v0.1 的旧准备包（题目没有类型）：依据是差距的进「你的短板」，其余进「其他」，组上不加说明；存着的数据不改', async () => {
    const old: InterviewPack = {
      lang: 'zh', noteIds: [], createdAt: '2026-11-20T09:00:00.000Z', drillDowns: [],
      questions: [
        { id: 'q1', question: '讲讲你维护过的服务', basis: { kind: 'jd', sourceId: sourceId.jd('old'), quote: '开发并维护组内服务。' }, outline: ['先说场景'], answer: [] },
        { id: 'q2', question: '你用过 Java 吗？', basis: { kind: 'gap', sourceId: null, quote: '没有 Java 经验' }, outline: ['承认没用过'], answer: [] },
      ],
    };
    const job = jobFixture('old', { interviewPack: old });
    await openPrep(job);
    const groups = [...host.querySelectorAll<HTMLElement>('.prep-group')];
    expect(groups.map(group => group.getAttribute('aria-label'))).toEqual(['你的短板', '其他']);
    expect(groups[1]!.querySelector('.prep-group-head')?.textContent).toBe('其他1进入练习模式 ›');
    expect(groups[1]!.querySelector('h3')?.textContent).toBe('讲讲你维护过的服务');
    await click('进入练习模式 ›');
    expect(host.querySelector('.prep-flash-count')?.textContent).toBe('全部 · 第 1 / 2 张');
    expect((await readJobs())[0]).toEqual(job);
  });

  // v0.2 任务单 14：项目深挖、行为题按不同经历给几版回答，版本切换只放在抽认卡回答面上
  it('几版回答：墙上标「N 版回答」；回答面上方切换第几版，用的经历、思路、回答、拦下的句子、【填】、「确认没问题」都跟着换；换一张卡回到第 1 版', async () => {
    const said = (id: string, text: string, extra: Partial<SourcedSentence> = {}): SourcedSentence => ({ id, text, kind: 'general', citations: [], placeholder: null, ...extra });
    const version = (n: number, experience: string, label: string): AnswerVersion => ({
      experience: said(prepVersionSentenceId('q1', n, 'e'), experience, { kind: 'fact', citations: [{ sourceId: sourceId.resume('zh'), quote: label }] }),
      outline: [said(prepVersionSentenceId('q1', n, 'o1'), `先讲${label}的背景`), said(prepVersionSentenceId('q1', n, 'o2'), `再讲${label}里具体做了什么`, { kind: 'fact', citations: [{ sourceId: sourceId.resume('zh'), quote: label }] })],
      answer: [said(prepVersionSentenceId('q1', n, 'a1'), `${label}的第一句。`), said(prepVersionSentenceId('q1', n, 'a2'), `${label}的第二句【填：效果数字】。`, { kind: 'fact', placeholder: '效果数字' })],
    });
    const basis = { kind: 'jd' as const, sourceId: sourceId.jd('versions'), quote: '开发并维护组内服务。' };
    const pack: InterviewPack = {
      lang: 'zh', noteIds: [], createdAt: '2026-12-10T00:00:00Z', drillDowns: [],
      questions: [
        { id: 'q1', type: 'project', question: '讲一个你做过的服务改造', basis, outline: ['通用思路'], answer: [],
          versions: [version(1, '用组内服务重构那段实习经历来讲', '服务重构'), version(2, '用课程项目里写部署脚本的事', '部署脚本')] },
        { id: 'q2', type: 'basics', question: '容器和虚拟机有什么区别', basis, outline: ['先讲隔离方式'], answer: [],
          versions: [{ experience: null, outline: [], answer: [said(prepVersionSentenceId('q2', 1, 'a1'), '容器共享宿主机内核。')] }] },
      ],
    };
    const job = jobFixture('versions', {
      interviewPack: pack,
      findings: [
        { sentenceId: prepVersionSentenceId('q1', 1, 'a1'), layer: 3, type: 'number', reason: '第 1 版的这句数字对不上' },
        { sentenceId: prepVersionSentenceId('q1', 2, 'e'), layer: 1, type: 'missing_citation', reason: '这版用的经历没有标出你资料里的出处' },
        { sentenceId: prepVersionSentenceId('q1', 2, 'o2'), layer: 3, type: 'new_fact', reason: '第 2 版思路里多了原文没有的事' },
      ],
    });
    await openPrep(job);
    const group = (label: string) => host.querySelector<HTMLElement>(`.prep-group[aria-label="${label}"]`)!;
    // 墙上：标记行写几版；所有版本的待核对、要你补加起来；只有一版的题不写
    expect(group('项目深挖').querySelector('.prep-flags')?.textContent).toBe('2 版回答3 处待核对2 处待补充');
    expect(group('技术基础').querySelector('.prep-flags')).toBeNull();
    expect(group('项目深挖').querySelector('.prep-answer, .prep-versions')).toBeNull();

    await act(async () => group('项目深挖').querySelector<HTMLButtonElement>('.prep-answer-toggle')!.click());
    const back = () => host.querySelector<HTMLElement>('.prep-fc-back')!;
    const tabs = () => [...back().querySelectorAll<HTMLButtonElement>('.prep-version')];
    const shown = () => ({
      experience: back().querySelector('.prep-exp > p')?.textContent,
      outline: [...back().querySelectorAll('.prep-outline li > span')].map(el => el.textContent),
      answer: [...back().querySelectorAll('.prep-answer > p')].map(p => p.textContent).join(''),
      blocked: [...back().querySelectorAll('.prep-blocked')].map(el => el.textContent),
      reasons: [...back().querySelectorAll('.prep-finding > span')].map(el => el.textContent),
      fills: [...back().querySelectorAll('mark.prep-placeholder')].map(el => el.textContent),
    });
    expect(tabs().map(tab => [tab.textContent, tab.getAttribute('aria-selected')])).toEqual([
      ['第 1 版 · 用组内服务重构那段实习经历来讲', 'true'], ['第 2 版 · 用课程项目里写部署脚本的事', 'false'],
    ]);
    expect([...back().querySelectorAll('h4')].map(h => h.textContent)).toEqual(['这版用的经历', '回答思路', '参考回答']);
    expect(shown()).toEqual({
      experience: '用组内服务重构那段实习经历来讲',
      outline: ['先讲服务重构的背景', '再讲服务重构里具体做了什么'],
      answer: '服务重构的第一句。服务重构的第二句【填：效果数字】。',
      blocked: ['服务重构的第一句。'], reasons: ['第 1 版的这句数字对不上'], fills: ['【填：效果数字】'],
    });
    expect(back().textContent).not.toContain('通用思路');

    await act(async () => tabs()[1]!.click());
    expect(tabs().map(tab => tab.getAttribute('aria-selected'))).toEqual(['false', 'true']);
    expect(shown()).toEqual({
      experience: '用课程项目里写部署脚本的事',
      outline: ['先讲部署脚本的背景', '再讲部署脚本里具体做了什么'],
      answer: '部署脚本的第一句。部署脚本的第二句【填：效果数字】。',
      blocked: ['用课程项目里写部署脚本的事', '再讲部署脚本里具体做了什么'],
      reasons: ['这版用的经历没有标出你资料里的出处', '第 2 版思路里多了原文没有的事'],
      fills: ['【填：效果数字】'],
    });
    // 在第 2 版确认思路里那条，只放行那一条；第 1 版的照旧拦着
    await act(async () => back().querySelector<HTMLButtonElement>('.prep-outline .prep-finding button')!.click());
    expect((await readJobs())[0]?.confirmedFindings).toEqual([`${prepVersionSentenceId('q1', 2, 'o2')}:new_fact`]);
    expect(shown().blocked).toEqual(['用课程项目里写部署脚本的事']);
    expect(tabs()[1]!.getAttribute('aria-selected')).toBe('true');
    await act(async () => tabs()[0]!.click());
    expect(shown().blocked).toEqual(['服务重构的第一句。']);

    // 换到下一张再回来：回到第 1 版
    await act(async () => tabs()[1]!.click());
    await click('下一题 ›');
    expect(host.querySelector('.prep-fc-front .prep-fc-q')?.textContent).toBe('容器和虚拟机有什么区别');
    await click('点击翻面');
    // 只有一版：没有切换，也没有「用的经历」；这一版没写思路，用出题那次的思路
    expect(back().querySelector('.prep-versions, .prep-exp')).toBeNull();
    expect([...back().querySelectorAll('.prep-outline li')].map(li => li.textContent)).toEqual(['先讲隔离方式']);
    await click('‹ 上一题');
    await click('点击翻面');
    expect(tabs().map(tab => tab.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    expect(shown().experience).toBe('用组内服务重构那段实习经历来讲');
    // 墙上的数跟着少一处
    await click('‹ 返回全部题目');
    expect(group('项目深挖').querySelector('.prep-flags')?.textContent).toBe('2 版回答2 处待核对2 处待补充');
  });

  it('生成时缺 key 会提醒，NoResumeError 原样显示', async () => {
    await openPrep(jobFixture('no-resume'), { resumes: {}, fields: [], thoughts: [], deepNotes: [] });
    await click('生成面试准备包');
    expect(host.querySelector('[role=alert]')?.textContent).toBe('请先在管理页填写 API key。');
    expect(engine.buildInterviewPack).not.toHaveBeenCalled();
    const problem = new NoResumeError();
    vi.mocked(engine.buildInterviewPack).mockRejectedValueOnce(problem);
    await writeSettings({ apiKey: 'fixture-interview-only' });
    await click('生成面试准备包');
    expect(host.querySelector('[role=alert]')?.textContent).toBe(problem.message);
    expect((await readJobs())[0]?.interviewPack).toBeUndefined();
  });

  it('待办事项、面试中行和岗位详情都能进面试准备，已结束也能进', async () => {
    const interview = jobFixture('interview row', { group: 'interviewing' });
    const ended = jobFixture('ended row', { group: 'ended', endReason: 'withdrawn' });
    await writeProfile(eng);
    await writeJobs([interview, ended]);
    await mount('我的投递');
    await clickElement('.next-jobs button');
    expect(window.location.hash).toBe('#prep/interview%20row');
    expect(host.querySelector('.prep-page')).not.toBeNull();
    await click('‹ 我的投递');
    expect(host.querySelector('.job-detail')).not.toBeNull();
    await clickElement('[aria-label="关闭岗位详情"]');
    await panel('面试中');
    await clickElement('.job-row .job-open');
    expect(window.location.hash).toBe('#prep/interview%20row');
    await hash('#job/ended%20row');
    await clickElement('.job-prep-open');
    expect(window.location.hash).toBe('#prep/ended%20row');
    expect((await readJobs())[1]?.group).toBe('ended');
    await hash('#prep/deleted');
    expect(host.querySelector('[role=status]')?.textContent).toBe('这个岗位已不存在。');
  });
});

describe('备份设置', () => {
  const settings = { apiKey: 'fixture-preserved-key' };
  const original = [jobFixture('current')];
  const incoming = [jobFixture('from-backup'), jobFixture('another-backup-job', { group: 'ended', endReason: 'offer' })];
  const exportedAt = '2026-11-23T14:00:00.000Z';

  async function openBackup() {
    await writeSettings(settings);
    await writeProfile(eng);
    await writeJobs(original);
    await mount('备份');
    expect(window.location.hash).toBe('#backup');
  }

  async function chooseBackup(text = JSON.stringify(makeBackup({ profile: algo, packs: incoming, settings }, exportedAt))) {
    const picker = host.querySelector<HTMLInputElement>('input[aria-label="备份 JSON 文件"]')!;
    const file = new File([text], 'fixture.json', { type: 'application/json' });
    Object.defineProperty(picker, 'files', { configurable: true, value: [file] });
    await act(async () => { picker.dispatchEvent(new Event('change', { bubbles: true })); });
  }

  it('导出下载包含当前资料和岗位的 JSON，去掉 API key', async () => {
    await openBackup();
    const objectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fixture-backup');
    const downloaded = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloaded(this.download); });
    await click('导出备份');
    expect(host.querySelector('.backup-panel')?.textContent).toContain('不包含 API key');
    expect(downloaded).toHaveBeenCalledWith(expect.stringMatching(/^job-application-kit-backup-\d{8}\.json$/));
    const contents = await (objectUrl.mock.calls[0]![0] as Blob).text();
    expect(JSON.parse(contents)).toMatchObject({ data: { profile: eng, packs: original, settings: { apiKey: null } } });
    expect(contents).not.toContain(settings.apiKey);
    expect(await readSettings()).toEqual(settings);
  });

  it('确认之前显示两份摘要；取消不写入，确认后换掉资料和岗位并刷新界面', async () => {
    await openBackup();
    await chooseBackup();
    const preview = host.querySelector('.backup-preview')!;
    expect(preview.textContent).toContain('备份内容' + summaryText(backupSummary({ profile: algo, packs: incoming })));
    expect(preview.textContent).toContain('现有内容' + summaryText(backupSummary({ profile: eng, packs: original })));
    expect(preview.querySelector('time')?.dateTime).toBe(exportedAt);
    expect(preview.textContent).toContain('覆盖现有资料和岗位');
    expect(await readProfile()).toEqual(eng);
    await click('取消');
    expect(await readJobs()).toEqual(original);
    expect(host.querySelector('.backup-preview')).toBeNull();

    await chooseBackup();
    await click('确认导入');
    expect(await readProfile()).toEqual(algo);
    expect(await readJobs()).toEqual(incoming);
    expect(await readSettings()).toEqual(settings);
    expect(host.querySelector('.backup-panel [role=status]')?.textContent).toBe('备份已导入。');
    expect(host.querySelector('nav [aria-label="我的投递"]')?.textContent).toBe('我的投递2');
    await panel('简历');
    expect(host.querySelector('.resume-sheet')?.textContent).toContain(algo.fields[0]!.value);
  });

  it('格式错误时撤掉确认入口，原样显示 parseBackup 的提示且不写入', async () => {
    await openBackup();
    await chooseBackup();
    const invalid = '{"app":"another-app"}';
    await chooseBackup(invalid);
    const parsed = parseBackup(invalid);
    expect(parsed.ok).toBe(false);
    expect(host.querySelector('.backup-panel [role=alert]')?.textContent).toBe(!parsed.ok && parsed.error);
    expect(host.querySelector('.backup-preview')).toBeNull();
    expect(await readProfile()).toEqual(eng);
    expect(await readJobs()).toEqual(original);
    expect(await readSettings()).toEqual(settings);
  });

  it('写岗位失败时恢复原资料，保留备份预览以便重试', async () => {
    await openBackup();
    await chooseBackup();
    const storage = browser.storage.local;
    const set = storage.set.bind(storage);
    vi.spyOn(storage, 'set').mockImplementation(async items => {
      if (STORAGE_KEYS.packs.slice('local:'.length) in items) throw new Error('无法写入岗位');
      await set(items);
    });
    await click('确认导入');
    expect(host.querySelector('.backup-panel [role=alert]')?.textContent).toBe('无法写入岗位');
    expect(host.querySelector('.backup-preview')).not.toBeNull();
    expect(await readProfile()).toEqual(eng);
    expect(await readJobs()).toEqual(original);
  });
});
