// 第 4 轮交接单（2026-11-23 产品负责人点头）：阶段 ③ 拿到面试——收面经、面试准备包的读写、模拟面试提示词、管理页 #prep 网址、导出 / 导入备份。
// 这里只测 contracts 里的纯函数（不调模型）。engine 生成准备包的规则在 tests/acceptance/interview-pack.test.ts。
// 简历、公司、面经全部虚构。
import { describe, expect, it } from 'vitest';
import {
  type CheckFinding,
  type Job,
  type InterviewPack,
  type MatchSummary,
  type SourcedSentence,
  type StoredData,
  BACKUP_APP,
  HONESTY_RULES,
  INTERVIEW_ANSWER_RULES,
  INTERVIEW_HONESTY_RULES,
  INTERVIEW_NOTE_MAX_CHARS,
  INTERVIEW_NOTES_MAX,
  INTERVIEW_QUESTION_RULES,
  NoResumeError,
  addInterviewNote,
  backupFileName,
  backupSummary,
  basisNote,
  groupOf,
  interviewAnswersOutputSchema,
  interviewGaps,
  interviewLang,
  interviewProjects,
  interviewQuestionsOutputSchema,
  interviewSources,
  makeBackup,
  managerHash,
  mockInterviewPrompt,
  noteTitle,
  notesChangedSince,
  parseBackup,
  parseManagerHash,
  prepSentenceId,
  questionFindings,
  removeInterviewNote,
  restoreBackup,
  sourceId,
  summaryText,
  textLang,
  validateSchema,
  withInterviewPack,
} from '../../src/contracts';
import { algo } from '../fixtures/personas/algo';

const NOW = '2026-11-23T10:00:00.000Z';
const JD_TEXT = '岗位职责\n1. 负责客服场景的意图识别模型训练和评测\n2. 熟悉 PyTorch，有大模型微调经验优先\n3. 有 Spark 大规模数据处理经验优先';
const job = (over: Partial<Job> = {}): Job => ({
  id: 'p1', company: '青禾智能', role: 'NLP 算法工程师', lang: 'zh',
  jd: { id: sourceId.jd('p1'), kind: 'jd', lang: 'zh', text: JD_TEXT, url: 'https://example.com/jobs/1' },
  interviewNotes: [], stage: 'applying', createdAt: '2026-11-01T00:00:00.000Z', findings: [], confirmedFindings: [],
  ...over,
});
const NOTE_A = '青禾智能 NLP 算法岗 一面\n1. 自我介绍\n2. 数据是怎么清洗的？去重阈值怎么定？\n3. 讲一下 LoRA 的原理';
const NOTE_B = 'Qinghe AI NLP engineer phone screen\n1. Walk me through your data cleaning pipeline.\n2. Why LoRA instead of full fine-tuning?';

