// 岗位雷达打分（任务单 09）：一批岗位一次调用；评分尺和匹配度同一把；格式不对整批不要。假的模型回复，不花钱。
import { describe, expect, it, vi } from 'vitest';
import { MATCH_DIMENSIONS, MATCH_RUBRIC, NoResumeError, profileToSources, radarScoreOutputSchema, RadarFormatError, type RadarScoreInput } from '../contracts';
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
    const result = await engine.scoreRadarBatch({ jobs, profile: pivot });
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
    await second.engine.scoreRadarBatch({ jobs: zh, profile: { ...pivot, resumes: { en: pivot.resumes.en } } });
    expect(JSON.parse(second.model.mock.calls[0]![0].prompt).resumeLang).toBe('en');
  });

  it('一份简历都没有：抛 NoResumeError，不调用模型', async () => {
    const { engine, model } = engineWith({ jobs: [item('x')] });
    await expect(engine.scoreRadarBatch({ jobs: [input('x')], profile: { ...pivot, resumes: {} } })).rejects.toBeInstanceOf(NoResumeError);
    expect(model).not.toHaveBeenCalled();
  });

  it.each([
    ['少了一个岗位', { jobs: [item('a')] }],
    ['多了一个不认识的岗位', { jobs: [item('a'), item('b'), item('c')] }],
    ['同一个岗位两次', { jobs: [item('a'), item('a')] }],
    ['维度缺一个', { jobs: [item('a'), item('b', { dimensions: dims(70).slice(1) })] }],
    ['分数超出 0-100', { jobs: [item('a'), item('b', { dimensions: dims(120) })] }],
    ['类别不认识', { jobs: [item('a'), item('b', { category: 'design' })] }],
    ['没有类别', { jobs: [item('a'), { ...item('b'), category: undefined }] }],
    ['摘要是空的', { jobs: [item('a'), item('b', { summary: ' ' })] }],
    ['缺字段', { jobs: [item('a'), { id: 'b', dimensions: dims(70) }] }],
    ['不是对象', ['a', 'b']],
  ])('回复格式不对（%s）：整批抛 RadarFormatError', async (_name, value) => {
    const { engine } = engineWith(value);
    await expect(engine.scoreRadarBatch({ jobs: [input('a'), input('b')], profile: pivot })).rejects.toBeInstanceOf(RadarFormatError);
  });

  it('回复不是 JSON 也算格式不对', async () => {
    const engine = createEngine({ apiKey: '' }, { model: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"jobs": [' }] }) });
    await expect(engine.scoreRadarBatch({ jobs: [input('a')], profile: pivot })).rejects.toBeInstanceOf(RadarFormatError);
  });
});
