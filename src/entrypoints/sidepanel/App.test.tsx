// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { readApplyTabs, rememberApplyTab } from '../../storage/apply-tabs';
import { jobFromSelection } from './model';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { App } from './App';
import { matchFixture } from './match.test-fixtures';
import type { PanelConnection } from './connection';
import { readJobs, readProfile, writeJobs, saveResumeFile, writeProfile, writeRadar, writeSettings } from '../../storage';
import { localDay } from '../../radar';
import { eng } from '../../../tests/fixtures/personas/eng';
import { addInterviewNote, groupOf, MATCH_DIMENSIONS, type RadarData, NoResumeError, NO_RESUME_MESSAGE, setChangeDecision, type EngineApi, type Job, type InterviewPack } from '../../contracts';

let root: Root; let host: HTMLDivElement;
let selection: unknown; let language: unknown;
let connection: PanelConnection; let engine: EngineApi;
const engineFactory = vi.fn(() => engine);
async function click(text: string) {
  if (text === '返回列表') text = '‹ 我的投递';
  const buttons = [...host.querySelectorAll('button')];
  const b = buttons.find(button => button.textContent === text) ?? buttons.find(button => button.textContent?.startsWith(text)) ?? buttons.find(button => button.textContent?.includes(text));
  if (!b) throw new Error(`没有按钮：${text}`);
  await act(async () => { b.click(); });
}
async function mount() { await act(async () => { root.render(<App connection={connection} engineFactory={engineFactory} />); }); }
beforeEach(async () => {
  fakeBrowser.reset(); window.confirm = vi.fn(() => true); engineFactory.mockClear();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  selection = { type: 'SELECTION_CAPTURED', text: '熟悉 TypeScript', url: 'https://example.com/job', pageTitle: '岗位', lang: { lang: 'en', confidence: 'high' } };
  language = { type: 'PAGE_LANG', url: 'https://example.com/job', lang: { lang: 'en', confidence: 'high' }, jobLike: true };
  connection = { request: vi.fn(async message => message.type === 'GET_PAGE_LANG' ? language : selection), subscribe: vi.fn(() => vi.fn()), subscribeFocused: vi.fn(() => vi.fn()), readJob: vi.fn(async () => null), frames: vi.fn(async () => [0]), ask: vi.fn(async () => null), fill: vi.fn(async () => ({ type: 'FILL_RESULT' as const, ok: true })) };
  engine = { buildInterviewPack: vi.fn(), scoreRadarBatch: vi.fn(), buildTailoring: vi.fn(), buildOpenAnswer: vi.fn(), extractResumeText: vi.fn(), splitFields: vi.fn(), buildMatch: vi.fn<EngineApi['buildMatch']>(async ({ jd }) => ({ company: '', role: '', summary: matchFixture({ jdSourceId: jd.id, lang: 'zh', resumeLang: jd.lang }) })) };
  await writeProfile(eng); await writeSettings({ apiKey: 'fixture-only' });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('侧边栏交互', () => {
  it('首页不显示填写助手；打开岗位后候选使用我要投所选语言，没点框就不显示', async () => {
    await writeProfile({ ...eng, fields: eng.fields.map(f => ({ ...f, confirmed: true })) });
    await mount();
    const focus = vi.mocked(connection.subscribeFocused).mock.calls[0]![0];
    await act(async () => focus({ tabId: 42, frameId: 3, field: { url: 'https://example.com', fieldToken: 'token', label: '姓名', placeholder: '', name: '', tag: 'input', inputType: 'text', maxLength: null, options: null } }));
    expect(host.querySelector('[aria-label="填写助手"]')).toBeNull();
    await click('收进来'); await click('我要投');
    const select = host.querySelector('.tailoring-panel select') as HTMLSelectElement;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'zh'); select.dispatchEvent(new Event('change', { bubbles: true })); });
    await click('填网申');
    const assistant = () => host.querySelector('[aria-label="填写助手"]')!;
    expect(assistant().textContent).toContain(eng.fields.find(f => f.lang === 'zh' && f.key === 'name')!.value);
    expect(assistant().textContent).not.toContain(eng.fields.find(f => f.lang === 'en' && f.key === 'name')!.value);
    expect(connection.fill).not.toHaveBeenCalled();
    await act(async () => focus(null)); expect(assistant()).toBeNull();
    expect([...host.querySelectorAll('button')].some(b => b.textContent === '＋ 手动添加开放题')).toBe(false);
  });
  describe('认出网申页', () => {
    type Box = { fieldToken: string; label: string; value?: string };
    /** 假网页：每个 frame 里有哪些框，填进去的会留下 */
    let pages: Record<number, Box[]>;
    const card = () => host.querySelector('[aria-label="自动填写"]');
    /** 等侧边栏自己再看一次网页（每秒一次） */
    const nextLook = () => act(async () => { await new Promise(r => setTimeout(r, 1_100)); });
    const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const fills = () => vi.mocked(connection.ask).mock.calls.filter(([, , m]) => m.type === 'AUTOFILL_FIELD').length;
    beforeEach(() => {
      language = { ...(language as object), jobLike: false } as typeof language;
      vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue([{ id: 7, url: 'https://example.com/apply', status: 'complete' }] as never);
      pages = { 0: [{ fieldToken: 'a', label: 'Email' }, { fieldToken: 'b', label: 'Full Name' }] };
      vi.mocked(connection.frames).mockImplementation(async () => Object.keys(pages).map(Number));
      vi.mocked(connection.ask).mockImplementation(async (_tab, frame, m) => {
        const boxes = pages[frame]; if (!boxes) return null;
        if (m.type === 'SCAN_FORM') return { type: 'FORM_SCANNED', scan: { adders: [], fields: boxes.map(b => ({ placeholder: '', name: '', tag: 'input' as const, inputType: 'text', maxLength: null, options: null, section: null, block: 0, ...b, value: b.value ?? '' })) } };
        if (m.type === 'AUTOFILL_FIELD') boxes.find(b => b.fieldToken === m.fieldToken)!.value = m.value.value;
        return { type: 'FILL_RESULT', ok: true };
      });
    });
    it('没收过的网申页，首页只有一张自动填写的卡片；填完只说已填好', async () => {
      await mount(); await settle();
      expect(host.querySelector('.home')!.firstElementChild).toBe(card());
      await click('自动填写这一页'); await settle();
      expect(card()!.textContent).toBe('你正在看的网页已填好，请检查后再提交再填一次');
      expect([...host.querySelectorAll('button')].some(b => b.textContent === '收进来')).toBe(false);
      expect(fills()).toBe(2);
    });
    it('起止时间缺月份：填完说清是哪一段，点过去就是这种语言的简历', async () => {
      const one = eng.fields.find(f => f.lang === 'en')!;
      const school = { ...one, id: 'edu-school', section: 'education' as const, index: 0, key: 'school', value: 'Example University' };
      await writeProfile({ ...eng, fields: [...eng.fields.filter(f => f.section !== 'education'), school, { ...school, id: 'edu-end', key: 'end', value: '2027' }] });
      const edu = { section: 'education', block: 1 };
      pages[0]!.push({ fieldToken: 's', label: 'School', ...edu } as Box, { fieldToken: 'm', label: 'End Date Month', ...edu } as Box);
      await mount(); await settle(); await click('自动填写这一页'); await settle();
      expect(pages[0]!.at(-1)!.value).toBeUndefined();
      expect(card()!.textContent).toContain(`「${school.value}」的起止时间缺月份。去简历里补上，以后会自动填。`);
      expect(card()!.querySelector('a')!.getAttribute('href')).toBe('/manager.html#resume/en');
    });
    it('翻到下一页，网址没变、框换了：自己回到「这一页可以自动填写」，再点就填新的一页', async () => {
      await writeProfile({ ...eng, formInfo: { linkedin: 'https://www.linkedin.com/in/example' } });
      await mount(); await settle(); await click('自动填写这一页'); await settle();
      await nextLook(); expect(card()!.textContent).toContain('已填好');
      pages[0] = [{ fieldToken: 'c', label: 'Phone' }, { fieldToken: 'd', label: 'LinkedIn' }];
      await nextLook(); expect(card()!.textContent).toContain('这一页可以自动填写');
      await click('自动填写这一页'); await settle();
      expect(card()!.textContent).toContain('已填好'); expect(pages[0]![1]!.value).toBe('https://www.linkedin.com/in/example');
    });
    it('有简历上传框：先说会传哪份，传了才算填好；本机没有文件就提醒', async () => {
      const file = await saveResumeFile(new File(['x'], '我的简历.pdf'));
      await writeProfile({ ...eng, resumes: { ...eng.resumes, zh: { ...eng.resumes.zh!, file }, en: { ...eng.resumes.en!, file } } });
      pages[0]!.push({ fieldToken: 'u', label: '简历', tag: 'file' } as Box);
      const answer = vi.mocked(connection.ask).getMockImplementation()!;
      vi.mocked(connection.ask).mockImplementation(async (tab, frame, m) => { if (m.type === 'UPLOAD_FILE') pages[0]!.find(b => b.fieldToken === m.fieldToken)!.value = m.name; return answer(tab, frame, m); });
      await mount(); await settle(); expect(card()!.textContent).toContain('将上传简历：我的简历.pdf');
      await click('自动填写这一页'); await settle();
      expect(pages[0]!.at(-1)!.value).toBe('我的简历.pdf'); expect(card()!.textContent).not.toContain('无法上传简历');
      await writeProfile(eng); pages[0] = [{ fieldToken: 'c', label: 'Full Name' }, { fieldToken: 'd', label: '简历', tag: 'file' } as Box];
      await nextLook(); expect(card()!.textContent).toContain('还没有选英文简历文件');
      await click('自动填写这一页'); await settle();
      expect(card()!.textContent).toContain('已填好'); expect(card()!.textContent).toContain('还没有选英文简历文件');
      // 就在卡片上选：存进英文那份，回到能点的样子，再点一次就补传
      const picker = card()!.querySelector<HTMLInputElement>('[aria-label="选择网申上传的英文简历"]')!;
      Object.defineProperty(picker, 'files', { configurable: true, value: [new File(['x'], 'Resume.pdf')] });
      await act(async () => { picker.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 20)); });
      const saved = await readProfile(); expect(saved.resumes.en!.file!.name).toBe('Resume.pdf'); expect(saved.resumes.zh!.file).toBeUndefined(); expect(saved.fields).toEqual(eng.fields);
      await nextLook(); expect(card()!.textContent).toContain('将上传简历：Resume.pdf');
      await click('自动填写这一页'); await settle();
      expect(pages[0]!.at(-1)!.value).toBe('Resume.pdf'); expect(card()!.textContent).not.toContain('还没有选');
    });
    it('翻到一个能填的框都没有的页：照实说，不再显示上一页的「已填好」', async () => {
      await mount(); await settle(); await click('自动填写这一页'); await settle();
      pages[0] = [{ fieldToken: 'c', label: 'Why do you want to join us?' }];
      await nextLook(); expect(card()!.textContent).toBe('你正在看的网页正在读取网页…');
      await nextLook(); await nextLook(); await nextLook();
      expect(card()!.textContent).toBe('你正在看的网页没有可自动填写的框');
    });
    it('填完后自己改、清空某一格，不会变回没填的样子', async () => {
      await mount(); await settle(); await click('自动填写这一页'); await settle();
      pages[0]![0]!.value = ''; await nextLook();
      expect(card()!.textContent).toContain('已填好');
    });
    it('表单在网页里的小框里、过一会儿才出来，也放到最上面；订阅邮件的小框不算', async () => {
      pages = { 0: [], 3: [{ fieldToken: 'n', label: 'Email' }] };
      await mount(); await nextLook(); expect(card()).toBeNull();
      pages[3] = [{ fieldToken: 'a', label: 'Email' }, { fieldToken: 'b', label: 'Full Name' }];
      await nextLook(); expect(host.querySelector('.home')!.firstElementChild).toBe(card());
    });
  });
  it('成功填入才累计，底部显示当前公司已填 N 个框', async () => {
    await writeProfile({ ...eng, fields: eng.fields.map(f => ({ ...f, confirmed: true })) });
    await mount(); await click('收进来'); await click('我要投'); await click('填网申');
    const focus = vi.mocked(connection.subscribeFocused).mock.calls[0]![0];
    await act(async () => focus({ tabId: 42, frameId: 3, field: { url: 'https://example.com', fieldToken: 'token', label: '姓名', placeholder: '', name: '', tag: 'input', inputType: 'text', maxLength: null, options: null } }));
    await click('填入'); expect(host.querySelector('.foot')?.textContent).toContain('已填 1 个框。请自行点击提交。');
    await click('填入'); expect(host.querySelector('.foot')?.textContent).toContain('已填 1 个框');
    await act(async () => focus({ tabId: 42, frameId: 3, field: { url: 'https://example.com', fieldToken: 'second', label: '姓名', placeholder: '', name: '', tag: 'input', inputType: 'text', maxLength: null, options: null } }));
    await click('填入'); expect(host.querySelector('.foot')?.textContent).toContain('已填 2 个框');
    vi.mocked(connection.fill).mockResolvedValueOnce({ type: 'FILL_RESULT', ok: false, error: '失败' });
    await click('填入'); expect(host.querySelector('.foot')?.textContent).toContain('已填 2 个框');
    await click('返回列表'); expect(host.querySelector('[aria-label="填写助手"]')).toBeNull();
  });
  it('岗位详情进入我要投后，生成结果和阶段随岗位保存，重开仍可查看', async () => {
    vi.mocked(engine.buildTailoring).mockResolvedValue({ tailoring: {
      lang: 'en', resumeImportedAt: eng.resumes.en!.importedAt, createdAt: '2026-11-21', changes: [
        { id: 'c1', before: eng.resumes.en!.text.slice(0, 10), after: null, reason: '删掉无关内容' },
      ],
    }, dropped: 0 });
    await mount(); await click('收进来'); await click('我要投'); await click('生成改动清单');
    const saved = (await readJobs())[0]!;
    expect(saved.stage).toBe('applying'); expect(saved.tailoring?.changes).toHaveLength(1);
    expect(engine.buildTailoring).toHaveBeenCalledWith(expect.objectContaining({ lang: 'en' }));
    expect(host.textContent).toContain('建议删掉');
    await click('返回列表'); await click('待投递'); await click('公司名待填写'); await click('改简历');
    expect(host.textContent).toContain('建议删掉'); await click('看改后全文'); expect(host.textContent).toContain('改后全文');
    expect(host.querySelector('.foot button')?.textContent).toBe('改完了'); await click('改完了');
    expect((await readJobs())[0]?.progress?.resume).toBe('done'); expect(host.querySelector('main')?.dataset.step).toBe('go');
    expect(engine.buildTailoring).toHaveBeenCalledTimes(1);
  });
  it('没有语言按钮，收进来按识别语言保存并展示中文匹配度', async () => {
    await mount(); expect(host.textContent).not.toContain('当前使用：');
    expect(host.querySelector('.language-bar')).toBeNull();
    await click('收进来');
    expect(engineFactory).toHaveBeenLastCalledWith({ apiKey: 'fixture-only' });
    const [job] = await readJobs();
    expect(job).toMatchObject({ lang: 'en', stage: 'collected', company: '', role: '', jd: { text: '熟悉 TypeScript', lang: 'en' } });
    expect(host.querySelector('.score-top')?.textContent).toContain('75');
    expect(host.querySelector('.score-top')?.textContent).toContain('合适');
    expect(host.querySelectorAll('[role=meter]')).toHaveLength(4);
    expect(host.querySelector('.flagged')).toBeNull();
  });
  it('页面判 zh、选中英文 JD 时按选区建立英文岗位', async () => {
    language = { ...(language as object), lang: { lang: 'zh', confidence: 'high' } };
    selection = { ...(selection as object), text: 'Experience with TypeScript', lang: { lang: 'en', confidence: 'high' } };
    await mount(); expect(host.textContent).not.toContain('当前使用：');
    await click('收进来');
    expect((await readJobs())[0]).toMatchObject({ lang: 'en', jd: { lang: 'en', text: 'Experience with TypeScript' }, match: { lang: 'zh' } });
    expect(host.textContent).not.toContain('当前使用：');
    expect(engine.buildMatch).toHaveBeenCalledWith(expect.objectContaining({ jd: expect.objectContaining({ lang: 'en' }) }));
  });
  it('重开侧边栏显示已保存岗位，能打开详情并返回列表，不重新调用模型', async () => {
    await mount(); await click('收进来');
    const [saved] = await readJobs();
    await act(async () => root.unmount()); root = createRoot(host);
    vi.mocked(engine.buildMatch).mockClear();
    await mount();
    expect(host.querySelector('.pack-screen')).toBeNull();
    await click('待投递');
    const row = host.querySelector('.job-row')!;
    expect(row.textContent).toContain('公司名待填写');
    expect(row.textContent).toContain('岗位名待填写');
    expect(row.textContent).toContain('75');
    expect(row.querySelector('.pack-stage')?.textContent).toBe('未开始');
    await click('公司名待填写');
    expect(host.querySelector('.pack-screen')?.textContent).toContain('熟悉 TypeScript');
    expect(host.querySelector('.sidebar-match')?.textContent).toContain(matchFixture().overview);
    await click('返回列表');
    expect(host.querySelector('.home-pack')).not.toBeNull();
    expect(engine.buildMatch).not.toHaveBeenCalled();
  });
  it('多个岗位按收进时间倒序，打开的是点击的那个', async () => {
    await mount(); await click('收进来');
    const base = (await readJobs())[0]!;
    await act(async () => { await writeJobs([
      { ...base, id: 'old', company: '较早公司', role: '较早岗位', createdAt: '2026-11-01T00:00:00Z' },
      { ...base, id: 'new', company: '最新公司', role: '最新岗位', createdAt: '2026-11-19T00:00:00Z' },
      { ...base, id: 'middle', company: '中间公司', role: '中间岗位', createdAt: '2026-11-10T00:00:00Z', match: undefined },
    ]); });
    await act(async () => root.unmount()); root = createRoot(host); await mount(); await click('待投递');
    const rows = [...host.querySelectorAll('.home-pack')];
    expect(rows.map(row => row.textContent)).toEqual(['最新公司', '中间公司', '较早公司']);
    expect(rows[1]?.closest('li')?.querySelector('.pack-score')?.textContent).toBe('—');
    await click('最新公司');
    expect(host.querySelector('.head-title strong')?.textContent).toBe('最新公司');
    expect(host.querySelector('.head-title > span')?.textContent).toBe('最新岗位');
  });
  it('空选区不建岗位、不调用模型；非法消息也不建岗位', async () => {
    selection = { ...(selection as object), text: ' ' }; await mount(); await click('收进来');
    expect(host.querySelector('[role=alert]')?.textContent).toBe('先在网页上选中岗位描述');
    expect(await readJobs()).toEqual([]); expect(engine.buildMatch).not.toHaveBeenCalled();
    selection = { type: 'SELECTION_CAPTURED', text: '缺少其他字段' }; await click('收进来');
    expect(await readJobs()).toEqual([]);
  });
  it('生成失败仍保存 JD，重试在同一个岗位里生成，不重复收录', async () => {
    vi.mocked(engine.buildMatch).mockRejectedValueOnce(new Error('模型暂不可用'));
    await mount(); await click('收进来');
    expect(host.querySelector('[role=alert]')?.textContent).toBe('模型暂不可用');
    const [draft] = await readJobs(); expect(draft?.match).toBeUndefined();
    await click('生成匹配度');
    const jobs = await readJobs(); expect(jobs).toHaveLength(1); expect(jobs[0]?.id).toBe(draft?.id); expect(jobs[0]?.match).toBeDefined();
  });
  it('NoResumeError 时显示无简历错误；重开岗位恢复中性提示，重试失败再显示错误', async () => {
    vi.mocked(engine.buildMatch).mockRejectedValueOnce(new NoResumeError());
    await mount(); await click('收进来');
    expect(await readJobs()).toHaveLength(1);
    expect((await readJobs())[0]?.match).toBeUndefined();
    expect(host.querySelector('[role=alert]')?.textContent).toBe(NO_RESUME_MESSAGE);
    await click('返回列表');
    await click('待投递');
    expect(host.querySelector('.pack-score')?.textContent).toBe('—');
    await click('公司名待填写');
    expect(host.textContent).toContain('匹配度尚未生成。');
    expect(host.textContent).not.toContain(NO_RESUME_MESSAGE);
    vi.mocked(engine.buildMatch).mockRejectedValueOnce(new NoResumeError());
    await click('生成匹配度');
    expect(host.querySelector('[role=alert]')?.textContent).toBe(NO_RESUME_MESSAGE);
  });
  it('旧格式的岗位可直接生成匹配度并更新同一个岗位', async () => {
    await mount(); await click('收进来');
    const saved = (await readJobs())[0]!;
    await act(async () => { await writeJobs([{ ...saved, match: { jdSourceId: saved.jd.id, lang: saved.lang, createdAt: saved.createdAt, items: [] } }]); });
    await act(async () => root.unmount()); root = createRoot(host); await mount(); await click('待投递');
    await click('公司名待填写');
    expect(host.textContent).toContain('匹配度版本较旧，请重新生成。');
    await click('生成匹配度');
    const jobs = await readJobs();
    expect(jobs).toHaveLength(1); expect(jobs[0]?.id).toBe(saved.id);
    expect(jobs[0]?.match?.version).toBe(2);
    expect(host.querySelector('.score-top strong')?.textContent).toBe('75');
    expect(host.textContent).not.toContain('这是旧版匹配结果');
  });
  it('收重复岗位直接打开已有的那个，不新建、不调模型', async () => {
    await mount(); await click('收进来');
    const saved = (await readJobs())[0]!;
    await click('返回列表'); vi.mocked(engine.buildMatch).mockClear(); engineFactory.mockClear();
    language = { ...(language as object), url: 'https://example.com/other' };
    await act(async () => vi.mocked(connection.subscribe).mock.calls[0]![0]());
    await click('收进来');
    expect(await readJobs()).toHaveLength(1);
    expect((await readJobs())[0]?.id).toBe(saved.id);
    expect(host.querySelector('[role=status]')?.textContent).toBe('这个岗位已经收过了');
    expect(host.querySelector('.pack-screen')).not.toBeNull();
    expect(engine.buildMatch).not.toHaveBeenCalled(); expect(engineFactory).not.toHaveBeenCalled();
  });
  it('岗位详情直接删除，不弹确认，保留其他岗位并返回列表', async () => {
    await mount(); await click('收进来');
    const saved = (await readJobs())[0]!;
    await act(async () => { await writeJobs([saved, { ...saved, id: 'other', company: '保留公司' }]); });
    const confirm = vi.spyOn(window, 'confirm');
    await click('删除岗位');
    expect((await readJobs()).map(p => p.id)).toEqual(['other']);
    expect(host.querySelector('.pack-screen')).toBeNull();
    await click('待投递');
    expect(host.querySelector('.home-pack')?.textContent).toContain('保留公司');
    expect(confirm).not.toHaveBeenCalled();
  });
  it('别处更新匹配度同步当前详情，别处删除当前岗位后回列表并提示', async () => {
    await mount(); await click('收进来');
    const saved = (await readJobs())[0]!;
    const updated = { ...saved, company: '同步更新公司', match: matchFixture({ dimensions: matchFixture().dimensions.map(d => ({ ...d, score: 90 })) }) };
    const other = { ...saved, id: 'remaining', company: '剩余公司' };
    await act(async () => { await writeJobs([updated, other]); });
    expect(host.querySelector('.head-title strong')?.textContent).toBe('同步更新公司');
    expect(host.querySelector('.score-top strong')?.textContent).toBe('90');
    await act(async () => { await writeJobs([other]); });
    expect(host.querySelector('.pack-screen')).toBeNull();
    expect(host.querySelector('[role=status]')?.textContent).toBe('这个岗位已在别处删除');
    await click('待投递');
    expect(host.querySelectorAll('.home-pack')).toHaveLength(1);
    expect(host.querySelector('.home-pack')?.textContent).toContain('剩余公司');
    await act(async () => { await writeJobs([]); });
    expect(host.querySelectorAll('.home-pack')).toHaveLength(0);
  });
  it('没填 key 时仍保存 JD，但不调用模型', async () => {
    await writeSettings({ apiKey: null }); await mount(); await click('收进来');
    expect(await readJobs()).toHaveLength(1); expect(engine.buildMatch).not.toHaveBeenCalled();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('填写 API key');
  });
  it('编辑公司和岗位名称，保存到原岗位', async () => {
    await mount(); await click('收进来'); await click('修改名称');
    const inputs = host.querySelectorAll('input');
    await act(async () => {
      for (const [index, value] of ['用户填写的公司', '用户填写的岗位'].entries()) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(inputs[index], value);
        inputs[index]!.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await click('保存名称');
    expect((await readJobs())[0]).toMatchObject({ company: '用户填写的公司', role: '用户填写的岗位' });
    expect(await readJobs()).toHaveLength(1);
  });
  it.each([
    { lang: 'zh' as const, required: 'en' as const, label: '英文', quote: '请投递英文简历' },
    { lang: 'en' as const, required: 'zh' as const, label: '中文', quote: 'Please apply with a Chinese resume.' },
  ])('要求 $label 简历有冲突时显示提醒，切换后只保存不调用模型', async ({ lang, required, label, quote }) => {
    selection = { ...(selection as object), lang: { lang, confidence: 'high' }, text: quote };
    const summary = matchFixture({ langRequirement: { lang: required, quote } });
    vi.mocked(engine.buildMatch).mockResolvedValueOnce({ company: '', role: '', summary });
    await mount(); await click('收进来');
    expect(host.querySelector('.match-language-reminder')?.textContent).toContain(`岗位描述提到需要${label}简历：「${quote}」`);
    vi.mocked(engine.buildMatch).mockClear(); engineFactory.mockClear();
    await click(`改用${label}简历`);
    const stored = (await readJobs())[0]!;
    expect(stored.lang).toBe(required); expect(stored.jd.lang).toBe(required);
    expect(stored.match).toEqual(summary);
    expect(host.querySelector('.match-language-reminder')).toBeNull();
    expect(engine.buildMatch).not.toHaveBeenCalled(); expect(engineFactory).not.toHaveBeenCalled();
  });
  it.each([null, undefined, { lang: 'en' as const, quote: 'Please submit an English resume.' }])('没有冲突时不显示提醒 %j', async langRequirement => {
    vi.mocked(engine.buildMatch).mockResolvedValueOnce({ company: '', role: '', summary: matchFixture({ langRequirement }) });
    await mount(); await click('收进来');
    expect(host.querySelector('.match-language-reminder')).toBeNull();
    expect([...host.querySelectorAll('button')].some(b => b.textContent?.startsWith('改用'))).toBe(false);
  });
});