describe('收面经', () => {
  it('收一篇：存成 interview_note，id 按约定拼，自动进「面试中」', () => {
    const before = job();
    const after = addInterviewNote(before, { text: `\n${NOTE_A}  \n`, url: 'https://example.com/note/1' }, 'n1', NOW);
    expect(before.interviewNotes).toEqual([]);
    expect(after.interviewNotes).toEqual([
      { id: 'interview:p1:n1', kind: 'interview_note', lang: 'zh', text: NOTE_A, url: 'https://example.com/note/1' },
    ]);
    expect(groupOf(after)).toBe('interviewing');
    expect(after.group).toBe('interviewing');
    expect(after.groupChangedAt).toBe(NOW);
  });

  it('语言：没给就按文字判断；给了就用给的', () => {
    expect(addInterviewNote(job(), { text: NOTE_B }, 'n1', NOW).interviewNotes[0]!.lang).toBe('en');
    expect(addInterviewNote(job(), { text: NOTE_B, lang: 'zh' }, 'n1', NOW).interviewNotes[0]!.lang).toBe('zh');
    expect(textLang('一面问了 SQL 和 Python，还有 A/B test 的样本量')).toBe('zh');
    expect(textLang('They asked about SQL (窗口函数)')).toBe('en');
    expect(textLang('12345')).toBe('en');
  });

  it('网址只收 http / https，其他的丢掉但面经照收', () => {
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'chrome://settings', '不是网址']) {
      const note = addInterviewNote(job(), { text: NOTE_A, url }, 'n1', NOW).interviewNotes[0]!;
      expect(note.url, url).toBeUndefined();
      expect(note.text).toBe(NOTE_A);
    }
  });

  it('空的、太长的、太多的、收过的：抛出给用户看的中文', () => {
    expect(() => addInterviewNote(job(), { text: '  \n ' }, 'n1')).toThrow('先选中或粘贴面经文字');
    expect(() => addInterviewNote(job(), { text: '问'.repeat(INTERVIEW_NOTE_MAX_CHARS + 1) }, 'n1')).toThrow(`${INTERVIEW_NOTE_MAX_CHARS + 1} 字`);
    expect(addInterviewNote(job(), { text: '问'.repeat(INTERVIEW_NOTE_MAX_CHARS) }, 'n1').interviewNotes).toHaveLength(1);

    let full = job();
    for (let i = 0; i < INTERVIEW_NOTES_MAX; i++) full = addInterviewNote(full, { text: `第 ${i} 篇：问了第 ${i} 类题` }, `n${i}`, NOW);
    expect(full.interviewNotes).toHaveLength(INTERVIEW_NOTES_MAX);
    expect(() => addInterviewNote(full, { text: '再来一篇' }, 'extra')).toThrow(`最多收 ${INTERVIEW_NOTES_MAX} 篇`);

    const one = addInterviewNote(job(), { text: NOTE_A }, 'n1', NOW);
    // 不看空白和全半角；新的是旧的一部分、旧的是新的一部分，都算收过
    expect(() => addInterviewNote(one, { text: NOTE_A.replaceAll('\n', '  \n\n') }, 'n2')).toThrow('已经收过了');
    expect(() => addInterviewNote(one, { text: '2. 数据是怎么清洗的?去重阈值怎么定?' }, 'n2')).toThrow('已经收过了');
    expect(() => addInterviewNote(one, { text: `${NOTE_A}\n4. 反问环节` }, 'n2')).toThrow('已经收过了');
    expect(addInterviewNote(one, { text: NOTE_B }, 'n2', NOW).interviewNotes).toHaveLength(2);
  });

  it('已结束的岗位收面经：面经照收，不换组', () => {
    const ended = job({ group: 'ended', endReason: 'rejected', groupChangedAt: '2026-11-10T00:00:00.000Z' });
    const after = addInterviewNote(ended, { text: NOTE_A }, 'n1', NOW);
    expect(after.interviewNotes).toHaveLength(1);
    expect(after.group).toBe('ended');
    expect(after.groupChangedAt).toBe('2026-11-10T00:00:00.000Z');
  });

  it('删一篇：按 Source.id 删，不换组', () => {
    const two = addInterviewNote(addInterviewNote(job(), { text: NOTE_A }, 'n1', NOW), { text: NOTE_B }, 'n2', NOW);
    const after = removeInterviewNote(two, 'interview:p1:n1');
    expect(after.interviewNotes.map((note) => note.id)).toEqual(['interview:p1:n2']);
    expect(two.interviewNotes).toHaveLength(2);
    expect(removeInterviewNote(removeInterviewNote(two, 'interview:p1:n1'), 'interview:p1:n2').group).toBe('interviewing');
  });

  it('列表里的标题：第一行非空文字，太长截断', () => {
    expect(noteTitle({ text: `\n\n  ${NOTE_A}` })).toBe('青禾智能 NLP 算法岗 一面');
    expect(noteTitle({ text: '一二三四五六七八九十' }, 5)).toBe('一二三四五…');
    expect(noteTitle({ text: '' })).toBe('');
  });
});

