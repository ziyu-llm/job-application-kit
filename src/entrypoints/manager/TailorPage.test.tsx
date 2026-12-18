// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { changeDecision, progressOf, sourceId, startDraft, type EngineApi, type Job, type Profile, type ProfileField, type TailoringResult } from '../../contracts';
import { readJobs, readProfile, readResumeFile, updateJobs, writeJobs, writeProfile, writeSettings } from '../../storage';
import { eng } from '../../../tests/fixtures/personas/eng';
import { layoutZh } from '../../../tests/fixtures/layout-zh';
import { App } from './App';

const print = vi.fn(async (resume: unknown): Promise<{ pdf?: Uint8Array; missing?: string[] }> => ({ pdf: new TextEncoder().encode(JSON.stringify(resume)) }));
vi.mock('../../resume-pdf', () => ({ createResumePrinter: () => ({ print: (resume: unknown) => print(resume), close: () => {} }) }));

let host: HTMLDivElement; let root: Root;
const buildTailoring = vi.fn(); const engine = { buildTailoring } as unknown as EngineApi;
const rows = ['参与内部 LLM 应用平台的后端开发，技术栈为 Go、MySQL、Redis', '编写 Docker 部署脚本，供组内测试环境使用', '用 LangChain 编排提示词和输出解析，项目在 GitHub 获得 120 个 star'];
// 中文的实习经历换成了原文里没有的，所以不带中文原文：纸上由条目拼（没导入过简历的情况）。照原文排的见最后一组
const profile: Profile = { ...eng, resumes: { en: eng.resumes.en }, fields: [
  ...eng.fields.filter(f => !(f.section === 'experience' && f.lang === 'zh')),
  ...Object.entries({ company: '云帆智能', title: '后端开发实习生', start: '2025.07', end: '2025.10', description: rows.map(r => `- ${r}`).join('\n') })
    .map(([key, value]): ProfileField => ({ id: `zh.experience.0.${key}`, section: 'experience', index: 0, key, value, quote: value, lang: 'zh' })),
] };
const texts = ['使用 Go、MySQL 和 Redis 参与组内 LLM 平台后端开发', null, '用 LangChain 编排提示词与输出解析；项目在 GitHub 获得 120 个 star'];
const list: TailoringResult = { lang: 'zh', createdAt: '2026-12-16T12:00:00Z', resumeImportedAt: eng.resumes.zh!.importedAt, perChange: true, basis: 'entries',
  changes: rows.map((before, n) => ({ id: `c${n}`, before, reason: '突出这个岗位需要了解的做法。', after: texts[n] === null ? null : { id: `tailor:c${n}`, text: texts[n]!, kind: 'fact', citations: [{ sourceId: sourceId.resume('zh'), quote: before }], placeholder: null } })) };
const jobOf = (id: string, patch: Partial<Job> = {}): Job => ({ id, company: '纸杉科技', role: '后端实习生', lang: 'zh', stage: 'collected', createdAt: '2026-11-22T10:00:00Z', jd: { id: sourceId.jd(id), kind: 'jd', lang: 'zh', text: '开发并维护组内服务。' }, interviewNotes: [], ...patch });

const wait = (ms = 0) => act(async () => { await new Promise(done => setTimeout(done, ms)); });
const saved = async () => { await wait(360); return (await readJobs())[0]!; };
const button = (name: string) => { const found = [...host.querySelectorAll('button')].findLast(b => b.textContent === name || b.getAttribute('aria-label') === name); if (!found) throw new Error(`没有按钮：${name}`); return found; };
const click = async (name: string) => { await act(async () => button(name).click()); await wait(); };
const paper = () => host.querySelector<HTMLElement>('.a4')!; const card = () => host.querySelector<HTMLElement>('.sgc');
const lines = () => [...paper().querySelectorAll('.r .tx')].map(e => e.textContent!); const marks = () => paper().querySelectorAll('.sgd').length;
const cell = (value: string) => [...paper().querySelectorAll<HTMLElement>('.e')].find(e => e.textContent!.includes(value))!;
async function type(el: HTMLElement, value: string, at = value.length) { await act(async () => { el.focus(); el.textContent = value; getSelection()!.collapse(el.firstChild ?? el, value ? at : 0); el.dispatchEvent(new InputEvent('input', { bubbles: true })); }); }
async function press(key: string, at: number, options: KeyboardEventInit = {}) { const el = document.activeElement as HTMLElement; getSelection()!.collapse(el.firstChild ?? el, at); await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })); }); await wait(); }
async function language(value: string) { const el = [...host.querySelectorAll<HTMLSelectElement>('[aria-label="使用的资料"]')].at(-1)!; await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value); el.dispatchEvent(new Event('change', { bubbles: true })); }); await wait(); }
async function hash(value: string) { await act(async () => { history.replaceState(null, '', value); window.dispatchEvent(new Event('hashchange')); }); await wait(); }
async function open(job: Job, data = profile) { await writeProfile(data); await writeJobs([job]); await hash(`#tailor/${job.id}`); await act(async () => root.render(<App engineFactory={() => engine} />)); await wait(); }