function savedJob(overrides: Partial<Job> = {}): Job {
  return { ...jobFromSelection({ type: 'SELECTION_CAPTURED', text: '熟悉 TypeScript', url: 'https://example.com/job', pageTitle: '岗位', lang: { lang: 'zh', confidence: 'high' } }, 'zh', 'fixture-pack', '2026-11-21'), company: '青禾数据', role: 'AI 工程师', match: matchFixture(), ...overrides };
}

describe('侧边栏面试', () => {
  const noteText = '云帆智能后端岗一面\n聊了缓存策略和接口测试。';
  const noteUrl = 'https://notes.example.com/interview/first';
  const prepLabel = '到主页面准备面试';
  const prepCard = () => host.querySelector('[aria-label="模拟面试题库"]');
  const railInterview = () => host.querySelector<HTMLButtonElement>('.rail button:last-child');
  const setSelection = (text: string, url = noteUrl) => {
    selection = { type: 'SELECTION_CAPTURED', text, url, pageTitle: '面经', lang: { lang: 'en', confidence: 'high' } };
  };
  async function openBeforeApplying(job = savedJob()) {
    await writeJobs([job]); await mount(); await click('打开这个岗位');
    expect(railInterview()?.disabled).toBe(false);
    await click('面试');
    expect(host.querySelector('main')?.dataset.step).toBe('interview');
  }

  it('未点我要投也能收面经，保留原文链接和语言，并自动进面试中', async () => {
    await openBeforeApplying();
    expect(prepCard()?.textContent).toContain('到主页面生成模拟面试题库');
    expect(host.querySelector('.foot .big')?.textContent).toBe('拿到面试了');
    expect(railInterview()?.textContent).toBe('面试');
    setSelection(`  ${noteText}\n`);
    await click('收进面经');
    expect(connection.request).toHaveBeenLastCalledWith({ type: 'GET_SELECTION' });
    const [saved] = await readJobs();
    expect(saved).toMatchObject({ group: 'interviewing', stage: 'collected', interviewNotes: [{ text: noteText, url: noteUrl, lang: 'en', kind: 'interview_note' }] });
    expect(saved?.interviewNotes[0]?.id).toMatch(/^interview:fixture-pack:/);
    expect(host.textContent).toContain('已收 1 篇');
    const link = host.querySelector<HTMLAnchorElement>('.interview-notes a');
    expect(link?.getAttribute('aria-label')).toBe('打开原文：云帆智能后端岗一面');
    expect(link?.href).toBe(noteUrl);
    expect(link?.target).toBe('_blank');
    expect(host.querySelector('.foot .big')?.textContent).toBe(prepLabel);
    expect(railInterview()?.textContent).toBe('面试');
    expect(engine.buildInterviewPack).not.toHaveBeenCalled();
    await click('返回列表'); await click('准备面试');
    expect(host.querySelector('main')?.dataset.step).toBe('interview');
  });

  it('空选区、重复面经和过长文字直接显示共用规则的错误，不多存面经', async () => {
    await openBeforeApplying();
    setSelection('  '); await click('收进面经');
    expect(host.querySelector('[role=alert]')?.textContent).toBe('请先填写面经内容。');
    expect((await readJobs())[0]?.interviewNotes).toHaveLength(0);
    setSelection(noteText); await click('收进面经');
    setSelection(`\n${noteText}  `, 'https://notes.example.com/same');
    await click('收进面经');
    expect(host.querySelector('[role=alert]')?.textContent).toBe('这篇面经已添加过。');
    setSelection('长'.repeat(8001)); await click('收进面经');
    expect(host.querySelector('[role=alert]')?.textContent).toBe('这篇面经有 8001 字，超过了 8000 字，请只保留与面试题有关的部分。');
    expect((await readJobs())[0]?.interviewNotes).toHaveLength(1);
  });

  it('已结束的岗位可收面经和进准备页，保留结束原因；删除前确认', async () => {
    const jobId = '测试/岗位';
    const create = vi.spyOn(browser.tabs, 'create').mockImplementation(async () => ({ id: 81 }));
    await openBeforeApplying(savedJob({ id: jobId, group: 'ended', endReason: 'withdrawn' }));
    setSelection(noteText); await click('收进面经');
    expect((await readJobs())[0]).toMatchObject({ group: 'ended', endReason: 'withdrawn' });
    expect(host.querySelector('.foot .big')?.textContent).toBe(prepLabel);
    await click(prepLabel);
    expect(create).toHaveBeenCalledWith({ url: browser.runtime.getURL('/manager.html') + '#prep/%E6%B5%8B%E8%AF%95%2F%E5%B2%97%E4%BD%8D' });
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await click('删除');
    expect(window.confirm).toHaveBeenCalledWith('删除「云帆智能后端岗一面」这篇面经？');
    expect((await readJobs())[0]?.interviewNotes).toHaveLength(1);
    await click('删除');
    expect((await readJobs())[0]).toMatchObject({ group: 'ended', endReason: 'withdrawn', interviewNotes: [] });
    expect(host.textContent).toContain('已收 0 篇');
  });

  it('准备包生成前、生成后、面经改动后显示不同状态；有包才给面试打勾', async () => {
    const original = addInterviewNote(savedJob(), { text: noteText, url: noteUrl }, 'original');
    await openBeforeApplying(original);
    expect(prepCard()?.textContent).toContain('到主页面生成模拟面试题库');
    expect(prepCard()?.textContent).not.toContain('重新生成');
    expect(railInterview()?.textContent).toBe('面试');
    const interviewPack: InterviewPack = {
      lang: 'zh', createdAt: '2026-11-23', noteIds: original.interviewNotes.map(item => item.id),
      questions: [{ id: 'q1', question: '怎么验证接口测试？', basis: { kind: 'interview_note', sourceId: original.interviewNotes[0]!.id, quote: '接口测试' }, outline: [], answer: [] }],
      drillDowns: [],
    };
    await act(async () => { await writeJobs([{ ...original, interviewPack }]); });
    expect(prepCard()?.textContent).toContain('题库：1 道题');
    expect(prepCard()?.textContent).not.toContain('怎么验证接口测试');
    expect(prepCard()?.textContent).not.toContain('重新生成');
    expect(railInterview()?.querySelector('.step-check')?.textContent).toBe('✓');
    setSelection('青禾数据二面\n问了 SQL 查询优化。'); await click('收进面经');
    expect(prepCard()?.textContent).toContain('之后又加了 1 篇面经，重新生成后生效');
    const removeOriginal = host.querySelector<HTMLButtonElement>('button[aria-label="删除面经：云帆智能后端岗一面"]')!;
    await act(async () => removeOriginal.click());
    expect(prepCard()?.textContent).toContain('之后又加了 1 篇、删了 1 篇面经，重新生成后生效');
    expect((await readJobs())[0]?.interviewPack).toEqual(interviewPack);
  });
});
async function setInput(label: string, value: string) {
  const element = [...host.querySelectorAll('label')].find(l => l.firstChild?.textContent === label)?.querySelector('input') as HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value); element.dispatchEvent(new Event('input', { bubbles: true })); });
}
async function selectOption(label: string, value: string) {
  const field = [...host.querySelectorAll('select')].find(element => element.getAttribute('aria-label') === label || element.closest('label')?.firstChild?.textContent === label);
  if (!field) throw new Error(`没有下拉框：${label}`);
  await act(async () => { field.value = value; field.dispatchEvent(new Event('change', { bubbles: true })); });
}
describe('方案 E 首页与投递进度', () => {
  it('首页四组数字、待办事项最多三条；组内搜索、按分数排、按公司名搜和空组', async () => {
    const scored = (score: number) => matchFixture({ dimensions: matchFixture().dimensions.map(dimension => ({ ...dimension, score })) });
    await writeJobs([
      savedJob({ id: 'a', company: '青禾数据', role: '数据工程', match: scored(70), createdAt: '2026-11-22', stage: 'applying' }),
      savedJob({ id: 'b', company: '青禾数据', role: '数据分析', match: scored(80), createdAt: '2026-11-20', stage: 'applying' }),
      savedJob({ id: 'c', company: '云帆智能', role: '后端开发', match: scored(90), createdAt: '2026-11-19', stage: 'applying' }),
      savedJob({ id: 'd', group: 'submitted' }),
      savedJob({ id: 'e', group: 'interviewing', stage: 'applying' }),
    ]);
    await mount();
    expect([...host.querySelectorAll('.group-tiles b')].map(count => count.textContent)).toEqual(['3', '1', '1', '0']);
    expect(host.querySelectorAll('.next-up li')).toHaveLength(3);
    await click('待投递');
    const rows = () => [...host.querySelectorAll('.pack-role')].map(role => role.textContent);
    expect(rows()).toEqual(['数据工程', '数据分析', '后端开发']);
    expect(host.querySelector('.job-list')?.textContent).not.toContain('删除');
    expect([...host.querySelectorAll('.same-company')].map(badge => badge.previousElementSibling?.textContent)).toEqual(['数据工程', '数据分析']);
    await selectOption('岗位排序', 'score'); expect(rows()).toEqual(['后端开发', '数据分析', '数据工程']);
    const search = host.querySelector('input[aria-label="搜索岗位"]') as HTMLInputElement;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '工程'); search.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(rows()).toEqual(['数据工程']);
    await click('同公司 4 个');
    expect(search.value).toBe('青禾数据'); expect(rows()).toEqual(['数据分析', '数据工程']); expect(host.querySelector('.pack-screen')).toBeNull();
    await click('‹ 返回'); await click('已结束'); expect(host.textContent).toContain('还没有已结束的岗位');
  });

  it('右上角手动换组不解锁步骤；已结束要选原因，另一边改进度后即时显示', async () => {
    await writeJobs([savedJob()]);
    await mount(); await click('打开这个岗位');
    await selectOption('投递进度', 'submitted');
    const [submitted] = await readJobs();
    expect(submitted).toMatchObject({ group: 'submitted', stage: 'collected' });
    expect([...host.querySelectorAll<HTMLButtonElement>('.rail button')].map(button => button.disabled)).toEqual([false, true, true, true, false]);
    await selectOption('投递进度', 'ended');
    expect((await readJobs())[0]?.group).toBe('submitted');
    expect(host.textContent).toContain('选一个原因');
    await selectOption('结束原因', 'offer');
    expect((await readJobs())[0]).toMatchObject({ group: 'ended', endReason: 'offer' });
    const groupLabel = () => host.querySelector<HTMLSelectElement>('select[aria-label="投递进度"]')?.selectedOptions[0]?.textContent;
    expect(groupLabel()).toBe('已结束 · 拿到 offer');
    await act(async () => { await writeJobs([{ ...submitted!, group: 'todo' }]); });
    expect(groupLabel()).toBe('待投递');
  });

  it('另一页保存的改动决定即时显示；入口打开此岗位对应的管理页', async () => {
    const before = '负责提示词模板管理模块的 REST API 开发';
    const after = '开发提示词模板管理模块的 REST API';
    const target = savedJob({ id: '岗位/测试', stage: 'applying', tailoring: {
      perChange: true, lang: 'zh', resumeImportedAt: eng.resumes.zh!.importedAt, createdAt: '2026-11-21',
      changes: [{ id: 'c1', before, after: { id: 'tailor:c1', text: after, citations: [{ sourceId: 'resume:zh', quote: before }], placeholder: null, kind: 'fact' }, reason: '简化表达' }],
    } });
    await writeJobs([target]);
    vi.spyOn(browser.tabs, 'query').mockImplementation(async () => [{ id: 42, url: 'https://example.com/elsewhere' }]);
    const create = vi.spyOn(browser.tabs, 'create').mockImplementation(async () => ({ id: 43 }));
    await mount(); await click('待投递'); await click('青禾数据');
    await act(async () => { await writeJobs([setChangeDecision(target, 'c1', 'accept')]); });
    expect(host.querySelector('button[aria-pressed=true]')?.textContent).toBe('采用');
    await click('在主页面对照修改');
    expect(create).toHaveBeenCalledWith({ url: browser.runtime.getURL('/manager.html') + '#tailor/%E5%B2%97%E4%BD%8D%2F%E6%B5%8B%E8%AF%95' });
  });
  it.each(['new', 'collected', 'form'] as const)('首页顶块跟随当前网页：%s', async mode => {
    const p = savedJob({ stage: mode === 'form' ? 'applying' : 'collected', applyUrl: 'https://apply.example.com/form' });
    await writeJobs(mode === 'new' ? [] : [p]);
    vi.spyOn(browser.tabs, 'query').mockImplementation(async () => [{ id: 42, url: mode === 'form' ? 'https://apply.example.com/form/next' : 'https://example.com/job' }]);
    await mount();
    expect(host.querySelector('.now')?.textContent).toContain(mode === 'new' ? '这一页像是岗位描述' : mode === 'form' ? '青禾数据的网申表' : '这个岗位已经收过了');
    expect(host.querySelector('.now button')?.textContent).toBe(mode === 'new' ? '收进来' : mode === 'form' ? '继续填这家' : '打开这个岗位');
    expect(host.querySelector('.manager-link')?.textContent).toContain('个人资料与 API key');
    expect(host.querySelector('.manager-link')?.getAttribute('href')).toBe('/manager.html#resume');
    if (mode === 'form') { await click('继续填这家'); expect(host.querySelector('main')?.dataset.step).toBe('fill'); }
  });
  it('没收过的页面不像岗位描述：中性提示，收进来照样能点（任务单 06）', async () => {
    language = { type: 'PAGE_LANG', url: 'https://example.com/blog', lang: { lang: 'zh', confidence: 'high' }, jobLike: false };
    await writeJobs([]);
    vi.spyOn(browser.tabs, 'query').mockImplementation(async () => [{ id: 42, url: 'https://example.com/blog' }]);
    await mount();
    const now = host.querySelector('.now')!;
    expect(now.querySelector('h2')?.textContent).toBe('这一页不像岗位描述');
    expect(now.textContent).not.toContain('像是岗位描述');
    const button = now.querySelector('button')!;
    expect(button.textContent).toBe('收进来');
    expect(button.disabled).toBe(false);
    await click('收进来');
    expect(connection.request).toHaveBeenLastCalledWith({ type: 'GET_SELECTION' });
    expect(await readJobs()).toHaveLength(1);
  });
  it('网页里跑的是旧版插件、或者根本没读到：说清怎么办，不说成「不像岗位描述」', async () => {
    const now = () => host.querySelector('.now')?.textContent;
    language = { type: 'PAGE_LANG', url: 'https://example.com/job', lang: { lang: 'en', confidence: 'high' } };
    await mount();
    expect(now()).toContain('插件需要重新加载');
    expect(now()).toContain('chrome://extensions');
    expect(now()).not.toContain('不像岗位描述');
    vi.mocked(connection.request).mockRejectedValue(new Error('无法连接当前网页'));
    await act(async () => vi.mocked(connection.subscribe).mock.calls[0]![0]());
    expect(now()).toContain('无法读取这个网页');
    expect(now()).not.toContain('不像岗位描述');
    vi.spyOn(browser.tabs, 'query').mockImplementation(async () => [{ id: 42, url: 'https://example.com/job', status: 'loading' }]);
    await act(async () => vi.mocked(connection.subscribe).mock.calls[0]![0]());
    expect(now()).toContain('正在读取网页…');
  });
  it('岗位描述加载得慢：先说不像，正文出来以后自己改过来；换页后重新数，读够 30 秒就停', async () => {
    vi.useFakeTimers();
    try {
      const title = () => host.querySelector('.now h2')?.textContent;
      const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
      const asked = () => vi.mocked(connection.request).mock.calls.length;
      language = { type: 'PAGE_LANG', url: 'https://example.com/job', lang: { lang: 'en', confidence: 'high' }, jobLike: false };
      await mount(); await wait(0);
      expect(title()).toBe('这一页不像岗位描述');
      language = { type: 'PAGE_LANG', url: 'https://example.com/job', lang: { lang: 'en', confidence: 'high' }, jobLike: true };
      await wait(2_000);
      expect(title()).toBe('这一页像是岗位描述');
      await wait(60_000);
      const stopped = asked(); await wait(60_000);
      expect(asked()).toBe(stopped);
      // 站内点到别的页：网址先变，旧内容还在，过一会儿才换掉
      await act(async () => vi.mocked(connection.subscribe).mock.calls[0]![0]());
      expect(title()).toBe('这一页像是岗位描述');
      language = { type: 'PAGE_LANG', url: 'https://example.com/jobs', lang: { lang: 'en', confidence: 'high' }, jobLike: false };
      await wait(2_000);
      expect(title()).toBe('这一页不像岗位描述');
      // 关掉侧边栏就不再读
      await act(async () => root.unmount()); const closed = asked(); await wait(60_000);
      expect(asked()).toBe(closed);
      root = createRoot(host);
    } finally { vi.useRealTimers(); }
  });
  it('待办事项保留进度小格，分组列表显示总分和当前步骤', async () => {
    await writeJobs([savedJob({ progress: { resume: 'skipped', applyOpenedAt: '2026-11-21' }, stage: 'applying' }), savedJob({ id: 'old', company: '旧数据' })]);
    await mount();
    expect(host.querySelector('.next-up')?.textContent).toContain('网申未完成');
    expect(host.querySelector('.next-up button')?.textContent).toBe('继续填网申');
    expect(host.querySelectorAll('.next-up .pips .on')).toHaveLength(2);
    await click('待投递');
    const rows = host.querySelectorAll('.job-row');
    expect(rows[0]?.querySelector('.pack-score')?.textContent).toBe('75');
    expect(rows[0]?.querySelector('.pack-stage')?.textContent).toBe('网申未完成');
    expect(rows[1]?.querySelector('.pack-stage')?.textContent).toBe('未开始');
    expect(host.querySelector('.job-list .pips')).toBeNull();
  });
  it('从分组列表打开面试中的岗位停在面试；待投递的岗位照旧（任务单 15）', async () => {
    await writeJobs([
      savedJob({ id: 'iv', company: '云帆智能', group: 'interviewing', stage: 'applying' }),
      savedJob({ id: 'td', company: '青禾数据', stage: 'applying' }),
    ]);
    language = { type: 'PAGE_LANG', url: 'https://example.com/blog', lang: { lang: 'zh', confidence: 'high' }, jobLike: false };
    await mount();
    await click('面试中'); await click('云帆智能');
    expect(host.querySelector('main')?.dataset.step).toBe('interview');
    await click('返回列表'); await click('‹ 返回'); await click('待投递'); await click('青禾数据');
    expect(host.querySelector('main')?.dataset.step).toBe('tailor');
  });
  it('在面试中岗位的投递页上点「继续填这家」照旧停在填网申（任务单 15）', async () => {
    await writeJobs([savedJob({ group: 'interviewing', stage: 'applying', applyUrl: 'https://apply.example.com/form' })]);
    vi.spyOn(browser.tabs, 'query').mockImplementation(async () => [{ id: 42, url: 'https://apply.example.com/form/next' }]);
    await mount(); await click('继续填这家');
    expect(host.querySelector('main')?.dataset.step).toBe('fill');
  });
  it('未点我要投时三个投递步骤锁住；经历低分可以先不投或确认继续', async () => {
    await writeJobs([savedJob({ match: matchFixture({ dimensions: matchFixture().dimensions.map(d => d.dimension === 'experience' ? { ...d, score: 42 } : d) }) })]);
    await mount(); await click('打开这个岗位');
    const rail = () => [...host.querySelectorAll('.rail button')] as HTMLButtonElement[];
    expect(rail().map(b => b.disabled)).toEqual([false, true, true, true, false]);
    expect(host.querySelectorAll('.scale-track i')).toHaveLength(5); expect(host.querySelector('.bar.low b')?.textContent).toBe('42');
    await click('我要投'); expect(host.textContent).toContain('为 42 分');
    expect((await readJobs())[0]?.stage).toBe('collected');
    await click('先不投'); expect(host.querySelector('main')?.dataset.step).toBe('match'); expect(host.querySelector('.foot button')?.textContent).toBe('我要投');
    await click('我要投'); await click('继续投递');
    expect((await readJobs())[0]?.stage).toBe('applying'); expect(host.querySelector('main')?.dataset.step).toBe('tailor');
    expect(rail().every(b => !b.disabled)).toBe(true);
  });
  it.each([{ action: '改完了', value: 'done' }, { action: '跳过，不改简历', value: 'skipped' }])('$action 保存简历进度并走到去投递', async ({ action, value }) => {
    await writeJobs([savedJob({ stage: 'applying', ...(value === 'done' ? { tailoring: { lang: 'zh', resumeImportedAt: eng.resumes.zh!.importedAt, createdAt: '', changes: [] } } : {}) })]);
    vi.spyOn(browser.tabs, 'query').mockImplementation(async () => [{ id: 42, url: 'https://example.com/elsewhere' }]);
    await mount(); await click('待投递'); await click('青禾数据'); expect(host.querySelector('main')?.dataset.step).toBe('tailor');
    await click(action); expect((await readJobs())[0]?.progress?.resume).toBe(value); expect(host.querySelector('main')?.dataset.step).toBe('go');
    expect(host.querySelector('.rail button.past')?.textContent).toContain('匹配');
  });
  it('粘贴链接校验：非法不保存，http/https 保存；打开写首次进度和 session 标签页', async () => {
    const first = '2026-11-20T00:00:00Z';
    await writeJobs([savedJob({ stage: 'applying', progress: { resume: 'done', applyOpenedAt: first } })]);
    vi.spyOn(browser.tabs, 'query').mockImplementation(async () => [{ id: 42, url: 'https://example.com/elsewhere' }]);
    const create = vi.spyOn(browser.tabs, 'create').mockImplementation(async () => ({ id: 93 }));
    await mount(); await click('待投递'); await click('青禾数据'); await click('去投递'); await click('修改投递链接');
    await setInput('投递链接', 'javascript:alert(1)'); await click('保存链接');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('http 或 https'); expect((await readJobs())[0]?.applyUrl).toBeUndefined(); expect(create).not.toHaveBeenCalled();
    await setInput('投递链接', 'https://apply.example.com/form'); await click('保存链接');
    expect(host.textContent).toContain('投递链接已保存'); expect((await readJobs())[0]?.applyUrl).toBe('https://apply.example.com/form');
    await click('重新打开投递页'); expect(create).toHaveBeenCalledWith({ url: 'https://apply.example.com/form', active: true });
    expect(await readApplyTabs()).toEqual({ 'fixture-pack': 93 }); expect((await readJobs())[0]?.progress?.applyOpenedAt).toBe(first);
    expect(host.querySelector('main')?.dataset.step).toBe('fill');
  });
  it('第一次打开投递页写进度，填完自动进已投递，拿到面试后进面试中', async () => {
    await writeJobs([savedJob({ stage: 'applying', progress: { resume: 'done' }, applyUrl: 'https://apply.example.com/form' })]);
    vi.spyOn(browser.tabs, 'query').mockImplementation(async () => [{ id: 42, url: 'https://example.com/elsewhere' }]);
    vi.spyOn(browser.tabs, 'create').mockImplementation(async () => ({ id: 93 }));
    await mount(); await click('待投递'); await click('青禾数据'); expect(host.querySelector('main')?.dataset.step).toBe('go');
    await click('打开投递页'); expect((await readJobs())[0]?.progress?.applyOpenedAt).toBeTruthy();
    await click('填完了'); const [submitted] = await readJobs();
    expect(submitted?.progress?.formDoneAt).toBeTruthy(); expect(groupOf(submitted!)).toBe('submitted');
    expect(host.querySelector('.rail button.past[aria-current]')).toBeNull();
    await click('拿到面试了'); expect(groupOf((await readJobs())[0]!)).toBe('interviewing');
    await click('返回列表'); expect(host.querySelectorAll('.home-pack')).toHaveLength(0); await click('‹ 返回');
    expect(host.querySelector('.group-tiles [data-group=interviewing] b')?.textContent).toBe('1');
  });
  it.each(['tab', 'url'] as const)('重开侧边栏靠 %s 识别投递页，页面变化自动切到填网申', async mode => {
    await writeJobs([savedJob({ stage: 'applying', applyUrl: 'https://apply.example.com/form' })]);
    if (mode === 'tab') await rememberApplyTab('fixture-pack', 42);
    let url = mode === 'tab' ? 'https://third-party.example.net/step2' : 'https://apply.example.com/form/next';
    vi.spyOn(browser.tabs, 'query').mockImplementation(async () => [{ id: 42, url }]);
    await mount(); await click('继续填这家'); expect(host.querySelector('main')?.dataset.step).toBe('fill');
    await click('匹配'); expect(host.querySelector('main')?.dataset.step).toBe('match');
    url += '?page=3'; await act(async () => vi.mocked(connection.subscribe).mock.calls[0]![0]());
    expect(host.querySelector('main')?.dataset.step).toBe('fill');
    expect(connection.fill).not.toHaveBeenCalled();
  });
});

