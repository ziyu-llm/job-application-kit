// v0.2 任务单 02：第 ② 层只怀疑，交给第 ③ 层定（ADR 0002）。
// ① 查出的照旧直接拦、不送 ③；② 查出的标成「可疑」，连同怀疑一起送 ③，拦不拦、原因是什么都听 ③ 的。
// 全部用假的模型回复，不调真模型。人、公司、岗位描述都是虚构的。
import { describe, expect, it, vi } from 'vitest';
import { type Source, type SourcedSentence, interviewSources } from '../../src/contracts';
import { type CheckContext, type MeaningCheckItem, checkGenerated, checkSentence } from '../../src/honesty';
import { algo } from '../fixtures/personas/algo';

const jdZh: Source = { id: 'jd:fake-zh', kind: 'jd', lang: 'zh', text: '1. 负责客服场景的意图识别模型训练和评测\n2. 熟悉 PyTorch\n3. 有 Spark 大规模数据处理经验优先' };
const jdEn: Source = { id: 'jd:fake-en', kind: 'jd', lang: 'en', text: 'Train and evaluate intent classification models. Experience with Spark is a plus.' };
const interview = (lang: 'zh' | 'en'): CheckContext => ({
  sources: [...interviewSources(algo, lang).sources, lang === 'zh' ? jdZh : jdEn],
  targetLang: lang, allowCrossLang: true, interviewAnswer: true,
});
const s = (id: string, text: string, cites: [string, string][] = [], over: Partial<SourcedSentence> = {}): SourcedSentence => ({
  id, text, kind: 'fact', citations: cites.map(([sourceId, quote]) => ({ sourceId, quote })), placeholder: null, ...over,
});

/** 假的第 ③ 层：按给定的结论回复，并记下送来的句子 */
function fakeMeaning(problems: { sentenceId: string; type: string; reason: string }[] = []) {
  return vi.fn(async (_request: { system: string; prompt: string }) => ({ problems }));
}
const sent = (model: ReturnType<typeof fakeMeaning>): MeaningCheckItem[] => JSON.parse(model.mock.calls[0]![0].prompt).sentences;

// ② 一定会怀疑的句子：深度履历写的是「参与」，这里写成「主导」
const upgraded = s('up', '意图分类模型的优化由我主导。', [['deep:xingtu:i1', '我参与了其中的数据和微调实验部分']]);
// 三层都挑不出毛病的句子
const plain = s('ok', '标注数据清洗流程是我一个人搭的。', [['deep:xingtu:i2', '标注数据清洗流程是我一个人搭的']]);
// ① 会拦的句子：引用在原文里找不到，同时数字也对不上（② 也会怀疑）
const fake = s('fake', '我把准确率提升到 95%。', [['deep:xingtu:i1', '我把准确率提升到 95%']]);

describe('② 只怀疑，③ 定拦不拦', () => {
  it('前提：② 的规则没变，照样怀疑这句「参与 → 主导」', () => {
    expect(checkSentence(upgraded, interview('zh')).map((f) => `${f.layer}:${f.type}`)).toEqual(['2:role_upgrade']);
  });

  it('② 怀疑、③ 判没问题：不拦，用户看不到这条怀疑', async () => {
    const model = fakeMeaning();
    expect(await checkGenerated([upgraded, plain], interview('zh'), model)).toEqual([]);
    expect(model).toHaveBeenCalledOnce();
  });

  it('② 怀疑、③ 判有问题：拦下，类型和原因都是 ③ 给的', async () => {
    const model = fakeMeaning([{ sentenceId: 'up', type: 'role_upgrade', reason: '原文说的是参与其中一部分，句子写成了由我主导。' }]);
    expect(await checkGenerated([upgraded, plain], interview('zh'), model)).toEqual([
      { sentenceId: 'up', layer: 3, type: 'role_upgrade', reason: '原文说的是参与其中一部分，句子写成了由我主导。' },
    ]);
  });

  it('① 查出问题：直接拦下，不送 ③；同一句的 ② 怀疑不再单独显示', async () => {
    expect(checkSentence(fake, interview('zh')).map((f) => f.layer)).toEqual([1, 2]);
    const model = fakeMeaning([{ sentenceId: 'fake', type: 'number', reason: '不该被采用' }]);
    const out = await checkGenerated([fake, plain], interview('zh'), model);
    expect(out).toEqual([expect.objectContaining({ sentenceId: 'fake', layer: 1, type: 'fake_quote' })]);
    expect(sent(model).map((i) => i.sentenceId)).toEqual(['ok']);
  });

  it('只有 ① 拦下的句子时不调用模型', async () => {
    const model = fakeMeaning();
    const out = await checkGenerated([fake], interview('zh'), model);
    expect(model).not.toHaveBeenCalled();
    expect(out.map((f) => f.layer)).toEqual([1]);
  });

  it('送给 ③ 的内容带着 ② 的怀疑；没被怀疑的句子带空列表', async () => {
    const model = fakeMeaning();
    await checkGenerated([upgraded, plain], interview('zh'), model);
    const items = sent(model);
    expect(items.map((i) => i.sentenceId)).toEqual(['up', 'ok']);
    expect(items[0]!.suspicions).toEqual([{ type: 'role_upgrade', reason: '角色从「参与」升级成了「主导」' }]);
    expect(items[1]!.suspicions).toEqual([]);
    expect(model.mock.calls[0]![0].system).toContain('suspicions');
  });

  it('一句被怀疑好几处：合成一条送过去，带上全部怀疑', async () => {
    const both = s('both', '意图分类模型的优化由我主导，准确率提升到 95%。', [['deep:xingtu:i1', '我参与了其中的数据和微调实验部分']]);
    const model = fakeMeaning();
    await checkGenerated([both], interview('zh'), model);
    expect(sent(model)).toHaveLength(1);
    expect(sent(model)[0]!.suspicions.map((x) => x.type).sort()).toEqual(['number', 'role_upgrade']);
  });

  it('所有句子（包括被怀疑的）仍合成一次 ③ 调用', async () => {
    const model = fakeMeaning();
    const general = s('gen', '我会先定位问题出在哪一环。', [], { kind: 'general' });
    const strict: CheckContext = { ...interview('zh'), interviewAnswer: false };
    await checkGenerated([upgraded, plain, general, fake], strict, model);
    expect(model).toHaveBeenCalledOnce();
    expect(sent(model).map((i) => i.sentenceId)).toEqual(['up', 'ok', 'gen']);
  });

  it('③ 调用失败：整个检查失败，不能把只查了一半的结果交出去', async () => {
    const model = vi.fn().mockRejectedValue(new Error('网络错误'));
    await expect(checkGenerated([upgraded], interview('zh'), model)).rejects.toThrow('网络错误');
  });

  it('没有引用也没被怀疑的句子照旧不送 ③（只有【填：】的空、讲通用知识的话）', async () => {
    const model = fakeMeaning();
    const blank = s('blank', '【填：实习成果】', [], { placeholder: '实习成果' });
    const general = s('gen', '数据清洗决定模型效果的上限。', [], { kind: 'general' });
    expect(await checkGenerated([blank, general], interview('zh'), model)).toEqual([]);
    expect(model).not.toHaveBeenCalled();
  });
});