beforeEach(() => {
  fakeBrowser.reset(); vi.clearAllMocks(); (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('还没生成', () => {
  it('纸上是资料拼成的简历，不调用模型就能改、能导出；生成后在句子上标出来', async () => {
    buildTailoring.mockResolvedValueOnce({ tailoring: list, dropped: 1 }); await writeSettings({ apiKey: 'fixture' });
    await open(jobOf('a')); expect(lines()).toEqual(expect.arrayContaining(rows)); expect(marks()).toBe(0); expect(await saved()).toMatchObject({ stage: 'applying', progress: { resume: 'todo' } });
    expect(buildTailoring).not.toHaveBeenCalled(); expect(button('导出 PDF').disabled).toBe(false);
    await click('生成修改建议'); expect(buildTailoring).toHaveBeenCalledWith({ jd: jobOf('a').jd, profile, lang: 'zh' });
    expect(marks()).toBe(3); expect(host.textContent).toContain('有 1 条与原文不符，已移除'); expect(card()!.textContent).toContain(texts[0]!); expect(card()!.textContent).toContain(`简历「${rows[0]}」`); expect(card()!.textContent).not.toContain('resume:zh');
  });
  it('连点只调用一次；切到别的页面再回来还在生成', async () => {
    await writeSettings({ apiKey: 'fixture' }); let finish!: (value: unknown) => void; buildTailoring.mockReturnValueOnce(new Promise(done => { finish = done; }));
    await open(jobOf('a')); const start = button('生成修改建议'); await act(async () => { start.click(); start.click(); }); await wait(); expect(buildTailoring).toHaveBeenCalledTimes(1);
    await hash('#jobs'); await hash('#tailor/a'); expect(button('正在生成…').disabled).toBe(true); await act(async () => finish({ tailoring: list, dropped: 0 })); await wait(); expect(marks()).toBe(3); expect(buildTailoring).toHaveBeenCalledTimes(1);
  });
  it('没填 key：说明去哪补；没填英文资料：指到我的资料，能换回中文', async () => {
    await open(jobOf('a'), { ...profile, resumes: { zh: eng.resumes.zh }, fields: profile.fields.filter(f => f.lang !== 'en') });
    await click('生成修改建议'); expect(host.querySelector('[role=alert]')?.textContent).toContain('请先填写 API key'); expect(button('重试')).toBeTruthy();
    await language('en'); expect(host.textContent).toContain('请先填写英文资料'); expect(paper()).toBeNull(); await click('改用中文资料'); expect(lines()).toContain(rows[0]); expect(buildTailoring).not.toHaveBeenCalled();
  });
  it('改过再生成：先说明会被替换', async () => {
    await writeSettings({ apiKey: 'fixture' }); buildTailoring.mockResolvedValueOnce({ tailoring: list, dropped: 0 }); await open(jobOf('a')); await type(cell(rows[1]!), '我改的');
    await click('生成修改建议'); expect(host.querySelector('dialog')?.textContent).toContain('将替换现有的建议和简历上的修改'); expect(buildTailoring).not.toHaveBeenCalled();
    await click('生成'); expect(lines()).toContain(rows[1]); expect(lines()).not.toContain('我改的'); expect((await saved()).resumeDraft).toBeUndefined();
  });
});

describe('建议', () => {
  it('采用、不采用：高亮马上消失，换到下一条；能撤销，也能重新查看；决定存回清单', async () => {
    await open(jobOf('a', { tailoring: list })); expect(card()!.textContent).toContain('已处理 0 / 3');
    await click('采用'); expect(lines()[lines().indexOf(rows[1]!) - 1]).toBe(texts[0]); expect(marks()).toBe(2); expect(paper().querySelector('del')).toBeNull(); expect(card()!.textContent).toContain('建议删除这一句');
    let job = await saved(); expect(changeDecision(job, job.tailoring!.changes[0]!)).toBe('accept');
    await click('撤销'); expect(lines()).toContain(rows[0]); expect(marks()).toBe(3); job = await saved(); expect(changeDecision(job, job.tailoring!.changes[0]!)).toBeNull();
    for (let n = 0; n < 3; n++) await click('不采用'); expect(marks()).toBe(0); expect(card()).toBeNull(); expect(host.textContent).toContain('3 条建议已处理完'); expect(lines()).toEqual(expect.arrayContaining(rows));
    await act(async () => paper().querySelector<HTMLElement>('[aria-label="重新查看建议"]')!.click()); expect(marks()).toBe(1); expect(card()!.textContent).toContain(texts[0]!);
  });
  it('手动改过再采用，撤销回到手动改的那句', async () => {
    await open(jobOf('a', { tailoring: list })); await type(cell(rows[0]!), '我手改的一句'); expect(marks()).toBe(3); await click('采用'); expect(lines()).toContain(texts[0]); expect(lines()).not.toContain('我手改的一句'); await click('撤销'); expect(lines()).toContain('我手改的一句');
  });
  it('点到哪句，卡片就换成哪条；上一条、下一条', async () => {
    await open(jobOf('a', { tailoring: list })); await act(async () => cell(rows[2]!).focus()); expect(card()!.textContent).toContain(texts[2]!);
    await click('下一条建议'); expect(card()!.textContent).toContain(texts[0]!); await click('上一条建议'); expect(card()!.textContent).toContain(texts[2]!);
  });
  it('【填：…】只提醒；原文里没有的引用不当出处', async () => {
    const first = list.changes[0]!; const after = { ...first.after!, text: `${first.after!.text}【填：效果】`, citations: [{ sourceId: 'resume:zh', quote: '原文里没有的一句话' }] };
    await open(jobOf('a', { tailoring: { ...list, changes: [{ ...first, after, suggestions: ['补一个量化结果。'] }] } }));
    for (const words of ['【填：…】需自行补充', '未找到出处，使用前请核对。', '补一个量化结果。']) expect(card()!.textContent).toContain(words); expect(card()!.textContent).not.toContain('原文里没有的一句话'); await click('采用'); expect(host.textContent).toContain('简历里有 1 处【填：…】');
  });
  it('旧清单：以前的决定照样算数，采用过的已经在纸上；对不上的说几条，重新生成', async () => {
    const { perChange: _a, basis: _b, ...old } = list;
    await open(jobOf('a', { stage: 'applying', progress: { resume: 'done' }, tailoring: { ...old, changes: [{ ...list.changes[0]! }, { ...list.changes[2]!, userText: '以前手改的文字' }, { ...list.changes[1]!, before: '早就删掉的一句' }] } }));
    expect(lines()).toContain(texts[0]); expect(lines()).toContain('以前手改的文字'); expect(marks()).toBe(0); expect(host.textContent).toContain('有 1 条建议与现在的资料不符，已隐藏。'); expect(host.textContent).toContain('2 条建议已处理完');
  });
  it('重新生成失败：决定、纸上的内容和选的语言都还在，重试用同一种语言', async () => {
    await writeSettings({ apiKey: 'fixture' }); buildTailoring.mockRejectedValueOnce(new Error('请求超时，请重试。')); await open(jobOf('a', { tailoring: list })); await click('采用'); await click('重新生成或换一种语言');
    await language('en'); await click('重新生成'); expect(host.querySelector('[role=alert]')?.textContent).toContain('请求超时'); expect(lines()).toContain(texts[0]); expect((await saved()).resumeDraft).toBeTruthy();
    await hash('#jobs'); await hash('#tailor/a'); buildTailoring.mockResolvedValueOnce({ tailoring: { ...list, lang: 'en', createdAt: '2026-12-17', changes: [] }, dropped: 0 }); await click('重试');
    expect(buildTailoring).toHaveBeenLastCalledWith(expect.objectContaining({ lang: 'en' })); expect(paper().lang).toBe('en'); expect(host.textContent).toContain('暂无修改建议');
  });
});

describe('在纸上改', () => {
  it('打字、回车、分句、并句、删句、整段删，都能撤销；离开再回来还在', async () => {
    await open(jobOf('a')); await type(cell(rows[1]!), '甲乙丙丁'); await press('Enter', 2); expect(lines()).toEqual(expect.arrayContaining(['甲乙', '丙丁'])); expect(document.activeElement!.textContent).toBe('丙丁');
    await press('Backspace', 0); expect(lines()).toContain('甲乙丙丁'); await press('z', 0, { metaKey: true }); expect(lines()).toContain('丙丁'); await press('z', 0, { metaKey: true, shiftKey: true }); expect(lines()).toContain('甲乙丙丁');
    await act(async () => cell('甲乙丙丁').closest('.r')!.querySelector<HTMLElement>('[aria-label="删除这一句"]')!.click()); expect(lines()).not.toContain('甲乙丙丁'); await click('撤销'); expect(lines()).toContain('甲乙丙丁');
    await hash('#jobs'); await wait(50); await hash('#tailor/a'); expect(lines()).toContain('甲乙丙丁');
    await act(async () => cell('云帆智能').closest('.r')!.querySelector<HTMLElement>('[aria-label="删除这一段"]')!.click()); expect(lines()).not.toContain('甲乙丙丁'); expect(paper().textContent).not.toContain('云帆智能'); expect(await readProfile()).toEqual(profile);
  });
  it('有建议的句子回车不拆开', async () => { await open(jobOf('a', { tailoring: list })); await act(async () => cell(rows[0]!).focus()); await press('Enter', 3); expect(lines()).toContain(rows[0]); expect(marks()).toBe(3); expect(document.activeElement!.textContent).toBe(''); });
  it('另一个页面也在改：两边的都留着，别的岗位不动', async () => {
    await open(jobOf('a')); await type(cell(rows[0]!), '这边改的'); let job = await saved(); const doc = structuredClone(job.resumeDraft!.doc); const there = doc.sections.flatMap(s => s.items).find(x => x.kind !== 'entry' && x.text === rows[2])!; (there as { text: string }).text = '那边改的';
    await type(cell(rows[1]!), '这边又改的'); await act(async () => { await updateJobs(['a'], latest => ({ ...latest, group: 'submitted', resumeDraft: { ...latest.resumeDraft!, doc } })); });
    job = await saved(); expect(lines()).toEqual(expect.arrayContaining(['这边改的', '这边又改的', '那边改的'])); expect(job.group).toBe('submitted'); expect(JSON.stringify(job.resumeDraft)).toMatch(/这边又改的.*那边改的/);
  });
});

describe('等的时候又改了', () => {
  it('生成中文建议期间换成英文资料、在英文简历上改了字：建议生成好以后，英文草稿还在', async () => {
    await writeSettings({ apiKey: 'fixture' }); let finish!: (value: unknown) => void; buildTailoring.mockReturnValueOnce(new Promise(done => { finish = done; }));
    await open(jobOf('a')); await click('生成修改建议'); await language('en'); await wait(50); expect(paper().lang).toBe('en');
    await type(paper().querySelector<HTMLElement>('.r .e')!, 'Edited on the English paper'); expect((await saved()).resumeDraft?.doc.lang).toBe('en');
    await act(async () => finish({ tailoring: list, dropped: 0 })); await wait(50);
    const job = await saved(); expect(job.tailoring?.lang).toBe('zh'); expect(job.resumeDraft?.doc.lang).toBe('en'); expect(JSON.stringify(job.resumeDraft)).toContain('Edited on the English paper');
    expect(paper().lang).toBe('en'); expect(paper().textContent).toContain('Edited on the English paper'); expect(host.querySelector('[role=alert]')).toBeNull();
  });  it('生成中文建议期间换成英文资料、刚改了字还没来得及存，建议就回来了：英文草稿还在（复审发现）', async () => {
    await writeSettings({ apiKey: 'fixture' }); let finish!: (value: unknown) => void; buildTailoring.mockReturnValueOnce(new Promise(done => { finish = done; }));
    await open(jobOf('a')); await click('生成修改建议'); await language('en'); await wait(50); expect(paper().lang).toBe('en');
    await type(paper().querySelector<HTMLElement>('.r .e')!, 'Edited on the English paper');
    await act(async () => finish({ tailoring: list, dropped: 0 })); await wait(500);
    const job = await saved(); expect(job.tailoring?.lang).toBe('zh'); expect(job.resumeDraft?.doc.lang).toBe('en'); expect(JSON.stringify(job.resumeDraft)).toContain('Edited on the English paper');
    expect(paper().lang).toBe('en'); expect(paper().textContent).toContain('Edited on the English paper'); expect(host.querySelector('[role=alert]')).toBeNull();
  });
  it('生成期间改的字还在，新建议照样标出来', async () => {
    await writeSettings({ apiKey: 'fixture' }); for (const saveFirst of [true, false]) {
      let finish!: (value: unknown) => void; buildTailoring.mockReturnValueOnce(new Promise(done => { finish = done; })); await open(jobOf('a')); await click('生成修改建议'); await type(cell(rows[1]!), '等的时候改的'); if (saveFirst) await saved();
      await act(async () => finish({ tailoring: list, dropped: 0 })); const job = await saved(); expect(lines()).toContain('等的时候改的'); expect(marks()).toBe(3); expect(JSON.stringify(job.resumeDraft)).toContain('等的时候改的');
      await act(async () => root.unmount()); root = createRoot(host);
    }
  });
  it('排 PDF 时改的字还在；定稿是点的那一刻的，和文件对得上', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {}); let finish!: () => void; print.mockImplementationOnce(resume => new Promise(done => { finish = () => done({ pdf: new TextEncoder().encode(JSON.stringify(resume)) }); }));
    await open(jobOf('a')); await type(cell(rows[0]!), '点导出时'); await act(async () => button('导出 PDF').click()); await wait(20); await type(cell('点导出时'), '后来改的'); await saved(); await click('预览 PDF'); expect(print).toHaveBeenCalledTimes(1);
    await act(async () => finish()); await wait(50); const job = await saved(); expect(JSON.stringify(job.resumeDraft!.doc)).toContain('后来改的'); expect(lines()).toContain('后来改的'); expect(JSON.stringify(job.finalResume!.doc)).toContain('点导出时');
    const file = new TextDecoder().decode(Uint8Array.from(atob((await readResumeFile(job.resumeFile!.id))!), c => c.charCodeAt(0))); expect(file).toContain('点导出时'); expect(file).not.toContain('后来改的');
  });
  it('排 PDF 时岗位被删了：说没保存，不留文件', async () => {
    let finish!: () => void; print.mockImplementationOnce(() => new Promise(done => { finish = () => done({ pdf: new Uint8Array([1]) }); })); await open(jobOf('a')); const other = jobOf('b'); await act(async () => writeJobs([jobOf('a'), other])); await act(async () => button('保存定稿').click()); await wait(20);
    await fakeBrowser.storage.local.set({ packs: [other] }); await act(async () => finish()); await wait(50); expect(Object.keys(await fakeBrowser.storage.local.get(null)).filter(k => k.startsWith('resumeFile:'))).toEqual([]);
  });
  it('换语言没存成：说出来', async () => { await open(jobOf('a')); vi.spyOn(fakeBrowser.storage.local, 'set').mockRejectedValue(new Error('存储空间不足')); await language('en'); expect(host.querySelector('[role=alert]')).not.toBeNull(); });
});

describe('预览、定稿、导出', () => {
  const download = () => { const files: string[] = []; vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { files.push(this.download); }); return files; };
  it('导出：拿到最新的，存成这个岗位的定稿；再预览用同一份，不重排', async () => {
    const files = download(); await open(jobOf('a')); await type(cell(rows[0]!), '刚改的'); await click('导出 PDF'); await wait(30); expect(files).toEqual([`${eng.fields.find(f => f.section === 'basic' && f.key === 'name')?.value}_纸杉科技.pdf`]);
    const job = await saved(); expect(job.finalResume!.fileId).toBe(job.resumeFile!.id); expect(progressOf(job).resume).toBe('done'); expect(atob((await readResumeFile(job.resumeFile!.id))!)).toBeTruthy(); expect(JSON.stringify(print.mock.calls.at(-1))).toContain('刚改的');
    expect(host.textContent).toContain('定稿已保存，'); expect(host.querySelector('.jobfile')!.textContent).toContain('这个岗位的定稿'); await click('预览 PDF'); expect(print).toHaveBeenCalledTimes(1); expect(host.querySelector('iframe')).not.toBeNull(); await click('返回修改');
    await type(cell('刚改的'), '又改了'); expect(host.textContent).toContain('草稿已自动保存，尚未存为定稿');
  });
  it('「下载」拿到的就是网申时会传的那个文件，逐字节相同（任务单 20）', async () => {
    const files = download(); const blobs: Blob[] = []; vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { blobs.push(blob as Blob); return 'blob:x'; });
    await open(jobOf('a')); await click('保存定稿'); await wait(30); const job = await saved();
    await act(async () => host.querySelector<HTMLButtonElement>('.jobfile [aria-label^="下载网申上传的简历"]')!.click()); await wait();
    expect(files.at(-1)).toBe(job.resumeFile!.name);
    const stored = atob((await readResumeFile(job.resumeFile!.id))!); const got = new Uint8Array(await blobs.at(-1)!.arrayBuffer());
    expect(String.fromCharCode(...got)).toBe(stored); expect(blobs.at(-1)!.type).toBe('application/pdf');
  });
  it('自己选过专用文件的，先问再换', async () => {
    await open(jobOf('a')); const picker = host.querySelector<HTMLInputElement>('[aria-label="选择这个岗位的简历文件"]')!; Object.defineProperty(picker, 'files', { configurable: true, value: [new File(['改好的'], '专用.pdf', { type: 'application/pdf' })] });
    await act(async () => { picker.dispatchEvent(new Event('change', { bubbles: true })); }); await wait(20); await click('保存定稿'); expect(host.querySelector('dialog')!.textContent).toContain('专用.pdf'); expect((await saved()).resumeFile!.name).toBe('专用.pdf');
    await click('替换'); await wait(20); expect((await saved()).finalResume).toBeTruthy(); await click('恢复默认简历'); expect((await saved()).resumeFile).toBeUndefined(); expect(host.querySelector('.state')!.textContent).not.toContain('定稿已保存');
  });
  it('印不出的字：说是哪个，不导出；排版失败能重试', async () => {
    const files = download(); await open(jobOf('a')); print.mockResolvedValue({ missing: ['𠮷'] }); await click('导出 PDF'); await wait(20); expect(host.querySelector('[role=alert]')!.textContent).toContain('「𠮷」无法印在 PDF 上'); expect(files).toEqual([]); expect((await saved()).resumeFile).toBeUndefined();
    print.mockReset(); print.mockRejectedValueOnce(new Error('x')).mockResolvedValue({ pdf: new Uint8Array([1]) }); await type(cell(rows[0]!), '换一句'); await click('预览 PDF'); await wait(); expect(host.querySelector('dialog')!.textContent).toContain('PDF 生成失败'); await click('重试'); await wait(); expect(host.querySelector('iframe')).not.toBeNull();
  });
  it('跳过此步：回到岗位', async () => { await open(jobOf('a')); await click('跳过此步'); expect(progressOf(await saved()).resume).toBe('skipped'); expect(location.hash).toBe('#job/a'); });
  it('换语言：改过的先问', async () => { await open(jobOf('a')); await type(cell(rows[0]!), '我改的'); await language('en'); expect(host.querySelector('dialog')!.textContent).toContain('简历上的修改将被替换'); expect(lines()).toContain('我改的'); await click('替换'); await wait(50); expect(paper().lang).toBe('en'); expect((await saved()).resumeDraft).toBeUndefined(); });
});

