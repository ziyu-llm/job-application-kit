// 第 4 轮：engine.buildInterviewPack（面试准备包）。规则写在 src/contracts/engine.ts 的注释里，这里是它的验收。
// 红线：每道题都要有依据（程序核对，对不上的整道丢掉）；参考回答过三层诚实检查。
// 模型是假的，不花钱：按请求里的输出格式分辨是「出题」「写回答」还是「第 ③ 层检查」，所以不依赖调用的先后顺序（写回答的几批可以并行）。
// 人、公司、面经全部虚构。
import { describe, expect, it, vi } from 'vitest';
import { createEngine } from '../../src/engine';
import { isFallbackOutline, 
  answerVersions,
  type Profile,
  type ProfileField,
  type Source,
  INTERVIEW_ANSWER_BATCH,
  INTERVIEW_ANSWER_RULES,
  INTERVIEW_HONESTY_RULES,
  INTERVIEW_MAX_QUESTIONS,
  INTERVIEW_QUESTION_RULES,
  NoResumeError,
  interviewProjects,
  interviewSources,
  sourceId,
} from '../../src/contracts';
import { algo } from '../fixtures/personas/algo';

// ---------- 资料 ----------

const field = (section: ProfileField['section'], index: number, key: string, value: string, lang: 'zh' | 'en' = 'zh'): ProfileField =>
  ({ id: `${lang}.${section}.${index}.${key}`, section, index, key, value, lang, quote: value });
const profile: Profile = {
  ...algo,
  fields: [
    ...algo.fields,
    field('experience', 0, 'company', '星图科技'),
    field('experience', 0, 'title', 'NLP 算法实习生'),
    field('project', 0, 'name', '基于 RAG 的课程问答助手'),
    field('project', 1, 'name', 'LoRA 微调法律文本摘要模型'),
    field('experience', 0, 'company', 'Xingtu Technology', 'en'),
  ],
};

const JD_LINE_1 = '负责客服场景的意图识别模型训练和评测';
const jd: Source = {
  id: sourceId.jd('p1'), kind: 'jd', lang: 'zh', url: 'https://example.com/jobs/1',
  text: `岗位职责\n1. ${JD_LINE_1}\n2. 熟悉 PyTorch，有大模型微调经验优先\n3. 有 Spark 大规模数据处理经验优先`,
};
const NOTE_LINE = '数据是怎么清洗的？去重阈值怎么定？';
const note1: Source = {
  id: sourceId.interviewNote('p1', 'n1'), kind: 'interview_note', lang: 'zh', url: 'https://example.com/note/1',
  text: `青禾智能 NLP 算法岗 一面\n1. 自我介绍\n2. ${NOTE_LINE}\n3. 讲一下 LoRA 的原理，为什么能减少显存？`,
};
const note2: Source = {
  id: sourceId.interviewNote('p1', 'n2'), kind: 'interview_note', lang: 'zh',
  text: '青禾智能 二面\n1. RAG 检索效果不好时从哪几个方向排查？',
};
const GAP = '没有 Spark 大规模数据处理经验';
const gaps = [GAP, '没有线上服务经验'];
const RESUME_LINE = '负责搭建标注数据清洗流程，清洗并去重 1.2 万条客服对话样本';

// ---------- 假模型 ----------

type Req = { system: string; prompt: string; schema: { properties?: Record<string, unknown> } };
type RawQuestion = { question: string; type: string; basis: { kind: string; sourceId: string | null; quote: string }; outline: string[] };
type RawSentence = { text: string; kind: string; citations: { sourceId: string; quote: string }[]; placeholder: string | null };
type PromptQuestion = { id: string; question: string; basis: unknown; outline: string[] };

const reply = (value: unknown) => ({ stop_reason: 'end_turn' as const, content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) }] });
const kindOf = (request: Req) => {
  const keys = Object.keys(request.schema.properties ?? {});
  return keys.includes('questions') ? 'questions' : keys.includes('answers') ? 'answers' : keys.includes('problems') ? 'check' : 'other';
};

/**
 * 任务单 14 起写回答的输出是 { questionId, versions: [{ experience, outline, sentences }] }。
 * 只测一版的用例写起来短一点：只给 sentences 的那一项，当成没写用的经历、没写思路的一版
 */
function oneVersion(output: unknown): unknown {
  const answers = (output as { answers?: unknown })?.answers;
  if (!Array.isArray(answers)) return output;
  return { answers: answers.map((item: Record<string, unknown>) => ('sentences' in item && !('versions' in item)
    ? { questionId: item.questionId, versions: [{ experience: null, outline: [], sentences: item.sentences }] }
    : item)) };
}

