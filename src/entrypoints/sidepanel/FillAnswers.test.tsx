// @vitest-environment happy-dom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { eng } from '../../../tests/fixtures/personas/eng';
import { MissingResumeError, type Job, type EngineApi, type OpenAnswer } from '../../contracts';
import { readJobs, writeJobs, writeProfile, writeSettings } from '../../storage';
import { FillAssistant } from './FillAssistant';
import { jobFromSelection } from './model';
import type { FocusedTarget, PanelConnection } from './connection';
let host: HTMLDivElement; let root: Root; let job: Job; let target: FocusedTarget | null; let connection: PanelConnection; let engine: EngineApi;
const factory = vi.fn(() => engine); const copied = vi.fn(async (_text: string) => {});
const text = eng.resumes.zh!.text.slice(0, 12);
function answer(overrides: Partial<OpenAnswer> = {}): OpenAnswer { return { id: 'a1', question: '自我评价', lang: 'zh', limit: null, createdAt: '2026-11-21', sentences: [{ id: 'answer:a1:1', text, kind: 'fact', citations: [{ sourceId: 'resume:zh', quote: text }], placeholder: null }], ...overrides }; }
function Harness() { const [current, setCurrent] = useState(job); return <FillAssistant target={target} connection={connection} lang="zh" job={current} engineFactory={factory} onSave={async update => { const next = update((await readJobs())[0]!); await writeJobs([next]); setCurrent(next); }} />; }
async function mount() { await writeJobs([job]); await act(async () => root.render(<Harness />)); }
function button(text: string, scope: ParentNode = host) { const b = [...scope.querySelectorAll('button')].find(b => b.textContent === text) as HTMLButtonElement; if (!b) throw new Error(`无按钮 ${text}`); return b; }
async function click(text: string, scope: ParentNode = host) { await act(async () => button(text, scope).click()); }
async function input(label: string, value: string) { const el = [...host.querySelectorAll('label')].find(l => l.firstChild?.textContent === label)?.querySelector('textarea,input') as HTMLTextAreaElement; if (!el) throw new Error(`无输入框 ${label}`); await act(async () => { Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); }); }
beforeEach(async () => {
  fakeBrowser.reset(); vi.clearAllMocks(); (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copied } });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  target = { tabId: 42, frameId: 7, field: { url: 'https://example.com/form', fieldToken: 'token', label: '自我评价', placeholder: '', name: 'self', tag: 'textarea', inputType: null, maxLength: null, options: null } };
  job = { ...jobFromSelection({ type: 'SELECTION_CAPTURED', text: '岗位描述', url: '', pageTitle: '', lang: { lang: 'zh', confidence: 'high' } }, 'zh', 'p1', '2026-11-21'), stage: 'applying' };
  connection = { request: vi.fn(), subscribe: vi.fn(() => vi.fn()), subscribeFocused: vi.fn(() => vi.fn()), fill: vi.fn(async () => ({ type: 'FILL_RESULT' as const, ok: true })) };
  engine = { buildInterviewPack: vi.fn(), scoreRadarBatch: vi.fn(), extractResumeText: vi.fn(), splitFields: vi.fn(), buildMatch: vi.fn(), buildTailoring: vi.fn(), buildOpenAnswer: vi.fn<EngineApi['buildOpenAnswer']>(async input => ({ answer: answer({ question: input.question, limit: input.limit }), findings: [] })) };
  await writeProfile(eng); await writeSettings({ apiKey: 'fixture-only' });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
