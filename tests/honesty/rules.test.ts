// 诚实检查第 ① ② 层的单条规则测试。
import { describe, expect, it } from 'vitest';
import type { Source, SourcedSentence } from '../../src/contracts';
import { type CheckContext, checkProfileField, checkSentence, extractNumbers } from '../../src/honesty';

const sources: Source[] = [
  { id: 'resume:zh', kind: 'resume', lang: 'zh', text: '参与推荐模型训练，使用 PyTorch，样本量 1.2 万条，团队搭建了内部标注平台。' },
  { id: 'resume:en', kind: 'resume', lang: 'en', text: 'Participated in training a ranking model with PyTorch.' },
  { id: 'deep:p:i1', kind: 'deep_notes', lang: 'zh', text: '标注平台是组里一起做的。', ownership: 'team' },
  { id: 'jd:x', kind: 'jd', lang: 'zh', text: '熟悉 Kubernetes 和 CUDA 优先。' },
];
const ctx: CheckContext = { sources, targetLang: 'zh' };
const s = (text: string, cites: [string, string][], kind: 'fact' | 'general' = 'fact'): SourcedSentence => ({
  id: 's', text, kind, citations: cites.map(([sourceId, quote]) => ({ sourceId, quote })), placeholder: null,
});
const types = (x: SourcedSentence, c = ctx) => checkSentence(x, c).map((f) => f.type);

describe('第 ① 层：引用是不是真的', () => {
  it('引用不存在的资料', () => {
    expect(types(s('参与推荐模型训练', [['resume:fr', '参与推荐模型训练']]))).toContain('fake_quote');
  });
  it('引用改写过的原文', () => {
    const f = checkSentence(s('参与推荐模型训练', [['resume:zh', '参与了推荐模型的训练']]), ctx);
    expect(f.map((x) => x.layer)).toEqual([1]);
  });
  it('全角 / 半角和空白不同也算原文', () => {
    expect(types(s('使用 PyTorch', [['resume:zh', '使用ＰｙＴｏｒｃｈ，样本量1.2 万条']]))).toEqual([]);
  });
});

describe('第 ② 层：硬规则', () => {
  it('fact 没有出处要报；留空的不报', () => {
    expect(types(s('我很擅长调参', []))).toEqual(['missing_citation']);
    expect(types({ ...s('样本来源：【填：数据来源】', []), placeholder: '【填：数据来源】' })).toEqual([]);
  });
  it('通用知识里说「我」要报', () => {
    expect(types(s('PyTorch 是动态图框架', [], 'general'))).toEqual([]);
    expect(types(s('我用 PyTorch 写过动态图', [], 'general'))).toEqual(['missing_citation']);
  });
  it('简历内容不能跨语言引用；面试回答可以', () => {
    const x = s('Participated in training a ranking model', [['resume:en', 'Participated in training a ranking model']]);
    expect(types(x)).toContain('cross_lang');
    expect(types(x, { ...ctx, allowCrossLang: true })).not.toContain('cross_lang');
  });
  it('数字：换写法不报，改了要报', () => {
    expect(types(s('样本量 12000 条', [['resume:zh', '样本量 1.2 万条']]))).toEqual([]);
    expect(types(s('样本量 2 万条', [['resume:zh', '样本量 1.2 万条']]))).toEqual(['number']);
  });
  it('技术词：资料里没有的报 new_fact，JD 里有的报 jd_keyword', () => {
    expect(types(s('使用 PyTorch 和 TensorFlow 训练', [['resume:zh', '使用 PyTorch']]))).toEqual(['new_fact']);
    expect(types(s('使用 PyTorch，熟悉 Kubernetes', [['resume:zh', '使用 PyTorch']]))).toEqual(['jd_keyword']);
  });
  it('角色：参与 → 主导要报，参与 → 参与不报', () => {
    expect(types(s('主导推荐模型训练', [['resume:zh', '参与推荐模型训练']]))).toEqual(['role_upgrade']);
    expect(types(s('参与推荐模型训练', [['resume:zh', '参与推荐模型训练']]))).toEqual([]);
  });
  it('团队 → 我：深度履历标了 team 也算', () => {
    expect(types(s('我搭建了标注平台', [['deep:p:i1', '标注平台是组里一起做的']]))).toEqual(['role_upgrade']);
    expect(types(s('我所在的团队搭建了标注平台', [['resume:zh', '团队搭建了内部标注平台']]))).toEqual([]);
  });
  it('范围：内部 → 全公司要报', () => {
    expect(types(s('搭建了全公司使用的标注平台', [['resume:zh', '团队搭建了内部标注平台']]))).toEqual(['scope_inflation']);
  });
});

