import { describe, expect, it, vi } from 'vitest';
import { fieldExtractionSchema, matchOutputSchema, profileToSources, type ProfileField,
  MATCH_DIMENSIONS, MATCH_RUBRIC, NoResumeError, NO_RESUME_MESSAGE } from '../contracts';
import { algo } from '../../tests/fixtures/personas/algo';
import { jdSource, loadJds } from '../../tests/fixtures/load';
import { NO_DIGITS_WARNING } from './resume';
import { createEngine } from './index';
import type { ModelRequest, ModelResponse } from './model';

const response = (value: unknown): ModelResponse => ({
  stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(value) }],
});
const rawField = ({ section, index, key, value, quote }: ProfileField) => ({ section, index, key, value, quote });
const fields = algo.fields.slice(0, 3).map(rawField);
const jd = jdSource(loadJds()[0]!);
const match = {
  company: '', role: '',
  langRequirement: null,
  dimensions: [
    { dimension: 'domain', score: 40 },
    { dimension: 'education', score: 90 },
    { dimension: 'experience', score: 65 },
    { dimension: 'skills', score: 70 },
  ],
  overview: '技能和项目与岗位有相关性。仍需补充岗位要求的业务经验。',
  strengths: ['有相关课程项目。'], gaps: ['缺少该业务方向的实习。'], advice: '可以投递，并说明项目中可迁移的经验。',
};

function engineWith(value: unknown) {
  const model = vi.fn(async (_request: ModelRequest) => response(value));
  return { engine: createEngine({ apiKey: '' }, { model }), model };
}

describe('splitFields', () => {
  it('正常拆字段：生成 id，共享字段用 shared，不再添加 confirmed', async () => {
    const { engine, model } = engineWith({ fields: [fields[0], fields[2]] });
    const result = await engine.splitFields(algo.resumes.zh!);
    expect(result).toEqual([
      { ...fields[0], id: 'zh.basic.0.name', lang: 'zh' },
      { ...fields[2], id: 'shared.basic.0.email', lang: 'shared' },
    ]);
    expect(model.mock.calls[0]![0].schema).toBe(fieldExtractionSchema);
    expect(JSON.parse(model.mock.calls[0]![0].prompt).resume).toBe(algo.resumes.zh!.text);
  });

  it('英文姓名使用英文 id 和语言', async () => {
    const { engine } = engineWith({ fields: [fields[1]] });
    expect(await engine.splitFields(algo.resumes.en!)).toEqual([
      { ...fields[1], id: 'en.basic.0.name', lang: 'en' },
    ]);
  });

  it('编造的值或引用、错误 key、负数 index、空值和结构不符的字段被丢掉', async () => {
    const { engine } = engineWith({ fields: [
      fields[0],
      { ...fields[0], value: '简历原文里没有的人名' },
      { ...fields[2], quote: '伪造的引用' },
      { ...fields[0], key: 'unknown' },
      { ...fields[0], index: -1 },
      { ...fields[0], value: '' },
      { ...fields[0], index: '0' },
      null,
    ] });
    expect(await engine.splitFields(algo.resumes.zh!)).toHaveLength(1);
  });

  it('值和引用都在简历里，但引用不含这个值时仍丢掉', async () => {
    const { engine } = engineWith({ fields: [{ ...fields[0], quote: fields[2]!.quote }] });
    expect(await engine.splitFields(algo.resumes.zh!)).toEqual([]);
  });

  it('描述从对应引文还原，不从原文中更早的同名段落取值', async () => {
    const resume = {
      ...algo.resumes.zh!,
      text: '完成数据清洗\n远帆科技\n- 完成数据清洗\n- 搭建统计看板',
    };
    const { engine } = engineWith({ fields: [
      { section: 'experience', index: 0, key: 'description', value: '完成数据清洗', quote: '远帆科技 - 完成数据清洗' },
      { section: 'experience', index: 1, key: 'description', value: '搭建统计看板', quote: '完成数据清洗' },
    ] });
    // 第二句模型给错了位置被丢掉，它紧跟在这段经历下面，又补回来（attachLeftovers）
    expect(await engine.splitFields(resume)).toMatchObject([
      { value: '- 完成数据清洗\n- 搭建统计看板', quote: '远帆科技\n- 完成数据清洗\n- 搭建统计看板' },
    ]);
  });

  it('重复字段 id 只保留一次', async () => {
    const { engine } = engineWith({ fields: [fields[0], fields[0]] });
    expect(await engine.splitFields(algo.resumes.zh!)).toHaveLength(1);
  });

  it('格式错误的输出返回可读错误', async () => {
    const { engine } = engineWith({ fields: null });
    await expect(engine.splitFields(algo.resumes.zh!)).rejects.toThrow('简历内容格式不正确');
  });
});

