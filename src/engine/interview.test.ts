import { expect, it, vi } from 'vitest';
import type { Profile, Source } from '../contracts';
import { algo } from '../../tests/fixtures/personas/algo';
import { createEngine } from './index';
import type { ModelRequest, ModelResponse } from './model';

const jd: Source = { id: 'jd:role', kind: 'jd', lang: 'zh', text: '负责评测意图分类模型。' };
const input = { jd, notes: [], gaps: [], profile: algo, lang: 'zh' as const };
const question = { question: '如何评测意图分类模型？', type: 'basics', basis: { kind: 'jd', sourceId: jd.id, quote: jd.text }, outline: [] };
const reply = (value: unknown): ModelResponse => ({
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: JSON.stringify(value) }],
});

it('英文面试缺英文简历时用中文简历和项目，出题语言仍是英文', async () => {
  const profile: Profile = {
    ...algo,
    resumes: { zh: algo.resumes.zh! },
    fields: [...algo.fields, {
      id: 'zh.project.0.name', section: 'project', index: 0, key: 'name', lang: 'zh',
      value: '基于 RAG 的课程问答助手', quote: '基于 RAG 的课程问答助手',
    }],
  };
  const model = vi.fn(async (request: ModelRequest) => {
    if (request.schema.properties?.questions) {
      return reply({ questions: [{ ...question, question: 'How do you evaluate intent classification?' }], drillDowns: [] });
    }
    return reply({ answers: [] });
  });
  const { interviewPack } = await createEngine({ apiKey: '' }, { model }).buildInterviewPack({
    ...input, profile, lang: 'en',
  });

  expect(interviewPack.lang).toBe('en');
  const prompt = JSON.parse(model.mock.calls[0]![0].prompt);
  expect(prompt.lang).toBe('en');
  expect(prompt.projects).toContainEqual({ id: 'project.0', title: '基于 RAG 的课程问答助手' });
  expect(prompt.sources.filter(({ kind }: Source) => kind === 'resume').map(({ id }: Source) => id)).toEqual(['resume:zh']);
  expect(JSON.parse(model.mock.calls[1]![0].prompt).lang).toBe('en');
});

it('即使另一批的题没有回答，也不能用串到本批的答案补上', async () => {
  const general = { text: '可以用留出的数据评测。', kind: 'general', citations: [], placeholder: null };
  const model = vi.fn(async (request: ModelRequest) => {
    if (request.schema.properties?.questions) {
      return reply({ questions: Array.from({ length: 6 }, () => question), drillDowns: [] });
    }
    const { questions } = JSON.parse(request.prompt) as { questions: { id: string }[] };
    return reply({ answers: questions.some(({ id }) => id === 'q6') ? [
      { questionId: 'q1', versions: [{ experience: null, outline: [], sentences: [general] }] },
      { questionId: 'q6', versions: [{ experience: null, outline: [], sentences: [general] }] },
    ] : [] });
  });
  const { interviewPack } = await createEngine({ apiKey: '' }, { model }).buildInterviewPack(input);
  expect(interviewPack.questions[0]).toMatchObject({ id: 'q1', answer: [] });
  expect(interviewPack.questions[0]?.versions).toBeUndefined();
  expect(interviewPack.questions[5]?.versions).toEqual([{ experience: null, outline: [], answer: [{ ...general, id: 'prep:q6:v1:a1' }] }]);
});

it.each([
  { stop_reason: 'end_turn', content: [{ type: 'text', text: '{' }] },
  reply({ problems: '不是列表' }),
])('第 ③ 层输出无法解析或格式不符时，抛统一错误并丢弃整包', async (invalid) => {
  const model = vi.fn(async (request: ModelRequest) => {
    if (request.schema.properties?.questions) return reply({ questions: [question], drillDowns: [] });
    if (request.schema.properties?.answers) {
      return reply({ answers: [{ questionId: 'q1', versions: [{ experience: null, outline: [], sentences: [{
        text: '我搭建了标注数据清洗流程。',
        kind: 'fact',
        citations: [{ sourceId: 'resume:zh', quote: '负责搭建标注数据清洗流程' }],
        placeholder: null,
      }] }] }] });
    }
    return invalid;
  });
  await expect(createEngine({ apiKey: '' }, { model }).buildInterviewPack(input))
    .rejects.toThrow('Claude 返回的面试准备包格式不正确，请重试');
  expect(model).toHaveBeenCalledTimes(3);
});