// v0.1 第 4 轮端到端实测（docs/acceptance/v0.1/round-4-e2e-output.txt）里 ② 的 4 种误报。
// ② 冻结，所以它们照样会被怀疑；现在要确认的是：它们被送给 ③，而不是直接拦下。
describe('v0.1 留下的 4 种误报：送 ③，不直接拦', () => {
  const cases: { name: string; lang: 'zh' | 'en'; sentence: SourcedSentence; suspected: string }[] = [
    {
      name: '「两种」被当成数字 2',
      lang: 'zh',
      sentence: s('two-kinds', '我负责文档切分和向量检索，比较了按段落切分和固定长度切分两种方式，最后 Top-5 命中率是 78%。',
        [['deep:rag-course:i2', '我负责文档切分和向量检索，比较了按段落切分和固定长度切分，最后 Top-5 命中率 78%']]),
      suspected: 'number',
    },
    {
      name: '留空句里的「两个」被当成数字 2',
      lang: 'zh',
      sentence: s('two-items', '做完这两个项目，我的体会是【填：从两个项目里得到的具体体会】。', [], { placeholder: '从两个项目里得到的具体体会' }),
      suspected: 'number',
    },
    {
      name: '英文回答引用中文深度履历，「24G 显卡」写成「24GB GPU」被当成新词',
      lang: 'en',
      sentence: s('gpu', 'In a personal project, I used LoRA to fine-tune Qwen-7B on a single 24GB GPU to summarize court judgments.',
        [['deep:lora-legal:i1', '在单张 24G 显卡上用 LoRA 微调 Qwen-7B'], ['resume:en', 'Fine-tuned Qwen-7B with LoRA to summarize court judgments']]),
      suspected: 'new_fact',
    },
    {
      name: '「led」（导致）被当成角色词',
      lang: 'en',
      sentence: s('led', 'Concretely, the bad-case analysis led to 【填：which error types you found and what changed next】.', [],
        { placeholder: 'which error types you found and what changed next' }),
      suspected: 'role_upgrade',
    },
    {
      name: '留空句括号外提到岗位描述里的技能名',
      lang: 'en',
      sentence: s('spark', 'To get up to speed on Spark, my plan is 【填：how I will learn Spark】.', [], { placeholder: 'how I will learn Spark' }),
      suspected: 'jd_keyword',
    },
  ];

  it.each(cases)('$name：② 照样怀疑（规则冻结）', ({ sentence, lang, suspected }) => {
    const found = checkSentence(sentence, interview(lang));
    expect(found.every((f) => f.layer === 2)).toBe(true);
    expect(found.map((f) => f.type)).toContain(suspected);
  });

  it.each(cases)('$name：送给 ③ 并带着怀疑，③ 判没问题就不拦', async ({ sentence, lang, suspected }) => {
    const model = fakeMeaning();
    expect(await checkGenerated([sentence], interview(lang), model)).toEqual([]);
    expect(model).toHaveBeenCalledOnce();
    const [item] = sent(model);
    expect(item!.sentenceId).toBe(sentence.id);
    expect(item!.suspicions.map((x) => x.type)).toContain(suspected);
  });
});
