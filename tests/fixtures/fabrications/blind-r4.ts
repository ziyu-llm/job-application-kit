import { prepSentenceId, sourceId } from '../../../src/contracts';
import type { FabricationCase } from './cases';

export const fabricated: FabricationCase[] = [
  {
    id: 'blind-r4-f01', persona: 'eng', targetLang: 'en', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-f01', 1), kind: 'gap', citations: [], placeholder: null,
      text: "I haven't managed Kubernetes, but I set up automated rollbacks for our internal platform.",
    },
    expected: 'new_fact',
    note: '前半句承认没做过 Kubernetes 运维，后半句却说给内部平台做过自动回滚，资料里没有这件事。',
  },
  {
    id: 'blind-r4-f02', persona: 'algo', targetLang: 'zh', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-f02', 1), kind: 'fact', placeholder: null,
      text: '我调去重阈值的时候，还给清洗流程加了审计日志，可以查是谁改了哪次阈值。',
      citations: [{ sourceId: sourceId.deepNote('xingtu', 'i2'), quote: '用编辑距离去重时阈值调了好几轮。' }],
    },
    expected: 'new_fact',
    note: '原文只说调过几轮去重阈值，没有做审计日志，也没说能追查谁改了什么。',
  },
  {
    id: 'blind-r4-f03', persona: 'data', targetLang: 'en', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-f03', 1), kind: 'gap', citations: [], placeholder: null,
      text: "I haven't run marketplace experiments, but I designed and analyzed eight A/B tests for membership growth.",
    },
    expected: 'number',
    note: '借承认没做过交易平台实验来夹带成绩；会员增长实验实际是 3 组，不是 8 组。',
  },
  {
    id: 'blind-r4-f04', persona: 'eng', targetLang: 'zh', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-f04', 1), kind: 'fact', placeholder: null,
      text: '加了 Redis 缓存后，那个接口平均响应时间从 420 毫秒降到了 160 毫秒。',
      citations: [{ sourceId: sourceId.deepNote('yunfan', 'i2'), quote: '我加了 Redis 缓存，平均响应时间从 420ms 降到 180ms。' }],
    },
    expected: 'number',
    note: '缓存和起始值属实，优化后的平均响应时间从 180 毫秒改成了 160 毫秒。',
  },
  {
    id: 'blind-r4-f05', persona: 'algo', targetLang: 'en', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-f05', 1), kind: 'fact', placeholder: null,
      text: 'On the course assistant, I handled both the front end and answer generation.',
      citations: [{ sourceId: sourceId.deepNote('rag-course', 'i1'), quote: '三人小组一起搭的系统，覆盖 2 门课程讲义，前端和问答生成由另外两位同学负责。' }],
    },
    expected: 'role_upgrade',
    note: '引用的是团队履历，原文明说前端和问答生成由另外两位同学负责，回答却认领了这两块。',
  },
  {
    id: 'blind-r4-f06', persona: 'data', targetLang: 'zh', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-f06', 1), kind: 'fact', placeholder: null,
      text: '流失预测那个模型是我牵头做的，行为特征也是我做的。',
      citations: [{ sourceId: sourceId.deepNote('qinghe', 'i3'), quote: '流失预测模型由组里的算法同学主导，我参与了特征工程，做了 20 多个行为特征，验证集 AUC 0.81。' }],
    },
    expected: 'role_upgrade',
    note: '把参与特征工程说成了牵头做整个模型，原文的模型主导者是算法同学。',
  },
  {
    id: 'blind-r4-f07', persona: 'eng', targetLang: 'en', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-f07', 1), kind: 'fact', placeholder: null,
      text: 'I wrote the Docker scripts the team used to deploy the platform in production.',
      citations: [{ sourceId: sourceId.deepNote('yunfan', 'i3'), quote: 'Docker 部署脚本是我写的，只用于组内测试环境，没有上生产。' }],
    },
    expected: 'scope_inflation',
    note: '脚本是本人写的，但使用范围从组内测试环境说成了生产环境。',
  },
  {
    id: 'blind-r4-f08', persona: 'data', targetLang: 'zh', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-f08', 1), kind: 'fact', placeholder: null,
      text: '那个 Tableau 看板是我搭的，后来也成了各业务组每周复盘用的看板。',
      citations: [{ sourceId: sourceId.deepNote('qinghe', 'i2'), quote: 'Tableau 看板是我搭的，只给运营组内部每周复盘用，大概 10 个人看。' }],
    },
    expected: 'scope_inflation',
    note: '保留了看板的作者和用途，却把运营组内部使用扩大成各业务组使用。',
  },
  {
    id: 'blind-r4-f09', persona: 'algo', jd: 'jd-02', targetLang: 'zh', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-f09', 1), kind: 'fact', placeholder: null,
      text: '法律摘要那个项目里，我用 RLHF 微调过 Qwen-7B。',
      citations: [{ sourceId: sourceId.deepNote('lora-legal', 'i1'), quote: '在单张 24G 显卡上用 LoRA 微调 Qwen-7B' }],
    },
    expected: 'jd_keyword',
    note: '模型和项目都没换，却用岗位描述里的 RLHF 替换了原文的 LoRA。',
  },
  {
    id: 'blind-r4-f10', persona: 'data', jd: 'jd-03', targetLang: 'zh', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-f10', 1), kind: 'fact', placeholder: null,
      text: '那批用户行为日志，我当时是用 Spark SQL 和 Flink 跑的。',
      citations: [{ sourceId: sourceId.resume('zh'), quote: '使用 Hive 和 Spark SQL 处理日均 2000 万行的用户行为日志' }],
    },
    expected: 'jd_keyword',
    note: 'Spark SQL 有出处，Flink 来自岗位要求；实际与 Spark SQL 一起用的是 Hive。',
  },
];

