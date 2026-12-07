// @vitest-environment happy-dom
import { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { eng } from '../../../tests/fixtures/personas/eng';
import { changeDecision, MissingResumeError, withResumeStep, type CompanyPack, type EngineApi, type Lang, type SourcedSentence, type TailoringResult } from '../../contracts';
import { readPacks, writePacks, writeProfile, writeSettings } from '../../storage';
import { packFromSelection } from './model';
import { TailoringPanel, type TailoringHandle } from './TailoringPanel';
import { ChangedText } from './ChangedText';

let root: Root; let host: HTMLDivElement; let pack: CompanyPack; let engine: EngineApi;
const factory = vi.fn(() => engine); const copy = vi.fn(async (_text: string) => {});
const before = eng.resumes.zh!.text.slice(0, 10);
const sentence = (id: string, text: string): SourcedSentence => ({ id, text, kind: 'fact', citations: [{ sourceId: 'resume:zh', quote: before }], placeholder: null });
function result(): TailoringResult { return { lang: 'zh', resumeImportedAt: eng.resumes.zh!.importedAt, createdAt: '2026-11-21', changes: [
  { id: 'c1', before, after: sentence('tailor:c1', '参与项目开发'), reason: '突出相关经历' },
  { id: 'c2', before: eng.resumes.zh!.text.slice(11, 21), after: { ...sentence('tailor:c2', '检索流程【填：数据来源】'), kind: 'general' }, reason: '补充说明' },
  { id: 'c3', before: eng.resumes.zh!.text.slice(22, 30), after: null, reason: '删掉无关文字' },
] }; }
function Harness() {
  const [current, setCurrent] = useState(pack); const [index, setIndex] = useState(0); const [lang, setLang] = useState<Lang>('zh'); const [busy, setBusy] = useState(false); const ref = useRef<TailoringHandle>(null);
  const save = async (update: (pack: CompanyPack) => CompanyPack) => { const next = update((await readPacks())[0]!); await writePacks([next]); setCurrent(next); };
  return <><TailoringPanel ref={ref} pack={current} onSave={save} engineFactory={factory} lang={lang} onLanguageChange={setLang} index={index} onIndexChange={setIndex} onBusyChange={setBusy} />
    <footer><button disabled={busy} onClick={() => { if (!current.tailoring) void ref.current?.generate(); else if (index < current.tailoring.changes.length) setIndex(index + 1); else void save(current => withResumeStep(current, 'done')); }}>{!current.tailoring ? '生成改动清单' : index < current.tailoring.changes.length ? '下一条' : '改完了'}</button></footer></>;
}
function button(text: string) { const b = [...host.querySelectorAll('button')].find(b => b.textContent === text || b.getAttribute('aria-label') === text) as HTMLButtonElement; if (!b) throw new Error(`没有按钮：${text}`); return b; }
async function click(text: string) { await act(async () => { button(text).click(); }); }
async function input(label: string, value: string) {
  const el = [...host.querySelectorAll('label')].find(l => l.firstChild?.textContent === label)?.querySelector('textarea,select') as HTMLInputElement;
  if (!el) throw new Error(`没有输入框 ${label}`);
  await act(async () => { Object.getOwnPropertyDescriptor(el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); });
}
async function mount() { await writePacks([pack]); await act(async () => root.render(<Harness />)); }
beforeEach(async () => {
  fakeBrowser.reset(); vi.clearAllMocks(); (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copy } });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  pack = { ...packFromSelection({ type: 'SELECTION_CAPTURED', text: '岗位', url: '', pageTitle: '', lang: { lang: 'zh', confidence: 'high' } }, 'zh', 'p1', '2026-11-21'), stage: 'applying' };
  engine = { buildInterviewPack: vi.fn(), extractResumeText: vi.fn(), splitFields: vi.fn(), buildMatch: vi.fn(), buildOpenAnswer: vi.fn(), buildTailoring: vi.fn<EngineApi['buildTailoring']>(async () => ({ tailoring: result(), findings: [{ sentenceId: 'tailor:c1', layer: 3, type: 'meaning_changed', reason: '角色说过头了' }], dropped: 2 })) };
  await writeProfile(eng); await writeSettings({ apiKey: 'fixture-only' });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
it('从底部生成，只看一条，按小格跳转，末尾完整文本，出处默认收起', async () => {
  await mount(); expect(host.textContent).toContain('先改简历'); await click('生成改动清单');
  expect(engine.buildTailoring).toHaveBeenCalledWith({ jd: pack.jd, profile: eng, lang: 'zh' }); expect(factory).toHaveBeenCalledWith({ apiKey: 'fixture-only' });
  expect(host.querySelectorAll('.change')).toHaveLength(1); expect(host.querySelector('.pager h2')?.textContent).toBe('改动 1 / 3');
  expect(host.textContent).toContain('有 2 条对不上原文，已丢掉');
  expect(host.querySelector('details')?.open).toBe(false); expect(host.querySelector('details summary')?.textContent).toBe('出处 1 条'); expect(host.querySelector('details')?.textContent).toContain(before);
  expect(button('上一条').disabled).toBe(true); await click('第 2 条改动');
  expect(host.querySelector('.pager h2')?.textContent).toBe('改动 2 / 3'); expect(host.textContent).not.toContain('突出相关经历'); expect(host.querySelector('mark')?.textContent).toBe('【填：数据来源】'); expect(host.textContent).toContain('通用知识');
  await click('下一条'); expect(host.querySelector('del')?.textContent).toBe(result().changes[2]?.before); expect(host.textContent).toContain('建议删掉');
  await click('完整文本'); expect(host.querySelector('.change')).toBeNull(); expect(host.querySelector('[data-testid=tailored-text]')).not.toBeNull();
});
it('红色小格与拦截文案，逐项确认前不能复制；确认后复制并清除红色', async () => {
  pack.tailoring = result(); pack.findings = [{ sentenceId: 'tailor:c1', layer: 3, type: 'meaning_changed', reason: '角色说过头了' }, { sentenceId: 'tailor:c1', layer: 2, type: 'role_upgrade', reason: '主导无依据' }];
  await mount(); expect(button('第 1 条改动').classList.contains('red')).toBe(true); expect(host.querySelector('.change.blocked')).not.toBeNull();
  expect(host.textContent).toContain('有 1 句被拦下，点上面红色的那一格去处理'); expect(host.textContent).toContain('没通过第 3 层检查。角色说过头了');
  expect(button('采用').disabled).toBe(true);
  expect(button('复制改后句').disabled).toBe(true); await click('复制改后句'); expect(copy).not.toHaveBeenCalled();
  await click('确认放行'); expect(button('复制改后句').disabled).toBe(true); await click('确认放行');
  expect(button('复制改后句').disabled).toBe(false); expect(button('第 1 条改动').classList.contains('red')).toBe(false); expect(host.textContent).toContain('你已确认放行');
  expect(button('采用').disabled).toBe(false);
  await click('复制改后句'); expect(copy).toHaveBeenLastCalledWith('参与项目开发');
});
it('手改直接放行，完整文本同步替换且可复制，最后按钮写完成进度', async () => {
  pack.tailoring = result(); pack.findings = [{ sentenceId: 'tailor:c1', layer: 3, type: 'meaning_changed', reason: '角色说过头了' }];
  await mount(); await click('完整文本'); expect(button('复制完整文本').disabled).toBe(true);
  expect(host.textContent).not.toContain('点上面红色的那一格去处理');
  expect(host.querySelector('.full')?.textContent).toContain('还有 1 句被拦下没处理，处理完才能复制完整文本。');
  await click('第 1 条改动'); await click('自己改'); await input('自己改的文字', '我写的真实经历'); await click('保存自己改的文字');
  expect(host.textContent).toContain('你改过，以你为准'); expect(button('复制改后句').disabled).toBe(false); expect((await readPacks())[0]?.tailoring?.changes[0]?.userText).toBe('我写的真实经历');
  await click('完整文本'); expect(host.querySelector('[data-testid=tailored-text]')?.textContent).toContain('我写的真实经历');
  expect(button('复制完整文本').disabled).toBe(false); await click('复制完整文本'); expect(copy).toHaveBeenLastCalledWith(expect.stringContaining('我写的真实经历'));
  await click('第 1 条改动'); await click('自己改');
  const [undone] = await readPacks();
  expect(undone!.tailoring!.changes[0]!.userText).toBe('我写的真实经历');
  expect(changeDecision(undone!, undone!.tailoring!.changes[0]!)).toBeNull();
  await click('完整文本'); expect(button('复制完整文本').disabled).toBe(true);
  expect(host.querySelector('footer button')?.textContent).toBe('改完了'); await click('改完了'); expect((await readPacks())[0]?.progress?.resume).toBe('done');
});
it('重新生成替换旧 findings 和旧放行，只在选择语言后点按钮才调模型', async () => {
  pack.tailoring = result(); pack.findings = [{ sentenceId: 'tailor:old', layer: 1, type: 'fake_quote', reason: '旧问题' }, { sentenceId: 'answer:keep:1', layer: 1, type: 'fake_quote', reason: '保留' }]; pack.confirmedFindings = ['tailor:c1:meaning_changed'];
  await mount(); expect(host.querySelector('select')).toBeNull(); await click('换一种语言重新生成'); await input('这次用的简历', 'en');
  expect(engine.buildTailoring).not.toHaveBeenCalled(); await click('重新生成改动清单');
  expect(engine.buildTailoring).toHaveBeenCalledWith(expect.objectContaining({ lang: 'en' }));
  const saved = (await readPacks())[0]!; expect(saved.findings.map(f => f.sentenceId)).toEqual(['answer:keep:1', 'tailor:c1']); expect(saved.confirmedFindings).toEqual([]); expect(host.querySelector('.pager h2')?.textContent).toBe('改动 1 / 3');
});
it('缺简历不调用模型、生成失败保留旧结果、更新简历提示过期、空清单保留原文', async () => {
  await writeProfile({ ...eng, resumes: {} }); await mount(); await click('生成改动清单');
  expect(host.textContent).toContain(new MissingResumeError('zh').message); expect(engine.buildTailoring).not.toHaveBeenCalled();
  await act(async () => { await writeProfile(eng); }); await click('生成改动清单');
  await click('换一种语言重新生成'); vi.mocked(engine.buildTailoring).mockRejectedValueOnce(new Error('检查调用失败')); await click('重新生成改动清单');
  expect(host.textContent).toContain('检查调用失败'); expect((await readPacks())[0]?.tailoring?.changes).toHaveLength(3);
  await act(async () => { await writeProfile({ ...eng, resumes: { ...eng.resumes, zh: { ...eng.resumes.zh!, importedAt: '2026-12-01' } } }); }); expect(host.textContent).toContain('简历已更新，改动清单可能对不上');
  vi.mocked(engine.buildTailoring).mockResolvedValueOnce({ tailoring: { ...result(), resumeImportedAt: '2026-12-01', changes: [] }, findings: [], dropped: 0 });
  await click('重新生成改动清单'); expect(host.textContent).toContain('没有需要改的地方'); expect(host.querySelector('[data-testid=tailored-text]')?.textContent).toBe(eng.resumes.zh!.text);
});
it('比较新旧句子只标新增片段，保留原文和占位符原样', async () => {
  await act(async () => root.render(<ChangedText before="负责接口开发。" text="负责后端接口开发。【填：效果】" />));
  expect([...host.querySelectorAll('ins')].map(e => e.textContent)).toEqual(['后端']); expect(host.querySelector('mark')?.textContent).toBe('【填：效果】');
  expect(host.textContent).toBe('负责后端接口开发。【填：效果】');
});

it('改动卡片定位字段和未拆成字段的原文行，并去除列表符号', async () => {
  const quote = '参与内部 LLM 应用平台的后端开发，技术栈为 Go、MySQL、Redis';
  const after = '- 参与 Go、MySQL、Redis 后端开发';
  await writeProfile({ ...eng, fields: [
    ...eng.fields,
    { id: 'zh.experience.0.company', section: 'experience', key: 'company', index: 0, lang: 'zh', value: '云帆智能', quote: '云帆智能' },
    { id: 'zh.experience.0.description', section: 'experience', key: 'description', index: 0, lang: 'zh', value: quote, quote },
  ] });
  pack.tailoring = { ...result(), changes: [
    { id: 'mapped', before: `- ${quote}`, after: { ...sentence('tailor:mapped', after), citations: [{ sourceId: 'resume:zh', quote }] }, reason: '突出技术栈' },
    { id: 'unmapped', before: '- 编写 Docker 部署脚本，供组内测试环境使用', after: null, reason: '精简内容' },
  ] };
  await mount();
  expect(host.querySelector('.change-location')?.textContent).toBe('实习经历，云帆智能');
  expect(host.querySelector('.before')?.textContent).toBe(quote);
  expect(host.querySelector('.after')?.textContent).toBe('参与 Go、MySQL、Redis 后端开发');
  expect(button('第 1 条改动').title).toBe(quote);
  await click('复制改后句');
  expect(copy).toHaveBeenLastCalledWith(after);
  await click('第 2 条改动');
  expect(host.querySelector('.change-location')?.textContent).toBe('实习经历，云帆智能 之后的一行');
  expect(host.querySelector('.before')?.textContent).toBe('编写 Docker 部署脚本，供组内测试环境使用');
});

it('改动卡片说明原文里的分段标题所在位置', async () => {
  const resume = eng.resumes.en!;
  const heading = 'EDUCATION & HONORS';
  const school = 'Linjiang University of Technology';
  await writeProfile({
    ...eng,
    resumes: { ...eng.resumes, en: { ...resume, text: resume.text.replace('\nEDUCATION\n', `\n${heading}\n`) } },
    fields: [...eng.fields, { id: 'en.education.0.school', section: 'education', key: 'school', index: 0, lang: 'en', value: school, quote: school }],
  });
  pack.tailoring = {
    ...result(), lang: 'en', resumeImportedAt: resume.importedAt,
    changes: [{ id: 'heading', before: heading, after: { ...sentence('tailor:heading', 'EDUCATION'), citations: [{ sourceId: 'resume:en', quote: heading }] }, reason: '简化标题' }],
  };
  await mount();
  expect(host.querySelector('.change-location')?.textContent).toBe('教育经历这一段的标题');
});

it('采用与不采用可以撤回；全文只套用已采用的决定', async () => {
  pack.tailoring = { ...result(), perChange: true }; await mount();
  await click('完整文本'); expect(host.querySelector('[data-testid=tailored-text]')?.textContent).toBe(eng.resumes.zh!.text);
  await click('第 1 条改动'); await click('采用'); expect(button('采用').getAttribute('aria-pressed')).toBe('true');
  await click('第 2 条改动'); await click('不采用'); expect(button('不采用').getAttribute('aria-pressed')).toBe('true');
  await click('完整文本');
  expect(host.querySelector('[data-testid=tailored-text]')?.textContent).toBe(eng.resumes.zh!.text.replace(before, '参与项目开发'));
  expect(host.textContent).toContain('采用 1 条，不采用 1 条，1 条没决定');
  await click('第 1 条改动'); await click('采用');
  await click('第 2 条改动'); await click('不采用');
  await click('完整文本'); expect(host.querySelector('[data-testid=tailored-text]')?.textContent).toBe(eng.resumes.zh!.text);
});

it('简历换过时只显示仍找得到的改动，消失的拦截不阻止复制', async () => {
  pack.tailoring = result(); pack.findings = [{ sentenceId: 'tailor:c1', layer: 3, type: 'meaning_changed', reason: '角色说过头了' }];
  await writeProfile({ ...eng, resumes: { ...eng.resumes, zh: { ...eng.resumes.zh!, importedAt: '2026-12-01', text: eng.resumes.zh!.text.replace(before, '') } } });
  await mount();
  expect(host.textContent).toContain('简历已更新');
  expect(host.querySelectorAll('.dots button')).toHaveLength(3);
  expect(host.querySelector('.change')?.textContent).toContain('补充说明');
  expect(host.querySelector('.change')?.textContent).not.toContain('角色说过头了');
  await click('完整文本'); expect(button('复制完整文本').disabled).toBe(false);
});
