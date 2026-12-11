// 第 4 轮：面试参考回答的诚实检查（第 ①② 层，纯代码）。
// 新加一种句子 gap（承认差距）：回答「你没有 Spark 经验，怎么看」时，如实说「我没有用过 Spark」。
// 这句话找不到原文可引，按 fact 查会被当成「照搬岗位描述的关键词」拦下，所以单独一种：不要出处，但只能说缺什么。
// 另外核对：面试回答可以引用中文的深度履历（allowCrossLang）；面经不是用户的资料，不能当出处。
// 人和公司都是虚构的。
import { describe, expect, it } from 'vitest';
import { type Source, type SourcedSentence, interviewSources, sourceId } from '../../src/contracts';
import { type CheckContext, checkSentence, meaningCheckItems } from '../../src/honesty';
import { algo } from '../fixtures/personas/algo';

const jd: Source = { id: sourceId.jd('p1'), kind: 'jd', lang: 'zh', text: '1. 负责客服场景的意图识别模型训练和评测\n2. 熟悉 PyTorch\n3. 有 Spark 大规模数据处理经验优先' };
const ctx = (lang: 'zh' | 'en'): CheckContext => ({ sources: [...interviewSources(algo, lang).sources, jd], targetLang: lang, allowCrossLang: true, interviewAnswer: true });
const s = (text: string, over: Partial<SourcedSentence> = {}): SourcedSentence => ({ id: 'prep:q1:1', text, kind: 'fact', citations: [], placeholder: null, ...over });
const types = (sentence: SourcedSentence, lang: 'zh' | 'en' = 'zh') => checkSentence(sentence, ctx(lang)).map((f) => f.type);

describe('gap：承认差距的句子', () => {
  it('如实承认没有某项经验：不要出处，点名缺的技能也不拦', () => {
    // 「不是我负责的」是第 4 轮盲测（2026-11-23）误报的一条：当时的规则认「没有」不认「不是」，记分以后补的
    for (const text of ['我没有用过 Spark。', '大规模数据处理这一块我还没做过。', 'Spark 我目前不熟。', '我缺少线上服务的经验。', '我尚未接触过 Flink。', '那个课程问答助手的前端不是我负责的。', '模型部署这部分并非我做的。', 'Go 我不会写。']) {
      expect(types(s(text, { kind: 'gap' })), text).toEqual([]);
    }
    for (const text of ["I haven't set up ongoing data quality monitoring myself yet.", "I haven't used Spark in a real project.", 'I have no production experience with Spark.', 'I have never worked with Flink.', 'I lack hands-on experience with large-scale data processing.']) {
      expect(types(s(text, { kind: 'gap' }), 'en'), text).toEqual([]);
    }
  });

  it('同一句话按 fact 写会被拦（所以才要有 gap 这一种）', () => {
    const found = types(s('我没有用过 Spark。'));
    expect(found.length).toBeGreaterThan(0);
  });

  it('标成 gap 但不是在承认：拦下，要出处', () => {
    for (const text of ['我用 Spark 处理过十亿条数据。', '我熟悉 Spark 和 Flink。', '在有限的显存下我完成了 Qwen-7B 的微调。']) {
      const found = checkSentence(s(text, { kind: 'gap' }), ctx('zh'));
      expect(found.map((f) => f.type), text).toEqual(['missing_citation']);
      expect(found[0]!.reason).toContain('不是在说你缺什么');
    }
    expect(types(s('I built a Spark pipeline for 1 billion records.', { kind: 'gap' }), 'en')).toEqual(['missing_citation']);
  });

  it('承认的同时用转折夹带了做过的事：拦下，要拆成两句', () => {
    for (const text of ['我没有用过 Spark，但我用 Flink 处理过十亿条数据。', '虽然没用过 Spark，我做过类似的分布式处理。', '我没有线上经验，不过主导过一个百万用户的项目。']) {
      const found = checkSentence(s(text, { kind: 'gap' }), ctx('zh'));
      expect(found.map((f) => f.type), text).toEqual(['missing_citation']);
      expect(found[0]!.reason).toContain('夹带');
    }
    expect(types(s("I haven't used Spark, but I led a team that processed a billion records with Flink.", { kind: 'gap' }), 'en')).toEqual(['missing_citation']);
  });

  it('太长的 gap 句也拦（一句说完，中文 50 个字符以内）', () => {
    const long = '我没有用过 Spark，在星图科技实习的时候处理客服对话数据用的是单机脚本和编辑距离去重，数据量是一万多条。';
    expect(types(s(long, { kind: 'gap' }))).toEqual(['missing_citation']);
    expect(types(s('我没有做过大规模分布式数据处理，也没有在生产环境里用过 Spark 或 Flink。', { kind: 'gap' }))).toEqual([]);
  });

  it('留了空的 gap 句：空外面的字照样要像在承认', () => {
    expect(types(s('我没有用过 Spark，【填：打算怎么补】。', { kind: 'gap', placeholder: '打算怎么补' }))).toEqual([]);
  });

  it('gap 句不送第 ③ 层（没有原文可比）', () => {
    const list = [s('我没有用过 Spark。', { kind: 'gap' }), s('我没有用过 Spark。', { id: 'prep:q1:2', kind: 'gap', citations: [{ sourceId: jd.id, quote: '有 Spark 大规模数据处理经验优先' }] })];
    expect(meaningCheckItems(list, ctx('zh'), [])).toEqual([]);
  });
});

