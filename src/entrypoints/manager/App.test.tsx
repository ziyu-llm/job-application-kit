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
import { readJobs, readProfile, writeProfile, writeJobs, readSettings, readTheme, writeSettings, writeTheme } from '../../storage';
import { algo } from '../../../tests/fixtures/personas/algo';
import { eng } from '../../../tests/fixtures/personas/eng';
import {
  addInterviewNote, backupSummary, changeDecision, FORM_INFO_KEYS, FORM_INFO_LABELS, makeBackup,
  managerHash, NoResumeError, parseBackup, prepSentenceId, prepVersionSentenceId, profileToSources, progressOf,
  setChangeDecision, sourceId, STORAGE_KEYS, summaryText,
  type AnswerVersion, type Job, type EngineApi, type InterviewPack, type InterviewQuestion, type Profile, type ProfileField, type SourcedSentence, type TailoringResult, legacyView,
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
/** 先点左边目录；个人资料里的几块再点分页和页内目录 */
async function panel(label: string) {
  if (['API key', '备份'].includes(label)) { await act(async () => host.querySelector<HTMLElement>('.nav [aria-label="设置"]')!.click()); return; }
  const hashes: Record<string, string> = { 网申常用资料: '#form', 开放题: '#thoughts', 深度履历: '#deep' };
  await act(async () => host.querySelector<HTMLElement>(`.nav [aria-label="${label === '简历' || hashes[label] ? '我的资料' : label}"]`)!.click());
  if (!hashes[label]) return;
  await act(async () => host.querySelector<HTMLElement>('.me .seg [href="#form"]')!.click());
  await act(async () => host.querySelector<HTMLElement>(`.toc [href="${hashes[label]}"]`)!.click());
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
    const readLabels = [...section.querySelectorAll('.fd > span')];
    expect(readLabels.map(label => label.textContent)).toEqual(FORM_INFO_KEYS.map(key => FORM_INFO_LABELS[key].label));
    for (const group of FORM_GROUPS) {
      const controls = [...section.querySelectorAll<HTMLInputElement>(`[aria-label="${group.title}"] :is(input,select)`)];
      expect(controls.map(item => item.getAttribute('data-form-key'))).toEqual(group.keys);
      expect(controls.every(item => item.value === '')).toBe(true);
      expect(controls.filter(item => item.tagName === 'INPUT').map(item => item.placeholder)).toEqual(group.keys.filter(key => !['gender', 'politicalStatus', 'country', 'acceptTransfer', 'relocate', 'usWorkAuth', 'usSponsorship', 'languageLevel'].includes(key)).map(key => FORM_INFO_LABELS[key].placeholder || '未填写'));
    }
    await input(FORM_INFO_LABELS.firstName.label, 'Yu');
    await input(FORM_INFO_LABELS.lastName.label, 'Zhou');
    expect((await readProfile()).formInfo).toMatchObject({ firstName: 'Yu', lastName: 'Zhou' });
    await input(FORM_INFO_LABELS.firstName.label, ''); await input(FORM_INFO_LABELS.lastName.label, '');
    await input(FORM_INFO_LABELS.gender.label, '女');
    expect((await readProfile()).formInfo).toEqual({ gender: '女' });
    await input(FORM_INFO_LABELS.linkedin.label, 'https://example.com/profile');
    await input(FORM_INFO_LABELS.gender.label, '');
    expect((await readProfile()).formInfo).toEqual({});
    expect(legacyView(await readProfile()).formInfo).toEqual({ linkedin: 'https://example.com/profile' });
    expect(host.querySelector('.page')?.textContent).not.toContain('已保存');
    await act(async () => root.unmount()); root = createRoot(host); await mount('网申常用资料');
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
    await click('使用这份文字');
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
    await click('重新识别简历');
    expect(host.querySelector('dialog')?.textContent).toContain('处手动修改将被替换');
    await click('确认重新识别');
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
    expect(host.querySelector('[aria-label="开始使用清单"]')?.textContent).toContain('填写 API key');
    expect(engine.splitFields).not.toHaveBeenCalled();
    expect([...host.querySelectorAll('button')].some(b => b.textContent === '保存资料')).toBe(false);
    await input('粘贴中文原文', eng.resumes.zh!.text); await click('使用这份文字');
    const stored = await readProfile();
    expect(stored.resumes.zh?.text).toBe(eng.resumes.zh!.text);
    expect(engine.splitFields).not.toHaveBeenCalled();
    expect(host.querySelector('.resume-sheet [role=alert]')?.textContent).toContain('请先填写 API key');
    expect(host.querySelector('.filec b')?.textContent).toBe('粘贴的文字');
    expect(host.querySelector('.filec .sub')?.textContent).toMatch(/^\d\d-\d\d 导入，已识别 0 项内容$/);
    expect(host.querySelector('.filec time')?.getAttribute('datetime')).toBe(stored.resumes.zh?.importedAt);
  });
  it('简历删除需确认，删除中文简历及中文字段，保留英文和 shared；换一份触发上传', async () => {
    await writeProfile(eng); await mount();
    const fileInput = host.querySelector('input[type=file]') as HTMLInputElement;
    const picker = vi.spyOn(fileInput, 'click'); await click('选择简历文件'); expect(picker).toHaveBeenCalledOnce();
    await click('删除简历');
    expect(host.querySelector('dialog')?.textContent).toContain('将同时删除简历文件和识别出的中文内容');
    await click('取消');
    expect((await readProfile()).resumes.zh).toBeDefined();
    await click('删除简历'); await click('确认删除');
    const stored = await readProfile();
    expect(stored.resumes.zh).toBeUndefined(); expect(stored.resumes.en).toEqual(eng.resumes.en);
    expect(stored.fields).toEqual(eng.fields.filter(f => f.lang !== 'zh'));
    expect(stored.fields.some(f => f.lang === 'shared')).toBe(true);
    expect(host.querySelector('.drop')?.textContent).toContain('尚未导入中文简历');
  });
  it('开放题和深度履历的增删改、语言、归属保存后保留', async () => {
    await mount('开放题'); await click('＋ 添加开放题');
    expect(host.querySelector('[aria-label="题目"]')).toBeNull();
    await input('语言', 'en'); await input('主题', 'other');
    await input('题目', eng.thoughts[1]!.title); await input('答案', eng.thoughts[1]!.text);
    await panel('深度履历'); await click('＋ 添加项目 / 实习');
    await input('项目或实习名称', eng.deepNotes[0]!.title);
    await input('技术栈（用逗号分隔）', ' Go, , Redis ， Docker , ');
    await click('＋ 添加一条'); await input('贡献', 'team');
    await input('细节', eng.deepNotes[0]!.items[0]!.text);
    const profile = await readProfile();
    expect(profile.thoughts[0]).toMatchObject({ lang: 'en', topic: 'other', title: eng.thoughts[1]!.title, text: eng.thoughts[1]!.text });
    expect(profile.deepNotes[0]?.techStack).toEqual(['Go', 'Redis', 'Docker']);
    expect(profile.deepNotes[0]?.items[0]).toMatchObject({ ownership: 'team', text: eng.deepNotes[0]!.items[0]!.text });
    await clickElement('[aria-label="删除第 1 条"]'); await click('删除这段经历'); await panel('开放题'); await click('删除');
    expect((await readProfile()).thoughts).toEqual([]); expect((await readProfile()).deepNotes).toEqual([]);
  });

  it('删掉的开放题、经历、细节都能撤销，放回原位；这中间别处加的也留着', async () => {
    await writeProfile(eng); await mount('开放题');
    await act(async () => host.querySelector<HTMLElement>('.qa .acts button')!.click());
    expect((await readProfile()).thoughts).toHaveLength(eng.thoughts.length - 1);
    const added = { id: 'elsewhere', lang: 'zh' as const, topic: 'strength' as const, title: '', text: '另一页写的虚构答案' };
    await act(async () => { const now = await readProfile(); await writeProfile({ ...now, thoughts: [...now.thoughts, added] }); });
    await click('撤销'); await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect((await readProfile()).thoughts.map(t => t.id)).toEqual([...eng.thoughts.map(t => t.id), 'elsewhere']);
    await act(async () => host.querySelector<HTMLElement>('.dp h3 button')!.click());
    await clickElement('[aria-label="删除第 1 条"]'); await click('撤销'); await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect((await readProfile()).deepNotes).toEqual(eng.deepNotes);
    await click('删除这段经历'); await click('撤销'); await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect((await readProfile()).deepNotes).toEqual(eng.deepNotes);
  });
  it('第一次导入的文件太大：内容照样导入，说清楚文件没保存', async () => {
    await writeSettings({ apiKey: 'fixture-upload-only' }); await mount();
    const upload = mockResumeFile('pdf');
    Object.defineProperty(host.querySelector<HTMLInputElement>('input[type=file]')!.files![0]!, 'size', { value: 11 * 1024 * 1024 });
    await upload(); await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect((await readProfile()).resumes.zh?.text).toBe(eng.resumes.zh!.text);
    expect((await readProfile()).resumes.zh?.file).toBeUndefined();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('简历内容已导入，文件未保存：文件超过 10 MB');
  });
  it('上传后先读取并保存原文，再自动拆字段到简历纸；读取失败时保留上次资料', async () => {
    await writeProfile({ ...eng, fields: eng.fields.filter(f => f.lang !== 'zh') }); await writeSettings({ apiKey: 'fixture-upload-only' }); await mount();
    const reading = Promise.withResolvers<ArrayBuffer>();
    const splitting = Promise.withResolvers<ProfileField[]>();
    const storedOnSplit = vi.fn();
    vi.mocked(engine.splitFields).mockImplementationOnce(async () => {
      storedOnSplit((await readProfile()).resumes.zh);
      return splitting.promise;
    });
    const upload = mockResumeFile('pdf', () => reading.promise);
    await upload();
    expect(host.querySelector('.resume-pick')?.textContent).toBe('正在读取简历…');
    expect(engine.splitFields).not.toHaveBeenCalled();
    await act(async () => { reading.resolve(new ArrayBuffer(0)); });
    expect(engineFactory).toHaveBeenLastCalledWith({ apiKey: 'fixture-upload-only' });
    expect(engine.extractResumeText).toHaveBeenCalledWith({ data: expect.any(ArrayBuffer), fileName: 'fixture.pdf', lang: 'zh' });
    const resume = expect.objectContaining({ text: eng.resumes.zh!.text, fileName: 'fixture.pdf', origin: 'pdf' });
    expect(storedOnSplit).toHaveBeenCalledWith(resume);
    expect(engine.splitFields).toHaveBeenCalledExactlyOnceWith(resume);
    expect(host.querySelector('.resume-pick')?.textContent).toBe('正在识别简历…');
    await act(async () => { splitting.resolve([eng.fields[0]!]); });
    expect(host.querySelector('.resume-sheet .resume-read')?.textContent).toContain(eng.fields[0]!.value);
    expect(host.textContent).toContain('已识别 1 项内容，请逐项核对');
    expect((await readProfile()).fields.filter(f => f.lang === 'zh' || f.lang === 'shared')).toEqual([eng.fields[0]!]);
    expect(host.querySelector('.filec .warn')?.textContent).toContain('PDF 的文字顺序可能乱');
    await click('核对简历原文');
    expect(host.querySelector('pre')?.textContent).toBe(eng.resumes.zh!.text);
    vi.mocked(engine.extractResumeText).mockRejectedValueOnce(new Error('读取失败'));
    await upload();
    expect(host.querySelector('[role=alert]')?.textContent).toBe('文件已更换，简历内容未更新：读取失败');
    expect(host.querySelector('pre')?.textContent).toBe(eng.resumes.zh!.text);
    expect(engine.splitFields).toHaveBeenCalledTimes(1);
  });
  it('换一份文字相同的简历：只换文件，不重新识别，改过的内容都在', async () => {
    await writeProfile(eng); await mount(); await panel('简历');
    const old = eng.resumes.zh!;
    vi.mocked(engine.extractResumeText).mockResolvedValueOnce({ ...old, text: old.text.split('\n').reverse().join(' \n') });
    await mockResumeFile('pdf')(); await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const saved = await readProfile();
    expect(saved.resumes.zh).toEqual({ ...old, fileName: 'fixture.pdf', file: expect.objectContaining({ name: 'fixture.pdf' }) });
    expect(saved.fields).toEqual(eng.fields); expect(engine.splitFields).not.toHaveBeenCalled();
    expect(host.querySelector('[aria-label="简历文件"]')!.textContent).toContain('fixture.pdf');
  });
  it('换一份文字不同的简历：先换好文件再问；先不用就不动内容；识别失败旧内容还在，成功才替换', async () => {
    await writeProfile(eng); await writeSettings({ apiKey: 'fixture-upload-only' }); await mount(); await panel('简历');
    const next = { ...eng.resumes.zh!, text: `${eng.resumes.zh!.text}\n新加的一段`, importedAt: '2026-12-13T00:00:00Z' };
    const pick = async () => { vi.mocked(engine.extractResumeText).mockResolvedValueOnce(next); await mockResumeFile('pdf')(); await act(async () => { await new Promise(r => setTimeout(r, 20)); }); };
    const ask = () => host.querySelector('[aria-label="简历内容有变化"]');
    await pick(); expect(ask()).not.toBeNull(); expect((await readProfile()).resumes.zh!.file!.name).toBe('fixture.pdf');
    await click('保留现有内容'); expect(ask()).toBeNull();
    expect((await readProfile()).resumes.zh!.text).toBe(eng.resumes.zh!.text); expect(engine.splitFields).not.toHaveBeenCalled();
    await pick(); vi.mocked(engine.splitFields).mockRejectedValueOnce(new Error('连不上'));
    await click('重新识别'); expect((await readProfile()).fields).toEqual(eng.fields); expect(ask()).not.toBeNull();
    vi.mocked(engine.splitFields).mockResolvedValueOnce([eng.fields[0]!]);
    await click('重新识别'); await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const saved = await readProfile(); expect(ask()).toBeNull();
    expect(saved.resumes.zh).toMatchObject({ text: next.text, file: { name: 'fixture.pdf' } });
    expect(saved.fields.filter(f => f.lang === 'zh' || f.lang === 'shared')).toEqual([eng.fields[0]!]);
  });
  it('自动字段识别失败时保留已上传原文，在简历纸上显示原因并可直接重试', async () => {
    await writeSettings({ apiKey: 'fixture-upload-only' }); await mount();
    const resume = { ...eng.resumes.zh!, origin: 'docx' as const, fileName: 'fixture.docx' };
    vi.mocked(engine.extractResumeText).mockResolvedValueOnce(resume);
    vi.mocked(engine.splitFields).mockRejectedValueOnce(new Error('Claude 返回的简历内容格式不正确，请重试'));
    await mockResumeFile('docx')();
    expect((await readProfile()).resumes.zh).toEqual({ ...resume, file: expect.objectContaining({ name: 'fixture.docx' }) });
    expect((await readProfile()).fields).toEqual([]);
    expect(host.querySelector('.resume-sheet .raw')?.textContent).toBe(resume.text);
    expect(host.querySelector('.resume-sheet [role=alert]')?.textContent).toBe('Claude 返回的简历内容格式不正确，请重试');
    const retry = host.querySelector<HTMLButtonElement>('.resume-sheet button')!;
    expect(retry.textContent).toBe('重新识别简历');
    await act(async () => { retry.click(); });
    expect(engine.extractResumeText).toHaveBeenCalledTimes(1);
    expect(engine.splitFields).toHaveBeenCalledTimes(2);
    expect(host.querySelector('.resume-sheet [role=alert]')).toBeNull();
    expect(host.querySelector('.resume-sheet .resume-read')?.textContent).toContain(eng.fields[0]!.value);
  });
  it('目录按定好的顺序，只呈现选中的一个面板', async () => {
    await writeProfile({ ...eng, fields: eng.fields.map((field, index) => ({ ...field, confirmed: index > 1 })), formInfo: { gender: '女', hukou: '上海' } });
    await writeSettings({ apiKey: 'fixture-state' });
    const job = jobFromSelection({ type: 'SELECTION_CAPTURED', text: '岗位', url: 'https://example.com', pageTitle: '', lang: { lang: 'zh', confidence: 'high' } }, 'zh', 'nav', '2026-11-21T00:00:00Z');
    await writeJobs([job]); await mount();
    const nav = host.querySelector('nav')!;
    expect([...nav.querySelectorAll('.it')].map(item => item.textContent)).toEqual(['看板', '新岗位', '我的投递', '我的资料', '面试准备', '设置', '浅色模式']);
    expect(nav.querySelector('[aria-current=page]')?.textContent).toBe('我的资料');
    expect(host.querySelector('section[aria-label="简历"]')).not.toBeNull();
    expect(host.querySelector('section[aria-label="开放题"]')).toBeNull();
    await panel('开放题');
    expect(host.querySelector('section[aria-label="简历"]')).toBeNull();
    expect(host.querySelector('section[aria-label="开放题"]')).not.toBeNull();
    await panel('API key');
    expect(host.textContent).toContain('数据仅存本机，自动保存');
  });

  it('首次打开显示两件事清单；填好 key 并导入简历后清单消失', async () => {
    await act(async () => root.render(<App engineFactory={engineFactory} />));
    expect(host.querySelector('[aria-label="开始使用清单"]')?.textContent).toContain('开始使用前，请完成两项设置');
    expect(host.querySelector('nav [aria-current=page]')?.textContent).toBe('看板');
    await click('填写');
    await input('Claude API key', 'sk-ant-' + 'x'.repeat(24)); await click('保存 key');
    expect(host.querySelector('[aria-label="开始使用清单"]')).not.toBeNull();
    await click('导入');
    await input('粘贴中文原文', eng.resumes.zh!.text); await click('使用这份文字');
    expect(host.querySelector('[aria-label="开始使用清单"]')).toBeNull();
    await panel('API key'); await click('删除 key');
    expect((await readSettings()).apiKey).toBeNull();
    expect(host.querySelector('input[type=password]')).not.toBeNull();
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
    await clickElement('.seg [href="#resume/en"]');
    expect(paper()).toContain('Yu Zhou'); expect(paper()).not.toContain('周屿');
    expect(paper()).toContain('yu.zhou@example.com');
    expect(host.querySelector('.seg [aria-current=page]')?.textContent).toBe('英文简历');
    await clickElement('.seg [href="#resume/zh"]');
    expect(paper()).toContain('周屿');
    expect(engine.splitFields).not.toHaveBeenCalled();
  });

  it('点虚线空项可在纸上补填，保存为本人提供的共用资料', async () => {
    await writeProfile(eng); await mount();
    expect(host.querySelector('.resume-sheet input')).toBeNull();
    await click('＋ 个人网站');
    await input('个人网站', 'https://example.com/portfolio');
    expect(host.querySelector('.quote')?.textContent).toContain('由你手动填写');
    expect((await readProfile()).fields.find(field => field.section === 'link' && field.key === 'url')).toMatchObject({ value: 'https://example.com/portfolio', lang: 'shared', userEdited: true, quote: '' });
    await click('完成');
    expect(host.querySelector('.resume-sheet')?.textContent).toContain('已手动修改');
    await clickElement('.seg [href="#resume/en"]');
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

  it('常用资料的八个分组覆盖全部 28 个 key，每项只出现一次，政治面貌有五个选项', async () => {
    const keys = FORM_GROUPS.flatMap(group => group.keys);
    expect(keys).toEqual([...FORM_INFO_KEYS]);
    expect(new Set(keys).size).toBe(28);
    await mount('网申常用资料');
    const section = host.querySelector('section[aria-label="网申常用资料"]')!;
    expect([...section.querySelectorAll('[role=group]')].map(group => group.getAttribute('aria-label')))
      .toEqual(['个人信息', '籍贯户口', '现居地址', '求职意向', '美国工作许可', '语言和成绩', '紧急联系人', '链接']);
    expect(section.querySelectorAll('[data-form-key]')).toHaveLength(28);
    const politics = section.querySelector<HTMLSelectElement>('[aria-label="政治面貌"]')!;
    expect([...politics.options].filter(option => option.value).map(option => option.value)).toEqual([...POLITICAL_OPTIONS]);
    expect(section.querySelector<HTMLInputElement>('[aria-label="出生日期"]')?.type).toBe('date');
    await input('政治面貌', '中共预备党员');
    expect((await readProfile()).formInfo?.politicalStatus).toBe('中共预备党员');
    await input('政治面貌', '');
    expect((await readProfile()).formInfo).not.toHaveProperty('politicalStatus');
  });

  it('历史下拉值显示为额外选项，改其他字段与重载时都不会丢失', async () => {
    await writeProfile({ ...eng, formInfo: { gender: '暂不透露', politicalStatus: '民主党派成员' } });
    await mount('网申常用资料');
    const get = (label: string) => host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
    expect(get('性别').value).toBe('暂不透露');
    expect(get('政治面貌').selectedOptions[0]?.textContent).toBe('民主党派成员');
    await input('籍贯', '浙江杭州');
    expect((await readProfile()).formInfo).toMatchObject({ gender: '暂不透露', politicalStatus: '民主党派成员', nativePlace: '浙江杭州' });
    await act(async () => root.unmount()); root = createRoot(host); await mount('网申常用资料');
    expect(get('政治面貌').value).toBe('民主党派成员');
    await input('性别', '女'); await input('政治面貌', '群众');
    expect((await readProfile()).formInfo).toMatchObject({ gender: '女', politicalStatus: '群众' });
  });

  it('出生日期旧格式保持原值并提示，只有年月时提示补到哪一天，补全后变成日期框，清空后删除 key', async () => {
    await writeProfile({ ...eng, formInfo: { birthDate: '2002年3月', availableFrom: '随时到岗' } });
    await mount('网申常用资料');
    expect(host.querySelector<HTMLInputElement>('[data-form-key=availableFrom]')?.value).toBe('随时到岗');
    const birth = host.querySelector<HTMLInputElement>('input[aria-label="出生日期"]')!;
    expect(birth.type).toBe('text'); expect(birth.value).toBe('2002年3月');
    expect(birth.closest('label')?.textContent).toContain('请补到哪一天');
    expect((await readProfile()).formInfo?.birthDate).toBe('2002年3月');
    await input('民族', '汉族');
    expect((await readProfile()).formInfo?.birthDate).toBe('2002年3月');
    await input('出生日期', '2002-03');
    expect(host.querySelector<HTMLInputElement>('input[aria-label="出生日期"]')?.type).toBe('text');
    await input('出生日期', '2002-03-09');
    expect(host.querySelector<HTMLInputElement>('input[aria-label="出生日期"]')?.type).toBe('date');
    expect((await readProfile()).formInfo?.birthDate).toBe('2002-03-09');
    await input('出生日期', '');
    expect((await readProfile()).formInfo).not.toHaveProperty('birthDate');
  });

  it('开放题折叠显示，展开后编辑不自动收起；深度履历先看后改', async () => {
    await writeProfile(eng); await mount('开放题');
    const thought = host.querySelector<HTMLDetailsElement>('.qa')!;
    expect(thought.open).toBe(false);
    expect(thought.querySelector('summary')?.textContent).toContain(eng.thoughts[0]!.title);
    await act(async () => { thought.open = true; thought.dispatchEvent(new Event('toggle')); });
    await input('答案', '我想做把模型变成可靠产品的那一层。');
    expect(thought.open).toBe(true);
    await panel('深度履历');
    const deep = host.querySelector<HTMLElement>('.dp')!;
    expect(deep.querySelector('input')).toBeNull();
    expect(deep.querySelectorAll('.ev')).toHaveLength(eng.deepNotes[0]!.items.length);
    expect(deep.textContent).toContain('Go、MySQL、Redis、Docker');
    await act(async () => deep.querySelector<HTMLElement>('h3 button')!.click());
    expect(deep.querySelector<HTMLInputElement>('[aria-label="项目或实习名称"]')?.value).toBe(eng.deepNotes[0]!.title);
  });

});