describe('tidyResume：对照页面整理', () => {
  const pdf = { lang: 'en' as const, text: 'Lin Qiao\nENVELOPE lin.qiao@example.com\n- Moved nine scheduled notebooks to a tested pipeline so that a failed run pages the on-call analyst', origin: 'pdf' as const, warnings: [], importedAt: '2026-12-17T00:00:00.000Z' };
  const model = vi.fn(async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ lines: [{ from: [1], text: 'Lin Qiao', right: '' }, { from: [2], text: 'lin.qiao@example.com', right: '' }, { from: [3], text: '- Moved nine scheduled notebooks to a tested pipeline so that a failed run pages the on-call analyst', right: '' }], dropped: [] }) }] }));
  const page = { mediaType: 'image/jpeg' as const, data: 'AAAA' };
  it('PDF：画出每页图片，调 1 次模型，用核对过的行', async () => {
    model.mockClear();
    const out = await createEngine({ apiKey: '' }, { model, renderPages: async () => [page] }).tidyResume({ resume: pdf, data: new ArrayBuffer(0) });
    expect(out).toMatchObject({ text: pdf.text.replace('ENVELOPE ', ''), read: pdf.text }); expect(model).toHaveBeenCalledTimes(1);
  });
  it('Word、粘贴的、页面画不出来的、数字读不出来的：原样返回，不调模型', async () => {
    model.mockClear();
    const noDigits = { ...pdf, warnings: [NO_DIGITS_WARNING] };
    expect(await createEngine({ apiKey: '' }, { model, renderPages: async () => [page] }).tidyResume({ resume: noDigits, data: new ArrayBuffer(0) })).toBe(noDigits);
    const docx = { ...pdf, origin: 'docx' as const };
    expect(await createEngine({ apiKey: '' }, { model, renderPages: async () => [page] }).tidyResume({ resume: docx, data: new ArrayBuffer(0) })).toBe(docx);
    expect(await createEngine({ apiKey: '' }, { model, renderPages: async () => { throw new Error('没有 canvas'); } }).tidyResume({ resume: pdf, data: new ArrayBuffer(0) })).toBe(pdf);
    expect(model).not.toHaveBeenCalled();
  });
});

