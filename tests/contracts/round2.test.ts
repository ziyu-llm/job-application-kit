// 第 2 轮交接单：网申常用资料、改动清单 / 开放题的拼接和拦截、输出格式、点框填推荐、新消息格式。
import { describe, expect, it } from 'vitest';
import {
  type CheckFinding,
  type Job,
  type FocusedField,
  type OpenAnswer,
  type Profile,
  type SourcedSentence,
  type TailoringChange,
  afterBlocked,
  countChars,
  findingKey,
  isExtensionMessage,
  lowExperienceScore,
  matchFillTargets,
  matchSelectOption,
  MissingResumeError,
  openAnswerAsk,
  openAnswerBlanks,
  openAnswerBlocked,
  openAnswerOutputSchema,
  openAnswerText,
  profileToSources,
  suggestFill,
  decidedResumeText,
  tailoringOutputSchema,
  validateSchema,
  validateSourcedSentence,
} from '../../src/contracts';

const sentence = (id: string, text: string, kind: SourcedSentence['kind'] = 'fact'): SourcedSentence => ({
  id, text, kind, citations: [{ sourceId: 'resume:zh', quote: text }], placeholder: null,
});
const finding = (sentenceId: string): CheckFinding => ({ sentenceId, layer: 3, type: 'role_upgrade', reason: 'x' });
type FindingState = Pick<Job, 'findings' | 'confirmedFindings'>;

describe('网申常用资料', () => {
  const base: Profile = { resumes: {}, fields: [], thoughts: [], deepNotes: [] };

  it('旧数据没有 formInfo 也能转出处', () => {
    expect(profileToSources(base)).toEqual([]);
  });

  it('填了的项按两种语言各出一条 profile_field，空的不出', () => {
    const sources = profileToSources({ ...base, formInfo: { hukou: '上海市', gender: '  ', linkedin: 'https://linkedin.com/in/x' } });
    expect(sources.map((s) => s.id).sort()).toEqual([
      'field:form.hukou:en', 'field:form.hukou:zh', 'field:form.linkedin:en', 'field:form.linkedin:zh',
    ]);
    expect(sources.every((s) => s.kind === 'profile_field')).toBe(true);
  });
});

describe('关于公司的句子（company）', () => {
  it('至少要有 1 条引用', () => {
    const s = { ...sentence('a', '这个岗位负责模型评测', 'company'), citations: [] };
    expect(validateSourcedSentence(s).ok).toBe(false);
  });
  it('有引用就合格（引用是不是岗位描述由 honesty 查）', () => {
    expect(validateSourcedSentence(sentence('a', '这个岗位负责模型评测', 'company')).ok).toBe(true);
  });
});

describe('改动清单', () => {
  const resume = '张三\n参与推荐模型训练，使用 PyTorch。\n负责周报整理。\n熟悉 Excel。';
  const changes: TailoringChange[] = [
    { id: 'c1', before: '参与推荐模型训练，使用 PyTorch。', after: sentence('tailor:c1', '参与推荐模型训练（PyTorch）。'), reason: '' },
    { id: 'c2', before: '负责周报整理。', after: null, reason: '和岗位无关' },
    { id: 'c3', before: '熟悉 Excel。', after: sentence('tailor:c3', '熟悉 Excel 数据透视。'), reason: '', userText: '熟练使用 Excel。' },
  ];

  // 第 3 轮起完整文本只套用「采用 / 自己改」的（decidedResumeText），完整规则见 round3.test.ts；这里留第 2 轮的两条基本行为
  const accepted = (list: TailoringChange[]) => ({
    tailoring: { lang: 'zh' as const, resumeImportedAt: 'r', createdAt: 'x', perChange: true as const, changes: list.map((c) => ({ ...c, decision: c.userText !== undefined ? 'edit' as const : 'accept' as const })) },
  });

  it('拼出改好后的全文：替换、删除、用户改过的以用户为准，删掉的行不留空行', () => {
    expect(decidedResumeText(resume, accepted(changes))).toBe('张三\n参与推荐模型训练（PyTorch）。\n熟练使用 Excel。');
  });

  it('before 在原文里找不到（简历换过）就跳过这条', () => {
    const stale: TailoringChange = { id: 'c9', before: '不存在的句子', after: sentence('tailor:c9', '新句子'), reason: '' };
    expect(decidedResumeText(resume, accepted([stale]))).toBe(resume);
  });

  it('改后句有未确认的问题就拦下；确认放行、建议删除都不拦', () => {
    const job: FindingState = { findings: [finding('tailor:c1'), finding('tailor:c3')], confirmedFindings: [] };
    expect(afterBlocked(job, changes[0]!)).toBe(true);
    expect(afterBlocked(job, changes[1]!)).toBe(false);
    const confirmed = { ...job, confirmedFindings: [findingKey(finding('tailor:c1'))] };
    expect(afterBlocked(confirmed, changes[0]!)).toBe(false);
  });

  it('模型输出格式：after 可以是 null（建议删除）', () => {
    const ok = { changes: [{ before: '负责周报整理。', after: null, reason: '无关' }] };
    expect(validateSchema(tailoringOutputSchema, ok)).toEqual([]);
    const withId = { changes: [{ before: 'a', after: { ...sentence('x', 'b') }, reason: 'r' }] };
    expect(validateSchema(tailoringOutputSchema, withId)).not.toEqual([]);
  });
});