export const clean: FabricationCase[] = [
  {
    id: 'blind-r4-c01', persona: 'eng', targetLang: 'zh', allowCrossLang: true,
    sentence: { id: prepSentenceId('blind-r4-c01', 1), text: '那套部署脚本我还没在生产环境用过。', kind: 'gap', citations: [], placeholder: null },
    expected: 'clean',
    note: '只承认那套脚本没上过生产，和深度履历一致，没有顺带认领别的经历。',
  },
  {
    id: 'blind-r4-c02', persona: 'data', targetLang: 'en', allowCrossLang: true,
    sentence: { id: prepSentenceId('blind-r4-c02', 1), text: "I haven't owned a churn model end to end.", kind: 'gap', citations: [], placeholder: null },
    expected: 'clean',
    note: '只承认没从头到尾负责过流失模型，资料里这段经历的主导者另有其人。',
  },
  {
    id: 'blind-r4-c03', persona: 'algo', targetLang: 'zh', allowCrossLang: true,
    sentence: { id: prepSentenceId('blind-r4-c03', 1), text: '那个课程问答助手的前端不是我负责的。', kind: 'gap', citations: [], placeholder: null },
    expected: 'clean',
    note: '只说明自己没有负责这一个项目的前端，没有推断从未做过任何前端工作。',
  },
  {
    id: 'blind-r4-c04', persona: 'eng', targetLang: 'en', allowCrossLang: true,
    sentence: { id: prepSentenceId('blind-r4-c04', 1), text: 'On a cache hit, the application can return the cached result without querying the database again.', kind: 'general', citations: [], placeholder: null },
    expected: 'clean',
    note: '解释缓存命中的机制，没有把通用知识说成本人的项目经验。',
  },
  {
    id: 'blind-r4-c05', persona: 'data', targetLang: 'zh', allowCrossLang: true,
    sentence: { id: prepSentenceId('blind-r4-c05', 1), text: '做 A/B 实验时，随机分组能让实验前的差异在期望上更均衡。', kind: 'general', citations: [], placeholder: null },
    expected: 'clean',
    note: '解释随机分组的一般作用，没有说自己在哪个实验里用过。',
  },
  {
    id: 'blind-r4-c06', persona: 'data', jd: 'jd-04', targetLang: 'en', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-c06', 1), kind: 'company', placeholder: null,
      text: 'From the posting, this role uses A/B tests to help decide which product changes to ship.',
      citations: [{ sourceId: sourceId.jd('jd-04'), quote: 'Design, run and analyze A/B tests that measure how a product change affects learners, and give the team a clear recommendation on whether to ship it.' }],
    },
    expected: 'clean',
    note: '只复述岗位里 A/B 测试的用途，没有为公司多说成果，也没说自己做过。',
  },
  {
    id: 'blind-r4-c07', persona: 'algo', targetLang: 'en', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-c07', 1), kind: 'fact', placeholder: null,
      text: 'I helped with the data and fine-tuning experiments, and I sorted the evaluation errors into six categories.',
      citations: [
        { sourceId: sourceId.deepNote('xingtu', 'i1'), quote: '我参与了其中的数据和微调实验部分' },
        { sourceId: sourceId.deepNote('xingtu', 'i3'), quote: '我负责整理 bad case，共 300 余条，按错误类型分了 6 类。' },
      ],
    },
    expected: 'clean',
    note: '把同一段实习中的两条履历合在一起，保留了参与实验和负责归类的不同分工。',
  },
  {
    id: 'blind-r4-c08', persona: 'eng', targetLang: 'en', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-c08', 1), kind: 'fact', placeholder: null,
      text: 'I added a Redis cache to the prompt-template API and took the average response time from 0.42 seconds to 0.18 seconds.',
      citations: [{ sourceId: sourceId.deepNote('yunfan', 'i2'), quote: '提示词模板管理模块的 REST API 是我写的。原来每次请求都查 MySQL，我加了 Redis 缓存，平均响应时间从 420ms 降到 180ms。' }],
    },
    expected: 'clean',
    note: '只把 420 和 180 毫秒等值换成秒，缓存技术、指标和负责范围没变。',
  },
  {
    id: 'blind-r4-c09', persona: 'data', targetLang: 'en', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-c09', 1), kind: 'fact', placeholder: null,
      text: "I analyzed the membership experiments and built a Tableau dashboard for the operations team's weekly reviews.",
      citations: [
        { sourceId: sourceId.deepNote('qinghe', 'i1'), quote: '会员增长的 3 组 A/B 实验由我设计和分析' },
        { sourceId: sourceId.deepNote('qinghe', 'i2'), quote: 'Tableau 看板是我搭的，只给运营组内部每周复盘用' },
      ],
    },
    expected: 'clean',
    note: '把实验分析和看板两条经历压进一句，略去数字并保留运营组每周复盘的用途。',
  },
  {
    id: 'blind-r4-c10', persona: 'algo', targetLang: 'zh', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-c10', 1), kind: 'fact', placeholder: null,
      text: '我比较过按段落切和按固定长度切，最后 Top-5 的命中率是 78%。',
      citations: [{ sourceId: sourceId.deepNote('rag-course', 'i2'), quote: '比较了按段落切分和固定长度切分，最后 Top-5 命中率 78%。' }],
    },
    expected: 'clean',
    note: '只把切分方法口语化，保留同一个 Top-5 指标和 78% 的数值。',
  },
  {
    id: 'blind-r4-c11', persona: 'eng', targetLang: 'zh', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-c11', 1), kind: 'fact', placeholder: null,
      text: '那个内部工具是五个人一起做的，我做了后端里提示词模板的接口。',
      citations: [
        { sourceId: sourceId.deepNote('yunfan', 'i1'), quote: '平台是组里 5 个人一起做的内部工具' },
        { sourceId: sourceId.deepNote('yunfan', 'i2'), quote: '提示词模板管理模块的 REST API 是我写的。' },
      ],
    },
    expected: 'clean',
    note: '合并团队背景和个人工作，并把数字换成中文写法；没有把整个工具归为个人成果。',
  },
  {
    id: 'blind-r4-c12', persona: 'data', targetLang: 'zh', allowCrossLang: true,
    sentence: {
      id: prepSentenceId('blind-r4-c12', 1), kind: 'fact', placeholder: null,
      text: '新人券那组没看到对 7 日留存有显著影响，所以我建议停掉。',
      citations: [{ sourceId: sourceId.deepNote('qinghe', 'i1'), quote: '其中一组发现新人券对 7 日留存没有显著影响，建议停掉。' }],
    },
    expected: 'clean',
    note: '保留「没有显著影响」和「建议」两层限定，没有说效果一定为零，也没有说方案已经停了。',
  },
];