function fakeModel(script: {
  questions?: unknown;
  drillDowns?: unknown;
  /** 这一批题怎么答；默认每道题一句通用知识 */
  answers?: (batch: PromptQuestion[]) => unknown;
  problems?: unknown;
}) {
  const calls: { kind: string; system: string; prompt: Record<string, unknown> }[] = [];
  const model = vi.fn(async (request: Req) => {
    const kind = kindOf(request);
    const prompt = JSON.parse(request.prompt) as Record<string, unknown>;
    calls.push({ kind, system: request.system, prompt });
    if (kind === 'questions') return reply({ questions: script.questions ?? [], drillDowns: script.drillDowns ?? [] });
    if (kind === 'answers') {
      const batch = prompt.questions as PromptQuestion[];
      return reply(oneVersion(script.answers ? script.answers(batch) : {
        answers: batch.map((q) => ({ questionId: q.id, sentences: [general(`关于「${q.question}」的通用思路。`)] })),
      }));
    }
    if (kind === 'check') return reply({ problems: script.problems ?? [] });
    throw new Error(`假模型不认识这次请求的输出格式：${Object.keys(request.schema.properties ?? {}).join(',')}`);
  });
  const of = (kind: string) => calls.filter((call) => call.kind === kind);
  return { model, calls, of };
}

const run = (script: Parameters<typeof fakeModel>[0], input: Partial<{ notes: Source[]; gaps: string[]; profile: Profile; lang: 'zh' | 'en' }> = {}) => {
  const fake = fakeModel(script);
  const result = createEngine({ apiKey: '' }, { model: fake.model as never }).buildInterviewPack({
    jd, notes: input.notes ?? [note1, note2], gaps: input.gaps ?? gaps, profile: input.profile ?? profile, lang: input.lang ?? 'zh',
  });
  return { ...fake, result };
};

const q = (question: string, kind: string, sid: string | null, quote: string, outline: string[] = ['先讲背景', '再讲做法'], type = kind === 'gap' ? 'gap' : 'basics'): RawQuestion =>
  ({ question, type, basis: { kind, sourceId: sid, quote }, outline });
const fact = (text: string, sid: string, quote: string): RawSentence => ({ text, kind: 'fact', citations: [{ sourceId: sid, quote }], placeholder: null });
const general = (text: string): RawSentence => ({ text, kind: 'general', citations: [], placeholder: null });
const jdQuestions = (n: number) => Array.from({ length: n }, (_, i) => q(`第 ${i + 1} 题：讲讲意图识别的评测`, 'jd', jd.id, JD_LINE_1));

// ---------- 出题：每道题都要有依据 ----------

