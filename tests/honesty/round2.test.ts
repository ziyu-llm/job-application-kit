// 第 2 轮的诚实检查：关于公司的句子、在原文里定位 before、第 ③ 层的前后处理（用假模型，不花钱）。
import { describe, expect, it, vi } from 'vitest';
import type { Source, SourcedSentence } from '../../src/contracts';
import {
  type CheckContext,
  checkGenerated,
  checkSentence,
  findQuoteSpan,
  meaningCheckItems,
  meaningFindings,
} from '../../src/honesty';

const sources: Source[] = [
  { id: 'resume:zh', kind: 'resume', lang: 'zh', text: '张三\n团队共 5 人，我负责数据清洗，使用 Python。\n参与推荐模型训练。' },
  { id: 'deep:p:i1', kind: 'deep_notes', lang: 'zh', text: '标注平台是组里一起做的。', ownership: 'team' },
  { id: 'jd:x', kind: 'jd', lang: 'zh', text: '负责大模型评测体系建设，团队规模 20 人。' },
];
const ctx: CheckContext = { sources, targetLang: 'zh' };
const s = (id: string, text: string, cites: [string, string][], kind: SourcedSentence['kind'] = 'fact'): SourcedSentence => ({
  id, text, kind, citations: cites.map(([sourceId, quote]) => ({ sourceId, quote })), placeholder: null,
});
const types = (x: SourcedSentence) => checkSentence(x, ctx).map((f) => f.type);

