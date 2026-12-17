// 岗位雷达打分（任务单 09）：一批岗位一次调用；评分尺和匹配度同一把；不合格的岗位单独挑出来、写清原因。假的模型回复，不花钱。
import { describe, expect, it, vi } from 'vitest';
import { MATCH_DIMENSIONS, MATCH_RUBRIC, NoResumeError, profileToSources, radarScoreOutputSchema, type RadarScoreInput } from '../contracts';
import { pivot } from '../../tests/fixtures/personas/pivot';
import { createEngine } from './index';
import type { ModelRequest, ModelResponse } from './model';

const response = (value: unknown): ModelResponse => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(value) }] });
const input = (id: string, text = 'Build LLM inference services. Requirements: MS in CS, Python.'): RadarScoreInput => ({ id, company: 'NVIDIA', title: `Fixture ${id}`, location: 'China, Shanghai', text });
const dims = (s: number) => MATCH_DIMENSIONS.map(dimension => ({ dimension, score: s }));
const item = (id: string, extra: object = {}) => ({ id, dimensions: dims(70), aiRelated: true, newGradOk: true, category: 'tech', reason: '做大模型推理，应届可投。', summary: '负责大模型推理服务。要求计算机硕士和 Python。', ...extra });

function engineWith(value: unknown) {
  const model = vi.fn(async (_request: ModelRequest) => response(value));
  return { engine: createEngine({ apiKey: '' }, { model }), model };
}

describe('scoreRadarBatch', () => {
  it('一批岗位一次调用：带上评分尺原文和输出格式，返回每个岗位的结果', async () => {
    const jobs = [input('NVIDIA:a'), input('NVIDIA:b')];
    const { engine, model } = engineWith({ jobs: [item('NVIDIA:b', { aiRelated: false }), item('NVIDIA:a')] });
    const { scores: result, problems } = await engine.scoreRadarBatch({ jobs, profile: pivot });
    expect(problems).toEqual({});
    expect(model).toHaveBeenCalledTimes(1);
    const request = model.mock.calls[0]![0];
    expect(request.schema).toBe(radarScoreOutputSchema);
    for (const key of MATCH_DIMENSIONS) expect(request.system).toContain(MATCH_RUBRIC[key]);
    expect(request.system).toContain('不要输出总分或结论档');
    expect(request.system).toContain('只概括岗位描述');
    // 类别（任务单 09 返工）：研发算法工程 = tech，产品 = product，运营市场销售开发者关系技术支持 = other
    expect(request.system).toContain('开发者关系');
    expect(request.system).toMatch(/category/);
    const prompt = JSON.parse(request.prompt);
    expect(prompt.jobs).toEqual(jobs);
    expect(result['NVIDIA:a']).toMatchObject({ aiRelated: true, newGradOk: true, summary: '负责大模型推理服务。要求计算机硕士和 Python。' });
    expect(result['NVIDIA:b']!.aiRelated).toBe(false);
    expect(result['NVIDIA:a']!.category).toBe('tech');
  });

  it('简历按这一批岗位描述多数的语言挑（英文岗位用英文简历），和匹配度一样只带简历和网申字段', async () => {
    const { engine, model } = engineWith({ jobs: [item('x')] });
    await engine.scoreRadarBatch({ jobs: [input('x')], profile: pivot });
    const prompt = JSON.parse(model.mock.calls[0]![0].prompt);
    expect(prompt.resumeLang).toBe('en');
    expect(prompt.sources).toEqual(profileToSources(pivot).filter(s => s.lang === 'en' && (s.kind === 'resume' || s.kind === 'profile_field')));
  });

  it('中文岗位多就用中文简历；没有那种语言的简历用另一种', async () => {
    const zh = [input('a', '负责大模型应用开发，要求硕士学历。'), input('b', '负责智能客服产品设计。')];
    const first = engineWith({ jobs: [item('a'), item('b')] });
    await first.engine.scoreRadarBatch({ jobs: zh, profile: pivot });
    expect(JSON.parse(first.model.mock.calls[0]![0].prompt).resumeLang).toBe('zh');
    const second = engineWith({ jobs: [item('a'), item('b')] });
    await second.engine.scoreRadarBatch({ jobs: zh, profile: { ...pivot, resumes: { en: pivot.resumes.en }, fields: pivot.fields.filter((field) => field.lang !== 'zh') } });
    expect(JSON.parse(second.model.mock.calls[0]![0].prompt).resumeLang).toBe('en');
  });

  it('一份简历都没有：抛 NoResumeError，不调用模型', async () => {
    const { engine, model } = engineWith({ jobs: [item('x')] });
    await expect(engine.scoreRadarBatch({ jobs: [input('x')], profile: { ...pivot, resumes: {}, fields: [] } })).rejects.toBeInstanceOf(NoResumeError);
    expect(model).not.toHaveBeenCalled();
  });

  it.each([
    ['漏了一个岗位', [item('a')], '回复里漏了这个岗位'],
    ['id 抄错了', [item('a'), item('B')], '回复里漏了这个岗位'],
    ['同一个岗位两次', [item('a'), item('b'), item('b')], '同一个岗位出现了两次'],
    ['维度缺一个', [item('a'), item('b', { dimensions: dims(70).slice(1) })], '4 个维度的分不齐或超出 0-100'],
    ['分数超出 0-100', [item('a'), item('b', { dimensions: dims(120) })], '4 个维度的分不齐或超出 0-100'],
    ['类别不认识', [item('a'), item('b', { category: 'design' })], '缺字段或字段格式不对'],
    ['没有类别', [item('a'), { ...item('b'), category: undefined }], '缺字段或字段格式不对'],
    ['理由是空的', [item('a'), item('b', { reason: '' })], '理由是空的'],
    ['摘要是空的', [item('a'), item('b', { summary: ' ' })], '岗位描述摘要是空的'],
  ])('一个岗位不合格（%s）：只挑出它、写清原因，别的照样留下', async (_name, jobs, reason) => {
    const { engine } = engineWith({ jobs });
    const result = await engine.scoreRadarBatch({ jobs: [input('a'), input('b')], profile: pivot });
    expect(Object.keys(result.scores)).toEqual(['a']);
    expect(result.problems).toEqual({ b: reason });
  });

  it('多出来的、不认识的岗位不理它', async () => {
    const { engine } = engineWith({ jobs: [item('a'), item('zzz'), null] });
    const result = await engine.scoreRadarBatch({ jobs: [input('a')], profile: pivot });
    expect(Object.keys(result.scores)).toEqual(['a']);
    expect(result.problems).toEqual({});
  });

  it.each([
    ['不是 JSON', 'end_turn', '{"jobs": [', '回复不是完整的 JSON'],
    ['没有岗位列表', 'end_turn', '["a"]', '回复里没有岗位列表'],
    ['太长被截断', 'max_tokens', '{"jobs": [', '回复太长，被截断了'],
    ['拒绝回答', 'refusal', '', '模型拒绝回答'],
  ])('整个回复用不了（%s）：每个岗位都算不合格，写清原因', async (_name, stop_reason, text, reason) => {
    const engine = createEngine({ apiKey: '' }, { model: async () => ({ stop_reason, content: [{ type: 'text', text }] }) });
    expect(await engine.scoreRadarBatch({ jobs: [input('a'), input('b')], profile: pivot })).toEqual({ scores: {}, problems: { a: reason, b: reason } });
  });
});
