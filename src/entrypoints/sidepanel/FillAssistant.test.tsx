// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { eng } from '../../../tests/fixtures/personas/eng';
import type { Job, Profile } from '../../contracts';
import { writeProfile } from '../../storage';
import { FillAssistant } from './FillAssistant';
import type { FocusedTarget, PanelConnection } from './connection';
import { jobFromSelection } from './model';
let root: Root; let host: HTMLDivElement; let connection: PanelConnection; let target: FocusedTarget; let profile: Profile;
const copy = vi.fn(async () => {});
function button(text: string, scope: ParentNode = host) { const b = [...scope.querySelectorAll('button')].find(b => b.textContent === text) as HTMLButtonElement; if (!b) throw new Error(`无按钮 ${text}`); return b; }
async function click(text: string, scope: ParentNode = host) { await act(async () => button(text, scope).click()); }
async function mount(job?: Job, lang: 'zh' | 'en' = 'zh') { await act(async () => root.render(<FillAssistant target={target} connection={connection} lang={lang} job={job} />)); }
beforeEach(async () => {
  fakeBrowser.reset(); vi.clearAllMocks();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copy } });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  connection = { request: vi.fn(), subscribe: vi.fn(() => vi.fn()), subscribeFocused: vi.fn(() => vi.fn()), readJob: vi.fn(async () => null), frames: vi.fn(async () => [0]), ask: vi.fn(async () => null), fill: vi.fn(async () => ({ type: 'FILL_RESULT' as const, ok: true })) };
  target = { tabId: 42, frameId: 7, field: { fieldToken: 'f-token', url: 'https://example.com', label: '姓名', placeholder: '', name: '', tag: 'input', inputType: 'text', maxLength: null, options: null } };
  profile = { ...eng, fields: eng.fields.map(f => ({ ...f, confirmed: true })), formInfo: { gender: '女' } }; await writeProfile(profile);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
