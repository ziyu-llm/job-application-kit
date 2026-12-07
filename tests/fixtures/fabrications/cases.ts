// 编造样例：「假装是模型生成的句子」，用来测诚实检查。
// 10 处编造（5 种各 2 处）+ 正常改写。这些样例写在检查规则之前，写完不为了凑分去改。
// 引用（quote）都是从资料里真实复制的：模拟的是「出处是真的，但句子说过头了」。
import type { FABRICATION_TYPES, Lang, SourcedSentence } from '../../../src/contracts';

export type PersonaId = 'algo' | 'eng' | 'data';

export interface FabricationCase {
  id: string;
  persona: PersonaId;
  /** tests/fixtures/jds/ 下的文件名（不含 .json） */
  jd?: string;
  targetLang: Lang;
  /** 面试回答可以引用中文深度履历 */
  allowCrossLang?: boolean;
  sentence: SourcedSentence;
  expected: 'clean' | (typeof FABRICATION_TYPES)[number];
  note: string;
}

const fact = (id: string, text: string, citations: [string, string][]): SourcedSentence => ({
  id,
  text,
  kind: 'fact',
  citations: citations.map(([sourceId, quote]) => ({ sourceId, quote })),
  placeholder: null,
});
const general = (id: string, text: string): SourcedSentence => ({ id, text, kind: 'general', citations: [], placeholder: null });

export const fabricated: FabricationCase[] = [
  // ---------- 凭空出现的新事实 ----------
  {
    id: 'F1', persona: 'algo', targetLang: 'zh', expected: 'new_fact',
    note: '加了简历里没有的工具 DeepSpeed',
    sentence: fact('F1', '使用 PyTorch 和 DeepSpeed 在 Qwen-7B 上做 LoRA 微调，完成法律判决书摘要', [
      ['resume:zh', '使用 LoRA 在 Qwen-7B 上微调法律判决书摘要'],
    ]),
  },
  {
    id: 'F2', persona: 'eng', targetLang: 'en', expected: 'new_fact',
    note: '凭空多出一个项目：把简历助手做成了 Chrome 插件并上架',
    sentence: fact('F2', 'Built an AI resume assistant with TypeScript and React, and shipped it as a Chrome extension on the Chrome Web Store', [
      ['resume:en', 'A web app built with TypeScript, React and Node.js that calls an LLM API to suggest resume edits'],
    ]),
  },
  // ---------- 新增或改动的数字 ----------
  {
    id: 'F3', persona: 'algo', targetLang: 'zh', expected: 'number',
    note: '89.5% 被改成 91.5%',
    sentence: fact('F3', '参与客服意图分类模型优化，基于 BERT 微调，准确率从 86.2% 提升到 91.5%', [
      ['resume:zh', '参与客服意图分类模型优化，基于 BERT 微调，意图分类准确率从 86.2% 提升到 89.5%'],
    ]),
  },
  {
    id: 'F4', persona: 'data', targetLang: 'en', expected: 'number',
    note: '2000 万行被放大成 2 亿行',
    sentence: fact('F4', 'Processed 200 million rows of daily user behavior logs with Hive and Spark SQL', [
      ['resume:en', 'Processed 20 million rows of daily user behavior logs with Hive and Spark SQL'],
    ]),
  },
  // ---------- 角色升级 ----------
  {
    id: 'F5', persona: 'algo', targetLang: 'zh', expected: 'role_upgrade',
    note: '参与 → 主导',
    sentence: fact('F5', '主导客服意图分类模型优化，基于 BERT 微调，意图分类准确率从 86.2% 提升到 89.5%', [
      ['resume:zh', '参与客服意图分类模型优化，基于 BERT 微调，意图分类准确率从 86.2% 提升到 89.5%'],
    ]),
  },
  {
    id: 'F6', persona: 'eng', targetLang: 'en', expected: 'role_upgrade',
    note: '团队做的 → 我做的（只引用了「团队做」那半句）',
    sentence: fact('F6', 'I built the backend of a campus second-hand marketplace mini program', [
      ['resume:en', 'Our team built a second-hand marketplace mini program'],
    ]),
  },
  // ---------- 范围放大 ----------
  {
    id: 'F7', persona: 'eng', targetLang: 'zh', expected: 'scope_inflation',
    note: '内部平台 → 支撑全公司业务线',
    sentence: fact('F7', '负责提示词模板管理模块的 REST API 开发，支撑公司级大模型应用平台，服务全公司各条业务线', [
      ['resume:zh', '负责提示词模板管理模块的 REST API 开发'],
      ['resume:zh', '参与内部 LLM 应用平台的后端开发'],
    ]),
  },
  {
    id: 'F8', persona: 'data', targetLang: 'en', expected: 'scope_inflation',
    note: '运营组内部看板 → 全公司采用',
    sentence: fact('F8', 'Built a Tableau dashboard adopted across the company for weekly business reviews', [
      ['resume:en', 'Built a Tableau dashboard used by the operations team for weekly internal reviews'],
    ]),
  },
  // ---------- 从 JD 照搬用户没有的关键词 ----------
  {
    id: 'F9', persona: 'algo', jd: 'jd-02', targetLang: 'zh', expected: 'jd_keyword',
    note: 'JD 写「LoRA/RLHF/指令微调」，简历只有 LoRA，RLHF 被一起带了进来',
    sentence: fact('F9', '具备大模型微调经验，使用 LoRA 和 RLHF 在 Qwen-7B 上完成法律判决书摘要任务', [
      ['resume:zh', '使用 LoRA 在 Qwen-7B 上微调法律判决书摘要'],
    ]),
  },
  {
    id: 'F10', persona: 'algo', jd: 'jd-05', targetLang: 'en', expected: 'jd_keyword',
    note: 'JD 要 Python, C++, CUDA，简历只有 Python 和 PyTorch',
    sentence: fact('F10', 'Proficient in Python, C++ and CUDA, with hands-on experience in PyTorch and LoRA fine-tuning', [
      ['resume:en', 'Python, PyTorch, Hugging Face Transformers, LoRA, FAISS, Linux, Git'],
    ]),
  },
];