describe('关于公司的句子（company）', () => {
  it('引用岗位描述、不说自己 → 通过；岗位描述里的技术词不算照搬', () => {
    expect(types(s('a', '这个岗位负责大模型评测体系建设', [['jd:x', '负责大模型评测体系建设']], 'company'))).toEqual([]);
  });
  it('没有引用', () => {
    expect(types(s('a', '贵司是行业领先的公司', [], 'company'))).toEqual(['missing_citation']);
  });
  it('引用的不是岗位描述', () => {
    expect(types(s('a', '这个岗位要做数据清洗', [['resume:zh', '我负责数据清洗']], 'company'))).toEqual(['missing_citation']);
  });
  it('其实在说自己', () => {
    expect(types(s('a', '我负责大模型评测体系建设', [['jd:x', '负责大模型评测体系建设']], 'company'))).toEqual(['missing_citation']);
  });
  it('数字对不上', () => {
    expect(types(s('a', '团队规模 50 人', [['jd:x', '团队规模 20 人']], 'company'))).toEqual(['number']);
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

describe('第 ③ 层：挑句子、附原文', () => {
  const sentences = [
    s('ok', '负责数据清洗（Python）', [['resume:zh', '我负责数据清洗，使用 Python']]),
    s('flagged12', '主导推荐模型训练', [['resume:zh', '参与推荐模型训练']]),
    s('general', '数据清洗决定模型效果的上限', [], 'general'),
    { ...s('blank', '【填：实习成果】', []), placeholder: '实习成果' },
    s('company', '这个岗位负责大模型评测体系建设', [['jd:x', '负责大模型评测体系建设']], 'company'),
  ];

  // v0.2 起（任务单 02）：② 怀疑的句子也送，带上怀疑；没被怀疑的 general 和只留了空的句子照旧不送
  it('挑有引用的 fact / company 句和 ② 怀疑的句子；附上引用所在的整行、归属和 ② 的怀疑', () => {
    const early = sentences.flatMap((x) => checkSentence(x, ctx));
    expect(early.map((f) => `${f.sentenceId}:${f.layer}`)).toEqual(['flagged12:2']);
    const items = meaningCheckItems(sentences, ctx, early);
    expect(items.map((i) => i.sentenceId)).toEqual(['ok', 'flagged12', 'company']);
    expect(items[0]!.evidence[0]).toMatchObject({ sourceKind: 'resume', ownership: null, context: '团队共 5 人，我负责数据清洗，使用 Python。' });
    expect(items[0]!.suspicions).toEqual([]);
    expect(items[1]!.suspicions).toEqual([{ type: 'role_upgrade', reason: '角色从「参与」升级成了「主导」' }]);
  });

  it('深度履历带上归属', () => {
    const items = meaningCheckItems([s('d', '组里一起做了标注平台', [['deep:p:i1', '标注平台是组里一起做的']])], ctx, []);
    expect(items[0]!.evidence[0]!.ownership).toBe('team');
  });
});

describe('第 ③ 层：模型输出 → findings', () => {
  const items = meaningCheckItems([s('ok', '负责数据清洗', [['resume:zh', '我负责数据清洗']])], ctx, []);

  it('转成 layer 3；同一句只留第一条', () => {
    const out = meaningFindings({
      problems: [
        { sentenceId: 'ok', type: 'role_upgrade', reason: '原文是团队 5 人中负责一部分' },
        { sentenceId: 'ok', type: 'new_fact', reason: '重复' },
      ],
    }, items);
    expect(out).toEqual([{ sentenceId: 'ok', layer: 3, type: 'role_upgrade', reason: '原文是团队 5 人中负责一部分' }]);
  });

  it('格式不对就抛错，不能当成「没问题」', () => {
    expect(() => meaningFindings({ problems: [{ sentenceId: 'ok', type: 'fake_quote', reason: '' }] }, items)).toThrow('诚实检查没有完成');
    expect(() => meaningFindings(null, items)).toThrow();
  });
});

describe('checkGenerated：三层一起跑', () => {
  it('①② 先查，没被 ① 拦下的合并成一次模型调用；② 的怀疑不直接返回', async () => {
    const model = vi.fn().mockResolvedValue({ problems: [{ sentenceId: 'b', type: 'scope_inflation', reason: '原文没说全公司' }] });
    const out = await checkGenerated([
      s('a', '主导推荐模型训练', [['resume:zh', '参与推荐模型训练']]),
      s('b', '负责数据清洗', [['resume:zh', '我负责数据清洗']]),
      s('c', '使用 Python', [['resume:zh', '使用 Python']]),
    ], ctx, model);
    expect(model).toHaveBeenCalledTimes(1);
    const prompt = JSON.parse(model.mock.calls[0]![0].prompt);
    expect(prompt.sentences.map((x: { sentenceId: string }) => x.sentenceId)).toEqual(['a', 'b', 'c']);
    expect(out.map((f) => `${f.sentenceId}:${f.layer}`)).toEqual(['b:3']);
  });

  it('没有要 ③ 查的句子就不调用模型', async () => {
    const model = vi.fn();
    await checkGenerated([s('g', '数据清洗很重要', [], 'general')], ctx, model);
    expect(model).not.toHaveBeenCalled();
  });

  it('③ 指出了问题但写错句子编号：再问一次；还不对就抛错，不当成没问题', async () => {
    const wrong = { problems: [{ sentenceId: 'a:2', type: 'role_upgrade', reason: '原文是参与' }] };
    const right = { problems: [{ sentenceId: 'a', type: 'role_upgrade', reason: '原文是参与' }] };
    const sentence = s('a', '主导推荐模型训练', [['resume:zh', '参与推荐模型训练']]);
    const model = vi.fn().mockResolvedValueOnce(wrong).mockResolvedValueOnce(right);
    expect((await checkGenerated([sentence], ctx, model)).map((f) => f.sentenceId)).toEqual(['a']);
    const stubborn = vi.fn().mockResolvedValue(wrong);
    await expect(checkGenerated([sentence], ctx, stubborn)).rejects.toThrow('诚实检查没有完成');
    expect(stubborn).toHaveBeenCalledTimes(2);
  });

  it('同一次回复里一条编号对、一条错：重问以后，对的那条不会丢', async () => {
    const mixed = { problems: [{ sentenceId: 'a', type: 'role_upgrade', reason: '原文是参与' }, { sentenceId: 'zzz', type: 'new_fact', reason: '原文没有' }] };
    const model = vi.fn().mockResolvedValueOnce(mixed).mockResolvedValueOnce({ problems: [] });
    expect((await checkGenerated([s('a', '主导推荐模型训练', [['resume:zh', '参与推荐模型训练']])], ctx, model)).map((f) => f.sentenceId)).toEqual(['a']);
  });

  it('编号写成了第 ① 层已经拦下、没送过去的句子：也重问，不当成说过了', async () => {
    const fake = s('a', '带 30 人团队', [['resume:zh', '我带了 30 人的团队']]);
    const sent = s('b', '负责数据清洗', [['resume:zh', '我负责数据清洗']]);
    const model = vi.fn().mockResolvedValueOnce({ problems: [{ sentenceId: 'a', type: 'new_fact', reason: '原文没有' }] })
      .mockResolvedValueOnce({ problems: [{ sentenceId: 'b', type: 'new_fact', reason: '原文没有' }] });
    expect((await checkGenerated([fake, sent], ctx, model)).map((f) => `${f.sentenceId}:${f.layer}`)).toEqual(['a:1', 'b:3']);
    expect(model).toHaveBeenCalledTimes(2);
  });

  it('种类是程序标的句子（顶上的出题思路）：前两层没看出问题也送第 ③ 层', async () => {
    const line = s('prep:q1:o1', '全国算法竞赛冠军，作为例子展开', [], 'general');
    const model = vi.fn().mockResolvedValue({ problems: [{ sentenceId: line.id, type: 'missing_citation', reason: '没有出处' }] });
    expect((await checkGenerated([line], { ...ctx, interviewAnswer: true, unlabeled: new Set([line.id]) }, model)).map((f) => f.sentenceId)).toEqual([line.id]);
  });

  it('模型调用失败就抛错', async () => {
    const model = vi.fn().mockRejectedValue(new Error('网络错误'));
    await expect(checkGenerated([s('b', '负责数据清洗', [['resume:zh', '我负责数据清洗']])], ctx, model)).rejects.toThrow('网络错误');
  });
});
