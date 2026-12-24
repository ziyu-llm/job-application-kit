// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { FORM_GROUPS, infoKeys, POLITICAL_OPTIONS } from './FormInfoPanel';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { matchFixture } from '../../../tests/fixtures/match';
import { App } from './App';
import { readJobs, readProfile, writeProfile, writeJobs, readSettings, readTheme, writeSettings, writeTheme, removeJob, restoreJob, updateJobs } from '../../storage';
import { algo } from '../../../tests/fixtures/personas/algo';
import { eng } from '../../../tests/fixtures/personas/eng';
import { pivot } from '../../../tests/fixtures/personas/pivot';
import {
  addInterviewNote, backupSummary, changeDecision, FORM_INFO_KEYS, FORM_INFO_LABELS, makeBackup,
  managerHash, NoResumeError, parseBackup, prepSentenceId, prepVersionSentenceId, profileToSources, progressOf,
  setChangeDecision, sourceId, STORAGE_KEYS, summaryText,
  type AnswerVersion, type Job, type EngineApi, type InterviewPack, type InterviewQuestion, type Profile, type ProfileField, type ResumeDoc, type SourcedSentence, type TailoringResult, legacyView,
} from '../../contracts';

let host: HTMLDivElement;
let root: Root;
const engineFactory = vi.fn(() => engine);
const engine: EngineApi = {
  buildInterviewPack: vi.fn(), buildTailoring: vi.fn(), buildOpenAnswer: vi.fn(), extractResumeText: vi.fn(async () => ({ ...eng.resumes.zh!, origin: 'pdf' as const, fileName: 'fixture.pdf', warnings: ['PDF 的文字顺序可能乱，请逐项核对'] })),
  tidyResume: vi.fn(async ({ resume }: { resume: ResumeDoc }) => ({ ...resume, read: resume.text })),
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
/** 点左边目录 */
async function panel(label: string) {
  if (['API key', '备份'].includes(label)) { await act(async () => host.querySelector<HTMLElement>('.nav [aria-label="设置"]')!.click()); return; }
  await act(async () => host.querySelector<HTMLElement>(`.nav [aria-label="${label}"]`)!.click());
}
async function render() { await act(async () => { root.render(<App engineFactory={engineFactory} />); }); }
async function mount(selected = '我的资料') { await render(); await panel(selected); }
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });
/** 我的资料里的一张卡片、卡片里的一条 */
const card = (label: string) => host.querySelector<HTMLElement>(`.me section[aria-label="${label}"]`)!;
const items = (label: string) => [...card(label).querySelectorAll('.it2')].map(item => item.getAttribute('aria-label'));
const dialog = () => host.querySelector<HTMLDialogElement>('dialog');
/** 点一下带图标的按钮，或者空卡片里的虚线框 */
const open = (label: string) => act(async () => ([...host.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === label || b.textContent === label) ?? (() => { throw new Error(`没有按钮：${label}`); })()).click());
async function save() { await act(async () => { dialog()!.querySelector('form')!.requestSubmit(); }); await settle(); }
async function paste(text: string, language = '中文') { await click('粘贴文字'); await input(`粘贴${language}原文`, text); await save(); }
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

