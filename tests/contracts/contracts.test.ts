// 交接单的校验函数测试。
import { describe, expect, it } from 'vitest';
import {
  type Profile,
  fieldExtractionSchema,
  isExtensionMessage,
  isPlausibleApiKey,
  matchOutputSchema,
  profileToSources,
  sourcedSentenceSchema,
  stripSecrets,
  MATCH_DIMENSIONS,
  NoResumeError,
  NO_RESUME_MESSAGE,
  isMatchV2,
  langConflict,
  matchVerdict,
  overallScore,
  sortDimensions,
  validateDimensionScores,
  validateProfileField,
  validateSchema,
  validateSourcedSentence,
} from '../../src/contracts';
import { personas } from '../fixtures/load';

describe('SourcedSentence', () => {
  const ok = { id: 'a', text: '参与推荐模型训练', kind: 'fact', citations: [{ sourceId: 'resume:zh', quote: '参与推荐模型训练' }], placeholder: null };
  it('合法的句子通过', () => expect(validateSourcedSentence(ok).ok).toBe(true));
  it('fact 没有出处也没有留空，不通过', () => {
    expect(validateSourcedSentence({ ...ok, citations: [] }).ok).toBe(false);
    expect(validateSourcedSentence({ ...ok, citations: [], placeholder: '【填：x】' }).ok).toBe(true);
  });
  it('多余字段、错误枚举不通过', () => {
    expect(validateSourcedSentence({ ...ok, extra: 1 }).errors[0]).toContain('不允许的字段');
    expect(validateSourcedSentence({ ...ok, kind: 'opinion' }).ok).toBe(false);
    expect(validateSourcedSentence({ ...ok, placeholder: undefined }).ok).toBe(false);
  });
});

describe('给 structured outputs 的 schema 只用支持的子集', () => {
  const banned = ['minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems', 'pattern'];
  const walk = (node: unknown, path: string, out: string[]) => {
    if (!node || typeof node !== 'object') return;
    const obj = node as Record<string, unknown>;
    for (const b of banned) if (b in obj) out.push(`${path}.${b}`);
    if (obj.type === 'object' && obj.additionalProperties !== false) out.push(`${path}: 缺少 additionalProperties: false`);
    for (const [k, v] of Object.entries(obj)) walk(v, `${path}.${k}`, out);
  };
  it.each([
    ['sourcedSentenceSchema', sourcedSentenceSchema],
    ['fieldExtractionSchema', fieldExtractionSchema],
    ['matchOutputSchema', matchOutputSchema],
  ])('%s', (_name, schema) => {
    const problems: string[] = [];
    walk(schema, '$', problems);
    expect(problems).toEqual([]);
  });
});

describe('匹配度 v2', () => {
  const dims = [
    { dimension: 'skills', score: 40 },
    { dimension: 'experience', score: 10 },
    { dimension: 'education', score: 60 },
    { dimension: 'domain', score: 11 },
  ];
  it('4 个维度齐全、不重复、0-100 整数才通过', () => {
    expect(validateDimensionScores(dims).ok).toBe(true);
    expect(validateDimensionScores(dims.slice(0, 3)).ok).toBe(false);
    expect(validateDimensionScores([...dims.slice(0, 3), { dimension: 'skills', score: 50 }]).ok).toBe(false);
    expect(validateDimensionScores([...dims.slice(0, 3), { dimension: 'domain', score: 101 }]).ok).toBe(false);
    expect(validateDimensionScores([...dims.slice(0, 3), { dimension: 'domain', score: 50.5 }]).ok).toBe(false);
  });
  it('维度按固定顺序排', () => {
    expect(sortDimensions([...dims].reverse() as never).map((d) => d.dimension)).toEqual([...MATCH_DIMENSIONS]);
  });
  it('总分是平均数，结论档按 80/60/40/20 划线', () => {
    expect(overallScore({ dimensions: dims as never })).toBe(30); // 121 / 4 = 30.25
    expect([80, 79, 60, 59, 40, 39, 20, 19].map(matchVerdict))
      .toEqual(['strong', 'good', 'good', 'moderate', 'moderate', 'weak', 'weak', 'poor']);
  });
  it('模型输出的整体格式能通过 schema', () => {
    const out = { company: '', role: '', dimensions: dims, overview: '整体偏弱。', strengths: ['会 Python'], gaps: [], advice: '可以投。', langRequirement: null };
    expect(validateSchema(matchOutputSchema, out)).toEqual([]);
    expect(validateSchema(matchOutputSchema, { ...out, langRequirement: { lang: 'en', quote: 'Please submit an English resume' } })).toEqual([]);
    expect(validateSchema(matchOutputSchema, { ...out, langRequirement: { lang: 'fr', quote: 'x' } })).not.toEqual([]);
  });
  it('只在 JD 要求的语言和岗位不同时提醒', () => {
    const req = { lang: 'en' as const, quote: '请投递英文简历' };
    expect(langConflict('zh', { langRequirement: req })).toEqual(req);
    expect(langConflict('en', { langRequirement: req })).toBeNull();
    expect(langConflict('zh', { langRequirement: null })).toBeNull();
    expect(langConflict('zh', {})).toBeNull();
  });
  it('认得出旧格式', () => {
    expect(isMatchV2({ jdSourceId: 'jd:p', lang: 'zh', items: [], createdAt: '' })).toBe(false);
    expect(isMatchV2(undefined)).toBe(false);
  });
  it('没简历的错误带固定提示', () => {
    const e = new NoResumeError();
    expect(e.message).toBe(NO_RESUME_MESSAGE);
    expect(e).toBeInstanceOf(Error);
  });
});

