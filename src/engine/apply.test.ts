import { describe, expect, it, vi } from 'vitest';
import {
  type Profile, type SourcedSentence, HONESTY_RULES, TAILORING_RULES, OPEN_ANSWER_HONESTY_RULES, OPEN_ANSWER_RULES,
  OPEN_ANSWER_COMPRESS_RULES, countByUnit, openAnswerText,
  MissingResumeError, tailoringOutputSchema, openAnswerOutputSchema, profileToSources,
} from '../contracts';
import { MEANING_CHECK_SYSTEM, meaningCheckSchema } from '../honesty';
import { algo } from '../../tests/fixtures/personas/algo';
import { jdSource, loadJds } from '../../tests/fixtures/load';
import { createEngine } from './index';
import type { ModelRequest, ModelResponse } from './model';

const jd = jdSource(loadJds()[0]!);
const input = { jd, profile: algo, lang: 'zh' as const };
const answerInput = { ...input, question: '自我评价', limit: null };
const name = algo.fields.find((field) => field.id === 'zh.basic.0.name')!.value;
const school = algo.fields.find((field) => field.id === 'zh.education.0.school')!.value;
const schoolLine = algo.resumes.zh!.text.split('\n').find((line) => line.startsWith(school))!;
const fact = (text = name): Omit<SourcedSentence, 'id'> => ({
  text, kind: 'fact', citations: [{ sourceId: 'resume:zh', quote: text }], placeholder: null,
});
const change = { before: name, after: fact(), reason: '让内容更明确。' };
// 开放题的输出多一项 ask，测试里没写就当 null
const withAsk = (value: unknown) => value && typeof value === 'object' && 'sentences' in value ? { ask: null, ...value } : value;
const response = (value: unknown): ModelResponse => ({
  stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(withAsk(value)) }],
});

function fakeEngine(output: unknown) {
  const model = vi.fn(async (request: ModelRequest) => response(request.schema === meaningCheckSchema ? { problems: [] } : output));
  return { engine: createEngine({ apiKey: '' }, { model }), model };
}

function compressingEngine(first: unknown, compressed: unknown) {
  let generationCalls = 0;
  const model = vi.fn(async (request: ModelRequest) => {
    if (request.schema === meaningCheckSchema) return response({ problems: [] });
    generationCalls++;
    return response(generationCalls === 1 ? first : compressed);
  });
  return { engine: createEngine({ apiKey: '' }, { model }), model };
}

describe('buildTailoring', () => {
  it('before 空白、全角写法不同也能定位，并保存精确的原文片段', async () => {
    const before = schoolLine.replace(/ /g, '\t\n').replace(/2/g, '２');
    const { engine, model } = fakeEngine({ changes: [{ ...change, before, after: fact(school) }, change] });
    const result = await engine.buildTailoring(input);
    expect(result.tailoring).toMatchObject({ lang: 'zh', resumeImportedAt: algo.resumes.zh!.importedAt });
    expect(result.tailoring.changes).toEqual([
      { ...change, id: 'c1', before: schoolLine, after: { ...fact(school), id: 'tailor:c1' } },
      { ...change, id: 'c2', after: { ...fact(), id: 'tailor:c2' } },
    ]);
    expect(result.dropped).toBe(0);
    expect(result.findings).toEqual([]);
    expect(new Date(result.tailoring.createdAt).toISOString()).toBe(result.tailoring.createdAt);
    expect(model.mock.calls[0]![0].schema).toBe(tailoringOutputSchema);
    expect(model.mock.calls[0]![0].system).toContain(HONESTY_RULES);
    expect(model.mock.calls[0]![0].system).toContain(TAILORING_RULES);
  });

  it('丢掉定位不到、schema 不合格或空文本的条目并计数，保留 after=null 的删除建议', async () => {
    const { engine, model } = fakeEngine({ changes: [
      { ...change, before: '简历原文没有这句话' },
      null,
      { ...change, after: { ...fact(), text: '' } },
      { ...change, after: { ...fact(), citations: 'bad' } },
      { ...change, after: '不合格' },
      { ...change, after: null },
    ] });
    const result = await engine.buildTailoring(input);
    expect(result.dropped).toBe(5);
    expect(result.tailoring.changes).toEqual([{ ...change, id: 'c1', after: null }]);
    expect(result.findings).toEqual([]);
    expect(model).toHaveBeenCalledOnce();
  });

  it('sourceId 不存在仍保留句子，由第一层标红', async () => {
    const after = { ...fact(), citations: [{ sourceId: 'missing-source', quote: name }] };
    const { engine, model } = fakeEngine({ changes: [{ ...change, after }] });
    const result = await engine.buildTailoring(input);
    expect(result.dropped).toBe(0);
    expect(result.tailoring.changes[0]!.after).toEqual({ ...after, id: 'tailor:c1' });
    expect(result.findings).toContainEqual(expect.objectContaining({ sentenceId: 'tailor:c1', layer: 1, type: 'fake_quote' }));
    expect(model).toHaveBeenCalledOnce();
  });

  it('多个有效句子合并成一次第③层调用，返回其 findings', async () => {
    const { engine, model } = fakeEngine({ changes: [change, { ...change, before: school, after: fact(school) }] });
    model.mockImplementation(async (request) => response(request.schema === meaningCheckSchema ? {
      problems: [{ sentenceId: 'tailor:c2', type: 'meaning_changed', reason: '意思和原文不符。' }],
    } : { changes: [change, { ...change, before: school, after: fact(school) }] }));
    const result = await engine.buildTailoring(input);
    expect(model).toHaveBeenCalledTimes(2);
    expect(model.mock.calls[1]![0].system).toBe(MEANING_CHECK_SYSTEM);
    expect(JSON.parse(model.mock.calls[1]![0].prompt).sentences.map((item: { sentenceId: string }) => item.sentenceId))
      .toEqual(['tailor:c1', 'tailor:c2']);
    expect(result.findings).toEqual([{ sentenceId: 'tailor:c2', layer: 3, type: 'meaning_changed', reason: '意思和原文不符。' }]);
  });
});