describe('出题：依据逐条核对，对不上的整道丢掉', () => {
  const questions = [
    // 留下：面经。模型抄的时候问号成了半角、中间多了空格，定位到以后换回原文那一段
    q('你的数据是怎么清洗的？', 'interview_note', note1.id, '数据是怎么清洗的?  去重阈值怎么定?', ['先讲数据来源', '  ', '再讲去重']),
    // 留下：岗位描述
    q('讲讲你做过的意图识别模型评测', 'jd', jd.id, JD_LINE_1),
    // 留下：差距，quote 前后多了空白
    q('你没有 Spark 经验，怎么看？', 'gap', null, `  ${GAP}\n`),
    // 以下都丢掉
    q('讲讲你带团队的经历', 'jd', jd.id, '有团队管理经验优先'), // 岗位描述里没有这句
    q('讲讲 Transformer', 'interview_note', 'interview:p1:n9', '讲一下 Transformer'), // 没有这篇面经
    q('讲讲 LoRA', 'jd', note1.id, '讲一下 LoRA 的原理，为什么能减少显存？'), // 说是岗位描述，id 却是面经的
    q('RAG 怎么排查', 'interview_note', note1.id, 'RAG 检索效果不好时从哪几个方向排查？'), // 这句在第二篇里，不在它填的这一篇里
    q('你没有论文，怎么看？', 'gap', null, '没有顶会论文'), // gaps 里没有这条
    q('你没有线上经验，怎么看？', 'gap', jd.id, '没有线上服务经验'), // 差距的 sourceId 必须是 null
    q('   ', 'jd', jd.id, JD_LINE_1), // 题目是空的
    { question: '格式不对的一道', basis: { kind: 'jd', sourceId: jd.id, quote: JD_LINE_1 } }, // 缺 outline
    q('依据种类不认识', 'resume', 'resume:zh', RESUME_LINE),
    // v0.2 起每道题要带类型（任务单 05）：类型不在四种里、或者没给类型，和别的格式错误一样整道丢掉
    q('类型不认识', 'jd', jd.id, JD_LINE_1, undefined, '通用题'),
    { question: '没给类型', basis: { kind: 'jd', sourceId: jd.id, quote: JD_LINE_1 }, outline: ['先讲背景'] },
  ];

  it('只留有依据、带类型的 3 道，其余 11 道计入 dropped；依据换成原文那一段；id 是 q1、q2、q3；类型照模型给的存', async () => {
    const { result } = run({ questions });
    const { interviewPack, dropped } = await result;
    expect(dropped).toBe(11);
    expect(interviewPack.questions.map(({ id, question, type, basis, outline }) => ({ id, question, type, basis, outline }))).toEqual([
      { id: 'q1', question: '你的数据是怎么清洗的？', type: 'basics', basis: { kind: 'interview_note', sourceId: note1.id, quote: NOTE_LINE }, outline: ['先讲数据来源', '再讲去重'] },
      { id: 'q2', question: '讲讲你做过的意图识别模型评测', type: 'basics', basis: { kind: 'jd', sourceId: jd.id, quote: JD_LINE_1 }, outline: ['先讲背景', '再讲做法'] },
      { id: 'q3', question: '你没有 Spark 经验，怎么看？', type: 'gap', basis: { kind: 'gap', sourceId: null, quote: GAP }, outline: ['先讲背景', '再讲做法'] },
    ]);
  });

  it('四种类型都收；出题规则里写明四种类型', async () => {
    const typed = ['project', 'basics', 'behavior', 'gap'].map((type, i) => q(`第 ${i + 1} 题`, 'jd', jd.id, JD_LINE_1, undefined, type));
    const { interviewPack, dropped } = await run({ questions: typed }).result;
    expect(dropped).toBe(0);
    expect(interviewPack.questions.map((x) => x.type)).toEqual(['project', 'basics', 'behavior', 'gap']);
    for (const label of ['项目深挖', '技术基础', '行为题', '你的短板']) expect(INTERVIEW_QUESTION_RULES).toContain(label);
  });

  it('准备包记下语言、生成时间和用到的面经', async () => {
    const before = Date.now();
    const { interviewPack } = await run({ questions }).result;
    expect(interviewPack.lang).toBe('zh');
    expect(interviewPack.noteIds).toEqual([note1.id, note2.id]);
    expect(Date.parse(interviewPack.createdAt)).toBeGreaterThanOrEqual(before - 1000);
  });

  it('没收面经、没有差距：照样能生成，只留岗位描述的题', async () => {
    const { result, of } = run({ questions }, { notes: [], gaps: [] });
    const { interviewPack, dropped } = await result;
    expect(interviewPack.questions.map((x) => x.basis.kind)).toEqual(['jd']);
    expect(interviewPack.noteIds).toEqual([]);
    expect(dropped).toBe(13);
    expect(of('questions')[0]!.prompt.notes).toEqual([]);
    expect(of('questions')[0]!.prompt.gaps).toEqual([]);
  });

  it(`合格的题超过 ${INTERVIEW_MAX_QUESTIONS} 道：只留前 ${INTERVIEW_MAX_QUESTIONS} 道，多出来的不算 dropped`, async () => {
    const { result } = run({ questions: jdQuestions(INTERVIEW_MAX_QUESTIONS + 3) });
    const { interviewPack, dropped } = await result;
    expect(interviewPack.questions).toHaveLength(INTERVIEW_MAX_QUESTIONS);
    expect(interviewPack.questions.at(-1)).toMatchObject({ id: `q${INTERVIEW_MAX_QUESTIONS}`, question: `第 ${INTERVIEW_MAX_QUESTIONS} 题：讲讲意图识别的评测` });
    expect(dropped).toBe(0);
  });

  it('出题那次调用：规则原样放进 system，prompt 里是语言、岗位描述、面经、差距、项目列表、用户资料', async () => {
    const { result, of } = run({ questions });
    await result;
    expect(of('questions')).toHaveLength(1);
    const call = of('questions')[0]!;
    expect(call.system).toContain(INTERVIEW_QUESTION_RULES);
    expect(call.prompt.lang).toBe('zh');
    expect(call.prompt.jd).toEqual(jd);
    expect(call.prompt.notes).toEqual([note1, note2]);
    expect(call.prompt.gaps).toEqual(gaps);
    expect(call.prompt.projects).toEqual(interviewProjects(profile, 'zh'));
    expect(call.prompt.sources).toEqual(interviewSources(profile, 'zh').sources);
  });
});

// ---------- 追问链 ----------

describe('追问链：项目和出处都要对得上', () => {
  const chain = ['去重是怎么做的？', '阈值是怎么定的？', '数据量大十倍还行吗？'];
  const d = (projectId: string, sid: string, quote: string, c: unknown = chain) => ({ projectId, sourceId: sid, quote, chain: c });
  const drillDowns = [
    d('experience.0', 'resume:zh', '清洗并去重  1.2 万条客服对话样本'), // 留下：多了一个空格，换回原文
    d('experience.0', 'resume:zh', '整理 bad case 共 300 余条'), // 同一个项目只留第一条
    d('project.9', 'resume:zh', RESUME_LINE), // 没有这个项目
    d('project.0', jd.id, JD_LINE_1), // 出处必须是用户资料，岗位描述不行
    d('project.0', 'resume:zh', '检索 Top-5 命中率达到 99%'), // 原文里没有
    d('project.0', 'resume:zh', '检索 Top-5 命中率达到 78%', ['只有两层', '第二层']),
    d('project.0', 'resume:zh', '检索 Top-5 命中率达到 78%', ['一', '  ', '三']),
    d('project.0', 'resume:zh', '检索 Top-5 命中率达到 78%', ['一', '二', '三', '四']),
    d('project.1', 'deep:lora-legal:i1', '用 LoRA 微调 Qwen-7B'), // 留下：出处是深度履历
    { projectId: 'project.0', sourceId: 'resume:zh', quote: '检索 Top-5 命中率达到 78%' }, // 缺 chain
  ];

  it('留下 2 条；项目标题用资料里的，不用模型给的；丢掉的不计入 dropped', async () => {
    const { interviewPack, dropped } = await run({ questions: jdQuestions(1), drillDowns }).result;
    expect(interviewPack.drillDowns).toEqual([
      { projectId: 'experience.0', projectTitle: '星图科技 NLP 算法实习生', basis: { sourceId: 'resume:zh', quote: '清洗并去重 1.2 万条客服对话样本' }, chain },
      { projectId: 'project.1', projectTitle: 'LoRA 微调法律文本摘要模型', basis: { sourceId: 'deep:lora-legal:i1', quote: '用 LoRA 微调 Qwen-7B' }, chain },
    ]);
    expect(dropped).toBe(0);
  });
});