describe('buildMatch v2', () => {
  it.each(['zh', 'en'] as const)('优先使用同语言 %s 简历和字段（含未确认及 shared）', async (lang) => {
    const selected = jdSource(loadJds().find((item) => item.lang === lang)!);
    const { engine, model } = engineWith(match);
    const profile = structuredClone(algo);
    profile.fields.push({ ...algo.fields.find((field) => field.lang === lang)!, id: 'unconfirmed-field', confirmed: false });
    const result = await engine.buildMatch({ jd: selected, profile });
    const prompt = JSON.parse(model.mock.calls[0]![0].prompt);
    expect(prompt).toMatchObject({ lang: 'zh', resumeLang: lang, jd: selected });
    expect(prompt.sources).toEqual(profileToSources(profile).filter((source) => source.lang === lang
      && (source.kind === 'resume' || source.kind === 'profile_field')));
    expect(prompt.sources.some((source: { id: string }) => source.id.includes('shared'))).toBe(true);
    expect(prompt.sources.some((source: { id: string }) => source.id.includes('unconfirmed-field'))).toBe(true);
    expect(result.summary).toMatchObject({ version: 2, jdSourceId: selected.id, lang: 'zh', resumeLang: lang });
  });

  it.each(['zh', 'en'] as const)('没有 %s 简历时回退另一语言，输出固定中文', async (lang) => {
    const selected = jdSource(loadJds().find((item) => item.lang === lang)!);
    const profile = structuredClone(algo);
    delete profile.resumes[lang]; profile.fields = profile.fields.filter((field) => field.lang !== lang);
    const otherLang = lang === 'zh' ? 'en' : 'zh';
    const { engine, model } = engineWith(match);
    const result = await engine.buildMatch({ jd: selected, profile });
    expect(result.summary).toMatchObject({ lang: 'zh', resumeLang: otherLang });
    const prompt = JSON.parse(model.mock.calls[0]![0].prompt);
    expect(prompt.sources).toEqual(profileToSources(profile).filter((source) => source.lang === otherLang
      && (source.kind === 'resume' || source.kind === 'profile_field')));
    expect(prompt.lang).toBe('zh');
    expect(prompt.resumeLang).toBe(otherLang);
  });

  it('没导入简历、也没填经历时抛 NoResumeError，只有姓名邮箱不算，不调用模型', async () => {
    const { engine, model } = engineWith(match);
    const profile = { ...algo, resumes: {}, fields: algo.fields.filter((field) => field.section === 'basic') };
    await expect(engine.buildMatch({ jd, profile })).rejects.toBeInstanceOf(NoResumeError);
    await expect(engine.buildMatch({ jd, profile })).rejects.toThrow(NO_RESUME_MESSAGE);
    expect(model).not.toHaveBeenCalled();
  });

  it('使用新的 schema，并逐字带上全部评分尺和维度 key', async () => {
    const { engine, model } = engineWith(match);
    await engine.buildMatch({ jd, profile: algo });
    const request = model.mock.calls[0]![0];
    expect(request.schema).toBe(matchOutputSchema);
    for (const key of MATCH_DIMENSIONS) {
      expect(request.system).toContain(key);
      expect(request.system).toContain(MATCH_RUBRIC[key]);
    }
    expect(request.system).toContain('资料里没写的不要当成用户会');
    expect(request.system).toContain('overview 写 2-4 句');
    expect(request.system).toContain('advice 写一句');
  });

  it('维度按固定顺序排序，返回完整 v2 摘要且 findings 为空', async () => {
    const { engine } = engineWith(match);
    const result = await engine.buildMatch({ jd, profile: algo });
    expect(result.summary).toEqual({
      version: 2, jdSourceId: jd.id, lang: 'zh', resumeLang: 'zh', langRequirement: null,
      dimensions: [
        { dimension: 'skills', score: 70 }, { dimension: 'experience', score: 65 },
        { dimension: 'education', score: 90 }, { dimension: 'domain', score: 40 },
      ],
      overview: match.overview, strengths: match.strengths, gaps: match.gaps, advice: match.advice,
      createdAt: expect.any(String),
    });
    expect(new Date(result.summary.createdAt).toISOString()).toBe(result.summary.createdAt);
    expect(result.summary).not.toHaveProperty('items');
  });

  it('文字原样保留，不要求引用', async () => {
    const output = { ...match, overview: '我主导了服务百万用户的项目。非常适合该岗位。' };
    const { engine } = engineWith(output);
    const result = await engine.buildMatch({ jd, profile: algo });
    expect(result.summary.overview).toBe(output.overview);
  });

  it.each([
    { name: '缺一个维度', dimensions: match.dimensions.slice(1) },
    { name: '重复维度', dimensions: [...match.dimensions, match.dimensions[0]] },
    { name: '负分', dimensions: match.dimensions.map((d) => ({ ...d, score: -1 })) },
    { name: '超过100', dimensions: match.dimensions.map((d) => ({ ...d, score: 101 })) },
    { name: '非整数', dimensions: match.dimensions.map((d) => ({ ...d, score: 50.5 })) },
  ])('$name 返回统一格式错误', async ({ dimensions }) => {
    const { engine } = engineWith({ ...match, dimensions });
    await expect(engine.buildMatch({ jd, profile: algo })).rejects.toThrow('Claude 返回的匹配度格式不正确，请重试');
  });

  it('允许边界分数 0 和 100', async () => {
    const dimensions = match.dimensions.map((d, index) => ({ ...d, score: index % 2 ? 100 : 0 }));
    const { engine } = engineWith({ ...match, dimensions });
    expect((await engine.buildMatch({ jd, profile: algo })).summary.dimensions).toHaveLength(4);
  });

  it.each([null, {}, { ...match, overview: null }, { ...match, strengths: [123] }, { ...match, unexpected: true }])(
    '外层格式错误返回统一格式错误：%j', async (output) => {
      const { engine } = engineWith(output);
      await expect(engine.buildMatch({ jd, profile: algo })).rejects.toThrow('Claude 返回的匹配度格式不正确，请重试');
    },
  );

  it('优势和差距先去掉空白条，再只留前三条', async () => {
    const { engine } = engineWith({
      ...match,
      strengths: ['  ', ' 优势一。 ', '', '优势二。', '\n', '优势三。', '优势四。'],
      gaps: ['', '差距一。', '\t', ' 差距二。 ', '差距三。', '差距四。'],
    });
    const result = await engine.buildMatch({ jd, profile: algo });
    expect(result.summary.strengths).toEqual(['优势一。', '优势二。', '优势三。']);
    expect(result.summary.gaps).toEqual(['差距一。', '差距二。', '差距三。']);
  });

  it('JD 中找不到的公司名和岗位名仍留空', async () => {
    const { engine } = engineWith({ ...match, company: 'JD 原文里没有的公司', role: 'JD 原文里没有的岗位' });
    expect(await engine.buildMatch({ jd, profile: algo })).toMatchObject({ company: '', role: '' });
  });

  it('JD 中存在的公司名和岗位名正常返回', async () => {
    const source = { ...jd, text: `栖桐科技\nAI 应用开发工程师\n${jd.text}` };
    const { engine } = engineWith({ ...match, company: '栖桐科技', role: 'AI 应用开发工程师' });
    expect(await engine.buildMatch({ jd: source, profile: algo })).toMatchObject({ company: '栖桐科技', role: 'AI 应用开发工程师' });
  });

  it('英文 JD 使用英文简历，但 summary.lang 为 zh 且提示词明确要求中文', async () => {
    const selected = jdSource(loadJds().find((item) => item.lang === 'en')!);
    const { engine, model } = engineWith(match);
    const result = await engine.buildMatch({ jd: selected, profile: algo });
    expect(result.summary).toMatchObject({ lang: 'zh', resumeLang: 'en' });
    expect(model.mock.calls[0]![0].system).toContain('overview、strengths、gaps、advice 一律用中文写，不管 JD 或简历是什么语言');
  });

  it.each([
    { lang: 'en', quote: '请投递英文简历。' },
    { lang: 'zh', quote: 'Please apply with a Chinese resume.' },
  ])('保留 JD 中有原句的申请材料语言要求：$lang', async (langRequirement) => {
    const selected = { ...jd, text: `${jd.text}\n${langRequirement.quote}` };
    const { engine } = engineWith({ ...match, langRequirement });
    const result = await engine.buildMatch({ jd: selected, profile: algo });
    expect(result.summary.langRequirement).toEqual(langRequirement);
  });

  it.each(['JD 没有这条英文简历要求', '', '   '])('引用在 JD 里找不到或为空时置 null：%j', async (quote) => {
    const { engine } = engineWith({ ...match, langRequirement: { lang: 'en', quote } });
    expect((await engine.buildMatch({ jd, profile: algo })).summary.langRequirement).toBeNull();
  });

  it('没有申请语言要求时 null 正常通过，提示词区分材料要求和语言能力', async () => {
    const { engine, model } = engineWith(match);
    const result = await engine.buildMatch({ jd, profile: algo });
    expect(result.summary.langRequirement).toBeNull();
    const system = model.mock.calls[0]![0].system;
    expect(system).toContain('只有 JD 明确要求申请材料（简历等）用某种语言时才填写 langRequirement');
    expect(system).toContain('quote 必须逐字复制 JD 原句');
    expect(system).toContain('只写「英语流利」等语言能力要求，或者没写申请材料语言要求，langRequirement 输出 null');
  });
});

it('注入拒绝响应时抛出可读错误，不继续拆字段', async () => {
  const engine = createEngine({ apiKey: '' }, { model: async () => ({ stop_reason: 'refusal', content: [] }) });
  await expect(engine.splitFields(algo.resumes.zh!)).rejects.toThrow('拒绝了这次请求');
});