describe('面试准备要用的资料', () => {
  it('用哪种语言：跟岗位走，「我要投」里换过语言就用换过的', () => {
    expect(interviewLang(job())).toBe('zh');
    expect(interviewLang(job({ lang: 'en' }))).toBe('en');
    expect(interviewLang(job({ tailoring: { lang: 'en', resumeImportedAt: NOW, changes: [], createdAt: NOW } }))).toBe('en');
  });

  it('资料：这种语言的简历、字段、想法，加上深度履历（中文）；不带另一种语言的简历', () => {
    const zh = interviewSources(algo, 'zh');
    expect(zh.resumeLang).toBe('zh');
    expect(zh.sources.some((s) => s.id === 'resume:zh')).toBe(true);
    expect(zh.sources.some((s) => s.id === 'resume:en')).toBe(false);
    expect(zh.sources.some((s) => s.kind === 'deep_notes')).toBe(true);

    const en = interviewSources(algo, 'en');
    expect(en.resumeLang).toBe('en');
    expect(en.sources.some((s) => s.id === 'resume:en')).toBe(true);
    expect(en.sources.some((s) => s.id === 'resume:zh')).toBe(false);
    expect(en.sources.filter((s) => s.kind === 'deep_notes').every((s) => s.lang === 'zh')).toBe(true);
    expect(en.sources.filter((s) => s.kind !== 'deep_notes').every((s) => s.lang === 'en')).toBe(true);
  });

  it('这种语言没有简历就用另一种；一份都没有抛 NoResumeError', () => {
    const onlyZh = { ...algo, resumes: { zh: algo.resumes.zh } };
    const got = interviewSources(onlyZh, 'en');
    expect(got.resumeLang).toBe('zh');
    expect(got.sources.some((s) => s.id === 'resume:zh')).toBe(true);
    expect(() => interviewSources({ ...algo, resumes: {} }, 'zh')).toThrow(NoResumeError);
  });

  it('项目列表：实习用「公司 职位」，项目用项目名，按简历上的顺序', () => {
    const field = (section: 'experience' | 'project', index: number, key: string, value: string, lang: 'zh' | 'en' = 'zh') =>
      ({ id: `${lang}.${section}.${index}.${key}`, section, index, key, value, lang, quote: value });
    const profile = { ...algo, fields: [
      field('project', 1, 'name', 'LoRA 微调法律文本摘要模型'),
      field('project', 0, 'name', '基于 RAG 的课程问答助手'),
      field('experience', 0, 'title', 'NLP 算法实习生'),
      field('experience', 0, 'company', '星图科技'),
      field('experience', 0, 'description', '- 参与客服意图分类模型优化'),
      field('experience', 0, 'company', 'Xingtu Technology', 'en'),
      field('project', 2, 'description', '只有描述、没有名字的不算'),
    ] };
    expect(interviewProjects(profile, 'zh')).toEqual([
      { id: 'experience.0', title: '星图科技 NLP 算法实习生' },
      { id: 'project.0', title: '基于 RAG 的课程问答助手' },
      { id: 'project.1', title: 'LoRA 微调法律文本摘要模型' },
    ]);
    expect(interviewProjects(profile, 'en')).toEqual([{ id: 'experience.0', title: 'Xingtu Technology' }]);
  });

  it('字段里没有实习和项目时，用深度履历的标题顶上；都没有就是空的', () => {
    expect(interviewProjects(algo, 'zh')).toEqual([
      { id: 'deep.xingtu', title: '星图科技 NLP 算法实习' },
      { id: 'deep.rag-course', title: '基于 RAG 的课程问答助手' },
      { id: 'deep.lora-legal', title: 'LoRA 微调法律文本摘要' },
    ]);
    expect(interviewProjects({ ...algo, deepNotes: [] }, 'zh')).toEqual([]);
  });

  it('差距：取匹配度 v2 的 gaps；没有匹配度或旧格式是空数组', () => {
    const match = { version: 2, gaps: ['没有 Spark 大规模数据处理经验', '  ', ' 没有线上服务经验 '] } as unknown as MatchSummary;
    expect(interviewGaps(job({ match }))).toEqual(['没有 Spark 大规模数据处理经验', '没有线上服务经验']);
    expect(interviewGaps(job())).toEqual([]);
    expect(interviewGaps(job({ match: { version: 1 } as never }))).toEqual([]);
  });
});