describe('「我的资料」变了', () => {
  const change = (email: string) => act(async () => { const now = await readProfile(); await writeProfile({ ...now, fields: now.fields.map(f => f.section === 'basic' && f.key === 'email' ? { ...f, value: email } : f) }); });
  const reminder = () => host.querySelector('.rem')?.textContent ?? '';
  it('没动过的照新的显示，不提醒；存过定稿的才提醒，定稿不变；保持不变以后，又变了才再提醒', async () => {
    await open(jobOf('a')); await change('new1@example.com'); await wait(20); expect(reminder()).toBe(''); expect(paper().textContent).toContain('new1@example.com');
    await click('保存定稿'); await wait(30); const before = await saved(); await change('new2@example.com'); await wait(20); expect(reminder()).toContain('「我的资料」有更新'); expect(reminder()).toContain('你自己打字改过的地方会被换掉');
    expect(paper().textContent).toContain('new1@example.com'); await click('保持不变'); expect(reminder()).toBe(''); const kept = await saved(); expect(kept.finalResume).toEqual(before.finalResume); expect(kept.resumeFile).toEqual(before.resumeFile); expect(kept.resumeKept!.zh).toBeTruthy();
    await act(async () => root.unmount()); root = createRoot(host); await act(async () => root.render(<App engineFactory={() => engine} />)); await wait(); expect(reminder()).toBe('');
    await change('new3@example.com'); await wait(20); expect(reminder()).toContain('「我的资料」有更新');
  });
  it('有定稿、草稿已经换掉（重新生成过建议）：也提醒，保持不变后不再提醒', async () => {
    await open(jobOf('a')); await click('保存定稿'); await wait(30); await act(async () => { await updateJobs(['a'], ({ resumeDraft: _, ...job }) => job); }); await wait(20); expect(reminder()).toBe('');
    await change('new2@example.com'); await wait(20); expect(reminder()).toContain('定稿仍是原来的内容'); expect(paper().textContent).toContain('new2@example.com');
    await click('保持不变'); await wait(20); expect(reminder()).toBe(''); await change('new3@example.com'); await wait(20); expect(reminder()).toContain('定稿仍是原来的内容');
    await click('保存定稿'); await wait(30); expect(reminder()).toBe(''); expect(JSON.stringify((await saved()).finalResume!.doc)).toContain('new3@example.com');
  });
  it('重新生成：采用的照用，手动改的换掉，能撤销；不调用模型；定稿要再存', async () => {
    await open(jobOf('a', { tailoring: list })); await click('采用'); await type(cell(rows[1]!), '手动改的'); await click('保存定稿'); await wait(30); await change('new2@example.com'); await wait(20);
    await click('用新资料重新生成'); expect(paper().textContent).toContain('new2@example.com'); expect(lines()).toContain(texts[0]); expect(lines()).toContain(rows[1]); expect(lines()).not.toContain('手动改的'); expect(reminder()).toBe(''); expect(marks()).toBe(2); expect(host.textContent).toContain('尚未存为定稿');
    const job = await saved(); expect(JSON.stringify(job.resumeDraft!.doc)).toContain('new2@example.com'); expect(JSON.stringify(job.finalResume!.doc)).toContain('手动改的'); expect(changeDecision(job, job.tailoring!.changes[0]!)).toBe('accept');
    await click('撤销'); expect(lines()).toContain('手动改的'); expect(paper().textContent).not.toContain('new2@example.com'); expect(reminder()).toContain('「我的资料」有更新'); expect(buildTailoring).not.toHaveBeenCalled();
  });
  it('只改网申常用资料、开放题，不提醒', async () => {
    await open(jobOf('a')); await click('保存定稿'); await wait(30); await act(async () => { const now = await readProfile(); await writeProfile({ ...now, formInfo: { ...now.formInfo, expectedSalary: '30k' }, thoughts: [] }); }); await wait(20); expect(reminder()).toBe('');
  });
});