describe('首页「今天有 N 个新岗位」（任务单 10）', () => {
  const today = localDay();
  const radar = (): RadarData => ({
    jobs: ['a', 'b'].map(id => ({ id: `NVIDIA:${id}`, company: 'NVIDIA', title: `Fixture ${id}`, location: 'China, Shanghai', postedOn: today, url: `https://example.com/radar/${id}` })),
    seen: { 'NVIDIA:a': today, 'NVIDIA:b': today },
    scores: Object.fromEntries(['NVIDIA:a', 'NVIDIA:b'].map(id => [id, { dimensions: MATCH_DIMENSIONS.map(dimension => ({ dimension, score: 70 })), aiRelated: true, newGradOk: true, category: 'tech' as const, reason: '虚构', summary: '虚构', scoredAt: 'x' }])),
    lastCheck: { at: new Date().toISOString(), companies: [{ company: 'NVIDIA', status: 'ok', found: 2 }] },
  });
  const hint = () => host.querySelector<HTMLAnchorElement>('.radar-hint');

  it('还没查过、或者没有新岗位时不出现', async () => {
    await mount();
    expect(hint()).toBeNull();
    await act(async () => writeRadar({ ...radar(), seen: {} }));
    expect(hint()).toBeNull();
  });
  it('有新岗位时出现，点了打开管理页的「新岗位」；管理页那边查完、处理完，这里跟着变', async () => {
    await mount();
    await act(async () => writeRadar(radar()));
    expect(hint()?.textContent).toBe('今天有 2 个新岗位›');
    expect(hint()?.getAttribute('href')).toBe('/manager.html#radar');
    await act(async () => writeRadar({ ...radar(), dismissed: ['NVIDIA:a'] }));
    expect(hint()?.textContent).toBe('今天有 1 个新岗位›');
    await act(async () => writeRadar({ ...radar(), dismissed: ['NVIDIA:a', 'NVIDIA:b'] }));
    expect(hint()).toBeNull();
  });
  it('打开侧边栏之前就有的也显示；收进来的也算，和「新岗位」页同一个数', async () => {
    await writeRadar(radar());
    const job = jobFromSelection({ ...(selection as object), url: 'https://example.com/radar/a' }, 'en', 'x', new Date().toISOString());
    await writeJobs([job]);
    await mount();
    expect(hint()?.textContent).toBe('今天有 2 个新岗位›');
  });
});