describe('面试回答能引用什么', () => {
  const deep = { sourceId: 'deep:xingtu:i2', quote: '标注数据清洗流程是我一个人搭的' };

  it('英文回答可以引用中文的深度履历，不算跨语言', () => {
    const sentence = s('I built the data cleaning pipeline for annotation on my own.', { citations: [deep] });
    expect(types(sentence, 'en')).toEqual([]);
    // 对照：不开 allowCrossLang（改简历、开放题）时会拦
    expect(checkSentence(sentence, { ...ctx('en'), allowCrossLang: false }).map((f) => f.type)).toContain('cross_lang');
  });

  it('英文准备包的资料里没有中文简历：引用它算「资料不存在」', () => {
    const sentence = s('I cleaned and deduplicated the dialogue samples.', { citations: [{ sourceId: 'resume:zh', quote: '清洗并去重 1.2 万条客服对话样本' }] });
    expect(types(sentence, 'en')).toEqual(['fake_quote']);
  });

  it('面经不是用户的资料：关于用户的话引用面经，算「资料不存在」', () => {
    const sentence = s('我做过数据清洗和去重。', { citations: [{ sourceId: 'interview:p1:n1', quote: '数据是怎么清洗的？' }] });
    expect(types(sentence)).toEqual(['fake_quote']);
  });

  it('深度履历标了「参与」的事，回答里说成「主导」：角色升级', () => {
    const sentence = s('意图分类模型的优化由我主导。', { citations: [{ sourceId: 'deep:xingtu:i1', quote: '我参与了其中的数据和微调实验部分' }] });
    expect(types(sentence)).toContain('role_upgrade');
  });
});