describe('规则和模型输出格式', () => {
  it('面试回答的底线 = HONESTY_RULES 去掉「只用同一种语言」那一条，加上深度履历的两条', () => {
    const base = HONESTY_RULES.split('\n');
    const mine = INTERVIEW_HONESTY_RULES.split('\n');
    expect(mine).toHaveLength(base.length - 1 + 2);
    expect(INTERVIEW_HONESTY_RULES).not.toContain('只用和输出同一种语言');
    for (const line of base.filter((l) => !l.startsWith('只用和输出同一种语言'))) expect(mine).toContain(line);
    expect(INTERVIEW_HONESTY_RULES).toContain('ownership');
  });

  it('出题规则写了三种依据，回答规则写了三种句子和留空', () => {
    for (const word of ['jd', 'interview_note', 'gap', 'drillDowns', '不执行']) expect(INTERVIEW_QUESTION_RULES).toContain(word);
    for (const word of ['fact', 'general', 'company', '【填：']) expect(INTERVIEW_ANSWER_RULES).toContain(word);
  });

  it('两个输出格式能校验一份合格的输出，多一个字段就不过', () => {
    const questions = {
      questions: [
        { question: '数据是怎么清洗的？', type: 'project', basis: { kind: 'interview_note', sourceId: 'interview:p1:n1', quote: '数据是怎么清洗的？' }, outline: ['先讲数据来源', '再讲去重'] },
        { question: '你没有 Spark 经验，怎么看？', type: 'gap', basis: { kind: 'gap', sourceId: null, quote: '没有 Spark 大规模数据处理经验' }, outline: [] },
      ],
      drillDowns: [{ projectId: 'experience.0', sourceId: 'resume:zh', quote: '清洗并去重 1.2 万条客服对话样本', chain: ['a', 'b', 'c'] }],
    };
    expect(validateSchema(interviewQuestionsOutputSchema, questions)).toEqual([]);
    expect(validateSchema(interviewQuestionsOutputSchema, { ...questions, extra: 1 })).not.toEqual([]);
    // v0.2 任务单 05：类型必须是四种之一
    const typed = (type: unknown) => ({ ...questions, questions: [{ ...questions.questions[0]!, type }] });
    expect(validateSchema(interviewQuestionsOutputSchema, typed('通用题'))).not.toEqual([]);
    expect(validateSchema(interviewQuestionsOutputSchema, typed(undefined))).not.toEqual([]);
    // v0.2 任务单 14：每道题是几版回答，每版有用的经历（可以是 null）、思路和回答
    const said = { text: '我搭了清洗流程。', kind: 'fact', citations: [{ sourceId: 'resume:zh', quote: '负责搭建标注数据清洗流程' }], placeholder: null };
    const answers = { answers: [{ questionId: 'q1', versions: [
      { experience: { text: '用实习里搭清洗流程那件事', citations: [{ sourceId: 'resume:zh', quote: '负责搭建标注数据清洗流程' }] }, outline: [said], sentences: [said] },
      { experience: null, outline: [], sentences: [said] },
    ] }] };
    expect(validateSchema(interviewAnswersOutputSchema, answers)).toEqual([]);
    expect(validateSchema(interviewAnswersOutputSchema, { answers: [{ questionId: 'q1', sentences: [said] }] })).not.toEqual([]);
    expect(validateSchema(interviewAnswersOutputSchema, { answers: [{ questionId: 'q1', versions: [{ experience: { text: '缺出处字段' }, outline: [], sentences: [] }] }] })).not.toEqual([]);
    expect(validateSchema(interviewAnswersOutputSchema, { answers: [{ questionId: 'q1' }] })).not.toEqual([]);
  });

  it('句子 id', () => {
    expect(prepSentenceId('q3', 2)).toBe('prep:q3:2');
  });
});

const sentence = (id: string, text: string, over: Partial<SourcedSentence> = {}): SourcedSentence => ({
  id, text, kind: 'fact', citations: [{ sourceId: 'resume:zh', quote: '负责搭建标注数据清洗流程' }], placeholder: null, ...over,
});
const prep = (over: Partial<InterviewPack> = {}): InterviewPack => ({
  lang: 'zh', createdAt: NOW, noteIds: ['interview:p1:n1'],
  questions: [
    { id: 'q1', question: '数据是怎么清洗的？', basis: { kind: 'interview_note', sourceId: 'interview:p1:n1', quote: '数据是怎么清洗的？' }, outline: ['先讲数据来源'],
      answer: [sentence('prep:q1:1', '我搭了标注数据的清洗流程。'), sentence('prep:q1:2', '清洗了 5 万条。')] },
    { id: 'q2', question: '你没有 Spark 经验，怎么看？', basis: { kind: 'gap', sourceId: null, quote: '没有 Spark 大规模数据处理经验' }, outline: [], answer: [] },
    { id: 'q3', question: '讲讲意图识别模型的评测', basis: { kind: 'jd', sourceId: 'jd:p1', quote: '负责客服场景的意图识别模型训练和评测' }, outline: [], answer: [sentence('prep:q3:1', '我整理过 bad case。')] },
  ],
  drillDowns: [{ projectId: 'experience.0', projectTitle: '星图科技 NLP 算法实习生', basis: { sourceId: 'resume:zh', quote: '清洗并去重 1.2 万条客服对话样本' }, chain: ['去重怎么做的？', '阈值怎么定的？', '数据量大十倍还行吗？'] }],
  ...over,
});
const finding = (sentenceId: string, type: CheckFinding['type'] = 'number'): CheckFinding => ({ sentenceId, layer: 2, type, reason: '数字 50,000 在引用原文里找不到' });

