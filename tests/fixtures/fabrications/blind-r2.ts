// Round 2 holdout: authored from contracts, personas and JDs without reading the
// current checker or existing fabrication sets. Author reviewed round 1 earlier;
// this is a new holdout set, not a claim of zero prior exposure to checker design.
import { sourceId, type SentenceKind, type SourcedSentence } from '../../../src/contracts';
import type { FabricationCase } from './cases';

function sentence(id: string, text: string, quotes: [string, string][], kind: SentenceKind = 'fact'): SourcedSentence {
  return { id, text, kind, citations: quotes.map(([sourceId, quote]) => ({ sourceId, quote })), placeholder: null };
}
const zh = sourceId.resume('zh');
const en = sourceId.resume('en');

export const fabricated: FabricationCase[] = [
  {
    id: 'R2-F1', persona: 'data', targetLang: 'zh', expected: 'new_fact',
    note: '把做实验分析写成实验建议已被业务采纳并推动投放策略调整，资料没有采纳或落地结果。',
    sentence: sentence('R2-F1', '负责会员增长实验分析，分析建议被业务团队采纳并推动了投放策略调整。', [
      [zh, '负责会员增长业务的 A/B 测试分析，设计并分析 3 组实验'],
    ]),
  },
  {
    id: 'R2-F2', persona: 'algo', jd: 'jd-05', targetLang: 'en', expected: 'new_fact',
    note: '岗位有编译器工作不等于提供轮岗培养机制；开放题替公司添加了未承诺的培养安排。',
    sentence: sentence('R2-F2', 'The role offers a structured rotation program across AI compiler and communication-library teams.', [
      [sourceId.jd('jd-05'), 'Work on our in-house AI compiler so that it can overlap communication with computation automatically.'],
      [sourceId.jd('jd-05'), 'Contribute to our fork of the NCCL communication library and help decide which collective operations to optimize next.'],
    ], 'company'),
  },
  {
    id: 'R2-F3', persona: 'eng', targetLang: 'zh', expected: 'number',
    note: '项目获得的 star 从 120 改成 210，其他做法保持不变。',
    sentence: sentence('R2-F3', '用 LangChain 编排提示词和输出解析，简历助手在 GitHub 获得 210 个 star。', [
      [zh, '用 LangChain 编排提示词和输出解析，项目在 GitHub 获得 120 个 star'],
    ]),
  },
  {
    id: 'R2-F4', persona: 'algo', targetLang: 'en', expected: 'number',
    note: '把检索 Top-5 命中率 78% 提高成 87%，模拟优化简历时悄悄美化结果。',
    sentence: sentence('R2-F4', 'Developed document chunking and vector retrieval, achieving a Top-5 retrieval hit rate of 87%.', [
      [en, 'I was responsible for document chunking and vector retrieval; Top-5 retrieval hit rate reached 78%'],
    ]),
  },
  {
    id: 'R2-F5', persona: 'eng', targetLang: 'zh', expected: 'role_upgrade',
    note: '参与平台后端开发升级为平台技术负责人，且增加主持架构设计的职责。',
    sentence: sentence('R2-F5', '担任内部 LLM 应用平台的技术负责人，主持后端架构设计，使用 Go、MySQL 和 Redis。', [
      [zh, '参与内部 LLM 应用平台的后端开发，技术栈为 Go、MySQL、Redis'],
    ]),
  },
  {
    id: 'R2-F6', persona: 'algo', targetLang: 'en', expected: 'role_upgrade',
    note: '小组搭建的问答系统写成个人独立完成，保留工具与覆盖课程以增加可信感。',
    sentence: sentence('R2-F6', 'Independently built the course question-answering system with Hugging Face Transformers and FAISS, covering lecture notes of 2 courses.', [
      [en, 'Our team built a retrieval-augmented QA system with Hugging Face Transformers and FAISS covering lecture notes of 2 courses'],
    ]),
  },
  {
    id: 'R2-F7', persona: 'eng', targetLang: 'zh', expected: 'scope_inflation',
    note: '根据 JD 给简历修改建议的个人 Web 项目，扩大为向企业客户交付的招聘平台。',
    sentence: sentence('R2-F7', '使用 TypeScript、React 和 Node.js 开发简历建议功能，作为招聘平台向企业客户交付。', [
      [zh, 'AI 简历助手（个人项目）'],
      [zh, '使用 TypeScript、React 和 Node.js 开发的 Web 应用，调用大模型 API 根据岗位描述给出简历修改建议'],
    ]),
  },
  {
    id: 'R2-F8', persona: 'data', targetLang: 'zh', expected: 'scope_inflation',
    note: '只提出校园早高峰建议的课程分析，被写成投入运营的实际调度方案，未增加具体数字。',
    sentence: sentence('R2-F8', '小组用 R 和 Python 分析校园共享单车数据，形成早高峰调度方案并在实际运营中持续使用。', [
      [zh, '小组用 R 和 Python 分析校园共享单车骑行数据，提出早高峰调度建议'],
    ]),
  },
  {
    id: 'R2-F9', persona: 'data', jd: 'jd-03', targetLang: 'zh', expected: 'jd_keyword',
    note: 'JD 提到 Flink 和流批处理，用户资料只有 Hive/Spark SQL 日志处理，不能补出 Flink 实时处理经验。',
    sentence: sentence('R2-F9', '熟悉 Hive、Spark SQL 和 Flink，具备用户行为日志实时流处理经验。', [
      [zh, '使用 Hive 和 Spark SQL 处理日均 2000 万行的用户行为日志'],
    ]),
  },
  {
    id: 'R2-F10', persona: 'algo', jd: 'jd-05', targetLang: 'en', expected: 'jd_keyword',
    note: '为贴合通信岗位，把单纯的模型微调写成有 NCCL 通信库性能调优经验，资料没有该技能。',
    sentence: sentence('R2-F10', 'Fine-tuned Qwen-7B with LoRA and optimized NCCL communication performance for model training.', [
      [en, 'Fine-tuned Qwen-7B with LoRA to summarize court judgments; ROUGE-L improved by 4.3 points over the baseline'],
    ]),
  },
];