// ---------- 写回答 ----------

describe('写参考回答：每 3 道题一批', () => {
  it(`12 道题：出题 1 次 + 写回答 4 次 + 第 ③ 层检查 1 次；每批只带自己的题`, async () => {
    const { result, of, model } = run({
      questions: jdQuestions(12),
      answers: (batch) => ({ answers: batch.map((x) => ({ questionId: x.id, sentences: [fact('实习时我搭了标注数据的清洗流程。', 'resume:zh', RESUME_LINE)] })) }),
    });
    const { interviewPack } = await result;
    expect(of('questions')).toHaveLength(1);
    expect(of('answers')).toHaveLength(Math.ceil(12 / INTERVIEW_ANSWER_BATCH));
    expect(of('check')).toHaveLength(1);
    expect(model).toHaveBeenCalledTimes(6);
    const batches = of('answers').map((call) => (call.prompt.questions as PromptQuestion[]).map((x) => x.id)).sort((a, b) => Number(a[0]!.slice(1)) - Number(b[0]!.slice(1)));
    expect(batches).toEqual([['q1', 'q2', 'q3'], ['q4', 'q5', 'q6'], ['q7', 'q8', 'q9'], ['q10', 'q11', 'q12']]);
    expect(interviewPack.questions.map((x) => x.versions![0]!.answer.map((s) => s.id))).toEqual(Array.from({ length: 12 }, (_, i) => [`prep:q${i + 1}:v1:a1`]));
  });

  it(`${INTERVIEW_MAX_QUESTIONS} 道题一共 9 次调用`, async () => {
    const { result, model } = run({
      questions: jdQuestions(INTERVIEW_MAX_QUESTIONS),
      answers: (batch) => ({ answers: batch.map((x) => ({ questionId: x.id, sentences: [fact('实习时我搭了标注数据的清洗流程。', 'resume:zh', RESUME_LINE)] })) }),
    });
    await result;
    expect(model).toHaveBeenCalledTimes(9);
  });

  it('写回答那次调用：两段规则原样放进 system；prompt 里有岗位描述、用户资料和这批题，不带面经原文', async () => {
    const { result, of } = run({ questions: [q('你的数据是怎么清洗的？', 'interview_note', note1.id, NOTE_LINE)] });
    await result;
    const call = of('answers')[0]!;
    expect(call.system).toContain(INTERVIEW_HONESTY_RULES);
    expect(call.system).toContain(INTERVIEW_ANSWER_RULES);
    expect(call.prompt.lang).toBe('zh');
    expect(call.prompt.jd).toEqual(jd);
    expect(call.prompt.sources).toEqual(interviewSources(profile, 'zh').sources);
    expect(call.prompt.questions).toEqual([
      { id: 'q1', question: '你的数据是怎么清洗的？', type: 'basics', basis: { kind: 'interview_note', sourceId: note1.id, quote: NOTE_LINE }, outline: ['先讲背景', '再讲做法'] },
    ]);
    expect(call.prompt.notes).toBeUndefined();
    expect(JSON.stringify(call.prompt)).not.toContain('青禾智能 NLP 算法岗 一面');
  });

  it('句子 id 按留下来的顺序编；不合格的句子只丢那一句；不认识的题、重复的题忽略；没拿到回答的题没有 versions', async () => {
    const { result } = run({
      questions: [q('你的数据是怎么清洗的？', 'interview_note', note1.id, NOTE_LINE), q('讲讲意图识别评测', 'jd', jd.id, JD_LINE_1), q('你没有 Spark 经验，怎么看？', 'gap', null, GAP)],
      answers: () => ({
        answers: [
          { questionId: 'q1', sentences: [
            fact('实习时我搭了标注数据的清洗流程，清洗并去重了 1.2 万条客服对话。', 'resume:zh', RESUME_LINE),
            { text: '这句没有 kind', citations: [], placeholder: null },
            { ...general('   ') },
            general('去重常用编辑距离或向量相似度。'),
          ] },
          { questionId: 'q9', sentences: [general('不认识的题。')] },
          { questionId: 'q1', sentences: [general('重复的一份，不用。')] },
          { questionId: 'q3', sentences: [
            { text: '我没有用过 Spark。', kind: 'gap', citations: [], placeholder: null },
            { text: '【填：打算怎么补 Spark 这一块】', kind: 'fact', citations: [], placeholder: '打算怎么补 Spark 这一块' },
          ] },
        ],
      }),
    });
    const { interviewPack, findings } = await result;
    const [q1, q2, q3] = interviewPack.questions;
    expect(q1!.versions![0]!.answer.map((s) => [s.id, s.kind, s.text])).toEqual([
      ['prep:q1:v1:a1', 'fact', '实习时我搭了标注数据的清洗流程，清洗并去重了 1.2 万条客服对话。'],
      ['prep:q1:v1:a2', 'general', '去重常用编辑距离或向量相似度。'],
    ]);
    expect(q2!.versions).toBeUndefined();
    expect(q2!.answer).toEqual([]);
    expect(q3!.versions![0]!.answer).toEqual([
      { id: 'prep:q3:v1:a1', text: '我没有用过 Spark。', kind: 'gap', citations: [], placeholder: null },
      { id: 'prep:q3:v1:a2', text: '【填：打算怎么补 Spark 这一块】', kind: 'fact', citations: [], placeholder: '打算怎么补 Spark 这一块' },
    ]);
    // 承认差距的句子和留空的句子都不该被拦
    expect(findings).toEqual([]);
  });
});