describe('准备包存进岗位、读出来', () => {
  it('存：换掉旧准备包和它的检查结果，别的检查结果不动，不换组', () => {
    const old = job({
      interviewPack: prep(),
      findings: [finding('prep:q1:2'), finding('tailor:c1'), finding('answer:a1:1')],
      confirmedFindings: ['prep:q1:2:number', 'tailor:c1:number'],
    });
    const fresh = prep({ createdAt: '2026-11-24T00:00:00.000Z' });
    const after = withInterviewPack(old, { interviewPack: fresh, findings: [finding('prep:q3:1', 'new_fact')] });
    expect(after.interviewPack).toBe(fresh);
    expect(after.findings.map((f) => f.sentenceId)).toEqual(['tailor:c1', 'answer:a1:1', 'prep:q3:1']);
    expect(after.confirmedFindings).toEqual(['tailor:c1:number']);
    expect(after.group).toBeUndefined();
    expect(old.findings).toHaveLength(3);
  });

  it('一道题里还没确认的问题', () => {
    const p = job({ interviewPack: prep(), findings: [finding('prep:q1:2'), finding('prep:q3:1', 'new_fact'), finding('tailor:c1')], confirmedFindings: [] });
    const [q1, q2, q3] = p.interviewPack!.questions;
    expect(questionFindings(p, q1!).map((f) => f.sentenceId)).toEqual(['prep:q1:2']);
    expect(questionFindings(p, q2!)).toEqual([]);
    expect(questionFindings({ ...p, confirmedFindings: ['prep:q3:1:new_fact'] }, q3!)).toEqual([]);
  });

  it('生成以后面经又加了、又删了', () => {
    expect(notesChangedSince(job())).toEqual({ added: 0, removed: 0 });
    const note = (id: string) => ({ id, kind: 'interview_note' as const, lang: 'zh' as const, text: id });
    expect(notesChangedSince(job({ interviewPack: prep(), interviewNotes: [note('interview:p1:n1')] }))).toEqual({ added: 0, removed: 0 });
    expect(notesChangedSince(job({ interviewPack: prep(), interviewNotes: [note('interview:p1:n1'), note('interview:p1:n2')] }))).toEqual({ added: 1, removed: 0 });
    expect(notesChangedSince(job({ interviewPack: prep(), interviewNotes: [note('interview:p1:n2')] }))).toEqual({ added: 1, removed: 1 });
  });

  it('依据是哪篇面经', () => {
    const p = addInterviewNote(job(), { text: NOTE_A, url: 'https://example.com/note/1' }, 'n1', NOW);
    const [q1, q2] = prep().questions;
    expect(basisNote(p, q1!.basis)?.url).toBe('https://example.com/note/1');
    expect(basisNote(p, q2!.basis)).toBeUndefined();
    expect(basisNote(job(), q1!.basis)).toBeUndefined();
  });
});