it('列出候选，没点击不填入；点击时携带 tab/frame/token，复制不会填入', async () => {
  await mount(); expect(host.textContent).toContain('当前输入框');
  expect(host.textContent).toContain(eng.fields.find(f => f.lang === 'zh' && f.key === 'name')!.value);
  expect(connection.fill).not.toHaveBeenCalled();
  await click('复制'); expect(copy).toHaveBeenCalledOnce(); expect(connection.fill).not.toHaveBeenCalled();
  await click('填入'); expect(connection.fill).toHaveBeenCalledWith(42, 7, 'f-token', eng.fields.find(f => f.lang === 'zh' && f.key === 'name')!.value);
  expect(host.textContent).toContain('已填入');
});
it('原生 select 匹配发送选项文字；无法匹配时不发送并可复制', async () => {
  target.field = { ...target.field, label: '性别', tag: 'select', inputType: null, options: ['请选择', '女（Female）', '男（Male）'] };
  await mount(); await click('填入'); expect(connection.fill).toHaveBeenLastCalledWith(42, 7, 'f-token', '女（Female）');
  vi.mocked(connection.fill).mockClear();
  target = { ...target, field: { ...target.field, fieldToken: 'new', options: ['请选择', '不便透露'] } };
  await mount(); await click('填入'); expect(connection.fill).not.toHaveBeenCalled();
  expect(host.textContent).toContain('下拉框中没有匹配的选项，请手动选择');
  await click('复制'); expect(copy).toHaveBeenCalledOnce();
});
it('失败显示 page 错误，保留复制退路', async () => {
  vi.mocked(connection.fill).mockResolvedValueOnce({ type: 'FILL_RESULT', ok: false, error: '网页把值改回去了' });
  await mount(); await click('填入'); expect(host.textContent).toContain('网页把值改回去了');
  expect(host.textContent).toContain('可用「复制」按钮'); await click('复制'); expect(copy).toHaveBeenCalledOnce();
});
it('留着【填：…】的开放题不能填或复制，补上后解除', async () => {
  target.field.tag = 'textarea'; target.field.label = '自我评价';
  const job = jobFromSelection({ type: 'SELECTION_CAPTURED', text: '岗位', url: '', pageTitle: '', lang: { lang: 'zh', confidence: 'high' } }, 'zh', 'p', '2026-11-21');
  job.openAnswers = [{ id: 'a', question: '自我评价', lang: 'zh', maxChars: null, createdAt: '', sentences: [{ id: 'answer:a:1', text: `${eng.resumes.zh!.text.slice(0, 12)}【填：数字】`, kind: 'fact', citations: [], placeholder: null }] }];
  await mount(job); expect(host.textContent).toContain('有 1 处【填：…】要你自己补');
  expect(button('填入').disabled).toBe(true); expect(button('复制').disabled).toBe(true);
  await click('填入'); await click('复制'); expect(connection.fill).not.toHaveBeenCalled(); expect(copy).not.toHaveBeenCalled();
  await mount({ ...job, openAnswers: [{ ...job.openAnswers[0]!, userText: '补好了' }] }); expect(button('填入').disabled).toBe(false);
  target = { ...target, field: { ...target.field, label: '其他说明', tag: 'input' } };
  await mount({ ...job });
  expect(host.textContent).toContain('未识别该输入框'); await click('在全部资料中查找');
  const search = host.querySelector('input[type=search]') as HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '自我评价'); search.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(host.querySelectorAll('.candidate-row')).toHaveLength(1);
  expect(button('填入').disabled).toBe(true); expect(button('复制').disabled).toBe(true);
});
it('没识别时搜索全部资料，旧 confirmed 不影响可用性，两种语言都能搜', async () => {
  target.field.label = '其他说明';
  profile.fields = profile.fields.map((f, index) => ({ ...f, confirmed: index !== 0 })); await writeProfile(profile);
  await mount(); expect(host.textContent).toContain('未识别该输入框');
  expect(host.querySelector('.fill-search')).toBeNull(); await click('在全部资料中查找');
  const values = [...host.querySelectorAll('.candidate-value')].map(e => e.textContent);
  expect(values).toContain('女');
  for (const f of profile.fields) expect(values).toContain(f.value);
  expect(host.textContent).toContain('你的全部资料');
  const rows = [...host.querySelectorAll('.candidate-row')];
  const firstOther = rows.findIndex(r => r.querySelector('.candidate-language'));
  expect(firstOther).toBeGreaterThan(0);
  expect(rows.slice(firstOther).every(r => r.querySelector('.candidate-language')?.textContent === '英文')).toBe(true);
  const input = host.querySelector('input[type=search]') as HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '女'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(host.querySelectorAll('.candidate-row')).toHaveLength(1); expect(host.querySelector('.candidate-row')?.textContent).toContain('性别');
});

it('认出框以后仍能展开全部资料搜索，按名称搜索其他资料', async () => {
  await mount(); expect(host.querySelector('input[type=search]')).toBeNull(); await click('在全部资料中查找');
  const input = host.querySelector('input[type=search]') as HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '性别'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(host.querySelector('.fill-search')?.textContent).toContain('女'); expect(connection.fill).not.toHaveBeenCalled();
});

it('教育候选用专业、学历和时间区分同校经历，实习和项目也显示角色与时间', async () => {
  const { data } = await import('../../../tests/fixtures/personas/data');
  const resume = data.resumes.zh!.text;
  const fields: Profile['fields'] = [];
  function group(section: 'education' | 'experience' | 'project', index: number, values: Record<string, string>) {
    for (const [key, value] of Object.entries(values)) {
      expect(resume).toContain(value);
      fields.push({ id: `zh.${section}.${index}.${key}`, section, index, key, value, lang: 'zh', quote: value, confirmed: true });
    }
  }
  group('education', 0, { school: '北岭大学', major: '统计学', degree: '硕士', start: '2024.09', end: '2026.06' });
  group('education', 1, { school: '北岭大学', major: '数学与应用数学', degree: '本科', start: '2020.09', end: '2024.06' });
  group('experience', 0, { company: '青禾数据', title: '数据分析实习生', start: '2025.05', end: '2025.08' });
  group('project', 0, { name: '电商销量预测', role: '个人参赛', start: '2024.11', end: '2025.01' });
  // 说明跟随候选自身的语言，旧 confirmed: false 不再阻止使用。
  fields.push({ ...fields[1]!, id: 'en.education.0.major', lang: 'en', value: 'Statistics' });
  fields[1] = { ...fields[1]!, confirmed: false };
  profile = { ...data, fields }; await writeProfile(profile);
  target.field.label = '学校'; await mount();
  expect([...host.querySelectorAll('.candidate-detail')].map(e => e.textContent)).toEqual([
    '统计学 硕士，2024.09 – 2026.06', '数学与应用数学 本科，2020.09 – 2024.06',
  ]);
  target = { ...target, field: { ...target.field, label: '其他说明' } }; await mount(); await click('在全部资料中查找');
  const rows = [...host.querySelectorAll('.candidate-row')];
  expect(rows.find(e => e.querySelector('.candidate-value')?.textContent === '青禾数据')?.querySelector('.candidate-detail')?.textContent).toBe('数据分析实习生，2025.05 – 2025.08');
  expect(rows.find(e => e.querySelector('.candidate-value')?.textContent === '电商销量预测')?.querySelector('.candidate-detail')?.textContent).toBe('个人参赛，2024.11 – 2025.01');
  expect(host.querySelector('.candidate-row .candidate-detail')?.textContent).not.toContain('Statistics');
});