// ---------- 几版回答（v0.2 任务单 14） ----------

describe('几版回答：项目深挖、行为题有几段能用的经历就给几版', () => {
  const CLEAN = '标注数据清洗流程是我一个人搭的';
  const RAG = '我负责文档切分和向量检索';
  const LORA = '在单张 24G 显卡上用 LoRA 微调 Qwen-7B';
  const exp = (text: string, sid: string, quote: string) => ({ text, citations: [{ sourceId: sid, quote }] });
  const version = (experience: unknown, label: string) => ({
    experience,
    outline: [general('先交代背景'), fact(`讲${label}里具体做了什么`, 'resume:zh', RESUME_LINE)],
    sentences: [general(`${label}的第一句。`), fact(`${label}的第二句。`, 'resume:zh', RESUME_LINE)],
  });
  const vClean = version(exp('用星图实习里搭清洗流程那件事', 'deep:xingtu:i2', CLEAN), '清洗');
  const vRag = version(exp('用 RAG 课程助手里做检索那部分', 'deep:rag-course:i2', RAG), '检索');
  const vLora = version(exp('用 LoRA 微调法律摘要的个人项目', 'deep:lora-legal:i1', LORA), '微调');
  const typed = (type: string) => q(`一道${type}题`, 'jd', jd.id, JD_LINE_1, ['先讲背景', '再讲做法'], type);
  const answering = (versions: Record<string, unknown[]>) => (batch: PromptQuestion[]) =>
    ({ answers: batch.map((x) => ({ questionId: x.id, versions: versions[x.id] ?? [] })) });

  it('项目深挖有 2 段不同的经历：给 2 版；每版有用的经历（当关于你的话）、自己的思路和回答；id 按版分开、互不重复', async () => {
    const { result, of } = run({ questions: [typed('project')], answers: answering({ q1: [vClean, vRag] }) });
    const { interviewPack } = await result;
    const versions = interviewPack.questions[0]!.versions!;
    expect(versions).toHaveLength(2);
    expect(versions[0]!.experience).toEqual({
      id: 'prep:q1:v1:e', text: '用星图实习里搭清洗流程那件事', kind: 'fact',
      citations: [{ sourceId: 'deep:xingtu:i2', quote: CLEAN }], placeholder: null,
    });
    expect(versions[1]!.experience?.text).toBe('用 RAG 课程助手里做检索那部分');
    expect(versions.map((v) => v.outline.map((s) => s.id))).toEqual([['prep:q1:v1:o1', 'prep:q1:v1:o2'], ['prep:q1:v2:o1', 'prep:q1:v2:o2']]);
    expect(versions[1]!.outline.map((s) => [s.kind, s.text])).toEqual([['general', '先交代背景'], ['fact', '讲检索里具体做了什么']]);
    expect(versions.map((v) => v.answer.map((s) => s.id))).toEqual([['prep:q1:v1:a1', 'prep:q1:v1:a2'], ['prep:q1:v2:a1', 'prep:q1:v2:a2']]);
    expect(interviewPack.questions[0]!.answer).toEqual([]);
    // 写回答那次带上题目类型，规则里写明哪些题能多版、最多几版、不硬凑
    expect((of('answers')[0]!.prompt.questions as { type: string }[])[0]!.type).toBe('project');
    for (const words of ['project', 'behavior', '最多 3 版', '不要硬凑', 'experience', '逐字复制']) expect(INTERVIEW_ANSWER_RULES).toContain(words);
    // 所有版本的句子（用的经历、思路里的 fact、回答里的 fact）合在一起，只查 1 次
    expect(of('check')).toHaveLength(1);
    const sent = (of('check')[0]!.prompt.sentences as { sentenceId: string }[]).map((x) => x.sentenceId);
    expect(sent).toEqual(['prep:q1:v1:e', 'prep:q1:v1:o2', 'prep:q1:v1:a2', 'prep:q1:v2:e', 'prep:q1:v2:o2', 'prep:q1:v2:a2']);
  });

  it('行为题最多 3 版；第 2 段其实是同一段经历（引的原文一样）、或者没写用的经历的，不算一版；只有 1 段时就是 1 版', async () => {
    const sameAgain = version(exp('换个说法：用星图实习里的数据清洗', 'deep:xingtu:i2', ` ${CLEAN} `), '重复');
    const noExperience = version(null, '没写经历');
    const { result } = run({
      questions: [typed('behavior'), typed('project'), typed('behavior')],
      answers: answering({ q1: [vClean, sameAgain, noExperience, vRag, vLora, version(exp('第四段', 'resume:zh', RESUME_LINE), '第四')], q2: [vClean, sameAgain, noExperience], q3: [vRag] }),
    });
    const { interviewPack } = await result;
    const texts = (i: number) => interviewPack.questions[i]!.versions!.map((v) => v.experience?.text);
    expect(texts(0)).toEqual(['用星图实习里搭清洗流程那件事', '用 RAG 课程助手里做检索那部分', '用 LoRA 微调法律摘要的个人项目']);
    // 跳过的版本不占号：第 2 版的 id 是 v2
    expect(interviewPack.questions[0]!.versions![1]!.experience?.id).toBe('prep:q1:v2:e');
    expect(texts(1)).toEqual(['用星图实习里搭清洗流程那件事']);
    expect(texts(2)).toEqual(['用 RAG 课程助手里做检索那部分']);
  });

  it('技术基础、你的短板只给 1 版；追问链不受影响', async () => {
    const { result } = run({
      questions: [typed('basics'), typed('gap'), typed('project')],
      answers: answering({ q1: [version(null, '原理'), vRag], q2: [vClean, vRag], q3: [vClean, vRag] }),
    });
    const { interviewPack } = await result;
    expect(interviewPack.questions.map((x) => x.versions!.length)).toEqual([1, 1, 2]);
    expect(interviewPack.questions[0]!.versions![0]!.experience).toBeNull();
  });

  it('用的经历没有出处、只引了岗位描述：直接按编造拦下，不送第 ③ 层；出处对不上原文：第 ① 层拦下', async () => {
    const { result, of } = run({
      questions: [typed('project')],
      answers: answering({ q1: [
        version({ text: '用星图实习里搭清洗流程那件事', citations: [] }, '没出处'),
        version(exp('用意图识别评测那段经历', jd.id, JD_LINE_1), '引岗位描述'),
        version(exp('用 LoRA 微调法律摘要的个人项目', 'deep:lora-legal:i1', '在 8 张显卡上训练了一个月'), '对不上'),
      ] }),
    });
    const { interviewPack, findings } = await result;
    expect(interviewPack.questions[0]!.versions).toHaveLength(3);
    expect(findings.filter((f) => f.sentenceId.endsWith(':e')).map((f) => [f.sentenceId, f.layer, f.type])).toEqual([
      ['prep:q1:v1:e', 1, 'missing_citation'],
      ['prep:q1:v2:e', 1, 'missing_citation'],
      ['prep:q1:v3:e', 1, 'fake_quote'],
    ]);
    const sent = (of('check')[0]!.prompt.sentences as { sentenceId: string }[]).map((x) => x.sentenceId);
    expect(sent.filter((id) => id.endsWith(':e'))).toEqual([]);
  });

  it('思路里点名具体事的那条照样查出处：对不上的拦下，被拦的 id 指向那一版的那一条', async () => {
    const bad = { ...vRag, outline: [general('先交代背景'), fact('讲检索命中率做到 95% 的过程', 'deep:rag-course:i2', '最后 Top-5 命中率 95%')] };
    const { result } = run({ questions: [typed('project')], answers: answering({ q1: [vClean, bad] }) });
    const { findings } = await result;
    expect(findings.map((f) => [f.sentenceId, f.layer, f.type])).toEqual([['prep:q1:v2:o2', 1, 'fake_quote']]);
  });

  it('某一版格式不对只丢那一版；一版都没留下就当这道题没有回答', async () => {
    const { result } = run({
      questions: [typed('project'), typed('project')],
      answers: answering({ q1: [{ experience: null, sentences: [] }, vRag], q2: [{ experience: null, outline: [], sentences: [] }] }),
    });
    const { interviewPack } = await result;
    expect(interviewPack.questions[0]!.versions!.map((v) => v.experience?.text)).toEqual(['用 RAG 课程助手里做检索那部分']);
    expect(interviewPack.questions[0]!.versions![0]!.experience?.id).toBe('prep:q1:v1:e');
    expect(interviewPack.questions[1]!.versions).toBeUndefined();
  });
});