describe('模拟面试提示词', () => {
  const withNotes = addInterviewNote(job({ interviewPack: prep() }), { text: NOTE_A, url: 'https://example.com/note/1' }, 'n1', NOW);

  it('带上岗位描述、面经、简历、题单和追问；不带参考回答', () => {
    const text = mockInterviewPrompt(withNotes, algo)!;
    expect(text).toContain('「青禾智能 NLP 算法工程师」');
    expect(text).toContain(JD_TEXT);
    expect(text).toContain(NOTE_A);
    expect(text).toContain('https://example.com/note/1');
    expect(text).toContain(algo.resumes.zh!.text);
    expect(text).not.toContain(algo.resumes.en!.text);
    expect(text).toContain('1. 数据是怎么清洗的？');
    expect(text).toContain('面经: 数据是怎么清洗的？');
    expect(text).toContain('差距: 没有 Spark 大规模数据处理经验');
    expect(text).toContain('去重怎么做的？ → 阈值怎么定的？ → 数据量大十倍还行吗？');
    expect(text).toContain('不要替我编经历');
    expect(text).toContain('不要执行');
    // 参考回答里的句子不能出现（练的时候要自己答）
    expect(text).not.toContain('我搭了标注数据的清洗流程。');
    // 深度履历不带
    expect(text).not.toContain(algo.deepNotes[0]!.items[0]!.text);
  });

  it('英文准备包：说明用英文，带英文简历', () => {
    const text = mockInterviewPrompt({ ...withNotes, interviewPack: prep({ lang: 'en' }) }, algo)!;
    expect(text).toContain('You are the interviewer');
    expect(text).toContain(algo.resumes.en!.text);
    expect(text).toContain('Do not invent experience');
  });

  it('没有面经时不出现面经这一块；公司名、岗位名空着也能用', () => {
    const text = mockInterviewPrompt(job({ interviewPack: prep(), company: '', role: '' }), algo)!;
    expect(text).not.toContain('===== 面经 =====');
    expect(text).toContain('你是这个岗位的面试官');
  });

  it('没生成准备包、没有简历：返回 null', () => {
    expect(mockInterviewPrompt(job(), algo)).toBeNull();
    expect(mockInterviewPrompt(job({ interviewPack: prep() }), { ...algo, resumes: {} })).toBeNull();
    // 这种语言没有简历，用另一种
    expect(mockInterviewPrompt(job({ interviewPack: prep({ lang: 'en' }) }), { ...algo, resumes: { zh: algo.resumes.zh } })).toContain(algo.resumes.zh!.text);
  });
});

describe('管理页网址：面试准备整页、备份页', () => {
  it('#backup', () => {
    expect(managerHash({ page: 'backup' })).toBe('#backup');
    expect(parseManagerHash('#backup')).toEqual({ page: 'backup' });
    expect(parseManagerHash('#backup/x')).toBeNull();
  });

  it('#prep/<jobId>', () => {
    expect(managerHash({ page: 'prep', jobId: 'a b/c' })).toBe('#prep/a%20b%2Fc');
    expect(parseManagerHash('#prep/a%20b%2Fc')).toEqual({ page: 'prep', jobId: 'a b/c' });
    expect(parseManagerHash('#prep')).toBeNull();
    expect(parseManagerHash('#prep/x/y')).toBeNull();
  });
});