describe('buildOpenAnswer', () => {
  it('要用户补的内容单独放在 ask，不进正文；没有就不存；压缩时沿用第一次的', async () => {
    const asking = { sentences: [fact(schoolLine)], ask: ' 你为什么想去这家公司？ ' };
    const result = await fakeEngine(asking).engine.buildOpenAnswer(answerInput);
    expect(result.answer.ask).toBe('你为什么想去这家公司？');
    expect(openAnswerText(result.answer)).toBe(schoolLine);
    expect((await fakeEngine({ sentences: [fact()] }).engine.buildOpenAnswer(answerInput)).answer).not.toHaveProperty('ask');
    const short = await compressingEngine(asking, { sentences: [fact(school)] }).engine.buildOpenAnswer({ ...answerInput, limit: { max: school.length, unit: 'chars' } });
    expect(short.answer.ask).toBe('你为什么想去这家公司？');
    expect(openAnswerText(short.answer)).toBe(school);
  });

  it('提示词：没限制时写短；不让模型在句子里留【填】；改简历的规则不变', async () => {
    const { engine, model } = fakeEngine({ sentences: [fact()] });
    await engine.buildOpenAnswer(answerInput);
    const system = model.mock.calls[0]![0].system;
    expect(system).toContain('英文 100-150 个单词，中文 200-250 字');
    expect(system).not.toContain('写成【填：');
    expect(HONESTY_RULES).toContain('写成【填：');
    expect(OPEN_ANSWER_HONESTY_RULES.split('\n')).toHaveLength(HONESTY_RULES.split('\n').length);
  });

  it('没超限时只生成一次再检查，保留题目、limit 和句子 id', async () => {
    const { engine, model } = fakeEngine({ sentences: [fact(), fact(school)] });
    const result = await engine.buildOpenAnswer({ ...answerInput, limit: { max: 100, unit: 'chars' } });
    expect(result.answer).toMatchObject({ question: answerInput.question, lang: 'zh', limit: { max: 100, unit: 'chars' } });
    expect(result.answer.id).toBeTruthy();
    expect(result.answer.sentences).toEqual([
      { ...fact(), id: `answer:${result.answer.id}:1` },
      { ...fact(school), id: `answer:${result.answer.id}:2` },
    ]);
    expect(JSON.parse(model.mock.calls[0]![0].prompt)).toMatchObject({ question: answerInput.question, limit: { max: 100, unit: 'chars' } });
    expect(model.mock.calls[0]![0].schema).toBe(openAnswerOutputSchema);
    expect(model.mock.calls[0]![0].system).toContain(OPEN_ANSWER_HONESTY_RULES);
    expect(model.mock.calls[0]![0].system).toContain(OPEN_ANSWER_RULES);
    expect(model.mock.calls.filter(([request]) => request.schema === meaningCheckSchema)).toHaveLength(1);
    expect(model).toHaveBeenCalledTimes(2);
    expect(result.answer).not.toHaveProperty('compressedFrom');
    expect(result.answer).not.toHaveProperty('maxChars');
    expect(result.findings).toEqual([]);
    expect(new Date(result.answer.createdAt).toISOString()).toBe(result.answer.createdAt);
  });

  it('不限字数时不传上限，两道回答的 id 不重复', async () => {
    const { engine, model } = fakeEngine({ sentences: [] });
    const first = await engine.buildOpenAnswer(answerInput);
    const second = await engine.buildOpenAnswer(answerInput);
    expect(first.answer.limit).toBeNull();
    expect(first.answer).not.toHaveProperty('maxChars');
    expect(first.answer).not.toHaveProperty('compressedFrom');
    expect(model).toHaveBeenCalledTimes(2);
    expect(JSON.parse(model.mock.calls[0]![0].prompt)).not.toHaveProperty('limit');
    expect(first.answer.id).not.toBe(second.answer.id);
  });

  it('无效单句丢掉，未知 sourceId 的句子保留并标红', async () => {
    const unknown = { ...fact(), citations: [{ sourceId: 'missing-source', quote: name }] };
    const { engine } = fakeEngine({ sentences: [null, { ...fact(), text: ' ' }, { ...fact(), citations: 'bad' }, unknown, fact()] });
    const result = await engine.buildOpenAnswer(answerInput);
    expect(result.answer.sentences.map((sentence) => sentence.id)).toEqual([
      `answer:${result.answer.id}:1`, `answer:${result.answer.id}:2`,
    ]);
    expect(result.findings).toContainEqual(expect.objectContaining({ sentenceId: result.answer.sentences[0]!.id, layer: 1 }));
  });

  it('关于公司的句子可引用 JD，检查上下文包含 JD', async () => {
    const company = { text: '岗位描述', kind: 'company', citations: [{ sourceId: jd.id, quote: '岗位描述' }], placeholder: null };
    const { engine, model } = fakeEngine({ sentences: [company] });
    const result = await engine.buildOpenAnswer(answerInput);
    expect(result.findings).toEqual([]);
    expect(model).toHaveBeenCalledTimes(2);
    expect(JSON.parse(model.mock.calls[1]![0].prompt).sentences[0].evidence[0])
      .toMatchObject({ sourceId: jd.id, sourceKind: 'jd', quote: '岗位描述' });
  });

  it('limit=null 时即使有长句也不压缩，只生成和检查', async () => {
    const { engine, model } = fakeEngine({ sentences: [fact(schoolLine)] });
    const result = await engine.buildOpenAnswer(answerInput);
    expect(result.answer.sentences[0]!.text).toBe(schoolLine);
    expect(result.answer.limit).toBeNull();
    expect(result.answer).not.toHaveProperty('compressedFrom');
    expect(model).toHaveBeenCalledTimes(2);
    expect(model.mock.calls[1]![0].schema).toBe(meaningCheckSchema);
    expect(JSON.parse(model.mock.calls[0]![0].prompt)).not.toHaveProperty('limit');
  });

  it('超限只压缩一次，带原句和出处，检查和 findings 只针对压缩版', async () => {
    const missing = { ...fact(), citations: [] };
    const previous = [missing, fact(school)];
    const limit = { max: school.length, unit: 'chars' as const };
    const { engine, model } = compressingEngine({ sentences: previous }, {
      sentences: [null, { ...fact(), text: ' ' }, fact(school)],
    });
    const result = await engine.buildOpenAnswer({ ...answerInput, limit });
    expect(model).toHaveBeenCalledTimes(3);
    expect(model.mock.calls[1]![0].system).toContain(OPEN_ANSWER_HONESTY_RULES);
    expect(model.mock.calls[1]![0].system).toContain(OPEN_ANSWER_COMPRESS_RULES);
    expect(model.mock.calls[1]![0].system).toContain('回答用中文写');
    expect(model.mock.calls[1]![0].schema).toBe(openAnswerOutputSchema);
    const prompt = JSON.parse(model.mock.calls[1]![0].prompt);
    expect(prompt).toMatchObject({
      lang: 'zh', jd, question: answerInput.question, limit,
      previous: previous.map(({ text, kind, citations }) => ({ text, kind, citations })),
    });
    expect(prompt.sources).toEqual(JSON.parse(model.mock.calls[0]![0].prompt).sources);
    expect(result.answer.compressedFrom).toBe(countByUnit(previous.map((s) => s.text).join(''), limit.unit));
    expect(result.answer.sentences).toEqual([{ ...fact(school), id: `answer:${result.answer.id}:1` }]);
    expect(result.findings).toEqual([]);
    expect(model.mock.calls[2]![0].schema).toBe(meaningCheckSchema);
    expect(JSON.parse(model.mock.calls[2]![0].prompt).sentences.map((s: { text: string }) => s.text)).toEqual([school]);
  });

  it('压缩后仍然超限也返回，不再压缩第二次', async () => {
    const { engine, model } = compressingEngine({ sentences: [fact(schoolLine)] }, { sentences: [fact(school)] });
    const result = await engine.buildOpenAnswer({ ...answerInput, limit: { max: 1, unit: 'chars' } });
    expect(openAnswerText(result.answer)).toBe(school);
    expect(result.answer.compressedFrom).toBe(Array.from(schoolLine).length);
    expect(model).toHaveBeenCalledTimes(3);
  });

  it.each([1, 2])('words 按空白分词，上限为 %s 时正确判断压缩', async (max) => {
    const englishName = algo.fields.find((field) => field.id === 'en.basic.0.name')!.value;
    const original = { ...fact(), text: englishName, citations: [{ sourceId: 'resume:en', quote: englishName }] };
    const shortName = englishName.split(' ')[0]!;
    const compressed = { ...original, text: shortName, citations: [{ sourceId: 'resume:en', quote: shortName }] };
    const { engine, model } = compressingEngine({ sentences: [original] }, { sentences: [compressed] });
    const result = await engine.buildOpenAnswer({ ...answerInput, lang: 'en', limit: { max, unit: 'words' } });
    expect(model).toHaveBeenCalledTimes(max === 1 ? 3 : 2);
    if (max === 1) {
      expect(result.answer.compressedFrom).toBe(2);
      expect(openAnswerText(result.answer)).toBe(shortName);
      expect(model.mock.calls[1]![0].system).toContain('回答用英文写');
    } else {
      expect(result.answer).not.toHaveProperty('compressedFrom');
      expect(openAnswerText(result.answer)).toBe(englishName);
    }
  });

  it.each([null, { sentences: 'bad' }, { wrong: [] }])('压缩输出外层格式不正确时抛错，不回退：%j', async (compressed) => {
    const { engine, model } = compressingEngine({ sentences: [fact()] }, compressed);
    await expect(engine.buildOpenAnswer({ ...answerInput, limit: { max: 1, unit: 'chars' } }))
      .rejects.toThrow('Claude 返回的开放题回答格式不正确，请重试');
    expect(model).toHaveBeenCalledTimes(2);
  });

  it('压缩输出 JSON 错误时也抛对应格式错误', async () => {
    const { engine, model } = compressingEngine({ sentences: [fact()] }, {});
    model.mockResolvedValueOnce(response({ sentences: [fact()] }));
    model.mockResolvedValueOnce({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{bad' }] });
    await expect(engine.buildOpenAnswer({ ...answerInput, limit: { max: 1, unit: 'chars' } }))
      .rejects.toThrow('Claude 返回的开放题回答格式不正确，请重试');
  });
});

describe.each(['buildTailoring', 'buildOpenAnswer'] as const)('%s 的共同边界', (method) => {
  const generation = method === 'buildTailoring' ? { changes: [change] } : { sentences: [fact()] };

  // v0.2 起（任务单 02）：第 ② 层只怀疑，连同怀疑交给第 ③ 层，拦不拦由 ③ 定
  it.each(['fact', 'company'] as const)('%s 句没有引用仍保留，第②层的怀疑交给第③层，③ 判成立才拦，不计入 dropped', async (kind) => {
    const missing = { ...fact(), kind, citations: [] };
    const output = method === 'buildTailoring' ? { changes: [{ ...change, after: missing }] } : { sentences: [missing] };
    const { engine, model } = fakeEngine(output);
    const confirm = (id: string) => ({ problems: [{ sentenceId: id, type: 'missing_citation', reason: '这句没有出处。' }] });
    model.mockImplementation(async (request) => {
      if (request.schema !== meaningCheckSchema) return response(output);
      return response(confirm(JSON.parse(request.prompt).sentences[0].sentenceId));
    });
    const result = await engine[method](answerInput);
    const id = 'tailoring' in result ? 'tailor:c1' : `answer:${result.answer.id}:1`;
    if ('tailoring' in result) {
      expect(result.dropped).toBe(0);
      expect(result.tailoring.changes).toHaveLength(1);
      expect(result.tailoring.changes[0]!.after).toEqual({ ...missing, id });
    } else {
      expect(result.answer.sentences).toEqual([{ ...missing, id }]);
    }
    expect(model).toHaveBeenCalledTimes(2);
    const [item] = JSON.parse(model.mock.calls[1]![0].prompt).sentences;
    expect(item).toMatchObject({ sentenceId: id, evidence: [], suspicions: [expect.objectContaining({ type: 'missing_citation' })] });
    expect(result.findings).toEqual([{ sentenceId: id, layer: 3, type: 'missing_citation', reason: '这句没有出处。' }]);
  });

  it('第②层怀疑、第③层判没问题的句子不拦', async () => {
    const upgraded = { text: '意图分类模型的优化由我主导。', kind: 'fact', citations: [{ sourceId: 'resume:zh', quote: '参与' }], placeholder: null };
    const output = method === 'buildTailoring' ? { changes: [{ ...change, after: upgraded }] } : { sentences: [upgraded] };
    const { engine, model } = fakeEngine(output);
    const result = await engine[method](answerInput);
    expect(model).toHaveBeenCalledTimes(2);
    const [item] = JSON.parse(model.mock.calls[1]![0].prompt).sentences;
    expect(item.suspicions.map((x: { type: string }) => x.type)).toContain('role_upgrade');
    expect(result.findings).toEqual([]);
  });

  it.each(['zh', 'en'] as const)('只发送 %s 的简历、字段（含未确认）、shared、form 和想法；排除深度履历', async (lang) => {
    const profile: Profile = structuredClone(algo);
    profile.formInfo = { expectedCity: '杭州' };
    profile.fields.push({ ...profile.fields.find((field) => field.lang === lang)!, id: 'not-confirmed', confirmed: false });
    const empty = method === 'buildTailoring' ? { changes: [] } : { sentences: [] };
    const { engine, model } = fakeEngine(empty);
    await engine[method]({ ...answerInput, lang, profile });
    const prompt = JSON.parse(model.mock.calls[0]![0].prompt);
    expect(prompt.lang).toBe(lang);
    expect(prompt.jd).toEqual(jd);
    expect(prompt.sources).toEqual(profileToSources(profile).filter((source) => source.lang === lang
      && ['resume', 'profile_field', 'profile_thought'].includes(source.kind)));
    expect(prompt.sources.some((source: { id: string }) => source.id.includes('form.'))).toBe(true);
    expect(prompt.sources.some((source: { id: string }) => source.id.includes('shared'))).toBe(true);
    expect(prompt.sources.some((source: { kind: string }) => source.kind === 'profile_thought')).toBe(true);
    expect(prompt.sources.some((source: { id: string }) => source.id.includes('not-confirmed'))).toBe(true);
  });

  it.each(['zh', 'en'] as const)('缺少 %s 简历时不回退、不调用模型', async (lang) => {
    const profile = structuredClone(algo);
    delete profile.resumes[lang];
    const { engine, model } = fakeEngine(generation);
    await expect(engine[method]({ ...answerInput, lang, profile })).rejects.toBeInstanceOf(MissingResumeError);
    expect(model).not.toHaveBeenCalled();
  });

  it.each([null, {}, { changes: 'bad', sentences: 'bad' }])('外层格式错误会抛错：%j', async (output) => {
    const { engine } = fakeEngine(output);
    const error = method === 'buildTailoring' ? 'Claude 返回的改动清单格式不正确，请重试' : 'Claude 返回的开放题回答格式不正确，请重试';
    await expect(engine[method](answerInput)).rejects.toThrow(error);
  });

  it('无效 JSON 也返回对应任务的格式错误', async () => {
    const model = vi.fn(async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{bad' }] }));
    const engine = createEngine({ apiKey: '' }, { model });
    await expect(engine[method](answerInput)).rejects.toThrow(method === 'buildTailoring' ? '改动清单格式不正确' : '开放题回答格式不正确');
  });

  it('第③层调用失败时整个函数抛错', async () => {
    const { engine, model } = fakeEngine(generation);
    model.mockImplementation(async (request) => {
      if (request.schema === meaningCheckSchema) throw new Error('语义检查调用失败');
      return response(generation);
    });
    await expect(engine[method](answerInput)).rejects.toThrow('语义检查调用失败');
    expect(model).toHaveBeenCalledTimes(2);
  });

  it('第③层返回格式不对也不能返回生成结果', async () => {
    const { engine, model } = fakeEngine(generation);
    model.mockImplementation(async (request) => response(request.schema === meaningCheckSchema ? { problems: 'bad' } : generation));
    await expect(engine[method](answerInput)).rejects.toThrow('诚实检查没有完成');
  });
});
