// v0.2 任务单 05：面试准备页的卡片墙按题目类型分组。题目类型由出题时模型给；v0.1 的旧准备包没有类型，读的时候兼容（ADR 0005）。
// 内容全是虚构的。
import { describe, expect, it } from 'vitest';
import {
  basisLine, makeBackup, parseBackup, prepCardKey, prepDeck, prepMarkCounts, setPrepMark, prepGroups, questionGroup, PREP_GROUP_LABELS, QUESTION_TYPE_LABELS, QUESTION_TYPES,
  type InterviewPack, type InterviewQuestion,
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
  it('「进入练习模式」：先按组的顺序排题，最后是项目追问', () => {
    const p = pack([question('q1', { type: 'basics' }), question('q2', { type: 'project' })]);
    expect(prepDeck(p, 'all').map(card => (card.kind === 'question' ? card.question.id : card.drill.projectId))).toEqual(['q2', 'q1', 'project.0']);
  });

  it('「进入练习模式」：只有这一组；项目追问组只有追问链', () => {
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
    expect(basisLine(gapBasis)).toBe('差距：没有线上部署经验');
  });
});

describe('练习标记', () => {
  const marked = () => setPrepMark({ interviewPack: pack([question('q1'), question('q2')]) }, '2026-12-10T00:00:00.000Z', 'q1', 'ok');

  it('每张卡片一个键，题目和项目追问不重名', () => {
    expect(prepDeck(pack([question('q1')]), 'all').map(prepCardKey)).toEqual(['q1', 'drill:project.0']);
  });

  it('能改标记；这中间换了新题库就不记；只数题库里还有的题', () => {
    const job = marked();
    expect(job.interviewPack!.marks).toEqual({ q1: 'ok' });
    expect(setPrepMark(job, job.interviewPack!.createdAt, 'q1', 'again').interviewPack!.marks).toEqual({ q1: 'again' });
    expect(setPrepMark(job, '2026-12-01T00:00:00.000Z', 'q2', 'ok')).toBe(job);
    expect(prepMarkCounts({ ...job.interviewPack!, marks: { q1: 'ok', 'drill:project.0': 'again', gone: 'ok' } })).toEqual({ ok: 1, again: 1 });
    expect(prepMarkCounts(pack([question('q1')]))).toEqual({ ok: 0, again: 0 });
  });

  it('导出再导入还在；标记写坏的备份整份拒绝', () => {
    const job = { id: 'p1', company: '虚构公司', role: '工程师', lang: 'zh' as const, stage: 'collected' as const, createdAt: '2026-12-10T00:00:00.000Z', interviewNotes: [],
      jd: { id: 'jd:p1', kind: 'jd' as const, text: '负责对话模型的训练', lang: 'zh' as const }, interviewPack: marked().interviewPack };
    const backup = JSON.stringify(makeBackup({ profile: { resumes: {}, fields: [], thoughts: [], deepNotes: [] }, packs: [job], settings: { apiKey: null } }, '2026-12-15T00:00:00.000Z'));
    const read = parseBackup(backup);
    expect(read.ok && read.data.packs[0]!.interviewPack!.marks).toEqual({ q1: 'ok' });
    expect(parseBackup(backup.replace('"q1":"ok"', '"q1":"perfect"')).ok).toBe(false);
    // 看板一打开就会读这些日期，写坏了整页出不来
    for (const bad of [{ groupChangedAt: 5 }, { group: 'somewhere' }, { progress: { resume: 'done', formDoneAt: 5 } }, { interviewPack: { ...job.interviewPack, createdAt: 5 } }]) {
      const copy = JSON.parse(backup); Object.assign(copy.data.packs[0], bad);
      expect(parseBackup(JSON.stringify(copy)).ok).toBe(false);
    }
  });
});