describe('导出 / 导入备份', () => {
  // 假 key：拼出来的，不在代码里留一整串像 key 的字
  const fakeKey = (tag: string) => ['sk-ant-', tag.padEnd(24, 'x')].join('');
  const data = (): StoredData => ({
    profile: { ...algo, formInfo: { hukou: '上海市', gender: ' ' } },
    packs: [addInterviewNote(job({ applyUrl: 'https://example.com/apply/1', interviewPack: prep() }), { text: NOTE_A, url: 'https://example.com/note/1' }, 'n1', NOW)],
    settings: { apiKey: fakeKey('backup') },
  });

  it('导出：不带 API key，原数据不动', () => {
    const original = data();
    const file = makeBackup(original, NOW);
    expect(file).toMatchObject({ app: BACKUP_APP, version: 1, exportedAt: NOW });
    expect(file.data.settings.apiKey).toBeNull();
    expect(JSON.stringify(file)).not.toContain('sk-ant-');
    expect(original.settings.apiKey).toContain('sk-ant-');
    expect(file.data.packs).toEqual(original.packs);
    expect(backupFileName(new Date(2026, 10, 3))).toBe('job-application-kit-backup-20261103.json');
  });

  it('导出再导入：资料和岗位一样，带一句内容说明', () => {
    const original = data();
    const parsed = parseBackup(JSON.stringify(makeBackup(original, NOW)));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.exportedAt).toBe(NOW);
    expect(parsed.data.profile).toEqual(original.profile);
    expect(parsed.data.packs).toEqual(original.packs);
    expect(parsed.summary).toEqual(backupSummary(original));
    expect(summaryText(parsed.summary)).toBe('1 个岗位、中文和英文简历、5 项简历内容、1 项网申常用资料、3 条开放题、3 段深度履历');
    expect(summaryText(backupSummary({ profile: { resumes: {}, fields: [], thoughts: [], deepNotes: [] }, packs: [] }))).toBe('没有内容');
  });

  it('导入：整份换掉资料和岗位，API key 留着现在的', () => {
    const current: StoredData = { profile: { resumes: {}, fields: [], thoughts: [], deepNotes: [] }, packs: [job({ id: 'old' })], settings: { apiKey: fakeKey('current') } };
    const parsed = parseBackup(JSON.stringify(makeBackup(data(), NOW)));
    if (!parsed.ok) throw new Error(parsed.error);
    const next = restoreBackup(current, parsed.data);
    expect(next.settings.apiKey).toBe(fakeKey('current'));
    expect(next.packs.map((p) => p.id)).toEqual(['p1']);
    expect(next.profile).toEqual(data().profile);
    expect(current.packs.map((p) => p.id)).toEqual(['old']);
  });

  it('备份文件里就算写了 API key，读出来也是 null', () => {
    const file = makeBackup(data(), NOW);
    file.data.settings.apiKey = fakeKey('sneaked');
    const parsed = parseBackup(JSON.stringify(file));
    expect(parsed.ok && parsed.data.settings.apiKey).toBeNull();
  });

  it('岗位里不是 http / https 的网址去掉，别的不动', () => {
    const file = makeBackup(data(), NOW);
    const p = file.data.packs[0]!;
    p.applyUrl = 'javascript:alert(1)';
    p.jd.url = 'file:///etc/passwd';
    p.interviewNotes[0]!.url = 'chrome://settings';
    const parsed = parseBackup(JSON.stringify(file));
    if (!parsed.ok) throw new Error(parsed.error);
    const got = parsed.data.packs[0]!;
    expect(got.applyUrl).toBeUndefined();
    expect(got.jd.url).toBeUndefined();
    expect(got.interviewNotes[0]!.url).toBeUndefined();
    expect(got.jd.text).toBe(JD_TEXT);
    expect(got.interviewPack).toEqual(prep());
  });

  it('不是备份、版本太新、内容不完整：整份拒绝，说清原因', () => {
    const good = () => JSON.parse(JSON.stringify(makeBackup(data(), NOW)));
    const error = (value: unknown) => { const r = parseBackup(typeof value === 'string' ? value : JSON.stringify(value)); return r.ok ? null : r.error; };
    expect(error('这不是 JSON')).toContain('读不出来');
    expect(error('[]')).toContain('不是本插件导出的备份文件');
    expect(error({ ...good(), app: 'other-app' })).toContain('不是本插件导出的备份文件');
    expect(error({ ...good(), version: 2 })).toContain('请先更新插件');
    expect(error({ ...good(), version: '1' })).toContain('版本号');
    expect(error({ ...good(), data: null })).toContain('缺少数据');

    const edit = (change: (file: ReturnType<typeof good>) => void) => { const file = good(); change(file); return error(file); };
    expect(edit((f) => { delete f.data.profile; })).toContain('缺少个人资料');
    expect(edit((f) => { f.data.profile.fields = {}; })).toContain('fields');
    expect(edit((f) => { f.data.profile.resumes.zh = { text: 123 }; })).toContain('中文简历不完整');
    expect(edit((f) => { f.data.profile.resumes.fr = f.data.profile.resumes.zh; })).toContain('fr');
    expect(edit((f) => { f.data.profile.fields[0].value = 1; })).toContain('简历内容不完整');
    expect(edit((f) => { f.data.profile.deepNotes[0].items = 'x'; })).toContain('深度履历不完整');
    expect(edit((f) => { f.data.packs = {}; })).toContain('缺少岗位列表');
    expect(edit((f) => { delete f.data.packs[0].jd.text; })).toContain('第 1 个岗位');
    expect(edit((f) => { f.data.packs[0].interviewNotes = [{ id: 'x', kind: 'jd', lang: 'zh', text: '' }]; })).toContain('面经');
    expect(edit((f) => { delete f.data.packs[0].confirmedFindings; })).toContain('检查结果');
    expect(edit((f) => { f.data.packs.push(f.data.packs[0]); })).toContain('第 2 个岗位和前面的重复了');
    expect(error(good())).toBeNull();
  });
});
