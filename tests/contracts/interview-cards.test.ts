// v0.2 任务单 05：面试准备页的卡片墙按题目类型分组。题目类型由出题时模型给；v0.1 的旧准备包没有类型，读的时候兼容（ADR 0005）。
// 内容全是虚构的。
import { describe, expect, it } from 'vitest';
import {
  basisLine, prepDeck, prepFindingReason, prepGroups, questionGroup, PREP_GROUP_LABELS, QUESTION_TYPE_LABELS, QUESTION_TYPES,
  type CheckFinding, type InterviewPack, type InterviewQuestion,
} from '../../src/contracts';

const question = (id: string, extra: Partial<InterviewQuestion> = {}): InterviewQuestion => ({
  id, question: `题目 ${id}`, basis: { kind: 'jd', sourceId: 'jd:p1', quote: '负责对话模型的训练' }, outline: ['先讲背景'], answer: [], ...extra,
});
const gapBasis = { kind: 'gap' as const, sourceId: null, quote: '没有线上部署经验' };
const pack = (questions: InterviewQuestion[]): InterviewPack => ({
  lang: 'zh', questions, createdAt: '2026-12-10T00:00:00.000Z', noteIds: [],
  drillDowns: [{ projectId: 'project.0', projectTitle: '课程问答助手', basis: { sourceId: 'resume:zh', quote: '负责切分' }, chain: ['一', '二', '三'] }],
});

describe('题目类型', () => {
  it('四种类型，界面叫法照任务单', () => {
    expect(QUESTION_TYPES.map(type => QUESTION_TYPE_LABELS[type])).toEqual(['项目深挖', '技术基础', '行为题', '你的短板']);
    expect(PREP_GROUP_LABELS.other).toBe('其他');
  });

  it('新准备包按模型给的类型分组；组的顺序固定，空组不出现；组内保持准备包里的顺序（最可能被问到的在前）', () => {
    const groups = prepGroups(pack([
      question('q1', { type: 'behavior' }), question('q2', { type: 'basics' }), question('q3', { type: 'project' }),
      question('q4', { type: 'basics' }), question('q5', { type: 'gap', basis: gapBasis }),
    ]));
    expect(groups.map(group => [group.key, group.label, group.questions.map(q => q.id)])).toEqual([
      ['project', '项目深挖', ['q3']], ['basics', '技术基础', ['q2', 'q4']], ['behavior', '行为题', ['q1']], ['gap', '你的短板', ['q5']],
    ]);
  });

  it('新生成的题有类型就用类型，不看依据：依据是差距、类型是技术基础的，进技术基础', () => {
    expect(questionGroup(question('q1', { type: 'basics', basis: gapBasis }))).toBe('basics');
  });

  it('旧准备包（没有类型）：依据是差距的进「你的短板」，其余进「其他」；存着的数据不改', () => {
    const old = pack([question('q1'), question('q2', { basis: gapBasis }), question('q3', { basis: { kind: 'interview_note', sourceId: 'interview:p1:n1', quote: '问了 LoRA' } })]);
    const before = structuredClone(old);
    const groups = prepGroups(Object.freeze(old));
    expect(groups.map(group => [group.label, group.questions.map(q => q.id)])).toEqual([['你的短板', ['q2']], ['其他', ['q1', 'q3']]]);
    expect(old).toEqual(before);
    expect(old.questions.every(q => !('type' in q))).toBe(true);
  });

  it('存着的类型不认识（数据坏了）：按旧数据的规则归组，不报错', () => {
    expect(questionGroup(question('q1', { type: 'trivia' as never }))).toBe('other');
    expect(questionGroup(question('q2', { type: 'trivia' as never, basis: gapBasis }))).toBe('gap');
  });
});

describe('抽认卡的顺序', () => {
  it('「一题一题看」：先按组的顺序排题，最后是项目追问', () => {
    const p = pack([question('q1', { type: 'basics' }), question('q2', { type: 'project' })]);
    expect(prepDeck(p, 'all').map(card => (card.kind === 'question' ? card.question.id : card.drill.projectId))).toEqual(['q2', 'q1', 'project.0']);
  });

  it('「这一组一题一题看」：只有这一组；项目追问组只有追问链', () => {
    const p = pack([question('q1', { type: 'basics' }), question('q2', { type: 'project' }), question('q3', { type: 'basics' })]);
    expect(prepDeck(p, 'basics').map(card => card.kind === 'question' && card.question.id)).toEqual(['q1', 'q3']);
    expect(prepDeck(p, 'drill').map(card => card.kind)).toEqual(['drill']);
    expect(prepDeck(p, 'other')).toEqual([]);
  });
});

describe('依据缩成一行', () => {
  it('写明是哪种依据，原文里的换行和多余空白收成一个空格', () => {
    expect(basisLine({ kind: 'interview_note', sourceId: 'interview:p1:n1', quote: '一面\n  讲一下 LoRA' })).toBe('出自面经：一面 讲一下 LoRA');
    expect(basisLine({ kind: 'jd', sourceId: 'jd:p1', quote: '负责对话模型的训练' })).toBe('岗位描述写了：负责对话模型的训练');
    expect(basisLine(gapBasis)).toBe('匹配度里的差距：没有线上部署经验');
  });
});

describe('被拦下的原因说人话', () => {
  const finding = (reason: string, type: CheckFinding['type'] = 'missing_citation'): CheckFinding => ({ sentenceId: 'prep:q1:1', layer: 2, type, reason });

  it('原因里提到「通用知识」「承认差距」这些界面上已经不显示的标签：换成直白的说法', () => {
    expect(prepFindingReason(finding('这句被标成「通用知识」，但在说你做过的事，需要出处'))).toBe('这句像在说你自己的经历，但没有出处');
    expect(prepFindingReason(finding('「承认差距」的句子里夹带了别的内容；做过的事要另起一句并标出处'))).toBe('这句像在说你自己的经历，但没有出处');
    expect(prepFindingReason(finding('kind = general 的句子夹带了经历', 'meaning_changed'))).not.toMatch(/通用知识|general|承认差距/);
  });

  it('别的原因原样显示', () => {
    expect(prepFindingReason(finding('数字 2 在引用原文里找不到', 'number'))).toBe('数字 2 在引用原文里找不到');
  });
});