it.each([
  ['basic', ['name', 'city', 'phone', 'email', 'github', 'website']],
  ['education', ['school', 'major', 'degree', 'gpa', 'start', 'end', 'courses']],
  ['experience', ['company', 'title', 'start', 'end', 'description']],
  ['project', ['name', 'role', 'start', 'end', 'link', 'description']],
] as const)('%s 字段不随模型顺序变化，短字段成对且长字段在后', async (section, keys) => {
  const fields: ProfileField[] = [...keys].reverse().map(key => ({
    id: `${section}.${key}`, section, index: 0, key, value: ['github', 'website'].includes(key) ? `https://${key}.example.com/zhou` : eng.fields[0]!.value,
    quote: eng.fields[0]!.quote, lang: ['phone', 'email', 'github', 'website', 'link'].includes(key) ? 'shared' : 'zh',
  }));
  await writeProfile({ ...eng, fields }); await mount(); await clickElement('.resume-read');
  const cards = [...host.querySelectorAll('.detail .field-card')];
  expect(cards.map(card => card.querySelector('input,textarea')?.id)).toEqual(keys.map(key => ['github', 'website'].includes(key) ? `field-shared.basic.0.${key}` : `field-${section}.${key}`));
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
  expect(host.querySelector('.resume-read')?.getAttribute('aria-label')).toBe('编辑证书和获奖 · 3 条');
  await clickElement('.resume-read');
  expect(host.querySelectorAll('.detail')).toHaveLength(1);
  expect(host.querySelector('.detail h3')?.textContent).toBe('证书和获奖 · 3 条');
  expect(host.querySelectorAll('.detail input')).toHaveLength(3);
  expect(host.querySelector('.detail textarea')).toBeNull();
  expect(host.querySelector('.detail .field-card label')).toBeNull();
  expect([...host.querySelectorAll('.detail input')].map(field => field.getAttribute('aria-label'))).toEqual(['证书或奖项 1', '证书或奖项 2', '证书或奖项 3']);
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
    id: `${section}.${key}`, section, index: 0, key, value: ['github', 'website'].includes(key) ? `https://${key}.example.com/zhou` : eng.fields[0]!.value,
    quote: eng.fields[0]!.quote, lang: ['phone', 'email', 'website', 'link'].includes(key) ? 'shared' : 'zh',
  }));
  await writeProfile({ ...eng, fields }); await mount(); await clickElement('.resume-read');
  const cards = [...host.querySelectorAll('.detail .field-card')];
  expect(cards.map(card => card.querySelector('input,textarea')?.id)).toEqual(keys.map(key => ['github', 'website'].includes(key) ? `field-shared.basic.0.${key}` : `field-${section}.${key}`));
  for (const [index, key] of keys.entries()) {
    expect(cards[index]?.classList.contains('wide')).toBe((fullWidth as readonly string[]).includes(key));
  }
});