describe('ProfileField', () => {
  const f = { id: 'zh.education.0.school', section: 'education', index: 0, key: 'school', value: '东川大学', lang: 'zh', quote: '东川大学', confirmed: false };
  it('合法字段通过', () => expect(validateProfileField(f).ok).toBe(true));
  it('userEdited 可选，必须是布尔值', () => {
    expect(validateProfileField({ ...f, userEdited: true }).ok).toBe(true);
    expect(validateProfileField({ ...f, userEdited: 'yes' }).ok).toBe(false);
  });
  it('section 下不允许的 key 不通过', () => expect(validateProfileField({ ...f, key: 'salary' }).ok).toBe(false));
  it('邮箱必须是 shared，学校不能是 shared', () => {
    expect(validateProfileField({ ...f, section: 'basic', key: 'email', lang: 'zh' }).ok).toBe(false);
    expect(validateProfileField({ ...f, lang: 'shared' }).ok).toBe(false);
  });
});

describe('profileToSources', () => {
  it('字段不用确认也进入出处；shared 字段按两种语言各出一条；深度履历带归属', () => {
    const p: Profile = {
      ...personas.algo,
      fields: [
        ...personas.algo.fields,
        { id: 'zh.basic.0.city', section: 'basic', index: 0, key: 'city', value: '杭州', lang: 'zh', quote: '杭州', confirmed: false },
      ],
    };
    const ids = profileToSources(p).map((s) => s.id);
    expect(ids).toContain('field:zh.basic.0.city');
    expect(ids).toContain('field:shared.basic.0.email:zh');
    expect(ids).toContain('field:shared.basic.0.email:en');
    expect(profileToSources(p).find((s) => s.id === 'deep:xingtu:i1')?.ownership).toBe('participated');
  });
  it('三份虚构简历的字段都合法', () => {
    for (const p of Object.values(personas)) {
      for (const f of p.fields) expect(validateProfileField(f).errors).toEqual([]);
    }
  });
});

describe('消息和设置', () => {
  it('只认识约定好的消息', () => {
    expect(isExtensionMessage({ type: 'GET_SELECTION' })).toBe(true);
    expect(isExtensionMessage({ type: 'SELECTION_CAPTURED', text: 'x', url: 'u', pageTitle: 't', lang: { lang: 'zh', confidence: 'high' } })).toBe(true);
    expect(isExtensionMessage({ type: 'SELECTION_CAPTURED', text: 'x' })).toBe(false);
    // 任务单 06：PAGE_LANG 可以带 jobLike（像不像岗位描述），带了就必须是 true / false
    expect(isExtensionMessage({ type: 'PAGE_LANG', url: 'u', lang: { lang: 'zh', confidence: 'high' } })).toBe(true);
    expect(isExtensionMessage({ type: 'PAGE_LANG', url: 'u', lang: { lang: 'zh', confidence: 'high' }, jobLike: true })).toBe(true);
    expect(isExtensionMessage({ type: 'PAGE_LANG', url: 'u', lang: { lang: 'zh', confidence: 'high' }, jobLike: 'yes' })).toBe(false);
    expect(isExtensionMessage({ type: 'HACK' })).toBe(false);
    expect(isExtensionMessage('GET_SELECTION')).toBe(false);
  });
  it('key 格式粗检查；导出备份时去掉 key', () => {
    expect(isPlausibleApiKey('sk-ant-api03-' + 'a'.repeat(30))).toBe(true);
    expect(isPlausibleApiKey('apikey_' + 'a'.repeat(30))).toBe(false);
    const stripped = stripSecrets({ profile: personas.eng, packs: [], settings: { apiKey: 'sk-ant-x' } });
    expect(stripped.settings.apiKey).toBeNull();
  });
});
