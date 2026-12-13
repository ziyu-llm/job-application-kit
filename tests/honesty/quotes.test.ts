// 在原文里找引用：比较前统一写法、定位、核对拆出来的网申字段。
import { describe, expect, it } from 'vitest';
import { containsQuote, fieldFoundInResume, findQuoteSpan, foldCjkRadicals } from '../../src/honesty';

describe('containsQuote：引用是不是真的在原文里', () => {
  const text = '参与推荐模型训练，使用 PyTorch，样本量 1.2 万条。';
  it('全角 / 半角和空白不同也算原文', () => {
    expect(containsQuote(text, '使用ＰｙＴｏｒｃｈ，样本量1.2 万条')).toBe(true);
  });
  it('改写过的不算，空的也不算', () => {
    expect(containsQuote(text, '参与了推荐模型的训练')).toBe(false);
    expect(containsQuote(text, '  ')).toBe(false);
  });
});

describe('findQuoteSpan：在原文里找到引用的那一段', () => {
  it('空白、全角不同也能定位，返回原文原样的那一段', () => {
    const text = '项目：\n使用 ＰｙＴｏｒｃｈ  训练模型，样本 1.2 万条。';
    const span = findQuoteSpan(text, '使用PyTorch 训练模型')!;
    expect(text.slice(span.start, span.end)).toBe('使用 ＰｙＴｏｒｃｈ  训练模型');
  });
  it('扩展区汉字（一个字占两个位置）也不切坏', () => {
    const text = '甲𠀀乙丙';
    const span = findQuoteSpan(text, '𠀀乙')!;
    expect(text.slice(span.start, span.end)).toBe('𠀀乙');
  });
  it('找不到返回 null', () => {
    expect(findQuoteSpan('abc', 'abd')).toBeNull();
    expect(findQuoteSpan('abc', '  ')).toBeNull();
  });
});

describe('网申字段', () => {
  const resume = '林知夏\n东川大学 计算机科学与技术 硕士';
  const field = { id: 'zh.education.0.school', section: 'education' as const, index: 0, key: 'school', lang: 'zh' as const, confirmed: false };
  const quote = '东川大学 计算机科学与技术 硕士';
  it('值和引用都在简历里才算数', () => {
    expect(fieldFoundInResume({ ...field, value: '东川大学', quote }, resume)).toBe(true);
    expect(fieldFoundInResume({ ...field, value: '东川理工大学', quote }, resume)).toBe(false);
    expect(fieldFoundInResume({ ...field, value: '东川大学', quote: '东川大学 博士' }, resume)).toBe(false);
  });
});

describe('部首字形（PDF 常见）', () => {
  it('⻘禾数据 能对上 青禾数据；扩展区汉字不错位', () => {
    expect(foldCjkRadicals('⻘禾数据 ⼤学 ⺇')).toBe('青禾数据 大学 \u{20628}');
    expect(containsQuote('青禾数据 数据分析实习生', '⻘禾数据')).toBe(true);
  });
});