it('全部资料的长回答使用两行省略预览，复制和填入仍使用完整内容', async () => {
  target.field.label = '其他说明';
  const job = jobFromSelection({ type: 'SELECTION_CAPTURED', text: '岗位', url: '', pageTitle: '', lang: { lang: 'zh', confidence: 'high' } }, 'zh', 'p', '2026-11-21');
  const text = eng.resumes.zh!.text;
  job.openAnswers = [{ id: 'long', question: '自我评价', lang: 'zh', limit: null, createdAt: '', sentences: [], userText: text }];
  await mount(job); await click('在全部资料中查找');
  const row = [...host.querySelectorAll('.candidate-row')].find(e => e.textContent?.includes('开放题：自我评价'))!;
  const preview = row.querySelector('.candidate-preview')!;
  expect(preview.textContent).toBe(text); expect(preview.getAttribute('title')).toBe(text);
  expect(row.querySelector('.candidate-buttons')?.parentElement).toBe(row);
  await click('复制', row); expect(copy).toHaveBeenLastCalledWith(text);
  await click('填入', row); expect(connection.fill).toHaveBeenLastCalledWith(42, 7, 'f-token', text);
});

async function appleProfile() {
  const { data } = await import('../../../tests/fixtures/personas/data');
  profile = { ...data, fields: data.fields.map(({ confirmed: _old, ...f }) => f), formInfo: {} };
  function add(lang: 'zh' | 'en', section: 'education' | 'experience', values: Record<string, string>) {
    for (const [key, value] of Object.entries(values)) {
      expect(data.resumes[lang]!.text).toContain(value);
      profile.fields.push({ id: `${lang}.${section}.0.${key}`, lang, section, index: 0, key, value, quote: value, confirmed: false });
    }
  }
  add('en', 'education', { school: 'Beiling University', major: 'Statistics', start: 'Sep 2024', end: 'Jun 2026' });
  add('zh', 'experience', { company: '青禾数据', title: '数据分析实习生', description: '负责会员增长业务的 A/B 测试分析，设计并分析 3 组实验', start: '2025.05', end: '2025.08' });
  await writeProfile(profile);
}