describe('照原简历的段和行排（任务单 20）', () => {
  const titles = () => [...paper().querySelectorAll('h4')].map(e => e.textContent);
  const section = (title: string) => [...paper().querySelectorAll('section')].find(s => s.getAttribute('aria-label') === title)!;
  it('纸上的段和段标题照原文；技能和语言在同一段', async () => {
    await open(jobOf('a', { lang: 'zh' }), layoutZh);
    expect(titles()).toEqual(['教育背景', '实践经历', '科研经历', '专业技能']);
    expect(section('专业技能').textContent).toContain('语言：英语（雅思 7.0），普通话（母语）');
    expect(section('教育背景').textContent).toContain('荣誉奖项：校级一等奖学金，数学建模省赛二等奖');
  });
  it('以前按类别拼的草稿：提示一次，点「重新生成」换成照原文排，能撤销', async () => {
    const old = startDraft({ ...layoutZh, resumes: {} }, 'zh');
    await open(jobOf('a', { lang: 'zh', resumeDraft: old }), layoutZh);
    expect(host.textContent).toContain('这份简历是旧排法生成的，和你的原简历分段不一样。');
    expect(titles()).not.toContain('实践经历');
    await click('重新生成'); expect(titles()).toEqual(['教育背景', '实践经历', '科研经历', '专业技能']);
    expect(host.textContent).not.toContain('这份还是以前按类别拼的');
  });
});