it('没点框只有示意，不显示开放题入口和旧区；多行框才出现生成按钮', async () => {
  target = null; await mount(); expect(host.textContent).toBe('点击投递页上的输入框，查看可填内容'); expect(host.querySelector('button')).toBeNull();
  target = { tabId: 42, frameId: 7, field: { url: '', fieldToken: 'new', label: '自我评价', placeholder: '', name: '', tag: 'contenteditable', inputType: null, maxLength: null, options: null } };
  await act(async () => root.render(<Harness />)); expect(button('为这道题生成回答')).toBeDefined(); expect(host.textContent).toContain('多行文本框');
  expect(engine.buildOpenAnswer).not.toHaveBeenCalled();
});
it.each([
  { maxLength: 200, label: '自我评价（500 字）', placeholder: '不超过 600 字', limit: { max: 200, unit: 'chars' } },
  { maxLength: null, label: '自我评价（100 字）', placeholder: '', limit: { max: 100, unit: 'chars' } },
  { maxLength: null, label: 'Tell us about yourself', placeholder: 'max 300 words', limit: { max: 300, unit: 'words' } },
  { maxLength: null, label: '自我评价', placeholder: '500 字左右', limit: null },
])('生成时限制从框读取：$label / $maxLength', async ({ maxLength, label, placeholder, limit }) => {
  target!.field = { ...target!.field, maxLength, label, placeholder }; await mount(); await click('为这道题生成回答');
  expect(factory).toHaveBeenLastCalledWith({ apiKey: 'fixture-only' });
  expect(engine.buildOpenAnswer).toHaveBeenCalledWith({ jd: job.jd, profile: eng, lang: 'zh', question: label, limit });
  expect((await readJobs())[0]?.openAnswers?.[0]?.limit).toEqual(limit);
  expect(host.querySelector('.answer-card')).not.toBeNull(); expect([...host.querySelectorAll('button')].some(b => b.textContent === '为这道题生成回答')).toBe(false);
});
it('同题直接显示已有回答，不显示出处或类别标签；无操作不填入', async () => {
  job.openAnswers = [answer({ sentences: [{ ...answer().sentences[0]!, kind: 'company' }, { ...answer().sentences[0]!, id: 'answer:a1:2', kind: 'general' }] })];
  await mount(); const card = host.querySelector('.answer-card')!;
  expect(card.textContent).toContain(text); expect(card.textContent).not.toContain('出处'); expect(card.textContent).not.toContain('关于公司'); expect(card.textContent).not.toContain('通用知识');
  expect(card.querySelector('h3')).toBeNull(); expect(card.querySelector('details')).toBeNull(); expect(engine.buildOpenAnswer).not.toHaveBeenCalled(); expect(connection.fill).not.toHaveBeenCalled();
});
it.each([
  { limit: null, expected: '12 字', compressedFrom: undefined, words: false },
  { limit: { max: 200, unit: 'chars' as const }, expected: '12 字，网申限 200 字', compressedFrom: undefined, words: false },
  { limit: { max: 200, unit: 'chars' as const }, expected: '原来 221 字，已自动压缩', compressedFrom: 221, words: false },
  { limit: { max: 2, unit: 'words' as const }, expected: '4 词，网申限 2 词', compressedFrom: 7, words: true },
])('字数行：$expected', async ({ limit, expected, compressedFrom, words }) => {
  const value = words ? eng.resumes.en!.text.split(/\s+/).slice(0, 4).join(' ') : text;
  job.openAnswers = [answer({ limit, compressedFrom, sentences: [{ ...answer().sentences[0]!, text: value }] })]; await mount();
  const card = host.querySelector('.answer-card')!; expect(card.querySelector('.answer-count')?.textContent).toContain(expected);
  if (words) { expect(card.querySelector('.note.warn')?.textContent).toBe('超出 2 词，建议手动修改'); expect(button('填入', card).disabled).toBe(false); await click('填入', card); expect(connection.fill).toHaveBeenCalledWith(42, 7, 'token', value); }
});
it('未放行句子波浪线与原因，填入/复制禁用；确认所有问题后才放行', async () => {
  job.openAnswers = [answer()]; job.findings = [{ sentenceId: 'answer:a1:1', type: 'new_fact', layer: 2, reason: '多出了技能' }, { sentenceId: 'answer:a1:1', type: 'meaning_changed', layer: 3, reason: '意思变了' }];
  await mount(); const card = () => host.querySelector('.answer-card')!;
  expect(card().textContent).toContain('有 1 句被拦下，处理后可填入'); expect(card().querySelector('.blocked-sentence')?.textContent).toBe(text);
  expect(card().textContent).toContain('未通过诚实检查。多出了技能'); expect(button('填入', card()).disabled).toBe(true); expect(button('复制', card()).disabled).toBe(true);
  await click('填入', card()); await click('复制', card()); expect(connection.fill).not.toHaveBeenCalled(); expect(copied).not.toHaveBeenCalled();
  await click('确认没问题', card()); expect(button('填入', card()).disabled).toBe(true); await click('确认没问题', card());
  expect(button('填入', card()).disabled).toBe(false); expect(card().querySelector('.blocked-sentence')).toBeNull();
  await click('填入', card()); await click('复制', card()); expect(connection.fill).toHaveBeenCalledOnce(); expect(copied).toHaveBeenLastCalledWith(text);
});
it('手改整段直接放行，计数更新；删除连同 findings 和确认记录一起删除', async () => {
  job.openAnswers = [answer()]; job.findings = [{ sentenceId: 'answer:a1:1', type: 'new_fact', layer: 2, reason: '多出了技能' }, { sentenceId: 'tailor:c1', type: 'new_fact', layer: 2, reason: '保留其他内容' }];
  job.confirmedFindings = ['answer:a1:2:number']; await mount(); const card = () => host.querySelector('.answer-card')!;
  await click('修改', card()); await input('修改内容', '我自己写'); await click('保存修改', card());
  expect(card().textContent).toContain('已手动修改'); expect(card().querySelector('.answer-text')?.textContent).toBe('我自己写'); expect(card().querySelector('.answer-count')?.textContent).toContain('4 字');
  expect(button('填入', card()).disabled).toBe(false); expect(card().querySelector('.blocked-sentence')).toBeNull(); expect(engine.buildOpenAnswer).not.toHaveBeenCalled();
  await click('删除', card()); const saved = (await readJobs())[0]!;
  expect(saved.openAnswers).toEqual([]); expect(saved.findings.map(f => f.sentenceId)).toEqual(['tailor:c1']); expect(saved.confirmedFindings).toEqual([]);
});
it('手动添加从题目读限制，保存到默认收起的 N 道回答；同题重新生成替换旧问题', async () => {
  target!.field.tag = 'input'; target!.field.label = '姓名';
  job.openAnswers = [answer({ question: '为什么申请（200 字）' })]; job.findings = [{ sentenceId: 'answer:a1:1', type: 'new_fact', layer: 2, reason: '旧问题' }];
  await mount(); await click('＋ 手动添加开放题'); await input('题目', '为什么申请（200 字）');
  expect(host.querySelector('.question-shortcuts')).toBeNull(); await click('生成回答');
  expect(engine.buildOpenAnswer).toHaveBeenLastCalledWith(expect.objectContaining({ question: '为什么申请（200 字）', limit: { max: 200, unit: 'chars' } }));
  const saved = (await readJobs())[0]!; expect(saved.openAnswers).toHaveLength(1); expect(saved.findings).toEqual([]);
  const details = host.querySelector('.saved-answers') as HTMLDetailsElement; expect(details.open).toBe(false); expect(details.querySelector('summary')?.textContent).toBe('已生成的回答 · 1 道');
});
it('缺简历和模型错误都不交出半成品；原有回答仍保留', async () => {
  await writeProfile({ ...eng, resumes: {} }); await mount(); await click('为这道题生成回答'); expect(host.textContent).toContain(new MissingResumeError('zh').message); expect(engine.buildOpenAnswer).not.toHaveBeenCalled();
  await act(async () => { await writeProfile(eng); }); vi.mocked(engine.buildOpenAnswer).mockRejectedValueOnce(new Error('检查调用失败'));
  await click('为这道题生成回答'); expect(host.textContent).toContain('检查调用失败'); expect((await readJobs())[0]?.openAnswers).toBeUndefined();
});
it('英文回答没有字数限制时也按词数', async () => {
  const value = eng.resumes.en!.text.split(/\s+/).slice(0, 4).join(' ');
  job.openAnswers = [answer({ question: 'Why us?', lang: 'en', sentences: [{ ...answer().sentences[0]!, text: value }] })];
  await mount(); expect(host.querySelector('.answer-count')?.textContent).toBe('4 词');
});
it('要补的内容单独问，不填也能填入；填了接在最后，能去掉', async () => {
  job.openAnswers = [answer({ ask: '你为什么想来这家公司？' })]; await mount(); const card = () => host.querySelector('.answer-card')!;
  expect(card().querySelector('.answer-text')?.textContent).toBe(text); expect(card().querySelector('.answer-ask')?.textContent).toContain('你为什么想来这家公司？');
  expect(button('填入', card()).disabled).toBe(false); expect([...card().querySelectorAll('button')].some(b => b.textContent === '加进回答')).toBe(false);
  await input('想补充一句吗？（可不填）', '我从小用你们的产品。'); await click('加进回答', card());
  expect(card().querySelector('.answer-text')?.textContent).toBe(`${text}我从小用你们的产品。`);
  await click('填入', card()); expect(connection.fill).toHaveBeenCalledWith(42, 7, 'token', `${text}我从小用你们的产品。`);
  await input('想补充一句吗？（可不填）', ''); await click('从回答中去掉', card()); expect(card().querySelector('.answer-text')?.textContent).toBe(text);
});
it('正文里还有【填：】时标出来，填入和复制都点不了；手改补上才放行', async () => {
  const sentence = { ...answer().sentences[0]!, text: `${text}【填：结果】`, placeholder: '结果' };
  job.openAnswers = [answer({ sentences: [sentence] })]; await mount(); const card = () => host.querySelector('.answer-card')!;
  expect(card().querySelector('.answer-blank')?.textContent).toBe('【填：结果】'); expect(card().textContent).toContain('有 1 处【填：…】要你自己补');
  expect(button('填入', card()).disabled).toBe(true); expect(button('复制', card()).disabled).toBe(true);
  await click('修改', card()); await input('修改内容', text); await click('保存修改', card());
  expect(card().querySelector('.answer-blank')).toBeNull(); expect(button('填入', card()).disabled).toBe(false);
});