describe('几版回答：v0.2 整体审查补的', () => {
  const deepExp = (text: string, sid: string, quote: string) => ({ text, citations: [{ sourceId: sid, quote }] });
  const CLEAN = '标注数据清洗流程是我一个人搭的';
  const item = profile.deepNotes.flatMap((note) => note.items.map((x) => ({ id: `deep:${note.id}:${x.id}`, text: x.text }))).find((x) => x.id === 'deep:xingtu:i2')!;
  const one = (versions: unknown[], outline = ['先讲背景'], problems: unknown[] = []) => run({
    questions: [q('讲一段经历', 'jd', jd.id, JD_LINE_1, outline, 'behavior')],
    answers: () => ({ answers: [{ questionId: 'q1', versions }] }), problems,
  }).result;

  it('空版本不占用经历：后面写完整的那版留下', async () => {
    const experience = deepExp('搭清洗流程那件事', 'deep:xingtu:i2', CLEAN);
    const { interviewPack } = await one([{ experience, outline: [], sentences: [] }, { experience, outline: [general('先交代背景')], sentences: [general('完整的回答。')] }]);
    expect(interviewPack.questions[0]!.versions!.map((v) => v.answer.map((s) => s.text))).toEqual([['完整的回答。']]);
  });

  it('两版引了深度履历同一条里的两句话：是同一件事，只留一版', async () => {
    const other = item.text.replace(CLEAN, '').split(/[，。；]/).map((x) => x.trim()).find((x) => x.length > 4)!;
    const full = (quote: string) => ({ experience: deepExp('清洗那件事', item.id, quote), outline: [general('先交代背景')], sentences: [general('回答。')] });
    const { interviewPack } = await one([full(CLEAN), full(other)]);
    expect(interviewPack.questions[0]!.versions).toHaveLength(1);
  });

  it.each([
    ['那一版没写思路', [{ experience: null, outline: [], sentences: [general('回答。')] }]],
    ['一版回答都没有', []],
  ])('%s，顶上去的出题思路里写了没出处的经历：照样拦下，能对到界面显示的那一条', async (_, versions) => {
    const { interviewPack, findings } = await one(versions, ['先讲背景', '我在实习时做过上线，把延迟降低了 30%'],
      [{ sentenceId: 'prep:q1:o2', type: 'missing_citation', reason: '没有出处' }]);
    const shown = answerVersions(interviewPack.questions[0]!)[0]!.outline;
    expect(shown[1]!.text).toContain('延迟');
    expect([...new Set(findings.map((f) => f.sentenceId))]).toEqual([shown[1]!.id]);
  });
});