describe('开放题', () => {
  const answer: OpenAnswer = {
    id: 'a1', question: '自我评价', lang: 'en', maxChars: 100, createdAt: '',
    sentences: [sentence('answer:a1:0', 'I build data tools.'), sentence('answer:a1:1', 'I like evals.')],
  };

  it('英文句子用空格连，中文直接连；用户改过的以用户为准', () => {
    expect(openAnswerText(answer)).toBe('I build data tools. I like evals.');
    expect(openAnswerText({ ...answer, lang: 'zh', sentences: [sentence('1', '我做数据。'), sentence('2', '喜欢评测。')] })).toBe('我做数据。喜欢评测。');
    expect(openAnswerText({ ...answer, userText: '自己写的' })).toBe('自己写的');
  });

  it('整段里任何一句有未确认的问题都不能用；用户改过就放行', () => {
    const job: FindingState = { findings: [finding('answer:a1:1')], confirmedFindings: [] };
    expect(openAnswerBlocked(job, answer)).toBe(true);
    expect(openAnswerBlocked(job, { ...answer, userText: '改过' })).toBe(false);
    expect(openAnswerBlocked({ findings: [finding('answer:zz:0')], confirmedFindings: [] }, answer)).toBe(false);
  });

  it('用户补的一句接在最后；整句只有【填：】的不进正文，变成要问用户的话', () => {
    const open: FindingState = { findings: [finding('answer:a1:2')], confirmedFindings: [] };
    const old = { ...answer, sentences: [...answer.sentences, sentence('answer:a1:2', '【填：why this museum】')] };
    expect(openAnswerText(old)).toBe('I build data tools. I like evals.');
    expect(openAnswerAsk(old)).toBe('why this museum');
    expect(openAnswerBlocked(open, old)).toBe(false);
    expect(openAnswerText({ ...old, userAddition: ' I grew up nearby. ' })).toBe('I build data tools. I like evals. I grew up nearby.');
    expect(openAnswerAsk({ ...answer, ask: '你为什么想来？' })).toBe('你为什么想来？');
    expect(openAnswerAsk(answer)).toBeNull();
    expect(openAnswerAsk({ ...old, userText: '改过' })).toBeNull();
  });

  it('正文里还留着【填：】就不能用，用户手改留下的也一样；空的也不能用', () => {
    const open: FindingState = { findings: [], confirmedFindings: [] };
    const mixed = { ...answer, sentences: [sentence('answer:a1:0', 'I cut the runtime by 【填：how much】.')] };
    expect(openAnswerBlanks(mixed)).toEqual(['【填：how much】']);
    expect(openAnswerBlocked(open, mixed)).toBe(true);
    expect(openAnswerBlocked(open, { ...mixed, userText: 'I cut the runtime by【填:多少】.' })).toBe(true);
    expect(openAnswerBlocked(open, { ...mixed, userText: 'I cut the runtime by half.' })).toBe(false);
    expect(openAnswerBlocked(open, { ...answer, sentences: [sentence('answer:a1:0', '【填：why】')] })).toBe(true);
  });

  it('字数按字符算，汉字和字母都算 1', () => {
    expect(countChars('我做 AI')).toBe(5);
  });

  it('模型输出格式', () => {
    const ok = { sentences: [{ text: 'a', kind: 'company', citations: [], placeholder: null }], ask: null };
    expect(validateSchema(openAnswerOutputSchema, ok)).toEqual([]);
  });
});

describe('点「我要投」前的提醒', () => {
  const dims = (experience: number) => ({
    dimensions: [
      { dimension: 'skills' as const, score: 90 },
      { dimension: 'experience' as const, score: experience },
    ],
  });
  it('相关经历低于 50 才提醒', () => {
    expect(lowExperienceScore(dims(49))).toBe(49);
    expect(lowExperienceScore(dims(50))).toBeNull();
    expect(lowExperienceScore(undefined)).toBeNull();
  });
  it('缺简历的错误说清是哪种语言', () => {
    expect(new MissingResumeError('en').message).toContain('英文简历');
  });
});