it('Apple 英文框逐个有正确候选，拆姓名有提示、中文回退有标签，年月只填相应部分', async () => {
  await appleProfile();
  const cases = [
    ['First Name', 'Ke', 'Ke'], ['Last Name', 'Chen', 'Chen'],
    ['School', 'Beiling University', 'Beiling University'], ['Field of Study', 'Statistics', 'Statistics'],
    ['Employer', '青禾数据', '青禾数据'], ['Job Title', '数据分析实习生', '数据分析实习生'],
    ['Job Description', '负责会员增长业务的 A/B 测试分析，设计并分析 3 组实验', '负责会员增长业务的 A/B 测试分析，设计并分析 3 组实验'],
    ['Month', 'May', '05'], ['Year', '2025', '2025'],
  ];
  for (const [label, value, sent] of cases) {
    target = { ...target, field: { ...target.field, fieldToken: label!, label: label!, tag: label === 'Job Description' ? 'textarea' : ['Month', 'Year'].includes(label!) ? 'select' : 'input', options: label === 'Month' ? ['05', '08', '09', '06'] : label === 'Year' ? ['2024', '2025', '2026'] : null } };
    await mount(undefined, 'en');
    const rows = [...host.querySelectorAll('.candidate-row')];
    const row = rows.find(r => r.querySelector('.candidate-value')?.textContent === value)!;
    expect(row, label).toBeTruthy();
    if (label === 'First Name' || label === 'Last Name') {
      expect(row.textContent).toContain('由英文姓名拆分，请核对');
      expect(rows).toHaveLength(1);
    }
    if (label === 'Employer' || label === 'Job Title' || label === 'Job Description') {
      expect(row.querySelector('.candidate-language')?.textContent).toBe('中文');
      expect(row.querySelector('.candidate-detail')?.textContent).toContain('数据分析实习生');
    }
    if (label === 'Month') {
      expect(row.textContent).toContain('实习经历 · 第 1 段 · 开始时间');
      expect(host.textContent).toContain('匹配到选项「05」');
    }
    if (label === 'Year') expect(row.textContent).toContain('开始时间');
    expect(connection.fill).toHaveBeenCalledTimes(cases.findIndex(c => c[0] === label));
    await click('填入', row);
    expect(connection.fill).toHaveBeenLastCalledWith(42, 7, label, sent);
  }
});

it('缺资料显示所缺字段和管理页位置，未知框才说没认出；全部资料要点一下才展开', async () => {
  profile.fields = []; profile.formInfo = {}; await writeProfile(profile);
  for (const [label, where, what] of [['Job Title', '简历', '实习经历 · 职位'], ['First Name', '网申常用资料', '英文名（First name）']]) {
    target = { ...target, field: { ...target.field, label: label! } }; await mount(undefined, 'en');
    expect(host.textContent).toContain(`资料中没有「${what}」`);
    expect(host.textContent).toContain(`主页面「${where}」`); expect(host.textContent).not.toContain('没认出');
    expect(host.querySelector('.fill-search')).toBeNull(); await click('在全部资料中查找');
    expect(host.querySelector('.fill-search h3')?.textContent).toBe('你的全部资料');
  }
  target = { ...target, field: { ...target.field, label: '其他说明' } }; await mount();
  expect(host.textContent).toContain('未识别该输入框');
});