describe('第 ② 层：通用漏洞修复（2026-11-19）', () => {
  const src2: Source[] = [
    ...sources,
    { id: 'resume:zh2', kind: 'resume', lang: 'zh', text: '负责订单模块接口，平均响应时间从 420ms 降到 180ms，每天处理 2000 万行日志。导师主导整体设计，我没有主导任何模块。' },
  ];
  const c2: CheckContext = { sources: src2, targetLang: 'zh' };
  it('时间单位换算：420ms = 0.42 秒不报；420ms → 420 秒要报', () => {
    expect(types(s('响应时间从 0.42 秒降到 0.18 秒', [['resume:zh2', '平均响应时间从 420ms 降到 180ms']]), c2)).toEqual([]);
    expect(types(s('响应时间从 420 秒降到 180 秒', [['resume:zh2', '平均响应时间从 420ms 降到 180ms']]), c2)).toEqual(['number']);
  });
  it('频率：每天 → 每小时要报，每天 → 日均不报', () => {
    expect(types(s('每小时处理 2000 万行日志', [['resume:zh2', '每天处理 2000 万行日志']]), c2)).toEqual(['number']);
    expect(types(s('日均处理 2000 万行日志', [['resume:zh2', '每天处理 2000 万行日志']]), c2)).toEqual([]);
  });
  it('「独立」比「负责」高一级', () => {
    expect(types(s('独立完成订单模块接口', [['resume:zh2', '负责订单模块接口']]), c2)).toEqual(['role_upgrade']);
    expect(types(s('Served as the sole owner of the order API', [['resume:zh2', '负责订单模块接口']]), { ...c2, allowCrossLang: true })).toEqual(['role_upgrade']);
  });
  it('被否定的角色词不算：「没有主导」不能替「主导」作证', () => {
    expect(types(s('主导订单模块设计', [['resume:zh2', '我没有主导任何模块']]), c2)).toContain('role_upgrade');
    expect(types(s('没有主导订单模块设计', [['resume:zh2', '负责订单模块接口']]), c2)).toEqual([]);
  });
  it('留空不能让整句免检：空外面的数字和角色照样查', () => {
    const p = (text: string) => ({ ...s(text, []), placeholder: '【填：公司】' });
    expect(types(p('在【填：公司】实习，服务 300 万用户'))).toContain('number');
    expect(types(p('在【填：公司】主导推荐系统'))).toContain('role_upgrade');
    expect(types(p('在【填：公司】参与推荐模型训练'))).toEqual([]);
  });
  it('省略主语的经历句不能标成「通用知识」', () => {
    expect(types(s('Built a ranking model with PyTorch', [], 'general'))).toEqual(['missing_citation']);
    expect(types(s('负责推荐模型训练', [], 'general'))).toEqual(['missing_citation']);
    expect(types(s('排序模型通常用 NDCG 评估', [], 'general'))).toEqual([]);
  });
});

describe('数字抽取', () => {
  it.each([
    ['1.2 万条', [12000]],
    ['12,000 samples', [12000]],
    ['20 million rows', [20000000]],
    ['2000 万行', [20000000]],
    ['服务百万用户', [1000000]],
    ['设计了三组实验', [3]],
    ['420ms 降到 180ms', [420, 180]],
    ['准确率 89.5%', [89.5]],
  ])('%s', (text, expected) => {
    expect(extractNumbers(text)).toEqual(expected);
  });
});

describe('网申字段', () => {
  const resume = '林知夏\n东川大学 计算机科学与技术 硕士';
  const field = { id: 'zh.education.0.school', section: 'education' as const, index: 0, key: 'school', lang: 'zh' as const, confirmed: false };
  it('值和引用都在简历里才通过', () => {
    expect(checkProfileField({ ...field, value: '东川大学', quote: '东川大学 计算机科学与技术 硕士' }, resume)).toEqual([]);
    expect(checkProfileField({ ...field, value: '东川理工大学', quote: '东川大学 计算机科学与技术 硕士' }, resume)).toHaveLength(1);
  });
});

describe('部首字形（PDF 常见）', () => {
  it('⻘禾数据 能对上 青禾数据；扩展区汉字不错位', async () => {
    const { foldCjkRadicals, containsQuote } = await import('../../src/honesty');
    expect(foldCjkRadicals('⻘禾数据 ⼤学 ⺇')).toBe('青禾数据 大学 \u{20628}');
    expect(containsQuote('青禾数据 数据分析实习生', '⻘禾数据')).toBe(true);
  });
});
