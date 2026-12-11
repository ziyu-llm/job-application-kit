// v0.2 任务单 14：参考回答按不同经历给几版。读法（旧准备包当一版）、每版各自的检查结果、模拟面试提示词不带回答。
// 内容全是虚构的。
import { describe, expect, it } from 'vitest';
import {
  answerVersions, mockInterviewPrompt, prepVersionSentenceId, questionFindings, versionFindings, versionSentences, withInterviewPack,
  type AnswerVersion, type CheckFinding, type InterviewQuestion, type Job, type Profile, type SourcedSentence,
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
const finding = (sentenceId: string, type: CheckFinding['type'] = 'number'): CheckFinding => ({ sentenceId, layer: 3, type, reason: '对不上' });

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

  it('一版里要检查的句子：用的经历、思路、回答，按这个顺序', () => {
    expect(versionSentences(version(2, '实习')).map(s => s.id)).toEqual(['prep:q1:v2:e', 'prep:q1:v2:o1', 'prep:q1:v2:a1', 'prep:q1:v2:a2']);
  });
});

describe('每一版的检查结果各管各的', () => {
  const q = question({ versions: [version(1, '实习'), version(2, '课程项目')] });
  const job = (confirmedFindings: string[] = []) => ({
    findings: [finding('prep:q1:v1:a2'), finding('prep:q1:v2:e', 'missing_citation'), finding('prep:q1:v2:a2'), finding('prep:q9:v1:a1')],
    confirmedFindings,
  });

  it('卡片墙上数所有版本；抽认卡上每版只看自己的', () => {
    expect(questionFindings(job(), q).map(f => f.sentenceId)).toEqual(['prep:q1:v1:a2', 'prep:q1:v2:e', 'prep:q1:v2:a2']);
    expect(versionFindings(job(), q.versions![0]!).map(f => f.sentenceId)).toEqual(['prep:q1:v1:a2']);
    expect(versionFindings(job(), q.versions![1]!).map(f => f.sentenceId)).toEqual(['prep:q1:v2:e', 'prep:q1:v2:a2']);
  });

  it('在第 1 版点「确认没问题」，第 2 版同一位置的句子照样拦着', () => {
    const confirmed = job(['prep:q1:v1:a2:number']);
    expect(versionFindings(confirmed, q.versions![0]!)).toEqual([]);
    expect(versionFindings(confirmed, q.versions![1]!).map(f => f.sentenceId)).toEqual(['prep:q1:v2:e', 'prep:q1:v2:a2']);
  });

  it('重新生成时，所有版本的旧检查结果一起清掉', () => {
    const base = { ...job(), id: 'p1', interviewNotes: [] } as unknown as Job;
    const after = withInterviewPack(base, { interviewPack: { lang: 'zh', questions: [], drillDowns: [], noteIds: [], createdAt: '2026-12-10T00:00:00Z' }, findings: [] });
    expect(after.findings).toEqual([]);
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