function jobFixture(id: string, patch: Partial<Job> = {}): Job {
  return {
    id, company: '纸杉科技', role: '后端实习生', lang: 'zh', stage: 'collected', createdAt: '2026-11-22T10:00:00Z',
    jd: { id: sourceId.jd(id), kind: 'jd', lang: 'zh', text: '开发并维护组内服务。', url: 'https://example.com/job' },
    interviewNotes: [], ...patch,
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
  it('首次读取 #jobs/ended 四列都在；hashchange 打开指定岗位详情或切回资料', async () => {
    await writeProfile(eng);
    await writeJobs([jobFixture('end here', { company: '结束岗位公司', group: 'ended', endReason: 'offer' }), jobFixture('todo')]);
    await hash('#jobs/ended'); await render();
    expect(host.querySelector('nav [aria-current=page]')?.textContent).toBe('我的投递');
    expect(host.querySelector('[data-drop=ended] .job-open')?.textContent).toContain('结束岗位公司');
    await hash('#job/end%20here');
    expect(host.querySelector('.det h2')?.textContent).toBe('结束岗位公司');
    expect(host.querySelector('.det .sub')?.textContent).toBe('已结束 · 拿到 offer');
    await panel('网申常用资料');
    expect(window.location.hash).toBe('#form');
    expect(host.querySelector('.det')).toBeNull();
    await hash('#does-not-exist');
    expect(host.querySelector('nav [aria-current=page]')?.textContent).toBe('看板');
  });

  it.each([
    ['', '看板', '[aria-label="看板"]'], ['#board', '看板', '[aria-label="看板"]'],
    ['#jobs', '我的投递', '[aria-label="我的投递"]'], ['#jobs/interviewing', '我的投递', '[aria-label="我的投递"]'],
    ['#radar', '新岗位', '[aria-label="新岗位"]'], ['#prep', '面试准备', '[aria-label="选择岗位"]'],
    ['#resume', '我的资料', 'section[aria-label="简历"]'], ['#resume/en', '我的资料', 'section[aria-label="简历"]'],
    ['#form', '我的资料', 'section[aria-label="网申常用资料"]'], ['#thoughts', '我的资料', 'section[aria-label="开放题"]'], ['#deep', '我的资料', 'section[aria-label="深度履历"]'],
    ['#key', '设置', 'section[aria-label="API key"]'], ['#radar-settings', '设置', 'section[aria-label="新岗位来源"]'], ['#backup', '设置', 'section[aria-label="备份"]'],
  ])('旧网址 %s 打开对的页', async (url, section, selector) => {
    await writeProfile(eng); await hash(url); await render();
    expect(host.querySelector('.nav [aria-current=page]')?.textContent).toBe(section);
    expect(host.querySelector(`.page ${selector}`)).not.toBeNull();
  });

  it('默认深色；切换后马上生效、存进本机、留同步副本；别的页面换了这边也跟着换', async () => {
    delete document.documentElement.dataset.m; localStorage.clear();
    await writeProfile(eng); await render();
    expect(document.documentElement.dataset.m).toBe('dark');
    await clickElement('[aria-label="浅色模式"]');
    expect(document.documentElement.dataset.m).toBe('light');
    expect(await readTheme()).toBe('light'); expect(localStorage.getItem('theme')).toBe('light');
    await act(async () => writeTheme('dark'));
    expect(document.documentElement.dataset.m).toBe('dark');
    expect(host.querySelector('[aria-label="浅色模式"]')).not.toBeNull();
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
    vi.mocked(engine.buildTailoring).mockResolvedValueOnce({ tailoring: tailoringFixture, dropped: 1 });
    await writeSettings({ apiKey: 'fixture-tailor' });
    await openTailor(job);
    expect(host.querySelector('.mg-side')).toBeNull();
    expect(host.querySelector('.revision-sheet .resume-entry-head > strong')?.textContent).toBe('周屿');
    expect(host.querySelector('.revision-sheet .resume-experience .resume-entry-head > strong')?.textContent).toBe('云帆智能');
    expect(host.querySelector('.revision-sheet .resume-dates')?.textContent).toBe('2025.07 – 2025.10');
    expect(host.querySelectorAll('.revision-sheet .resume-bullets [role=listitem]')).toHaveLength(3);
    expect(host.querySelector('.revision-sheet .resume-bullets [role=listitem]')?.textContent).toBe(originalRows[0]);
    expect(host.querySelector('.revision-mark')).toBeNull();
    expect(host.textContent).toContain('根据岗位描述逐条给出修改建议');
    expect(await storedJob()).toMatchObject({ stage: 'applying', progress: { resume: 'todo' } });
    expect(engine.buildTailoring).not.toHaveBeenCalled();
    await click('生成修改建议');
    expect(engine.buildTailoring).toHaveBeenCalledWith({ jd: job.jd, profile: tailorProfile, lang: 'zh' });
    expect((await storedJob()).tailoring).toMatchObject({ perChange: true });
    expect(host.textContent).toContain('有 1 条与原文不符，已移除');
    expect(host.querySelector('.resume-experience .revision-mark del')?.textContent).toBe(originalRows[0]);
    expect(host.querySelector('.revision-mark ins')?.textContent).toBe(tailoringFixture.changes[0]?.after?.text);
    expect(host.querySelector('.revision-cut')?.textContent).toBe('建议删除');
    expect(host.querySelector('.location')?.textContent).toBe('实习经历，云帆智能');
    expect(host.querySelector('.sources')?.textContent).toBe(`简历「${originalRows[0]}」`);
    expect(host.querySelector('.side')?.textContent).not.toContain('resume:zh');
    expect(host.querySelector('.li button > span:nth-child(2)')?.textContent).toBe(originalRows[0]);
    await click('完成修改');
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
    expect(host.querySelector('.location')?.textContent).toBe('实习经历，云帆智能 之后的一行');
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
    expect(host.querySelector('.location')?.textContent).toBe('教育经历这一段的标题');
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
    await clickElement('[aria-label="下一条建议"]');
    expect(afterScroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'nearest' });
    expect(host.querySelector('.location')?.textContent).toBe('教育经历，Linjiang University of Technology 之后的一行');
    const titleScroll = vi.spyOn(titleMark, 'scrollIntoView');
    await clickElement('[aria-label="上一条建议"]');
    expect(titleScroll).toHaveBeenCalledOnce();
    const topScroll = vi.spyOn(top.querySelector('.revision-mark')!, 'scrollIntoView');
    await clickElement('.li li:nth-child(3) button');
    expect(topScroll).toHaveBeenCalledOnce();
    expect(host.querySelector('.location')?.textContent).toBe('简历开头');

    await hash('#resume'); await clickElement('.seg [href="#resume/en"]');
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
    const first = host.querySelector<HTMLElement>('[role="button"][aria-label="查看第 1 条建议"]')!;
    const second = host.querySelector<HTMLElement>('[role="button"][aria-label="查看第 2 条建议"]')!;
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
    expect(host.querySelector('.card h3')?.textContent).toContain('第 2 条');

    await act(async () => { first.focus(); press(first, 'keydown', ' '); });
    expect(first.getAttribute('aria-pressed')).toBe('false');
    await act(async () => press(first, 'keyup', ' '));
    expect(first.getAttribute('aria-pressed')).toBe('true');
    expect(second.getAttribute('aria-pressed')).toBe('false');
  });

  it('采用、不采用、自己改和撤回同步到存储与全文', async () => {
    const write = stubClipboard();
    await openTailor(jobFixture('choices', { tailoring: tailoringFixture }));
    await click('采用');
    expect(button('采用').getAttribute('aria-pressed')).toBe('true');
    await click('采用');
    expect(button('采用').getAttribute('aria-pressed')).toBe('false');
    await click('采用');
    await clickElement('[aria-label="下一条建议"]');
    await click('不采用'); await click('不采用'); await click('不采用');
    await clickElement('[role="button"][aria-label="查看第 3 条建议"]');
    await click('手动修改'); await input('修改后的文字', '手改后的项目描述'); await click('保存修改');
    expect(host.textContent).toContain('已手动修改');
    expect(host.querySelector('.counts')?.textContent).toContain('采用 2');
    await click('复制改后全文');
    expect(write).toHaveBeenCalledWith(expect.stringContaining('手改后的项目描述'));
    expect(write).toHaveBeenCalledWith(expect.stringContaining(tailoringFixture.changes[0]!.after!.text));
    expect(write).toHaveBeenCalledWith(expect.stringContaining(originalRows[1]!));
    await click('手动修改');
    expect(button('手动修改').getAttribute('aria-pressed')).toBe('false');
    await click('复制改后全文');
    expect(write).toHaveBeenLastCalledWith(expect.stringContaining(originalRows[2]!));
  });

  it('以前被诚实检查拦下的旧改动：不标红、不显示原因，直接能采用', async () => {
    await openTailor({ ...jobFixture('blocked', { tailoring: tailoringFixture }), findings: [{ sentenceId: 'tailor:change-0', layer: 3, type: 'meaning_changed', reason: '把参与说成了负责。' }], confirmedFindings: [] } as Job);
    expect(host.textContent).not.toMatch(/拦下|把参与说成了负责|确认没问题/);
    expect(button('复制改后全文').disabled).toBe(false);
    await click('采用');
    const saved = await storedJob();
    expect(changeDecision(saved, saved.tailoring!.changes[0]!)).toBe('accept');
  });

  it('改后句留着【填：…】只提醒、照样能采用；引用在原文里找不到就不当出处显示', async () => {
    const [first, ...rest] = tailoringFixture.changes;
    const after = { ...first!.after!, text: `${first!.after!.text}【填：效果】`, citations: [{ sourceId: 'resume:zh', quote: '原文里没有的一句话' }] };
    await openTailor(jobFixture('blank', { tailoring: { ...tailoringFixture, changes: [{ ...first!, after, suggestions: ['补一个量化结果，更有说服力。'] }, ...rest] } }));
    expect(button('采用').disabled).toBe(false);
    expect(host.querySelector('.card .suggestions')?.textContent).toBe('补一个量化结果，更有说服力。');
    expect(host.querySelector('.card')?.textContent).toContain('【填：…】需自行补充');
    expect(host.querySelector('.card')?.textContent).toContain('未找到出处，使用前请核对。');
    expect(host.querySelector('.card')?.textContent).not.toContain('原文里没有的一句话');
  });

  it('简历换过只显示对得上的改动，重新生成使用新原文', async () => {
    const newResume = { ...eng.resumes.zh!, text: eng.resumes.zh!.text.replace(originalRows[1]!, '').replace(originalRows[2]!, ''), importedAt: '2026-11-23T00:00:00Z' };
    const newProfile = { ...eng, resumes: { ...eng.resumes, zh: newResume } };
    vi.mocked(engine.buildTailoring).mockResolvedValueOnce({ tailoring: { ...tailoringFixture, resumeImportedAt: newResume.importedAt, changes: [tailoringFixture.changes[0]!] }, dropped: 0 });
    await writeProfile(newProfile); await writeSettings({ apiKey: 'fixture-tailor' });
    await writeJobs([jobFixture('stale', { tailoring: tailoringFixture })]); await hash('#tailor/stale'); await render();
    expect(host.textContent).toContain('简历已更新');
    expect(host.querySelectorAll('.li li')).toHaveLength(1);
    expect(host.querySelectorAll('.revision-mark')).toHaveLength(1);
    await click('重新生成');
    expect(engine.buildTailoring).toHaveBeenCalledWith(expect.objectContaining({ profile: newProfile }));
    expect(host.querySelector('.stale')).toBeNull();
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
    await writeProfile({ ...eng, resumes: { zh: eng.resumes.zh }, fields: eng.fields.filter(field => field.lang !== 'en') });
    await writeJobs([jobFixture('missing')]); await hash('#tailor/missing'); await render();
    await click('生成修改建议');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('请先填写 API key');
    await input('使用的简历', 'en'); await click('重试');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('英文简历');
    expect(engine.buildTailoring).not.toHaveBeenCalled();
  });

  it('连点只调用一次；切到别的页面再回来还在生成，不能再点', async () => {
    await writeSettings({ apiKey: 'fixture-tailor' });
    let finish!: (value: { tailoring: TailoringResult; dropped: number }) => void;
    vi.mocked(engine.buildTailoring).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    await openTailor(jobFixture('once'));
    const start = button('生成修改建议');
    await act(async () => { start.click(); start.click(); });
    expect(engine.buildTailoring).toHaveBeenCalledTimes(1);
    await hash('#jobs'); await hash('#tailor/once');
    expect(button('正在生成…').disabled).toBe(true);
    expect(host.textContent).toContain('正在生成修改建议');
    await act(async () => finish({ tailoring: tailoringFixture, dropped: 0 }));
    expect(host.querySelectorAll('.li li')).toHaveLength(tailoringFixture.changes.length);
    expect(engine.buildTailoring).toHaveBeenCalledTimes(1);
  });

  it('重新生成前说明决定不保留；失败时决定和选的语言都还在，重试用同一种语言', async () => {
    await writeSettings({ apiKey: 'fixture-tailor' });
    vi.mocked(engine.buildTailoring).mockRejectedValueOnce(new Error('请求超时，请重试。'));
    await openTailor(jobFixture('retry', { tailoring: tailoringFixture }), { ...tailorProfile, resumes: eng.resumes });
    await click('采用');
    await click('重新生成或换一种语言');
    expect(host.querySelector('dialog')?.textContent).toContain('已做的 1 条决定不保留');
    expect(engine.buildTailoring).not.toHaveBeenCalled();
    await input('使用的简历', 'en'); await click('重新生成');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('请求超时');
    const kept = await storedJob();
    expect(changeDecision(kept, kept.tailoring!.changes[0]!)).toBe('accept');
    vi.mocked(engine.buildTailoring).mockResolvedValueOnce({ tailoring: { ...tailoringFixture, createdAt: '2026-12-15T00:00:00Z' }, dropped: 0 });
    // 离开再回来，重试还是英文
    await hash('#jobs'); await hash('#tailor/retry');
    await click('重试');
    expect(engine.buildTailoring).toHaveBeenLastCalledWith(expect.objectContaining({ lang: 'en' }));
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(host.querySelector('.counts')?.textContent).toContain('采用 0');
  });

  it('以前生成的旧清单照样能打开：改完过的算采用，手改过的算手动修改，决定能反悔', async () => {
    const [first, ...rest] = tailoringFixture.changes;
    const { perChange: _none, ...old } = { ...tailoringFixture, changes: [first!, { ...rest[0]!, userText: '以前手改的文字' }, ...rest.slice(1)] };
    await openTailor(jobFixture('legacy', { stage: 'applying', progress: { resume: 'done' }, tailoring: old }));
    expect([...host.querySelectorAll('.li small')].map(item => item.textContent)).toEqual(['采用', '手动修改', '采用']);
    await click('采用');
    expect([...host.querySelectorAll('.li small')].map(item => item.textContent)).toEqual(['未决定', '手动修改', '采用']);
  });

  it('跳过此步：记成跳过，回到这个岗位', async () => {
    await openTailor(jobFixture('skip'));
    await click('跳过此步');
    expect(progressOf(await storedJob()).resume).toBe('skipped');
    expect(window.location.hash).toBe('#job/skip');
  });

  it('给这个岗位选专用简历文件，能恢复默认，不动我的资料', async () => {
    await openTailor(jobFixture('file', { tailoring: tailoringFixture }));
    const before = await readProfile();
    const picker = host.querySelector<HTMLInputElement>('[aria-label="选择这个岗位的简历文件"]')!;
    Object.defineProperty(picker, 'files', { configurable: true, value: [new File(['改好的简历'], '云帆专用.pdf', { type: 'application/pdf' })] });
    await act(async () => { picker.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(resolve => setTimeout(resolve, 20)); });
    expect((await storedJob()).resumeFile?.name).toBe('云帆专用.pdf');
    expect(host.querySelector('.jobfile')?.textContent).toContain('仅用于这个岗位');
    await click('恢复默认简历');
    expect((await storedJob()).resumeFile).toBeUndefined();
    expect(await readProfile()).toEqual(before);
  });
});