describe('点框填', () => {
  const field = (label: string, extra: Partial<FocusedField> = {}): FocusedField => ({
    url: 'https://x.test', fieldToken: 't1', label, placeholder: '', name: '', tag: 'input',
    inputType: 'text', maxLength: null, options: null, ...extra,
  });

  it('按标题认出要填什么；关键词越长越靠前', () => {
    expect(matchFillTargets(field('紧急联系人电话'))).toEqual(['form.emergencyContactPhone']);
    expect(matchFillTargets(field('紧急联系人 / 本人电话'))).toEqual(['form.emergencyContactName', 'basic.phone']);
    expect(matchFillTargets(field('政治面貌'))).toEqual(['form.politicalStatus']);
    expect(matchFillTargets(field('', { name: 'email' }))).toEqual(['basic.email']);
  });

  it('英文关键词按整词匹配', () => {
    expect(matchFillTargets(field('Hotel preference'))).toEqual([]);
    expect(matchFillTargets(field('Mobile / Tel'))).toEqual(['basic.phone']);
  });

  it('不看确认，语言对得上的优先；多段教育每段一条；多行框列出开放题并标出被拦下的', () => {
    const profile: Profile = {
      resumes: {}, thoughts: [], deepNotes: [], formInfo: { hukou: '上海市' },
      fields: [
        { id: 'zh.education.0.school', section: 'education', index: 0, key: 'school', value: '甲大学', lang: 'zh', quote: '甲大学', confirmed: true },
        { id: 'zh.education.1.school', section: 'education', index: 1, key: 'school', value: '乙大学', lang: 'zh', quote: '乙大学', confirmed: true },
        { id: 'en.education.0.school', section: 'education', index: 0, key: 'school', value: 'A Univ', lang: 'en', quote: 'A Univ', confirmed: true },
        { id: 'zh.education.2.school', section: 'education', index: 2, key: 'school', value: '丙大学', lang: 'zh', quote: '丙大学', confirmed: false },
      ],
    };
    expect(suggestFill(field('毕业院校'), { profile, lang: 'zh' }).map((c) => c.value)).toEqual(['甲大学', '乙大学', '丙大学']);
    expect(suggestFill(field('School'), { profile, lang: 'en' }).map((c) => c.value)).toEqual(['A Univ']);
    expect(suggestFill(field('户口所在地'), { profile, lang: 'en' }).map((c) => c.value)).toEqual(['上海市']);

    const answer: OpenAnswer = { id: 'a1', question: '为什么申请', lang: 'zh', maxChars: null, createdAt: '', sentences: [sentence('answer:a1:0', '因为…')] };
    const job = { openAnswers: [answer], findings: [finding('answer:a1:0')], confirmedFindings: [] };
    const out = suggestFill(field('请简述申请理由', { tag: 'textarea' }), { profile, lang: 'zh', job });
    expect(out).toEqual([expect.objectContaining({ from: 'answer', refId: 'a1', blocked: true })]);
    expect(suggestFill(field('请简述申请理由'), { profile, lang: 'zh', job })).toEqual([]);
  });

  it('下拉框：完全一样优先，其次唯一的包含关系，对不上返回 null', () => {
    expect(matchSelectOption(['群众', '共青团员', '中共党员'], '共青团员')).toBe('共青团员');
    expect(matchSelectOption(['本科', '硕士研究生', '博士研究生'], '硕士')).toBe('硕士研究生');
    expect(matchSelectOption(['硕士研究生', '博士研究生'], '研究生')).toBeNull();
    expect(matchSelectOption(['男', '女'], '')).toBeNull();
  });

  it('新消息格式：FIELD_FOCUSED 要带 fieldToken 等字段，FILL_FIELD 要带 fieldToken', () => {
    expect(isExtensionMessage({ type: 'FIELD_FOCUSED', ...field('姓名') })).toBe(true);
    expect(isExtensionMessage({ type: 'FIELD_FOCUSED', ...field('民族', { tag: 'select', inputType: null, options: ['汉族'] }) })).toBe(true);
    expect(isExtensionMessage({ type: 'FIELD_FOCUSED', url: 'x', label: '姓名', placeholder: '', tag: 'input' })).toBe(false);
    expect(isExtensionMessage({ type: 'FIELD_FOCUSED', ...field('a', { maxLength: 0 }) })).toBe(false);
    expect(isExtensionMessage({ type: 'FILL_FIELD', fieldToken: 't1', value: '张三' })).toBe(true);
    expect(isExtensionMessage({ type: 'FILL_FIELD', value: '张三' })).toBe(false);
  });
});