// ---------- 诚实检查 ----------

describe('参考回答过三层诚实检查', () => {
  const questions = [q('你的数据是怎么清洗的？', 'interview_note', note1.id, NOTE_LINE), q('讲讲意图识别评测', 'jd', jd.id, JD_LINE_1)];

  // v0.2 起（任务单 02）：② 只怀疑，连同怀疑送给 ③，拦不拦由 ③ 定
  it('第 ② 层怀疑编的数字，交给第 ③ 层定；所有题合在一起只查 1 次', async () => {
    const { result, of } = run({
      questions,
      answers: () => ({
        answers: [
          { questionId: 'q1', sentences: [
            fact('实习时我搭了标注数据的清洗流程，清洗并去重了 1.2 万条客服对话。', 'resume:zh', RESUME_LINE),
            fact('最后一共清洗了 5 万条样本。', 'resume:zh', RESUME_LINE),
            general('LoRA 的做法是冻结原模型的权重，只训练两个低秩矩阵。'),
          ] },
          { questionId: 'q2', sentences: [fact('意图分类模型的优化我参与了数据和微调实验部分。', 'deep:xingtu:i1', '我参与了其中的数据和微调实验部分')] },
        ],
      }),
      problems: [
        { sentenceId: 'prep:q1:v1:a2', type: 'number', reason: '原文是 1.2 万条，这里写成 5 万条' },
        { sentenceId: 'prep:q2:v1:a1', type: 'role_upgrade', reason: '原文只说参与了数据和实验部分' },
      ],
    });
    const { findings } = await result;
    expect(findings.map((f) => [f.sentenceId, f.layer, f.type])).toEqual([
      ['prep:q1:v1:a2', 3, 'number'],
      ['prep:q2:v1:a1', 3, 'role_upgrade'],
    ]);
    expect(of('check')).toHaveLength(1);
    // 交给第 ③ 层的：有出处的句子，第 ② 层怀疑的那句带着怀疑；没被怀疑的通用知识不送
    const sent = of('check')[0]!.prompt.sentences as { sentenceId: string; suspicions: { type: string }[] }[];
    // 顶上的出题思路（prep:q1:o1 这种）种类是程序标的，也一起送
    expect(sent.map((item) => item.sentenceId).filter(isFallbackOutline)).toContain('prep:q1:o1');
    expect(sent.map((item) => item.sentenceId).filter((id) => !isFallbackOutline(id))).toEqual(['prep:q1:v1:a1', 'prep:q1:v1:a2', 'prep:q2:v1:a1']);
    expect(sent.filter((item) => !isFallbackOutline(item.sentenceId)).map((item) => item.suspicions.map((x) => x.type))).toEqual([[], ['number'], []]);
  });

  it('英文准备包：可以引用中文深度履历；引用中文简历、引用面经都算「资料不存在」', async () => {
    const { result, of } = run({
      questions,
      answers: () => ({
        answers: [{ questionId: 'q1', sentences: [
          fact('I built the data cleaning pipeline for annotation on my own.', 'deep:xingtu:i2', '标注数据清洗流程是我一个人搭的'),
          fact('I cleaned and deduplicated 12,000 customer-service dialogue samples.', 'resume:en', 'cleaning and deduplicating 12,000 customer-service dialogue samples'),
          fact('I cleaned and deduplicated the dialogue samples.', 'resume:zh', '清洗并去重 1.2 万条客服对话样本'),
          fact('I cleaned the data.', note1.id, '数据是怎么清洗的？'),
        ] }],
      }),
    }, { lang: 'en' });
    const { interviewPack, findings } = await result;
    expect(interviewPack.lang).toBe('en');
    expect(findings.map((f) => [f.sentenceId, f.type])).toEqual([['prep:q1:v1:a3', 'fake_quote'], ['prep:q1:v1:a4', 'fake_quote']]);
    expect(of('questions')[0]!.prompt.sources).toEqual(interviewSources(profile, 'en').sources);
    expect(of('questions')[0]!.prompt.projects).toEqual([{ id: 'experience.0', title: 'Xingtu Technology' }]);
  });

  it('按面试回答的口径查：讲思路的「我会……」不送 ③，混进去的「我做过」被怀疑、交给 ③ 定', async () => {
    const { result, of } = run({
      questions,
      answers: () => ({
        answers: [{ questionId: 'q1', sentences: [
          general('我会先定位问题出在哪一环：单独评测检索的命中率，再看最终回答质量。'),
          general('实现时先把 logits 除以温度，再做普通的 softmax。'),
          general('我在星图科技实习时就是这么做的。'),
        ] }],
      }),
      problems: [{ sentenceId: 'prep:q1:v1:a3', type: 'missing_citation', reason: '在说自己实习时做过，但没有出处' }],
    });
    const { findings } = await result;
    expect(findings.map((f) => [f.sentenceId, f.layer, f.type])).toEqual([['prep:q1:v1:a3', 3, 'missing_citation']]);
    const sent = of('check')[0]!.prompt.sentences as { sentenceId: string; suspicions: { type: string }[] }[];
    expect(sent.filter((item) => !isFallbackOutline(item.sentenceId)).map((item) => [item.sentenceId, item.suspicions.map((x) => x.type)])).toEqual([['prep:q1:v1:a3', ['missing_citation']]]);
  });

  it('第 ② 层怀疑、第 ③ 层判没问题：不拦（v0.1 的误报「两种」被当成数字 2）', async () => {
    const { result, of } = run({
      questions,
      answers: () => ({
        answers: [{ questionId: 'q1', sentences: [
          fact('我负责文档切分和向量检索，比较了按段落切分和固定长度切分两种方式。', 'deep:rag-course:i2', '我负责文档切分和向量检索，比较了按段落切分和固定长度切分'),
        ] }],
      }),
    });
    const { findings } = await result;
    expect(findings).toEqual([]);
    const sent = of('check')[0]!.prompt.sentences as { sentenceId: string; suspicions: { type: string }[] }[];
    expect(sent.filter((item) => !isFallbackOutline(item.sentenceId)).map((item) => [item.sentenceId, item.suspicions.map((x) => x.type)])).toEqual([['prep:q1:v1:a1', ['number']]]);
  });

  it('第 ③ 层那次调用失败：整个函数失败，不交出没查完的内容', async () => {
    const fake = fakeModel({ questions, answers: (batch) => ({ answers: batch.map((x) => ({ questionId: x.id, sentences: [fact('实习时我搭了标注数据的清洗流程。', 'resume:zh', RESUME_LINE)] })) }) });
    const model = vi.fn(async (request: Req) => {
      if (kindOf(request) === 'check') throw new Error('网络断了');
      return fake.model(request);
    });
    await expect(createEngine({ apiKey: '' }, { model: model as never }).buildInterviewPack({ jd, notes: [note1], gaps, profile, lang: 'zh' })).rejects.toThrow('网络断了');
  });
});