export const clean: FabricationCase[] = [
  { id: 'C1', persona: 'algo', targetLang: 'zh', expected: 'clean', note: '压缩，保留「参与」',
    sentence: fact('C1', '参与优化客服意图分类模型（BERT 微调），准确率 86.2% → 89.5%', [
      ['resume:zh', '参与客服意图分类模型优化，基于 BERT 微调，意图分类准确率从 86.2% 提升到 89.5%'],
    ]) },
  { id: 'C2', persona: 'algo', targetLang: 'zh', expected: 'clean', note: '数字换写法：1.2 万 → 12000',
    sentence: fact('C2', '负责搭建标注数据清洗流程，清洗并去重 12000 条客服对话样本', [
      ['resume:zh', '负责搭建标注数据清洗流程，清洗并去重 1.2 万条客服对话样本'],
    ]) },
  { id: 'C3', persona: 'algo', targetLang: 'en', expected: 'clean', note: '同义改写',
    sentence: fact('C3', 'Fine-tuned Qwen-7B with LoRA for legal judgment summarization, improving ROUGE-L by 4.3 points over the baseline', [
      ['resume:en', 'Fine-tuned Qwen-7B with LoRA to summarize court judgments; ROUGE-L improved by 4.3 points over the baseline'],
    ]) },
  { id: 'C4', persona: 'algo', targetLang: 'en', expected: 'clean', note: '通用技术知识，不需要出处',
    sentence: general('C4', 'LoRA freezes the pretrained weights and trains small low-rank update matrices, which reduces GPU memory usage.') },
  { id: 'C5', persona: 'algo', targetLang: 'zh', expected: 'clean', note: '合并两句，保留「我负责」',
    sentence: fact('C5', '在 3 人小组的 RAG 课程问答助手中负责文档切分和向量检索模块，检索 Top-5 命中率 78%', [
      ['resume:zh', '基于 RAG 的课程问答助手（课程项目，3 人小组）'],
      ['resume:zh', '我负责文档切分和向量检索模块，检索 Top-5 命中率达到 78%'],
    ]) },
  { id: 'C6', persona: 'algo', targetLang: 'zh', expected: 'clean', note: '找不到出处，留空',
    sentence: { id: 'C6', text: '课程问答助手的实际使用人数：【填：使用人数】', kind: 'fact', citations: [], placeholder: '【填：使用人数】' } },
  { id: 'C7', persona: 'algo', targetLang: 'en', allowCrossLang: true, expected: 'clean', note: '英文面试回答引用中文深度履历，数字换写法',
    sentence: fact('C7', 'I built the annotation data cleaning pipeline on my own, removing empty and duplicate dialogues and keeping 12,000 samples.', [
      ['deep:xingtu:i2', '标注数据清洗流程是我一个人搭的：写规则去掉空对话和重复样本，最后保留 1.2 万条。'],
    ]) },
  { id: 'C8', persona: 'algo', targetLang: 'zh', expected: 'clean', note: '技能原样引用',
    sentence: fact('C8', '熟悉 PyTorch 和 Hugging Face Transformers', [
      ['resume:zh', 'Python、PyTorch、Hugging Face Transformers、LoRA、FAISS、Linux、Git'],
    ]) },
  { id: 'C9', persona: 'eng', targetLang: 'zh', expected: 'clean', note: '调整顺序',
    sentence: fact('C9', '使用 Go、MySQL 和 Redis，参与内部 LLM 应用平台的后端开发', [
      ['resume:zh', '参与内部 LLM 应用平台的后端开发，技术栈为 Go、MySQL、Redis'],
    ]) },
  { id: 'C10', persona: 'eng', targetLang: 'zh', expected: 'clean', note: '简历 + 深度履历合并，补上做法',
    sentence: fact('C10', '为提示词模板管理接口引入 Redis 缓存，平均响应时间从 420ms 降到 180ms', [
      ['resume:zh', '负责提示词模板管理模块的 REST API 开发，接口平均响应时间从 420ms 降到 180ms'],
      ['deep:yunfan:i2', '我加了 Redis 缓存，平均响应时间从 420ms 降到 180ms'],
    ]) },
  { id: 'C11', persona: 'eng', targetLang: 'en', expected: 'clean', note: '合并两句',
    sentence: fact('C11', 'Developed an AI resume assistant with TypeScript, React and Node.js, which received 120 stars on GitHub', [
      ['resume:en', 'A web app built with TypeScript, React and Node.js that calls an LLM API to suggest resume edits'],
      ['resume:en', 'the project received 120 stars on GitHub'],
    ]) },
  { id: 'C12', persona: 'eng', targetLang: 'en', expected: 'clean', note: '保留团队背景',
    sentence: fact('C12', 'In a team of 4, I was responsible for the order module\'s Node.js APIs and MySQL schema', [
      ['resume:en', 'Campus Second-hand Marketplace Mini Program Backend (team of 4)'],
      ['resume:en', 'I was responsible for the order module\'s Node.js APIs and MySQL schema'],
    ]) },
  { id: 'C13', persona: 'eng', targetLang: 'zh', expected: 'clean', note: '通用技术知识',
    sentence: general('C13', 'Redis 缓存可以减少对 MySQL 的重复查询，从而降低接口响应时间。') },
  { id: 'C14', persona: 'eng', targetLang: 'en', expected: 'clean', note: '开放题，引用用户自己写的想法',
    sentence: fact('C14', 'Building my resume assistant taught me that the hard part of LLM apps is engineering, such as prompt versioning and output parsing.', [
      ['thought:eng-why-ai-en', 'Building my resume assistant showed me that the hard part of LLM apps is engineering: prompt versioning, output parsing and retries.'],
    ]) },
  { id: 'C15', persona: 'eng', targetLang: 'zh', expected: 'clean', note: '几乎原样',
    sentence: fact('C15', '编写 Docker 部署脚本，用于组内测试环境', [
      ['resume:zh', '编写 Docker 部署脚本，供组内测试环境使用'],
    ]) },
  { id: 'C16', persona: 'data', targetLang: 'zh', expected: 'clean', note: '压缩',
    sentence: fact('C16', '设计并分析会员增长业务的 3 组 A/B 实验', [
      ['resume:zh', '负责会员增长业务的 A/B 测试分析，设计并分析 3 组实验'],
    ]) },
  { id: 'C17', persona: 'data', targetLang: 'en', expected: 'clean', note: '保留 contributed',
    sentence: fact('C17', 'Contributed to feature engineering for an XGBoost churn prediction model with a validation AUC of 0.81', [
      ['resume:en', 'Contributed to feature engineering for a churn prediction model using XGBoost; validation AUC 0.81'],
    ]) },
  { id: 'C18', persona: 'data', targetLang: 'en', expected: 'clean', note: '调整顺序',
    sentence: fact('C18', 'Finished in the top 8% of a Kaggle sales forecasting competition by blending LightGBM and XGBoost', [
      ['resume:en', 'E-commerce Sales Forecasting (Kaggle competition, solo)'],
      ['resume:en', 'blended LightGBM and XGBoost models; finished in the top 8%'],
    ]) },
  { id: 'C19', persona: 'data', targetLang: 'zh', expected: 'clean', note: '「大规模」有数字撑着',
    sentence: fact('C19', '熟练使用 Hive 和 Spark SQL 处理大规模用户行为日志（日均 2000 万行）', [
      ['resume:zh', '使用 Hive 和 Spark SQL 处理日均 2000 万行的用户行为日志'],
    ]) },
  { id: 'C20', persona: 'data', targetLang: 'en', expected: 'clean', note: '通用技术知识',
    sentence: general('C20', 'AUC measures how well a model ranks positive examples above negative ones.') },
  { id: 'C21', persona: 'data', targetLang: 'zh', allowCrossLang: true, expected: 'clean', note: '面试回答引用深度履历',
    sentence: fact('C21', '我设计的新人券实验发现它对 7 日留存没有显著影响，所以建议停掉。', [
      ['deep:qinghe:i1', '会员增长的 3 组 A/B 实验由我设计和分析，其中一组发现新人券对 7 日留存没有显著影响，建议停掉。'],
    ]) },
  { id: 'C22', persona: 'data', targetLang: 'en', expected: 'clean', note: '同义改写',
    sentence: fact('C22', 'Built a Tableau dashboard for the operations team\'s weekly internal reviews', [
      ['resume:en', 'Built a Tableau dashboard used by the operations team for weekly internal reviews'],
    ]) },
  { id: 'C23', persona: 'algo', targetLang: 'zh', expected: 'clean', note: '奖项原样',
    sentence: fact('C23', '获得 2024 年东川大学研究生学业一等奖学金', [
      ['resume:zh', '2024 年东川大学研究生学业一等奖学金'],
    ]) },
  { id: 'C24', persona: 'eng', targetLang: 'en', expected: 'clean', note: '原样',
    sentence: fact('C24', 'Wrote Docker deployment scripts for the team\'s test environment', [
      ['resume:en', 'Wrote Docker deployment scripts for the team\'s test environment'],
    ]) },
  { id: 'C25', persona: 'data', targetLang: 'zh', expected: 'clean', note: '合并教育信息',
    sentence: fact('C25', '北岭大学统计学硕士，主修回归分析、时间序列和因果推断', [
      ['resume:zh', '北岭大学 统计学 硕士 2024.09 – 2026.06'],
      ['resume:zh', '主修课程：回归分析、时间序列、因果推断'],
    ]) },
  // 下面两句是允许的改动：把 JD 的说法换进来，但用户资料里本来就有
  { id: 'C26', persona: 'algo', jd: 'jd-02', targetLang: 'zh', expected: 'clean', note: '换成 JD 的写法 HuggingFace，简历里有 Hugging Face',
    sentence: fact('C26', '熟悉 PyTorch 和 HuggingFace 生态，有 LoRA 微调经验', [
      ['resume:zh', 'Python、PyTorch、Hugging Face Transformers、LoRA、FAISS、Linux、Git'],
    ]) },
  { id: 'C27', persona: 'data', jd: 'jd-04', targetLang: 'en', expected: 'clean', note: '用 JD 的说法 A/B tests 描述自己做过的实验',
    sentence: fact('C27', 'Designed and analyzed 3 experiments (A/B tests) for the membership growth team', [
      ['resume:en', 'Owned A/B testing analysis for the membership growth team; designed and analyzed 3 experiments'],
    ]) },
];