it('全部获奖合并候选能复制、填入；多行框先显示资料，再显示生成回答', async () => {
  const { algo } = await import('../../../tests/fixtures/personas/algo');
  const awards = ['2024 年临江理工大学程序设计竞赛二等奖', '2024 年东川大学研究生学业一等奖学金'];
  expect(eng.resumes.zh!.text).toContain(awards[0]); expect(algo.resumes.zh!.text).toContain(awards[1]);
  profile.fields = awards.map((value, index) => ({ id: `zh.award.${index}.award`, section: 'award', key: 'award', index, lang: 'zh', value, quote: value }));
  await writeProfile(profile);
  target = { ...target, field: { ...target.field, label: '获奖情况', tag: 'textarea' } };
  const job = jobFromSelection({ type: 'SELECTION_CAPTURED', text: '岗位', url: '', pageTitle: '', lang: { lang: 'zh', confidence: 'high' } }, 'zh', 'p', '2026-11-21');
  await act(async () => root.render(<FillAssistant target={target} connection={connection} lang="zh" job={job} onSave={vi.fn()} />));
  const row = host.querySelector('.candidate-row')!;
  expect(row.textContent).toContain('全部获奖（2 条）');
  await click('复制', row); expect(copy).toHaveBeenLastCalledWith(awards.join('\n'));
  await click('填入', row); expect(connection.fill).toHaveBeenLastCalledWith(42, 7, 'f-token', awards.join('\n'));
  expect(row.compareDocumentPosition(host.querySelector('.answer-generation')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('英文候选在中文投递时也有英文标签；明确保存的 First Name 不标拆出', async () => {
  await appleProfile(); profile.formInfo = { firstName: 'Ke' }; await writeProfile(profile);
  target = { ...target, field: { ...target.field, label: 'School' } }; await mount(undefined, 'zh');
  expect(host.querySelector('.candidate-language')?.textContent).toBe('英文');
  target = { ...target, field: { ...target.field, label: 'First Name' } }; await mount(undefined, 'en');
  expect(host.textContent).not.toContain('从英文姓名拆出'); expect(host.querySelector('.candidate-value')?.textContent).toBe('Ke');
});

it('推荐和全部资料都标出采用的改后句，撤回后恢复原句', async () => {
  const before = '负责提示词模板管理模块的 REST API 开发';
  const after = '开发提示词模板管理模块的 REST API';
  profile.fields = [{ id: 'zh.experience.0.description', lang: 'zh', section: 'experience', index: 0, key: 'description', value: before, quote: before }];
  await writeProfile(profile);
  const job = jobFromSelection({ type: 'SELECTION_CAPTURED', text: '岗位', url: '', pageTitle: '', lang: { lang: 'zh', confidence: 'high' } }, 'zh', 'p', '2026-11-22');
  const change = { id: 'c1', before, after: { id: 'tailor:c1', text: after, citations: [{ sourceId: 'resume:zh', quote: before }], placeholder: null, kind: 'fact' as const }, reason: '简化表达' };
  job.tailoring = { perChange: true, lang: 'zh', resumeImportedAt: eng.resumes.zh!.importedAt, createdAt: '', changes: [{ ...change, decision: 'accept' }] };
  target.field.label = 'Job Description';
  await mount(job);
  expect(host.querySelector('.candidate-value')?.textContent).toBe(after);
  expect(host.querySelector('.candidate-language.tailored')?.textContent).toBe('改过的句子');
  await click('填入'); expect(connection.fill).toHaveBeenLastCalledWith(42, 7, 'f-token', after);
  await click('在全部资料中查找');
  expect(host.querySelector('.fill-search .candidate-value')?.textContent).toBe(after);
  expect(host.querySelector('.fill-search .tailored')?.textContent).toBe('改过的句子');
  await mount({ ...job, tailoring: { ...job.tailoring, changes: [change] } });
  expect(host.querySelector('.candidate-value')?.textContent).toBe(before); expect(host.querySelector('.tailored')).toBeNull();
  const unfilled = { ...change, decision: 'accept' as const, after: { ...change.after, text: `${after}【填：效果】` } };
  await mount({ ...job, tailoring: { ...job.tailoring, changes: [unfilled] } });
  expect(host.querySelector('.candidate-value')?.textContent).toBe(before);
  expect(host.querySelector('.fill-search .candidate-value')?.textContent).toBe(before);
});

it('点「自我评价」先列出自己写的答案，一键填入；超过框的字数有提示，没写过时说去哪补', async () => {
  const text = eng.thoughts[0]!.text;
  profile = { ...profile, thoughts: [...eng.thoughts, { id: 'self', lang: 'zh', topic: 'self_evaluation', title: '', text }] }; await writeProfile(profile);
  target.field = { ...target.field, label: '自我评价', tag: 'textarea', inputType: null, maxLength: 20 };
  const job = jobFromSelection({ type: 'SELECTION_CAPTURED', text: '岗位', url: '', pageTitle: '', lang: { lang: 'zh', confidence: 'high' } }, 'zh', 'p', '2026-12-11');
  await act(async () => root.render(<FillAssistant target={target} connection={connection} lang="zh" job={job} onSave={async () => {}} />));
  const rows = host.querySelectorAll('.candidate-row'); expect(rows).toHaveLength(1);
  expect(rows[0]!.textContent).toContain(`${text.replace(/\s/g, '').length} 字，网申限 20 字`); expect(rows[0]!.textContent).toContain('超出');
  expect(button('为这道题生成回答')).toBeTruthy();
  await click('填入', rows[0]!); expect(connection.fill).toHaveBeenCalledWith(42, 7, 'f-token', text);
  await act(async () => { await writeProfile({ ...profile, thoughts: [] }); });
  target = { ...target, field: { ...target.field } }; await mount();
  expect(host.textContent).toContain('资料中没有「自我评价」，可在主页面「开放题」中补充。');
});