describe('主页面交互', () => {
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
  it('目录按定好的顺序，只呈现选中的一个面板', async () => {
    await writeProfile({ ...eng, fields: eng.fields.map((field, index) => ({ ...field, confirmed: index > 1 })), formInfo: { gender: '女', hukou: '上海' } });
    await writeSettings({ apiKey: 'fixture-state' });
    const job: Job = { id: 'nav', company: '', role: '', lang: 'zh', jd: { id: 'jd:nav', kind: 'jd', lang: 'zh', text: '岗位', url: 'https://example.com' }, interviewNotes: [], stage: 'collected', createdAt: '2026-11-21T00:00:00Z' };
    await writeJobs([job]); await mount();
    const nav = host.querySelector('nav')!;
    expect([...nav.querySelectorAll('.it')].map(item => item.textContent)).toEqual(['看板', '新岗位', '我的投递', '我的资料', '面试准备', '设置', '浅色模式']);
    expect(nav.querySelector('[aria-current=page]')?.textContent).toBe('我的资料');
    expect([...host.querySelectorAll('.toc2 button')].map(item => item.firstChild?.textContent)).toEqual(['教育经历', '实习 / 工作经历', '项目经历', '技能', '证书和获奖', '语言', '链接', '网申常用资料', '开放题', '深度履历']);
    expect(host.querySelector('.toc2')!.textContent).toContain('网申常用资料2 / 24');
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
    await paste(eng.resumes.zh!.text);
    expect(host.querySelector('[aria-label="开始使用清单"]')).toBeNull();
    await panel('API key'); await click('删除 key');
    expect((await readSettings()).apiKey).toBeNull();
    expect(host.querySelector('input[type=password]')).not.toBeNull();
  });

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
    await hash('#form');
    expect(card('网申常用资料')).not.toBeNull();
    expect(host.querySelector('.det')).toBeNull();
    await hash('#does-not-exist');
    expect(host.querySelector('nav [aria-current=page]')?.textContent).toBe('看板');
  });

  it.each([
    ['', '看板', '[aria-label="看板"]'], ['#board', '看板', '[aria-label="看板"]'],
    ['#jobs', '我的投递', '[aria-label="我的投递"]'], ['#jobs/interviewing', '我的投递', '[aria-label="我的投递"]'],
    ['#radar', '新岗位', '[aria-label="新岗位"]'], ['#prep', '面试准备', '[aria-label="选择岗位"]'],
    ['#resume', '我的资料', '.seg [href="#resume/zh"][aria-current=page]'], ['#resume/en', '我的资料', '.seg [href="#resume/en"][aria-current=page]'],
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

  it('生成到一半岗位被删，之后导入的备份里有同一个岗位、带着别的题库：不当成撤销，备份的题库不被盖掉（复审发现）', async () => {
    const pack: InterviewPack = { lang: 'zh', noteIds: [], createdAt: '2026-12-15T00:00:00Z', questions: [], drillDowns: [] };
    const backup: InterviewPack = { ...pack, createdAt: '2026-11-01T00:00:00Z' };
    const generation = Promise.withResolvers<{ dropped: number; interviewPack: InterviewPack }>();
    vi.mocked(engine.buildInterviewPack).mockReturnValueOnce(generation.promise);
    await writeSettings({ apiKey: 'fixture-interview-only' });
    await openPrep(jobFixture('gone', { group: 'interviewing', company: '纸杉科技' }));
    await click('生成模拟面试题库');
    await act(async () => { await removeJob('gone'); });
    await act(async () => generation.resolve({ dropped: 0, interviewPack: pack })); await settle();
    await act(async () => { await writeJobs([jobFixture('gone', { group: 'interviewing', company: '纸杉科技', interviewPack: backup })]); }); await settle();
    expect((await readJobs())[0]!.interviewPack).toEqual(backup);
  });
  it('这一页生成到一半，另一个页面删了岗位又撤销：题库补回来，不用再生成', async () => {
    const pack: InterviewPack = { lang: 'zh', noteIds: [], createdAt: '2026-12-15T00:00:00Z', questions: [], drillDowns: [] };
    const generation = Promise.withResolvers<{ dropped: number; interviewPack: InterviewPack }>();
    vi.mocked(engine.buildInterviewPack).mockReturnValueOnce(generation.promise);
    await writeSettings({ apiKey: 'fixture-interview-only' });
    await openPrep(jobFixture('gone', { group: 'interviewing', company: '纸杉科技' }));
    await click('生成模拟面试题库');
    let removed: Awaited<ReturnType<typeof removeJob>> = null;
    await act(async () => { removed = await removeJob('gone'); });
    await act(async () => generation.resolve({ dropped: 0, interviewPack: pack })); await settle();
    await act(async () => { await restoreJob(removed!); }); await settle();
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

describe('我的资料', () => {
  const key = () => writeSettings({ apiKey: 'fixture-only' });
  const field = (lang: 'zh' | 'en' | 'shared', name: string, value: string, extra: Partial<ProfileField> = {}): ProfileField =>
    ({ id: `${lang}.basic.0.${name}`, lang, section: 'basic', index: 0, key: name, value, quote: value, ...extra });
  const typed = (label: string, value: string) => input(label, value);

  it.each([
    ['教育经历', '添加教育经历', [['学校', '澄溪大学'], ['开始时间', '2025.09']], '学校', '南汀大学'],
    ['实习 / 工作经历', '添加实习或工作', [['公司', '雾岭数据'], ['工作内容', '写脚本\n写报告']], '公司', '雾岭科技'],
    ['项目经历', '添加项目', [['项目名称', '抽样工具'], ['项目链接', 'https://p.example.com']], '项目名称', '抽样脚本'],
    ['证书和获奖', '添加证书或获奖', [['名称', '优秀助教']], '名称', '优秀学生'],
    ['语言', '添加语言', [['语言', '英语'], ['成绩', '雅思 7.5']], '语言', '日语'],
    ['链接', '添加链接', [['名称', 'GitHub'], ['网址', 'github.com/x']], '名称', '博客'],
    ['开放题', '添加开放题', [['答案', '虚构的回答']], '答案', '改过的回答'],
    ['深度履历', '添加一段深度履历', [['项目或实习', '抽样工具'], ['技术栈', ' Go, , Redis ， Docker , '], ['细节', '写了脚本']], '项目或实习', '抽样脚本'],
  ] as const)('%s：添加、修改、删除、撤销，刷新后还在', async (section, add, fill, label, changed) => {
    await mount(); await open(add);
    for (const [name, value] of fill) await typed(name, value);
    expect((await readProfile()).fields).toEqual([]); // 没点保存不存
    await save(); expect(dialog()).toBeNull(); expect(items(section)).toHaveLength(1);
    for (const [, value] of fill.filter(([name]) => name !== '技术栈')) for (const line of value.split('\n')) expect(card(section).textContent).toContain(line);
    const first = items(section)[0]!;
    await open(`修改${first}`); await typed(label, changed); await save(); expect(card(section).textContent).toContain(changed);
    await act(async () => root.unmount()); root = createRoot(host); await mount(); expect(card(section).textContent).toContain(changed);
    const before = await readProfile();
    if (section === '深度履历') expect(before.deepNotes[0]).toMatchObject({ techStack: ['Go', 'Redis', 'Docker'], items: [{ text: '写了脚本', ownership: 'mine' }] });
    await open(`删除${items(section)[0]}`); await settle(); expect(items(section)).toEqual([]); expect(await readProfile()).not.toEqual(before);
    await click('撤销'); await settle(); expect(await readProfile()).toEqual(before); expect(items(section)).toHaveLength(1);
  });
  it('技能：回车添加、点 × 删除、撤销；也能改整段', async () => {
    await mount(); await typed('添加技能', 'Python，SQL');
    await act(async () => host.querySelector('[aria-label="添加技能"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))); await settle();
    const value = async () => (await readProfile()).fields.find(f => f.key === 'skills')?.value;
    expect(await value()).toBe('Python、SQL'); await open('删除Python'); await settle(); expect(await value()).toBe('SQL');
    await click('撤销'); await settle(); expect(await value()).toBe('Python、SQL');
    await open('修改技能'); await typed('技能', '编程语言：Go'); await save(); expect(card('技能').querySelector('.cl')?.textContent).toBe('编程语言：');
  });
  it('个人简介、基本信息：两种语言各一份姓名，电话邮箱共用', async () => {
    await writeProfile(eng); await mount(); await open('修改基本信息'); await typed('电话', '136-0000-0000'); await typed('姓名', '周小屿'); await save();
    await open('添加个人简介'); await typed('个人简介', '虚构的一句话'); await save(); expect(card('个人简介').textContent).toContain('虚构的一句话');
    await open('删除个人简介'); await settle(); expect(card('个人简介').textContent).not.toContain('虚构的一句话'); await click('撤销'); await settle(); expect(card('个人简介').textContent).toContain('虚构的一句话');
    await clickElement('.seg [href="#resume/en"]');
    expect(card('基本信息').textContent).toContain('Yu Zhou'); expect(card('基本信息').textContent).toContain('136-0000-0000'); expect(card('基本信息').textContent).not.toContain('周小屿');
    expect(card('个人简介').textContent).not.toContain('虚构的一句话'); expect(card('深度履历')).toBeNull(); expect(card('开放题').textContent).not.toContain(eng.thoughts.find(t => t.lang === 'zh')!.text);
  });
  it('填了一半按 Esc 先问；没填过直接关；点外面不关', async () => {
    await mount(); await open('添加证书或获奖'); const esc = () => act(async () => { dialog()!.dispatchEvent(new Event('cancel', { cancelable: true })); });
    await esc(); expect(dialog()).toBeNull();
    await open('添加证书或获奖'); await typed('名称', '优秀助教');
    await act(async () => { const at = { bubbles: true, clientX: -5, clientY: -5 }; dialog()!.dispatchEvent(new MouseEvent('mousedown', at)); dialog()!.dispatchEvent(new MouseEvent('click', at)); }); expect(dialog()).not.toBeNull();
    await esc(); expect(dialog()!.textContent).toContain('有内容尚未保存'); await click('继续填写'); expect(host.querySelector<HTMLInputElement>('[aria-label="名称"]')!.value).toBe('优秀助教');
    // 连按两次，浏览器直接关：重新打开，填的还在
    await act(async () => { dialog()!.close(); }); expect(dialog()!.open).toBe(true); expect(host.querySelector<HTMLInputElement>('[aria-label="名称"]')!.value).toBe('优秀助教');
    await click('放弃修改'); expect(dialog()).toBeNull(); expect((await readProfile()).fields).toEqual([]);
  });
  it('弹窗开着时另一个页面改了资料：保存时两处都留下', async () => {
    await writeProfile(eng); await mount(); await open('修改基本信息'); await typed('姓名', '虚构新名字');
    await act(async () => { await writeProfile({ ...eng, thoughts: [...eng.thoughts, { id: 'elsewhere', lang: 'zh', topic: 'strength', title: '', text: '另一页写的虚构答案' }] }); });
    await save(); const stored = await readProfile(); expect(stored.fields[0]).toMatchObject({ value: '虚构新名字', userEdited: true }); expect(stored.thoughts.map(t => t.id)).toContain('elsewhere');
  });

  it('网申常用资料：28 项都能看能改，24 项在这里，外语和领英在语言、链接里；英文资料不显示中文网申才问的', async () => {
    expect([...FORM_GROUPS.flatMap(g => g.keys), 'language', 'languageLevel', 'languageScores', 'linkedin'].sort()).toEqual([...FORM_INFO_KEYS].sort());
    await mount(); await open('填写网申常用资料');
    expect([...dialog()!.querySelectorAll('[data-form-key]')].map(i => i.getAttribute('data-form-key'))).toEqual(infoKeys('zh'));
    expect([...host.querySelector<HTMLSelectElement>('[aria-label="政治面貌"]')!.options].map(o => o.value).filter(Boolean)).toEqual([...POLITICAL_OPTIONS]);
    await typed('性别', '女'); await typed('户口所在地', '上海'); await save();
    expect((await readProfile()).formInfo).toEqual({ gender: '女', hukou: '上海' });
    await click('补充其余 22 项'); await typed('性别', ''); await save(); expect((await readProfile()).formInfo).toEqual({ hukou: '上海' });
    await clickElement('.seg [href="#resume/en"]'); expect(card('网申常用资料').textContent).not.toContain('上海'); await open('填写网申常用资料');
    for (const label of ['政治面貌', '民族', '籍贯', '户口所在地', '接受调剂']) expect(host.querySelector(`[aria-label="${label}"]`)).toBeNull();
    await typed('性别', '女'); await save(); expect((await readProfile()).formInfo).toEqual({ hukou: '上海', gender: '女' });
  });
  it('历史下拉值、旧格式日期保持原样并提示，改别的项不会丢', async () => {
    await writeProfile({ ...eng, formInfo: { politicalStatus: '民主党派成员', birthDate: '2002年3月', availableFrom: '随时到岗' } }); await mount(); await open('修改网申常用资料');
    const birth = () => host.querySelector<HTMLInputElement>('[aria-label="出生日期"]')!;
    expect(host.querySelector<HTMLSelectElement>('[aria-label="政治面貌"]')!.selectedOptions[0]?.textContent).toBe('民主党派成员'); expect([birth().type, birth().value]).toEqual(['text', '2002年3月']);
    expect(birth().closest('label')?.textContent).toContain('请补到哪一天'); await typed('出生日期', '2002-03'); expect(birth().type).toBe('text'); await typed('出生日期', '2002-03-09'); expect(birth().type).toBe('date');
    await save(); expect((await readProfile()).formInfo).toEqual({ politicalStatus: '民主党派成员', birthDate: '2002-03-09', availableFrom: '随时到岗' });
  });

  it('没填 key：原文存下来，说明去哪填，仍能手动填', async () => {
    await mount(); await paste(eng.resumes.zh!.text);
    expect((await readProfile()).resumes.zh?.text).toBe(eng.resumes.zh!.text); expect(engine.splitFields).not.toHaveBeenCalled();
    expect(card('简历文件').textContent).toContain('请先填写 API key'); expect(card('简历文件').textContent).toContain('前往设置');
    await open('添加语言'); await typed('语言', '英语'); await save(); expect(items('语言')).toEqual(['英语']);
  });
  it('上传：先读取、存好原文再识别，显示进度；识别时不能改；填好说几项', async () => {
    await key(); await mount();
    const reading = Promise.withResolvers<ArrayBuffer>(); const splitting = Promise.withResolvers<ProfileField[]>(); const stored = vi.fn();
    vi.mocked(engine.splitFields).mockImplementationOnce(async () => { stored((await readProfile()).resumes.zh); return splitting.promise; });
    const upload = mockResumeFile('pdf', () => reading.promise); await upload(); expect(card('简历文件').textContent).toContain('正在读取简历');
    await upload(); // 连点
    await act(async () => { reading.resolve(new ArrayBuffer(0)); }); await settle();
    expect(engine.extractResumeText).toHaveBeenCalledTimes(1); expect(stored).toHaveBeenCalledWith(expect.objectContaining({ text: eng.resumes.zh!.text, fileName: 'fixture.pdf', file: expect.objectContaining({ name: 'fixture.pdf' }) }));
    expect(card('简历文件').textContent).toContain('正在识别简历'); expect(host.querySelector<HTMLFieldSetElement>('.me fieldset')!.disabled).toBe(true);
    await hash('#backup'); expect(button('选择备份文件').disabled).toBe(true); expect(card('我的资料')).toBeNull(); await hash('#resume');
    await act(async () => { splitting.resolve([eng.fields[0]!]); }); await settle();
    expect(engine.splitFields).toHaveBeenCalledOnce(); expect(host.textContent).toContain('已从简历填入 1 项内容，请核对'); expect(card('基本信息').textContent).toContain(eng.fields[0]!.value);
    expect(card('简历文件').textContent).toContain('PDF 的文字顺序可能乱'); await click('核对简历原文'); expect(host.querySelector('pre')?.textContent).toBe(eng.resumes.zh!.text);
  });
  it('扫描件、文件太大：说清楚原因，能换一份', async () => {
    await key(); await mount(); vi.mocked(engine.extractResumeText).mockRejectedValueOnce(new Error('可能是扫描件'));
    await mockResumeFile('pdf')(); await settle(); expect(card('简历文件').textContent).toContain('可能是扫描件'); expect((await readProfile()).resumes).toEqual({}); button('选择文件');
    const upload = mockResumeFile('pdf'); Object.defineProperty(host.querySelector<HTMLInputElement>('input[type=file]')!.files![0]!, 'size', { value: 11 * 1024 * 1024 });
    await upload(); await settle(); const { zh } = (await readProfile()).resumes; expect(zh?.text).toBe(eng.resumes.zh!.text); expect(zh?.file).toBeUndefined();
    expect(card('简历文件').textContent).toContain('文件未保存，网申时无法自动上传：文件超过 10 MB'); expect(card('基本信息').textContent).toContain(eng.fields[0]!.value);
  });
  it('识别失败：原文保留，说明原因，能重试', async () => {
    await key(); await mount(); vi.mocked(engine.splitFields).mockRejectedValueOnce(new Error('返回的内容格式不正确'));
    await mockResumeFile('docx')(); await settle(); expect(card('简历文件').textContent).toContain('简历原文已保留，内容识别失败'); expect(card('简历文件').textContent).toContain('返回的内容格式不正确');
    await click('重新识别'); await settle(); expect(engine.extractResumeText).toHaveBeenCalledTimes(1); expect(engine.splitFields).toHaveBeenCalledTimes(2); expect(card('简历文件').querySelector('[role=alert]')).toBeNull(); expect(card('基本信息').textContent).toContain(eng.fields[0]!.value);
  });
  it('第一次导入和手动填的不一样：先填好不冲突的，再问；不选就留手动的', async () => {
    const email = eng.resumes.en!.text.match(/\S+@\S+/)![0];
    vi.mocked(engine.splitFields).mockResolvedValueOnce([field('shared', 'email', email), field('shared', 'phone', email), field('en', 'name', 'Yu Zhou')]);
    await key(); await writeProfile({ ...eng, resumes: { zh: eng.resumes.zh }, fields: [field('shared', 'phone', '139-0000-0000', { userEdited: true, quote: '' })] });
    await hash('#resume/en'); await render(); await paste(eng.resumes.en!.text, '英文');
    const values = async () => Object.fromEntries((await readProfile()).fields.map(item => [item.key, item.value]));
    expect(await values()).toEqual({ email, name: 'Yu Zhou', phone: '139-0000-0000' }); expect(dialog()!.textContent).toContain('1 处不同'); await click('更新资料'); await settle(); expect((await values()).phone).toBe('139-0000-0000'); expect(dialog()).toBeNull();
  });

  const next = { ...eng.resumes.zh!, text: `${eng.resumes.zh!.text}\n新名字`, importedAt: '2026-12-13T00:00:00Z' };
  const swap = async () => { vi.mocked(engine.extractResumeText).mockResolvedValueOnce(next); await mockResumeFile('pdf')(); await settle(); };
  it('更换：文字相同只换文件，不识别', async () => {
    await writeProfile(eng); await key(); await mount(); const old = eng.resumes.zh!;
    vi.mocked(engine.extractResumeText).mockResolvedValueOnce({ ...old, text: old.text.split('\n').join(' \n  ') }); await mockResumeFile('pdf')(); await settle();
    const saved = await readProfile(); expect(saved.resumes.zh).toEqual({ ...old, fileName: 'fixture.pdf', file: expect.objectContaining({ name: 'fixture.pdf' }) }); expect(saved.fields).toEqual(eng.fields); expect(engine.splitFields).not.toHaveBeenCalled();
  });
  it('更换 PDF：和上次读出来的一样，只换文件，不整理也不识别（不花钱）', async () => {
    const old = { ...eng.resumes.zh!, origin: 'pdf' as const, read: '程序读出来的原文\n第二行' };
    await writeProfile({ ...eng, resumes: { ...eng.resumes, zh: old } }); await key(); await mount();
    vi.mocked(engine.extractResumeText).mockResolvedValueOnce({ ...old, text: old.read, read: undefined }); await mockResumeFile('pdf')(); await settle();
    expect(engine.tidyResume).not.toHaveBeenCalled(); expect(engine.splitFields).not.toHaveBeenCalled();
    expect((await readProfile()).resumes.zh).toMatchObject({ text: old.text, read: old.read, fileName: 'fixture.pdf' });
  });
  it('更换 PDF：以前导入时没对照页面整理过的，同一份再传也整理一遍、重新识别', async () => {
    const old = { ...eng.resumes.zh!, origin: 'pdf' as const };
    await writeProfile({ ...eng, resumes: { ...eng.resumes, zh: old } }); await key(); await mount();
    vi.mocked(engine.splitFields).mockResolvedValue(eng.fields.filter(f => f.lang !== 'en'));
    vi.mocked(engine.extractResumeText).mockResolvedValueOnce({ ...old }); await mockResumeFile('pdf')(); await settle();
    expect(engine.tidyResume).toHaveBeenCalledTimes(1); expect(engine.splitFields).toHaveBeenCalledTimes(1);
    expect((await readProfile()).resumes.zh).toMatchObject({ read: old.text, file: expect.objectContaining({ name: 'fixture.pdf' }) });
  });
  it('更换：文字不同逐条问；取消什么都不动；选用新的才改', async () => {
    await writeProfile(eng); await key(); await mount(); const name = eng.fields.find(f => f.lang === 'zh' && f.key === 'name')!; const found = [{ ...name, value: '新名字', quote: '新名字' }];
    vi.mocked(engine.splitFields).mockResolvedValue(found); await swap();
    expect(dialog()!.textContent).toContain('1 处不同'); await click('取消'); expect(await readProfile()).toEqual(eng);
    await swap(); expect(button('用新的').getAttribute('aria-pressed')).toBe('true');
    // Esc 先问；没存成说原因，弹窗留着再点一次，不重新识别
    await act(async () => { dialog()!.dispatchEvent(new Event('cancel', { cancelable: true })); }); expect(dialog()!.textContent).toContain('放弃后需重新识别'); await click('继续核对');
    const calls = vi.mocked(engine.splitFields).mock.calls.length; const broken = vi.spyOn(fakeBrowser.storage.local, 'set').mockRejectedValueOnce(new Error('磁盘满了'));
    await click('更新资料'); await settle(); broken.mockRestore(); expect(dialog()!.querySelector('.fail')?.textContent).toBeTruthy(); expect((await readProfile()).fields).toEqual(eng.fields);
    await click('更新资料'); await settle(); expect(engine.splitFields).toHaveBeenCalledTimes(calls);
    const saved = await readProfile(); expect(saved.fields.find(f => f.id === name.id)!.value).toBe('新名字'); expect(saved.fields).toHaveLength(eng.fields.length); expect(saved.resumes.zh).toMatchObject({ text: next.text, file: { name: 'fixture.pdf' } });
    vi.mocked(engine.splitFields).mockImplementation(async () => [eng.fields[0]!]);
  });
  it('更换时识别失败：资料和文件都不动，能只换文件', async () => {
    await writeProfile(eng); await key(); await mount(); vi.mocked(engine.splitFields).mockRejectedValueOnce(new Error('连不上')); await swap();
    expect(card('简历文件').textContent).toContain('连不上'); expect(await readProfile()).toEqual(eng);
    await click('只更换文件，资料不变'); await settle(); const saved = await readProfile(); expect(saved.fields).toEqual(eng.fields); expect(saved.resumes.zh).toMatchObject({ text: eng.resumes.zh!.text, file: { name: 'fixture.pdf' } });
  });
  it('更换 PDF 时整理好了、识别失败：重试直接识别，不再整理一遍（不重复花钱）', async () => {
    await writeProfile(eng); await key(); await mount();
    vi.mocked(engine.extractResumeText).mockResolvedValueOnce({ ...next, origin: 'pdf' }); vi.mocked(engine.splitFields).mockRejectedValueOnce(new Error('连不上'));
    await mockResumeFile('pdf')(); await settle(); expect(card('简历文件').textContent).toContain('连不上'); expect(engine.tidyResume).toHaveBeenCalledTimes(1);
    await click('重试'); await settle(); expect(engine.tidyResume).toHaveBeenCalledTimes(1); expect(engine.splitFields).toHaveBeenCalledTimes(2);
    expect(vi.mocked(engine.splitFields).mock.calls[1]![0]).toMatchObject({ text: next.text, read: next.text }); expect(card('简历文件').querySelector('[role=alert]')).toBeNull();
  });
  it('中文 PDF 整理好了、识别失败，又去换了英文 PDF：回来重试中文，不再整理一遍（复审发现）', async () => {
    await writeProfile(eng); await key(); await mount();
    vi.mocked(engine.extractResumeText).mockResolvedValueOnce({ ...next, origin: 'pdf' }); vi.mocked(engine.splitFields).mockRejectedValueOnce(new Error('连不上'));
    await mockResumeFile('pdf')(); await settle(); expect(card('简历文件').textContent).toContain('连不上');
    await clickElement('.seg [href="#resume/en"]'); await settle();
    vi.mocked(engine.extractResumeText).mockResolvedValueOnce({ ...eng.resumes.en!, text: `${eng.resumes.en!.text}\nOne more line`, origin: 'pdf' }); vi.mocked(engine.splitFields).mockRejectedValueOnce(new Error('连不上'));
    await mockResumeFile('pdf')(); await settle(); expect(engine.tidyResume).toHaveBeenCalledTimes(2);
    await clickElement('.seg [href="#resume/zh"]'); await settle(); await click('重试'); await settle();
    expect(engine.tidyResume).toHaveBeenCalledTimes(2); expect(engine.splitFields).toHaveBeenCalledTimes(3);
  });
  it('第一次导入、正在对照页面整理版面：不能导入备份；这时别处换了简历，整理完不覆盖', async () => {
    await key(); await mount(); const tidying = Promise.withResolvers<ResumeDoc>(); vi.mocked(engine.tidyResume).mockReturnValueOnce(tidying.promise);
    await mockResumeFile('pdf')(); await settle(); expect(card('简历文件').textContent).toContain('正在对照页面整理版面');
    await hash('#backup'); expect(button('选择备份文件').disabled).toBe(true); await hash('#resume');
    await act(async () => { await writeProfile(algo); }); // 另一个主页面导入了备份
    await act(async () => { tidying.resolve({ ...eng.resumes.zh!, origin: 'pdf', read: eng.resumes.zh!.text }); }); await settle();
    expect((await readProfile()).resumes.zh).toEqual(algo.resumes.zh); expect(engine.splitFields).not.toHaveBeenCalled(); expect(card('简历文件').textContent).toContain('简历已在别处更新');
  });
  it('第一次导入、核对完正在存文件时，别处导入了备份：不覆盖（复审发现）', async () => {
    await key(); await mount();
    const set = fakeBrowser.storage.local.set.bind(fakeBrowser.storage.local); let once = true;
    vi.spyOn(fakeBrowser.storage.local, 'set').mockImplementation(async (items: Record<string, unknown>) => {
      if (once && Object.keys(items).some(k => k.startsWith('resumeFile:'))) { once = false; await set(items); await writeProfile(algo); return; }
      return set(items);
    });
    await mockResumeFile('pdf')(); await settle();
    expect((await readProfile()).resumes.zh).toEqual(algo.resumes.zh); expect(engine.splitFields).not.toHaveBeenCalled(); expect(card('简历文件').textContent).toContain('简历已在别处更新');
  });
  it('另一个页面删除了 key：这一页不再用旧 key 整理、识别', async () => {
    await key(); await mount(); await act(async () => { await writeSettings({ apiKey: null }); }); await settle();
    await mockResumeFile('pdf')(); await settle();
    expect(engine.tidyResume).not.toHaveBeenCalled(); expect(engine.splitFields).not.toHaveBeenCalled(); expect(card('简历文件').textContent).toContain('请先填写 API key');
    await hash('#key'); expect(host.querySelector('[aria-label="已保存的 API key"]')).toBeNull();
  });
  it('深度履历弹窗开着时另一个页面加了一条细节：保存时两边加的都留下', async () => {
    await writeProfile(eng); await mount(); const note = eng.deepNotes[0]!; await open(`修改${items('深度履历')[0]}`);
    const there = { id: 'there', ownership: 'mine' as const, text: '另一页加的虚构细节' };
    await act(async () => { await writeProfile({ ...eng, deepNotes: eng.deepNotes.map(one => one.id === note.id ? { ...one, items: [...one.items, there] } : one) }); }); await settle();
    await click('＋ 添加一条'); const boxes = dialog()!.querySelectorAll<HTMLTextAreaElement>('textarea[aria-label="细节"]'); expect(boxes).toHaveLength(note.items.length + 1);
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(boxes[boxes.length - 1]!, '这一页加的虚构细节'); boxes[boxes.length - 1]!.dispatchEvent(new Event('input', { bubbles: true })); });
    await save(); expect(dialog()).toBeNull();
    expect((await readProfile()).deepNotes[0]!.items.map(item => item.text).sort()).toEqual([...note.items.map(item => item.text), '另一页加的虚构细节', '这一页加的虚构细节'].sort());
  });
  it('删除简历：问清楚删什么；只删文件时内容都在', async () => {
    await writeProfile(eng); await mount(); await click('删除简历'); await click('取消'); expect((await readProfile()).resumes.zh).toBeDefined();
    await click('删除简历'); await click('仅删除文件'); await settle(); let stored = await readProfile(); expect(stored.resumes.zh).toBeUndefined(); expect(stored.fields).toEqual(eng.fields); button('选择文件');
    await writeProfile(eng); await settle(); await click('删除简历'); await click('文件和识别出的内容'); await settle(); stored = await readProfile(); expect(stored.fields).toEqual(eng.fields.filter(f => f.lang !== 'zh')); expect(stored.resumes.en).toEqual(eng.resumes.en);
  });

  it('未识别的内容：加进某一类、接到现有一条后面、忽略和撤销', async () => {
    const lines = ['2026 年优秀助教', '写过两个插件', '无关的一行'];
    await writeProfile({ ...eng, resumes: { ...eng.resumes, zh: { ...eng.resumes.zh!, unrecognized: lines } }, fields: [...eng.fields, { id: 'zh.project.0.name', section: 'project', index: 0, key: 'name', value: '抽样工具', quote: '抽样工具', lang: 'zh' }, { id: 'zh.project.0.description', section: 'project', index: 0, key: 'description', value: '第一句', quote: '第一句', lang: 'zh' }] });
    await mount(); const left = async () => (await readProfile()).resumes.zh!.unrecognized;
    await input('把「2026 年优秀助教」添加到', 'new:award'); expect(host.querySelector<HTMLInputElement>('[aria-label="名称"]')!.value).toBe('2026 年优秀助教'); await click('取消'); expect(await left()).toEqual(lines);
    await input('把「2026 年优秀助教」添加到', 'new:award'); await save(); expect(items('证书和获奖')).toEqual(['2026 年优秀助教']); expect(await left()).toEqual(lines.slice(1));
    await input('把「写过两个插件」添加到', 'there:0'); await save(); expect((await readProfile()).fields.find(f => f.id === 'zh.project.0.description')!.value).toBe('第一句\n写过两个插件');
    await open('忽略「无关的一行」'); await settle(); expect(await left()).toEqual([]); expect(card('未识别的内容')).toBeNull(); await click('撤销'); await settle(); expect(await left()).toEqual(['无关的一行']);
  });
  it('以前识别的没记过漏了哪些：现算；删掉一条，它的原文不会冒出来', async () => {
    const { unrecognized: _, ...zh } = pivotResume(); await writeProfile({ ...pivot, resumes: { ...pivot.resumes, zh } }); await mount(); const before = card('未识别的内容').querySelectorAll('li').length; expect(before).toBeGreaterThan(0);
    await open(`删除${items('实习 / 工作经历')[1]}`); await settle(); expect(card('未识别的内容').querySelectorAll('li')).toHaveLength(before);
  });
});
const pivotResume = () => pivot.resumes.zh!;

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

  it('导出读到一半别处换了岗位的简历文件：备份里的岗位和文件对得上', async () => {
    const file = (id: string) => ({ id, name: 'fixture.pdf', type: 'application/pdf' });
    await openBackup(); await writeJobs([{ ...original[0]!, resumeFile: file('old') }]); await browser.storage.local.set({ 'resumeFile:old': 'b2xk', 'resumeFile:new': 'bmV3' });
    const objectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fixture-backup'); vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const local = browser.storage.local; const get = local.get.bind(local); let swapping: Promise<void> | undefined;
    vi.spyOn(local, 'get').mockImplementation((async (keys: unknown) => {
      const value = await get(keys as string);
      // 导出刚读完岗位，另一个页面保存了新定稿：换掉文件，旧文件随即清掉
      if (!swapping && JSON.stringify(keys).includes(STORAGE_KEYS.packs.slice('local:'.length))) { swapping = updateJobs(['current'], job => ({ ...job, resumeFile: file('new') })); await new Promise(done => setTimeout(done, 20)); }
      return value;
    }) as typeof local.get);
    await click('导出备份'); await settle(); await settle(); await swapping;
    const { data } = JSON.parse(await (objectUrl.mock.calls[0]![0] as Blob).text()) as { data: { packs: Job[]; files?: Record<string, string> } };
    expect(Object.keys(data.files ?? {})).toEqual([data.packs[0]!.resumeFile!.id]); expect((await readJobs())[0]!.resumeFile!.id).toBe('new');
  });

  it('备份里缺了简历文件：确认之前说清是哪一份；不缺就不提', async () => {
    await openBackup(); await chooseBackup(); await settle(); expect(host.querySelector('.bkp')!.textContent).not.toContain('备份中缺少'); await click('取消');
    const lost = { ...incoming[0]!, resumeFile: { id: 'gone', name: '专用.pdf', type: 'application/pdf' as const } };
    await chooseBackup(JSON.stringify(makeBackup({ profile: algo, packs: [lost], settings }, exportedAt))); await settle();
    expect(host.querySelector('.bkp')!.textContent).toContain(`备份中缺少 1 份文件：${lost.company}（${lost.role}）的专用简历。导入后需重新选择文件或保存定稿。`);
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
    await panel('我的资料');
    expect(card('基本信息').textContent).toContain(algo.fields[0]!.value);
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