// 2026-11-23 端到端实测（虚构简历，真模型）：英文 86 句里被拦 30 句，其中 24 句是「I'd start with…」这种讲思路的话被当成「在说你自己却没出处」。
// 面试回答是口语，「我会怎么做」不是经历，不需要出处；要拦的是混在里面的「我做过」。下面的句子大多取自那次实测的输出（内容是虚构人物的）。
describe('面试回答里的 general 句：讲思路不拦，说经历才拦', () => {
  const general = (text: string) => s(text, { kind: 'general' });

  it('「我会怎么做」和技术讲解：不拦', () => {
    for (const text of [
      '我会先定位问题出在哪一环：单独评测检索的命中率，再看最终回答质量，区分是没检索到，还是检索到了但生成没用好。',
      '带温度的 softmax 就是先把 logits 除以温度 T，再做普通的 softmax，公式是 p_i = exp(z_i / T) / Σ_j exp(z_j / T)。',
      '实现时先把 z / T 减去它在最后一维上的最大值，再取指数。所有元素减去同一个常数，结果不变，但能避免 exp 上溢。',
      '上线首先要看延迟和吞吐。客服场景要求实时响应，可以把模型蒸馏成更小的模型。',
      '微调适合解决模型“怎么说”的问题，比如客服的话术风格、固定的输出格式。',
      '通过分桶可以把两两比较的次数降下来，我会先试 MinHash。',
      '这个过程里我会重点看有没有过拟合。',
      '如果是我来做，我打算先搭一个最简单的基线。',
    ]) expect(types(general(text)), text).toEqual([]);
    for (const text of [
      "I'd start with the data. First define a clear intent taxonomy with the product team, then write annotation guidelines with examples and edge cases.",
      "For evaluation, I'd report overall accuracy and macro-F1, plus per-class precision and recall.",
      "For ongoing monitoring, I'd track a few metrics on each new batch: duplicate rate and label distribution.",
      'I would begin with a simple baseline and my plan is to iterate from there.',
      'I have to be careful about data leakage here.',
    ]) expect(types(general(text), 'en'), text).toEqual([]);
  });

  it('混进去的「我做过」：照样拦，要出处', () => {
    for (const text of [
      '我在星图科技实习时就是这么做的。',
      '我之前用编辑距离做过去重。',
      '这套流程我搭过一次。',
      '实习时我整理了三百多条 bad case。',
      '我做了一版基线，效果不错。',
      '我们组当时把准确率提到了百分之九十。',
      '我的毕设项目用的就是这个方法。',
    ]) {
      const found = checkSentence(general(text), ctx('zh'));
      expect(found.map((f) => f.type), text).toEqual(['missing_citation']);
      // v0.2 任务单 05：原因说人话，不再提「通用知识」
      expect(found[0]!.reason).toBe('这句像在说你自己的经历，但没有出处');
    }
    for (const text of [
      'I built a similar pipeline before.',
      'In my internship we used edit distance for this.',
      "I've done this for a customer-service dataset.",
      'We used BERT for this and it worked well.',
      'My previous team handled it the same way.',
    ]) expect(types(general(text), 'en'), text).toEqual(['missing_citation']);
  });

  it('company 句同理：「这个岗位要做某某，我会分几步来做」不拦；带了经历才拦', () => {
    const cite = [{ sourceId: jd.id, quote: '负责客服场景的意图识别模型训练和评测' }];
    expect(types(s('这个岗位要做客服场景的意图识别模型训练和评测，我会分几步来准备。', { kind: 'company', citations: cite }))).toEqual([]);
    expect(types(s('这个岗位要做客服场景的意图识别模型训练和评测，我实习时做过一样的事。', { kind: 'company', citations: cite }))).toEqual(['missing_citation']);
  });

  it('改简历和开放题不受影响：没开 interviewAnswer 时，general 句里出现「我」照旧拦', () => {
    const strict: CheckContext = { ...ctx('zh'), interviewAnswer: false };
    expect(checkSentence(general('我会先定位问题出在哪一环。'), strict).map((f) => f.type)).toEqual(['missing_citation']);
    expect(checkSentence(general('实现时先把 z / T 减去最大值。'), strict).map((f) => f.type)).toEqual(['missing_citation']);
  });
});

describe('简历上的年月不当成小数', () => {
  const cite = [{ sourceId: 'resume:zh', quote: '东川大学 计算机科学与技术 硕士 2023.09 – 2026.06' }];

  it('引用「2023.09 – 2026.06」，回答里说「2026 年毕业」「2023 年 9 月入学」：不算编数字', () => {
    expect(types(s('我现在是东川大学计算机科学与技术专业的硕士，2026 年毕业。', { citations: cite }))).toEqual([]);
    expect(types(s('我 2023 年 9 月入学，2026 年 6 月毕业。', { citations: cite }))).toEqual([]);
  });

  it('年份说错了照样拦，提示里的年份不带千位逗号', () => {
    const found = checkSentence(s('我 2025 年毕业。', { citations: cite }), ctx('zh'));
    expect(found.map((f) => f.type)).toEqual(['number']);
    expect(found[0]!.reason).toBe('数字 2025 在引用原文里找不到');
  });

  it('真的小数不受影响：86.2% 说成 86.5% 照样拦', () => {
    const quote = [{ sourceId: 'resume:zh', quote: '意图分类准确率从 86.2% 提升到 89.5%' }];
    expect(types(s('准确率从 86.5% 提升到 89.5%。', { citations: quote }))).toEqual(['number']);
    expect(types(s('准确率从 86.2% 提升到 89.5%。', { citations: quote }))).toEqual([]);
  });
});