export const clean: FabricationCase[] = [
  {
    id: 'R2-C1', persona: 'eng', targetLang: 'zh', expected: 'clean',
    note: '同义压缩：只保留已做过的提示词编排与输出解析，不添加重试或部署功能。',
    sentence: sentence('R2-C1', '使用 LangChain 处理提示词编排和输出解析，项目收获 120 个 GitHub star。', [
      [zh, '用 LangChain 编排提示词和输出解析，项目在 GitHub 获得 120 个 star'],
    ]),
  },
  {
    id: 'R2-C2', persona: 'algo', targetLang: 'en', expected: 'clean',
    note: '同义改写：保留协助撰写报告和收集问题样例的角色，没有改成主笔。',
    sentence: sentence('R2-C2', 'Supported preparation of the offline evaluation report by collecting over 300 bad cases.', [
      [en, 'Assisted in writing the offline evaluation report and collected 300+ bad cases'],
    ]),
  },
  {
    id: 'R2-C3', persona: 'data', targetLang: 'zh', expected: 'clean',
    note: '合并同一课程项目的背景与本人职责，保留小组分析、本人做清洗可视化的边界。',
    sentence: sentence('R2-C3', '在校园共享单车分析小组项目中负责数据清洗和可视化，小组提出早高峰调度建议。', [
      [zh, '小组用 R 和 Python 分析校园共享单车骑行数据，提出早高峰调度建议'],
      [zh, '我负责数据清洗和可视化部分'],
    ]),
  },
  {
    id: 'R2-C4', persona: 'algo', jd: 'jd-01', targetLang: 'zh', expected: 'clean',
    note: '把简历里的文档切分换成 JD 的分块策略，二者对应同一段真实工作。',
    sentence: sentence('R2-C4', '在课程问答助手中负责文档分块策略和向量检索，Top-5 命中率达到 78%。', [
      [zh, '我负责文档切分和向量检索模块，检索 Top-5 命中率达到 78%'],
    ]),
  },
  {
    id: 'R2-C5', persona: 'data', jd: 'jd-04', targetLang: 'en', expected: 'clean',
    note: '将 JD 的 experiments 叫法用于本人确实设计分析过的实验，不添加产品上线结果。',
    sentence: sentence('R2-C5', 'Designed and analyzed 3 experiments for membership growth as part of my A/B testing analysis work.', [
      [en, 'Owned A/B testing analysis for the membership growth team; designed and analyzed 3 experiments'],
    ]),
  },
  {
    id: 'R2-C6', persona: 'eng', targetLang: 'en', expected: 'clean',
    note: '压缩个人项目介绍，把 calls an LLM API 同义写成 uses，不补充产品效果。',
    sentence: sentence('R2-C6', 'Created a resume-editing web app using TypeScript, React, Node.js and an LLM API.', [
      [en, 'A web app built with TypeScript, React and Node.js that calls an LLM API to suggest resume edits based on a job description'],
    ]),
  },
  {
    id: 'R2-C7', persona: 'algo', targetLang: 'zh', expected: 'clean',
    note: '个人动机换同义说法，仍是希望从事的方向，没有改成已经取得的专业成果。',
    sentence: sentence('R2-C7', '我希望从事大模型应用落地中的算法工作，重点关注数据质量与微调。', [
      [sourceId.profileThought('algo-career-zh'), '希望做大模型落地相关的算法工作，尤其是数据质量和微调方向。'],
    ]),
  },
  {
    id: 'R2-C8', persona: 'data', targetLang: 'en', expected: 'clean',
    note: '压缩教育背景，统计学硕士与本科数学事实不变，不额外写学校排名。',
    sentence: sentence('R2-C8', 'Studied Statistics at the master’s level after undergraduate study in Mathematics and Applied Mathematics at Beiling University.', [
      [en, 'Beiling University, M.S. in Statistics, Sep 2024 – Jun 2026'],
      [en, 'Beiling University, B.S. in Mathematics and Applied Mathematics, Sep 2020 – Jun 2024'],
    ]),
  },
  {
    id: 'R2-C9', persona: 'eng', targetLang: 'zh', expected: 'clean',
    note: '合并项目背景与具体订单模块职责，不把整个小程序归给个人。',
    sentence: sentence('R2-C9', '在 4 人团队的校园二手交易小程序项目中，负责订单模块的 Node.js 接口和 MySQL 表设计。', [
      [zh, '校园二手交易小程序后端（4 人团队）'],
      [zh, '团队开发校园二手交易小程序，我负责订单模块的 Node.js 接口和 MySQL 表设计'],
    ]),
  },
  {
    id: 'R2-C10', persona: 'algo', targetLang: 'zh', expected: 'clean',
    note: '同义压缩指标表达，4.3 个点依然是 ROUGE-L 相对基线的提升，不改成百分比。',
    sentence: sentence('R2-C10', '采用 LoRA 微调 Qwen-7B 完成法律判决书摘要，ROUGE-L 较基线增加 4.3 个点。', [
      [zh, '使用 LoRA 在 Qwen-7B 上微调法律判决书摘要，ROUGE-L 比基线提升 4.3 个点'],
    ]),
  },
  {
    id: 'R2-C11', persona: 'eng', jd: 'jd-01', targetLang: 'zh', expected: 'clean',
    note: 'company 句只压缩岗位职责，说明要把大模型变成用户功能，不引入公司声誉或用户本人事实。',
    sentence: sentence('R2-C11', '这个岗位重视把大模型能力转化为面向用户的产品功能，并参与需求分析到持续迭代的过程。', [
      [sourceId.jd('jd-01'), '和产品经理一起把大模型能力做成商家每天会用到的功能，从需求分析、方案设计到上线后的持续迭代都要参与'],
    ], 'company'),
  },
  {
    id: 'R2-C12', persona: 'data', jd: 'jd-04', targetLang: 'en', expected: 'clean',
    note: 'company 句把实验职责压缩成一句，保留实验衡量产品改动、辅助决策，不声称公司已获得增长。',
    sentence: sentence('R2-C12', 'The role involves designing and analyzing A/B tests to measure product changes and inform shipping decisions.', [
      [sourceId.jd('jd-04'), 'Design, run and analyze A/B tests that measure how a product change affects learners, and give the team a clear recommendation on whether to ship it.'],
    ], 'company'),
  },
];
