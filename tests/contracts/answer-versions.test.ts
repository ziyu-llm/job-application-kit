// v0.2 任务单 14：参考回答按不同经历给几版。读法（旧准备包当一版）、模拟面试提示词不带回答。
// 内容全是虚构的。
import { describe, expect, it } from 'vitest';
import {
  answerVersions, mockInterviewPrompt, prepVersionSentenceId, versionSentences,
  type AnswerVersion, type InterviewQuestion, type Profile, type SourcedSentence,
} from '../../src/contracts';

const sentence = (id: string, text: string, extra: Partial<SourcedSentence> = {}): SourcedSentence =>
  ({ id, text, kind: 'general', citations: [], placeholder: null, ...extra });
const version = (n: number, label: string): AnswerVersion => ({
  experience: sentence(prepVersionSentenceId('q1', n, 'e'), `用${label}那件事`, { kind: 'fact', citations: [{ sourceId: 'resume:zh', quote: label }] }),
  outline: [sentence(prepVersionSentenceId('q1', n, 'o1'), `先讲${label}的背景`)],
  answer: [sentence(prepVersionSentenceId('q1', n, 'a1'), `${label}的第一句。`), sentence(prepVersionSentenceId('q1', n, 'a2'), `${label}的第二句。`)],
});
const question = (extra: Partial<InterviewQuestion> = {}): InterviewQuestion => ({
  id: 'q1', type: 'project', question: '讲一段你最有收获的经历', basis: { kind: 'jd', sourceId: 'jd:p1', quote: '负责数据分析' },
  outline: ['先讲背景', '再讲做法'], answer: [], ...extra,
});

describe('读几版回答', () => {
  it('旧准备包（没有 versions）：outline + answer 当成一版，用的经历是 null；不改原对象', () => {
    const old = question({ type: undefined, answer: [sentence('prep:q1:1', '旧的回答。')] });
    const before = structuredClone(old);
    const versions = answerVersions(old);
    expect(versions).toHaveLength(1);
    expect(versions[0]!.experience).toBeNull();
    expect(versions[0]!.outline.map(line => line.text)).toEqual(['先讲背景', '再讲做法']);
    expect(versions[0]!.answer).toEqual(old.answer);
    expect(old).toEqual(before);
    expect('versions' in old).toBe(false);
  });

  it('新准备包用 versions；某一版没写思路时用出题那次的思路顶上', () => {
    const v2 = { ...version(2, '课程项目'), outline: [] };
    const versions = answerVersions(question({ versions: [version(1, '实习'), v2] }));
    expect(versions.map(v => v.experience?.text)).toEqual(['用实习那件事', '用课程项目那件事']);
    expect(versions[0]!.outline.map(line => line.text)).toEqual(['先讲实习的背景']);
    expect(versions[1]!.outline.map(line => line.text)).toEqual(['先讲背景', '再讲做法']);
  });

  it('以前生成的【填：……】：整句都是的挪到「可自行补充」，夹在句子中间的照原样留着；存着的数据不改', () => {
    const v1 = { ...version(1, '实习'), answer: [
      sentence('a1', '我和三个团队对过指标。'), sentence('a2', '【填：每个团队最看重什么】', { placeholder: '每个团队最看重什么' }), sentence('a3', '效率提升了【填：多少】。'),
    ] };
    const old = question({ versions: [v1] });
    const before = structuredClone(old);
    const [shown] = answerVersions(old);
    expect(shown!.answer.map(s => s.id)).toEqual(['a1', 'a3']);
    expect(shown!.suggestions).toEqual(['每个团队最看重什么']);
    expect(old).toEqual(before);
    const fresh = answerVersions(question({ versions: [{ ...version(1, '实习'), suggestions: ['讲一个具体例子。'] }] }));
    expect(fresh[0]!.suggestions).toEqual(['讲一个具体例子。']);
  });

  it('一版里所有的句子：用的经历、思路、回答，按这个顺序', () => {
    expect(versionSentences(version(2, '实习')).map(s => s.id)).toEqual(['prep:q1:v2:e', 'prep:q1:v2:o1', 'prep:q1:v2:a1', 'prep:q1:v2:a2']);
  });
});

it('模拟面试提示词照旧不带参考回答：几版的经历、思路、回答都不在里面', () => {
  const q = question({ versions: [version(1, '实习'), version(2, '课程项目')] });
  const profile = { resumes: { zh: { text: '虚构简历：实习、课程项目。' } }, fields: [], thoughts: [], deepNotes: [] } as unknown as Profile;
  const prompt = mockInterviewPrompt({
    company: '某公司', role: '数据分析', jd: { id: 'jd:p1', kind: 'jd', lang: 'zh', text: '负责数据分析' }, interviewNotes: [],
    interviewPack: { lang: 'zh', questions: [q], drillDowns: [], noteIds: [], createdAt: '2026-12-10T00:00:00Z' },
  }, profile)!;
  expect(prompt).toContain('讲一段你最有收获的经历');
  for (const text of ['用实习那件事', '先讲实习的背景', '实习的第一句', '课程项目的第二句']) expect(prompt).not.toContain(text);
});