describe('面试准备页', () => {
  async function openPrep(job: Job, profile = eng) {
    await writeProfile(profile);
    await writeJobs([job]);
    await hash(managerHash({ page: 'prep', jobId: job.id }));
    await render();
  }
  const cards = () => [...host.querySelectorAll<HTMLElement>('.fw .qc')];
  const titles = () => cards().map(card => card.querySelector('.q')?.textContent);
  const tabs = () => [...host.querySelectorAll<HTMLButtonElement>('.tabs .seg button')];
  const tab = (label: string) => act(async () => tabs().find(item => item.textContent!.startsWith(label))!.click());
  const within = (element: HTMLElement, text: string) => act(async () => [...element.querySelectorAll('button')].find(item => item.textContent === text)!.click());
  const big = () => host.querySelector<HTMLElement>('.prac .fc')!;
  const opened = () => host.querySelector<HTMLDialogElement>('dialog.qa')!;
  const key = (k: string) => act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); await new Promise(resolve => setTimeout(resolve, 0)); });
  const marksOf = async () => (await readJobs())[0]!.interviewPack!.marks;

  it('左边选岗位：面试中的排前面，别的岗位有题库才列出来；没指定就看第一个', async () => {
    const pack: InterviewPack = { lang: 'zh', noteIds: [], createdAt: '2026-12-10T00:00:00Z', questions: [], drillDowns: [] };
    await writeProfile(eng);
    await writeJobs([jobFixture('a', { company: '甲公司' }), jobFixture('b', { company: '乙公司', group: 'submitted', interviewPack: pack }), jobFixture('c', { company: '丙公司', group: 'interviewing' })]);
    await hash('#prep'); await render();
    const names = () => [...host.querySelectorAll('.prep .nr b')].map(item => item.textContent);
    expect(names()).toEqual(['丙公司', '乙公司']);
    expect(host.querySelector('.prep .nr[aria-current=true] b')?.textContent).toBe('丙公司');
    expect(host.querySelector('.prep .right')?.textContent).toContain('丙公司 尚未开始准备');
    await clickElement('.prep .nr:nth-of-type(2)');
    expect(window.location.hash).toBe('#prep/b');
    // 从岗位详情点过来的，不在面试中也能准备
    await hash('#prep/a');
    expect(names()).toContain('甲公司');
    expect(host.querySelector('.prep .right')?.textContent).toContain('甲公司 尚未开始准备');
    await hash('#prep/gone');
    expect(host.querySelector('.prep .right')?.textContent).toContain('这个岗位已不存在');
  });

  it('添加面经：出错原样显示，存好关掉弹窗；能看全文、开原文；删除能撤销，放回原来的位置', async () => {
    await openPrep(jobFixture('notes'));
    // 面经可以不加：一篇都没收时生成按钮照样能点
    expect(host.querySelector('.notes h3')?.textContent).toBe('面经已收 0 篇，可选');
    expect(button('生成模拟面试题库').disabled).toBe(false);
    await click('添加面经');
    expect(host.querySelector('dialog')?.textContent).toContain('已收 0 篇，最多 10 篇');
    await click('保存');
    expect(host.querySelector('dialog [role=alert]')?.textContent).toBe('请先填写面经内容。');
    const noteText = '一面记录\n请介绍一个项目。';
    await input('面经内容', noteText);
    await input('原文链接（可选）', 'https://example.com/notes');
    await click('保存');
    expect(host.querySelector('dialog')).toBeNull();
    const saved = (await readJobs())[0]!;
    expect(saved.group).toBe('interviewing');
    expect(saved.interviewNotes).toEqual([expect.objectContaining({ text: noteText, url: 'https://example.com/notes' })]);
    expect(host.querySelector('.notes a')?.getAttribute('href')).toBe('https://example.com/notes');
    await click('一面记录');
    expect(host.querySelector('dialog pre')?.textContent).toBe(noteText);
    await clickElement('dialog [aria-label="关闭"]');
    await click('＋ 添加');
    await input('面经内容', noteText); await click('保存');
    expect(host.querySelector('dialog [role=alert]')?.textContent).toBe('这篇面经已添加过。');
    await input('面经内容', '二面：问了缓存。'); await click('保存');
    const both = (await readJobs())[0]!.interviewNotes;
    expect(both).toHaveLength(2);
    await click('删除');
    expect((await readJobs())[0]!.interviewNotes).toEqual([both[1]]);
    await click('撤销');
    expect((await readJobs())[0]!.interviewNotes).toEqual(both);
  });

  it('生成：连点只调用一次，用最新的面经；切走再回来还在生成；卡片上是题目和依据，点开看回答，不带标签和出处', async () => {
    const match = matchFixture({ gaps: ['暂缺流处理经历'] });
    const base = jobFixture('练习/英文', { lang: 'zh', tailoring: { ...tailoringFixture, lang: 'en' }, match });
    const job = { ...addInterviewNote(base, { text: 'Backend interview\nDescribe a deployment you worked on.', url: 'https://example.com/backend' }, 'basis'), group: 'submitted' as const };
    const note = job.interviewNotes[0]!;
    const history = eng.deepNotes[0]!;
    const item = history.items[2]!;
    const citation = { sourceId: sourceId.deepNote(history.id, item.id), quote: item.text };
    const result: Awaited<ReturnType<EngineApi['buildInterviewPack']>> = {
      dropped: 2,
      interviewPack: {
        lang: 'en', noteIds: [note.id], createdAt: '2026-11-23T00:00:00Z',
        questions: [
          {
            id: 'q1', type: 'project', question: 'Describe a deployment you worked on.',
            basis: { kind: 'interview_note', sourceId: note.id, quote: 'Describe a deployment you worked on.' },
            outline: ['交代脚本的用途', '说明如何核对效果'],
            answer: [
              { id: prepSentenceId('q1', 1), kind: 'fact', text: 'I wrote Docker deployment scripts. 【填：验证办法】', citations: [citation], placeholder: '验证办法' },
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
    const start = button('生成模拟面试题库');
    await act(async () => { start.click(); start.click(); });
    await hash('#jobs'); await hash(managerHash({ page: 'prep', jobId: job.id }));
    expect(button('正在生成…').disabled).toBe(true);
    expect(engine.buildInterviewPack).toHaveBeenCalledExactlyOnceWith({ jd: job.jd, notes: [note], gaps: match.gaps, profile: eng, lang: 'en' });
    await act(async () => generation.resolve(result));
    expect((await readJobs())[0]!).toMatchObject({ group: 'submitted', stage: 'collected', interviewPack: result.interviewPack });
    expect(host.querySelector('.prep .tipline')?.textContent).toBe('有 2 道题缺少依据，已移除。');
    expect(host.querySelector('.prep .top')?.textContent).toMatch(/3 道模拟题，生成于 11\/2[23]/); // 按本机时区显示

    expect(tabs().map(item => item.textContent)).toEqual(['全部3', '项目深挖1', '你的短板1', '项目追问1']);
    const [first, second, third] = cards();
    expect(first!.querySelector('.tag')?.textContent).toBe('项目深挖');
    expect(first!.querySelector('.q')?.textContent).toBe('Describe a deployment you worked on.');
    expect(first!.querySelector('.bs')?.textContent).toBe('出自面经：Describe a deployment you worked on.');
    expect(first!.querySelector('.flags')?.textContent).toBe('1 处待补充');
    expect(first!.querySelector('.answer')).toBeNull();
    await act(async () => first!.click());
    expect(opened().querySelector('h3')?.textContent).toBe('Describe a deployment you worked on.');
    expect(opened().querySelector('.bs')?.textContent).toBe('出自面经：Describe a deployment you worked on.');
    expect([...opened().querySelectorAll('.outline li')].map(li => li.textContent)).toEqual(['交代脚本的用途', '说明如何核对效果']);
    expect(opened().querySelector('.answer')?.textContent).toBe(result.interviewPack.questions[0]!.answer.map(sentence => sentence.text).join(' '));
    expect(opened().textContent).not.toMatch(/通用知识|关于公司|承认差距|深度履历/);
    expect(opened().querySelector('mark.fill')?.textContent).toBe('【填：验证办法】');
    await click('下一题');
    expect(second!.querySelector('.bs')?.textContent).toBe('差距：暂缺流处理经历');
    expect(second!.querySelector('.flags')).toBeNull();
    expect(opened().textContent).toContain('这道题未生成参考回答');
    expect(third!.querySelector('.q')?.textContent).toBe(history.title);
    await click('下一题');
    expect([...opened().querySelectorAll('.chain li')].map(li => li.textContent)).toEqual(result.interviewPack.drillDowns[0]!.chain);
    await clickElement('dialog.qa [aria-label="关闭"]');
    expect(opened()).toBeNull();

    // 别处换掉了面经：提醒重新生成；依据照旧显示引句
    const latest = (await readJobs())[0]!;
    const changed = addInterviewNote<Job>({ ...latest, interviewNotes: [] }, { text: '另一篇：问了 HTTP 缓存。' }, 'external');
    await act(async () => writeJobs([changed]));
    expect(host.querySelector('.changed')?.textContent).toBe('题库生成后新增 1 篇、删除 1 篇面经，重新生成后生效。');
    expect(cards()[0]!.querySelector('.bs')?.textContent).toBe('出自面经：Describe a deployment you worked on.');
    // 重新生成先确认
    await click('重新生成'); await click('取消');
    expect(engine.buildInterviewPack).toHaveBeenCalledTimes(1);
    const replacement = { ...result, dropped: 0, interviewPack: { ...result.interviewPack, noteIds: changed.interviewNotes.map(entry => entry.id), questions: [], drillDowns: [], createdAt: '2026-11-23T01:00:00Z' } };
    vi.mocked(engine.buildInterviewPack).mockResolvedValueOnce(replacement);
    await click('重新生成');
    expect(host.querySelector('dialog')?.textContent).toContain('练习标记一并清空');
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>('dialog button')].at(-1)!.click());
    expect(engine.buildInterviewPack).toHaveBeenLastCalledWith(expect.objectContaining({ notes: changed.interviewNotes }));
    expect((await readJobs())[0]?.interviewPack).toEqual(replacement.interviewPack);
    expect(host.querySelector('.changed')).toBeNull();
    expect(host.querySelector('.prep .right')?.textContent).toContain('未生成可用的题目');
  });

  it('题库生成好时，正在写的面经不丢；撤销删除面经不算新加一篇', async () => {
    const pack: InterviewPack = { lang: 'zh', noteIds: [], createdAt: '2026-12-15T00:00:00Z', questions: [], drillDowns: [] };
    const generation = Promise.withResolvers<{ dropped: number; interviewPack: InterviewPack }>();
    vi.mocked(engine.buildInterviewPack).mockReturnValueOnce(generation.promise);
    await writeSettings({ apiKey: 'fixture-interview-only' });
    await openPrep(jobFixture('typing'));
    await click('生成模拟面试题库'); await click('添加面经');
    await input('面经内容', '写到一半的面经');
    await act(async () => generation.resolve({ dropped: 0, interviewPack: pack }));
    expect((await readJobs())[0]!.interviewPack).toEqual(pack);
    expect(host.querySelector<HTMLTextAreaElement>('dialog textarea')?.value).toBe('写到一半的面经');
    await click('保存');
    const notes = async () => (await readJobs())[0]!.log!.filter(event => event.kind === 'note').length;
    expect(await notes()).toBe(1);
    await click('删除'); await click('撤销');
    expect((await readJobs())[0]!.interviewNotes).toHaveLength(1);
    expect(await notes()).toBe(1);
  });

  it('生成到一半删了岗位，撤销后题库补回来，不用再生成', async () => {
    const pack: InterviewPack = { lang: 'zh', noteIds: [], createdAt: '2026-12-15T00:00:00Z', questions: [], drillDowns: [] };
    const generation = Promise.withResolvers<{ dropped: number; interviewPack: InterviewPack }>();
    vi.mocked(engine.buildInterviewPack).mockReturnValueOnce(generation.promise);
    await writeSettings({ apiKey: 'fixture-interview-only' });
    await openPrep(jobFixture('gone', { group: 'interviewing', company: '纸杉科技' }));
    await click('生成模拟面试题库');
    await hash('#jobs');
    await clickElement('[aria-label$="的更多操作"]');
    await act(async () => [...host.querySelectorAll<HTMLElement>('[role=menuitem]')].find(item => item.classList.contains('del'))!.click());
    expect(await readJobs()).toEqual([]);
    await act(async () => generation.resolve({ dropped: 0, interviewPack: pack }));
    await click('撤销');
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect((await readJobs())[0]!.interviewPack).toEqual(pack);
    expect(engine.buildInterviewPack).toHaveBeenCalledTimes(1);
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
    const count = () => host.querySelector('.pdots .count')?.textContent;
    const front = () => big().querySelector('.q')?.textContent;

    it('只用键盘：翻面、上一张下一张、退出；追问链一层一层露出来', async () => {
      await openPrep(jobFixture('flash', { interviewPack: pack }));
      await click('开始练习');
      // 和题目墙一样：先项目深挖，再技术基础，最后项目追问
      expect(count()).toBe('第 1 / 4 题，已掌握 0 道'); expect(front()).toBe('题目 q2');
      // 正面只有类型和题目，依据在背面
      expect(big().querySelector('.ff')?.textContent).toBe('项目深挖题目 q2');
      expect(big().querySelector('.fb .bs')?.textContent).toBe('岗位描述写了：开发并维护组内服务。');
      // 看不见的那一面不能点、Tab 也到不了
      expect(big().querySelector<HTMLElement>('.fb')!.inert).toBe(true);
      expect(button('上一题').disabled).toBe(true);
      await key(' '); expect(big().classList.contains('flip')).toBe(true);
      expect(big().querySelector<HTMLElement>('.ff')!.inert).toBe(true);
      // 焦点在整张卡片上，不落到「返回题目」，免得它外面多一圈蓝框
      expect(document.activeElement).toBe(big());
      expect(big().querySelector('.answer')?.textContent).toBe('q2 的参考回答。');
      await key(' '); expect(big().classList.contains('flip')).toBe(false);
      await key(' ');
      // 换到下一张是正面
      await key('ArrowRight'); expect(front()).toBe('题目 q1'); expect(big().classList.contains('flip')).toBe(false);
      await key('ArrowRight'); await key('ArrowRight');
      expect(count()).toBe('第 4 / 4 题，已掌握 0 道'); expect(front()).toBe('组内服务重构'); expect(button('下一题').disabled).toBe(true);
      await key(' ');
      const layers = () => [...big().querySelectorAll('.chain li')].map(li => li.textContent);
      expect(layers()).toEqual(['做了什么？']);
      await click('继续追问（2 / 3）'); expect(layers()).toHaveLength(2);
      await click('继续追问（3 / 3）'); expect(layers()).toEqual(pack.drillDowns[0]!.chain);
      await key('ArrowLeft'); expect(front()).toBe('题目 q3');
      await key('Escape'); expect(cards()).toHaveLength(4);
    });

    it('标记后自动到下一张，最后一张标完退出并说结果；标记存下来、看得到；换了新题库清空', async () => {
      await openPrep(jobFixture('flash', { interviewPack: pack }));
      await click('开始练习');
      await key('2');
      expect(front()).toBe('题目 q1'); expect(count()).toBe('第 2 / 4 题，已掌握 1 道');
      await click('待巩固'); await click('已掌握'); await key('1');
      expect(await marksOf()).toEqual({ q2: 'ok', q1: 'again', q3: 'ok', 'drill:project.0': 'again' });
      expect(host.textContent).toContain('本轮练习完成：已掌握 2 道，待巩固 2 道');
      expect(cards().map(card => card.querySelector('.mk')?.textContent)).toEqual(['已掌握', '待巩固', '已掌握', '待巩固']);
      // 刷新后还在
      await act(async () => root.unmount()); root = createRoot(host); await render();
      expect(host.querySelector('.prep .top')?.textContent).toContain('已掌握 2 道');
      await writeSettings({ apiKey: 'fixture-interview-only' });
      vi.mocked(engine.buildInterviewPack).mockRejectedValueOnce(new Error('请求超时，请重试。'));
      const regenerate = async () => { await click('重新生成'); await act(async () => [...host.querySelectorAll<HTMLButtonElement>('dialog button')].at(-1)!.click()); };
      await regenerate();
      // 失败时旧题库和标记都在
      expect(host.querySelector('.prep .note [role=alert]')?.textContent).toContain('请求超时');
      expect(Object.keys((await marksOf())!)).toHaveLength(4);
      vi.mocked(engine.buildInterviewPack).mockResolvedValueOnce({ dropped: 0, interviewPack: { ...pack, createdAt: '2026-12-15T00:00:00Z' } });
      await regenerate();
      expect(await marksOf()).toBeUndefined();
      expect(host.querySelector('.mk')).toBeNull();
    });

    it('按类型筛选后只练这一组；也能从某一张开始', async () => {
      await openPrep(jobFixture('flash', { interviewPack: pack }));
      await tab('技术基础');
      expect(titles()).toEqual(['题目 q1', '题目 q3']);
      await click('开始练习');
      expect(count()).toBe('第 1 / 2 题，已掌握 0 道'); expect(front()).toBe('题目 q1');
      await clickElement('.pdots button:nth-child(2)'); expect(front()).toBe('题目 q3');
      await click('‹ 退出练习');
      await tab('全部');
      await act(async () => cards()[2]!.click()); await within(opened(), '从这题开始练习');
      expect(count()).toBe('第 3 / 4 题，已掌握 0 道'); expect(front()).toBe('题目 q3');
    });
  });

  it('点开的大卡片：← → 和按钮切题，只在筛出来的题里切；点旁边关闭，在里面按下拖到外面不关', async () => {
    const question = (id: string, type: InterviewQuestion['type']): InterviewQuestion => ({ id, type, question: `题目 ${id}`, basis: { kind: 'jd', sourceId: sourceId.jd('open'), quote: '开发并维护组内服务。' }, outline: [`${id} 的思路`], answer: [] });
    await openPrep(jobFixture('open', { interviewPack: { lang: 'zh', noteIds: [], createdAt: '2026-12-10T00:00:00Z', drillDowns: [], marks: { q3: 'again' },
      questions: [question('q1', 'basics'), question('q2', 'project'), question('q3', 'basics')] } }));
    await tab('技术基础');
    await act(async () => cards()[0]!.click());
    const at = () => [opened().querySelector('h3')?.textContent, opened().querySelector('.count')?.textContent];
    expect(at()).toEqual(['题目 q1', '第 1 / 2 题']); expect(button('上一题').disabled).toBe(true);
    await key('ArrowLeft'); expect(at()[0]).toBe('题目 q1');
    await key('ArrowRight'); expect(at()).toEqual(['题目 q3', '第 2 / 2 题']); expect(button('下一题').disabled).toBe(true);
    expect(opened().querySelector('.mk')?.textContent).toBe('待巩固');
    expect(opened().querySelector('.outline')?.textContent).toBe('q3 的思路');
    await click('上一题'); expect(at()[0]).toBe('题目 q1');
    vi.spyOn(opened(), 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 800, 600));
    const mouse = (type: string, x: number) => act(async () => { opened().dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: 300 })); });
    await mouse('mousedown', 200); await mouse('click', 20); expect(opened()).not.toBeNull();
    await mouse('mousedown', 20); await mouse('click', 20); expect(opened()).toBeNull();
  });

  it('v0.1 的旧题库（题目没有类型）：依据是差距的进「你的短板」，其余进「其他」；能练习；打开时存着的数据不改', async () => {
    const old: InterviewPack = {
      lang: 'zh', noteIds: [], createdAt: '2026-11-20T09:00:00.000Z', drillDowns: [],
      questions: [
        { id: 'q1', question: '讲讲你维护过的服务', basis: { kind: 'jd', sourceId: sourceId.jd('old'), quote: '开发并维护组内服务。' }, outline: ['先说场景'], answer: [] },
        { id: 'q2', question: '你用过 Java 吗？', basis: { kind: 'gap', sourceId: null, quote: '没有 Java 经验' }, outline: ['承认没用过'], answer: [] },
      ],
    };
    const job = jobFixture('old', { interviewPack: old });
    await openPrep(job);
    expect(tabs().map(item => item.textContent)).toEqual(['全部2', '你的短板1', '其他1']);
    await tab('其他');
    expect(titles()).toEqual(['讲讲你维护过的服务']);
    expect((await readJobs())[0]).toEqual(job);
    await click('开始练习'); await click('已掌握');
    expect(await marksOf()).toEqual({ q1: 'ok' });
  });

  it('多版回答：卡片上写几版；背面切换版本，经历、思路、回答、【填】、可自行补充都跟着换；换一张卡回到第 1 版', async () => {
    const said = (id: string, text: string, extra: Partial<SourcedSentence> = {}): SourcedSentence => ({ id, text, kind: 'general', citations: [], placeholder: null, ...extra });
    const version = (n: number, experience: string, label: string): AnswerVersion => ({
      experience: said(prepVersionSentenceId('q1', n, 'e'), experience, { kind: 'fact', citations: [{ sourceId: sourceId.resume('zh'), quote: label }] }),
      outline: [said(prepVersionSentenceId('q1', n, 'o1'), `先讲${label}的背景`)],
      answer: [said(prepVersionSentenceId('q1', n, 'a1'), `${label}的第一句。`), said(prepVersionSentenceId('q1', n, 'a2'), `${label}的第二句【填：效果数字】。`, { kind: 'fact', placeholder: '效果数字' })],
      suggestions: [`${label}的量化结果`],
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
    await openPrep(jobFixture('versions', { interviewPack: pack }));
    expect(cards().map(card => card.querySelector('.flags')?.textContent)).toEqual(['2 版回答，2 处待补充', undefined]);
    await click('开始练习'); await key(' ');
    const versions = () => [...big().querySelectorAll<HTMLButtonElement>('.vers button')];
    const shown = () => ['.exp p', '.outline', '.answer', 'mark.fill', '.suggestions li'].map(selector => big().querySelector(selector)?.textContent);
    expect(versions().map(item => [item.textContent, item.getAttribute('aria-pressed')])).toEqual([
      ['第 1 版，用组内服务重构那段实习经历来讲', 'true'], ['第 2 版，用课程项目里写部署脚本的事', 'false'],
    ]);
    expect(shown()).toEqual(['用组内服务重构那段实习经历来讲', '先讲服务重构的背景', '服务重构的第一句。服务重构的第二句【填：效果数字】。', '【填：效果数字】', '服务重构的量化结果']);
    expect(big().textContent).not.toContain('通用思路');
    await act(async () => versions()[1]!.click());
    expect(shown()).toEqual(['用课程项目里写部署脚本的事', '先讲部署脚本的背景', '部署脚本的第一句。部署脚本的第二句【填：效果数字】。', '【填：效果数字】', '部署脚本的量化结果']);
    await key('ArrowRight');
    // 只有一版：没有切换，也没有「使用的经历」；这一版没写思路，用出题那次的思路
    expect(big().querySelector('.vers, .exp')).toBeNull();
    expect(big().querySelector('.outline')?.textContent).toBe('先讲隔离方式');
    await key('ArrowLeft');
    expect(versions().map(item => item.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
  });

  it('生成时缺 key、缺简历会说明，能直接去补；之后能重试', async () => {
    await openPrep(jobFixture('no-resume'), { resumes: {}, fields: [], thoughts: [], deepNotes: [] });
    await click('生成模拟面试题库');
    expect(host.querySelector('.prep .right [role=alert]')?.textContent).toBe('请先填写 API key。前往设置');
    expect(engine.buildInterviewPack).not.toHaveBeenCalled();
    vi.mocked(engine.buildInterviewPack).mockRejectedValueOnce(new NoResumeError());
    await writeSettings({ apiKey: 'fixture-interview-only' });
    await click('重试');
    expect(host.querySelector('.prep .right [role=alert]')?.textContent).toBe(`${new NoResumeError().message}导入简历`);
    expect((await readJobs())[0]?.interviewPack).toBeUndefined();
  });
});

describe('识别简历时不丢东西', () => {
  const field = (lang: 'zh' | 'en' | 'shared', key: string, value: string, extra: Partial<ProfileField> = {}): ProfileField =>
    ({ id: `${lang}.basic.0.${key}`, lang, section: 'basic', index: 0, key, value, quote: value, ...extra });

  it('识别到一半不能导入备份，识别完才行', async () => {
    const split = Promise.withResolvers<ProfileField[]>();
    vi.mocked(engine.splitFields).mockReturnValueOnce(split.promise);
    await writeSettings({ apiKey: 'fixture-split' });
    await writeProfile({ ...eng, fields: eng.fields.map(item => ({ ...item, userEdited: false })) });
    await hash('#resume'); await render();
    await click('重新识别简历');
    await hash('#backup');
    expect(button('选择备份文件').disabled).toBe(true);
    expect(host.querySelector('[aria-label="备份"]')?.textContent).toContain('正在识别简历，完成后可导入');
    await act(async () => split.resolve([]));
    expect(button('选择备份文件').disabled).toBe(false);
  });

  it('第一次导入英文简历：手动改过的共用电话留着，没改过的照新简历', async () => {
    const text = eng.resumes.en!.text;
    const email = text.match(/\S+@\S+/)![0];
    vi.mocked(engine.splitFields).mockResolvedValueOnce([field('shared', 'email', email), field('shared', 'phone', email)]);
    await writeSettings({ apiKey: 'fixture-split' });
    await writeProfile({ ...eng, resumes: { zh: eng.resumes.zh }, fields: [field('shared', 'phone', '139-0000-0000', { userEdited: true }), field('shared', 'email', 'old@example.com')] });
    await hash('#resume/en'); await render();
    await input('粘贴英文原文', text); await click('使用这份文字');
    const shared = (await readProfile()).fields.filter(item => item.lang === 'shared');
    expect(Object.fromEntries(shared.map(item => [item.key, item.value]))).toEqual({ email, phone: '139-0000-0000' });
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
    await hash('#backup'); await render();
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
    expect(host.querySelector('#set-backup')?.textContent).toContain('不包含 API key');
    expect(downloaded).toHaveBeenCalledWith(expect.stringMatching(/^job-application-kit-backup-\d{8}\.json$/));
    const contents = await (objectUrl.mock.calls[0]![0] as Blob).text();
    expect(JSON.parse(contents)).toMatchObject({ data: { profile: eng, packs: original, settings: { apiKey: null } } });
    expect(contents).not.toContain(settings.apiKey);
    expect(await readSettings()).toEqual(settings);
  });

  it('确认之前显示两份摘要；取消不写入，确认后换掉资料和岗位并刷新界面', async () => {
    await openBackup();
    await chooseBackup();
    const preview = host.querySelector('.bkp')!;
    expect(preview.textContent).toContain('备份内容' + summaryText(backupSummary({ profile: algo, packs: incoming })));
    expect(preview.textContent).toContain('现有内容' + summaryText(backupSummary({ profile: eng, packs: original })));
    expect(preview.querySelector('time')?.dateTime).toBe(exportedAt);
    expect(preview.textContent).toContain('覆盖现有资料和岗位');
    expect(await readProfile()).toEqual(eng);
    await click('取消');
    expect(await readJobs()).toEqual(original);
    expect(host.querySelector('.bkp')).toBeNull();

    await chooseBackup();
    await click('确认导入');
    expect(await readProfile()).toEqual(algo);
    expect(await readJobs()).toEqual(incoming);
    expect(await readSettings()).toEqual(settings);
    expect(host.querySelector('.toasts')?.textContent).toContain('备份已导入。');
    expect(await readJobs()).toHaveLength(2);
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
    expect(host.querySelector('#set-backup [role=alert]')?.textContent).toBe(!parsed.ok && parsed.error);
    expect(host.querySelector('.bkp')).toBeNull();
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
    expect(host.querySelector('#set-backup [role=alert]')?.textContent).toBe('无法写入岗位');
    expect(host.querySelector('.bkp')).not.toBeNull();
    expect(await readProfile()).toEqual(eng);
    expect(await readJobs()).toEqual(original);
  });
});