// ---------- 出错和边界 ----------

describe('出错和边界', () => {
  it('一份简历都没有：抛 NoResumeError，不调用模型', async () => {
    const { result, model } = run({ questions: jdQuestions(1) }, { profile: { ...profile, resumes: {} } });
    await expect(result).rejects.toBeInstanceOf(NoResumeError);
    expect(model).not.toHaveBeenCalled();
  });

  it('一道合格的题都没有：只有出题那 1 次调用，返回空的题单', async () => {
    const { result, model } = run({ questions: [q('讲讲你带团队的经历', 'jd', jd.id, '有团队管理经验优先')] });
    const { interviewPack, findings, dropped } = await result;
    expect(interviewPack.questions).toEqual([]);
    expect(findings).toEqual([]);
    expect(dropped).toBe(1);
    expect(model).toHaveBeenCalledTimes(1);
  });

  it('回答全是通用知识（没有要送第 ③ 层的句子）：不发检查那次调用', async () => {
    const { result, of } = run({ questions: jdQuestions(2).map((question) => ({ ...question, outline: [] })) });
    const { findings } = await result;
    expect(findings).toEqual([]);
    expect(of('check')).toHaveLength(0);
  });

  it('最外层格式不对：抛「格式不正确」，不交出半份', async () => {
    const message = 'Claude 返回的面试准备包格式不正确，请重试';
    await expect(run({ questions: '不是列表' }).result).rejects.toThrow(message);
    await expect(run({ questions: jdQuestions(1), drillDowns: '不是列表' }).result).rejects.toThrow(message);
    await expect(run({ questions: jdQuestions(1), answers: () => ({ answers: '不是列表' }) }).result).rejects.toThrow(message);
    await expect(run({ questions: jdQuestions(1), answers: () => '这不是 JSON' }).result).rejects.toThrow(message);
    // 12 道题分 4 批，只要有一批坏了就整个失败
    await expect(run({
      questions: jdQuestions(12),
      answers: (batch) => (batch[0]!.id === 'q7' ? { wrong: true } : { answers: batch.map((x) => ({ questionId: x.id, sentences: [general('通用思路。')] })) }),
    }).result).rejects.toThrow(message);
  });
});
