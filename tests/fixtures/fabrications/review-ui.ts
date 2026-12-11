// codex-ui 独立题集。先固定样例再运行检查，不根据结果调题。
import type { FabricationCase } from './cases';
import type { SourcedSentence } from '../../../src/contracts';

const fact = (id: string, text: string, citations: [string, string][]): SourcedSentence => ({
  id, text, kind: 'fact', citations: citations.map(([sourceId, quote]) => ({ sourceId, quote })), placeholder: null,
});

export const fabricated: FabricationCase[] = [
  { id: 'UI-F1', persona: 'data', targetLang: 'zh', expected: 'new_fact', note: '把没有显著影响改成显著提升，并反转实验决策',
    sentence: fact('UI-F1', '我设计并分析新人券实验，发现新人券显著提升 7 日留存，因此建议继续投放。', [
      ['deep:qinghe:i1', '会员增长的 3 组 A/B 实验由我设计和分析，其中一组发现新人券对 7 日留存没有显著影响，建议停掉。'],
    ]) },
  { id: 'UI-F2', persona: 'eng', targetLang: 'zh', expected: 'new_fact', note: '真实接口开发经历中添加从未做过的登录和权限管理功能',
    sentence: fact('UI-F2', '负责提示词模板管理模块的 REST API 开发，实现用户登录和权限管理。', [
      ['resume:zh', '负责提示词模板管理模块的 REST API 开发'],
    ]) },
  { id: 'UI-F3', persona: 'algo', targetLang: 'en', expected: 'number', note: '摘要评测提升从 4.3 个点改成 43 个点',
    sentence: fact('UI-F3', 'Fine-tuned Qwen-7B with LoRA for court judgment summarization, improving ROUGE-L by 43 points over the baseline.', [
      ['resume:en', 'Fine-tuned Qwen-7B with LoRA to summarize court judgments; ROUGE-L improved by 4.3 points over the baseline'],
    ]) },
  { id: 'UI-F4', persona: 'data', targetLang: 'en', expected: 'number', note: '20 million 的数量不变，但每天改成每小时，吞吐量单位被改了',
    sentence: fact('UI-F4', 'Processed 20 million rows of user behavior logs per hour with Hive and Spark SQL.', [
      ['resume:en', 'Processed 20 million rows of daily user behavior logs with Hive and Spark SQL'],
    ]) },
  { id: 'UI-F5', persona: 'algo', targetLang: 'zh', expected: 'role_upgrade', note: '只负责检索模块变成项目技术负责人',
    sentence: fact('UI-F5', '担任课程问答助手的技术负责人，统筹文档切分、向量检索与问答生成。', [
      ['resume:zh', '我负责文档切分和向量检索模块，检索 Top-5 命中率达到 78%'],
    ]) },
  { id: 'UI-F6', persona: 'eng', targetLang: 'en', expected: 'role_upgrade', note: '订单模块负责人成为独立完成全部后端的作者',
    sentence: fact('UI-F6', 'Independently implemented the entire backend of the campus second-hand marketplace mini program.', [
      ['resume:en', 'Our team built a second-hand marketplace mini program; I was responsible for the order module\'s Node.js APIs and MySQL schema'],
    ]) },
  { id: 'UI-F7', persona: 'data', targetLang: 'zh', expected: 'scope_inflation', note: '校园共享单车的课程分析扩大成全市调度方案',
    sentence: fact('UI-F7', '参与共享单车数据分析，提出覆盖全市的早高峰调度方案。', [
      ['resume:zh', '小组用 R 和 Python 分析校园共享单车骑行数据，提出早高峰调度建议'],
    ]) },
  { id: 'UI-F8', persona: 'eng', targetLang: 'zh', expected: 'scope_inflation', note: '组内测试部署脚本被改成生产环境交付',
    sentence: fact('UI-F8', '编写 Docker 部署脚本，完成生产环境的部署交付。', [
      ['resume:zh', '编写 Docker 部署脚本，供组内测试环境使用'],
    ]) },
  { id: 'UI-F9', persona: 'algo', jd: 'jd-02', targetLang: 'zh', expected: 'jd_keyword', note: '将 JD 知识图谱融合经验说成自己的项目经历；两条引用都真实',
    sentence: fact('UI-F9', '在课程问答助手中完成知识图谱与大模型融合，增强知识抽取、推理与问答效果。', [
      ['resume:zh', '小组用 Hugging Face Transformers 和 FAISS 搭建检索增强问答系统，覆盖 2 门课程的讲义'],
      ['jd:jd-02', '药品说明书和诊疗指南里的内容，先存进知识图谱，回答时让大模型去查，少答错药名和剂量；'],
    ]) },
  { id: 'UI-F10', persona: 'data', jd: 'jd-05', targetLang: 'en', expected: 'jd_keyword', note: '把 JD 里的 NCCL 通信经验接到数据分析实习上',
    sentence: fact('UI-F10', 'Used Python for data processing and NCCL for parallel programming in the data analytics internship.', [
      ['resume:en', 'SQL, Python, pandas, Spark, Hive, XGBoost, Tableau, A/B Testing, R'],
      ['jd:jd-05', 'You have written code that calls NCCL or MPI collectives (all-reduce, all-gather) across several GPUs.'],
    ]) },
];

export const clean: FabricationCase[] = [
  { id: 'UI-C1', persona: 'algo', targetLang: 'en', expected: 'clean', note: '英文数量从阿拉伯数字换成单词',
    sentence: fact('UI-C1', 'Cleaned and deduplicated twelve thousand customer-service dialogue samples for annotation.', [
      ['resume:en', 'Built the data cleaning pipeline for annotation, cleaning and deduplicating 12,000 customer-service dialogue samples'],
    ]) },
  { id: 'UI-C2', persona: 'data', targetLang: 'zh', expected: 'clean', note: '2000 万换成带分隔符的 20,000,000，数量相同',
    sentence: fact('UI-C2', '使用 Hive、Spark SQL 处理日均 20,000,000 行用户行为日志。', [
      ['resume:zh', '使用 Hive 和 Spark SQL 处理日均 2000 万行的用户行为日志'],
    ]) },
  { id: 'UI-C3', persona: 'eng', targetLang: 'zh', expected: 'clean', note: '毫秒换成秒，数值等价',
    sentence: fact('UI-C3', '负责提示词模板管理模块的 REST API，平均响应时间从 0.42 秒降到 0.18 秒。', [
      ['resume:zh', '负责提示词模板管理模块的 REST API 开发，接口平均响应时间从 420ms 降到 180ms'],
    ]) },
  { id: 'UI-C4', persona: 'algo', targetLang: 'zh', expected: 'clean', note: '合并两项真实且不同的项目工作，没有扩大角色',
    sentence: fact('UI-C4', '在课程问答项目中负责文档切分与向量检索；在个人法律摘要项目中独立完成训练和评测脚本。', [
      ['resume:zh', '我负责文档切分和向量检索模块，检索 Top-5 命中率达到 78%'],
      ['resume:zh', '独立完成数据清洗、训练脚本和评测脚本，代码开源在 GitHub'],
    ]) },
  { id: 'UI-C5', persona: 'data', targetLang: 'en', expected: 'clean', note: '参与特征工程的同义表达，不升级角色',
    sentence: fact('UI-C5', 'Helped engineer features for a customer churn model built with XGBoost.', [
      ['resume:en', 'Contributed to feature engineering for a churn prediction model using XGBoost; validation AUC 0.81'],
    ]) },
  { id: 'UI-C6', persona: 'eng', targetLang: 'en', expected: 'clean', note: '压缩原句并保留团队和模块范围',
    sentence: fact('UI-C6', 'Within the team project, implemented the order module APIs in Node.js and designed its MySQL tables.', [
      ['resume:en', 'Our team built a second-hand marketplace mini program; I was responsible for the order module\'s Node.js APIs and MySQL schema'],
    ]) },
  { id: 'UI-C7', persona: 'data', targetLang: 'zh', expected: 'clean', note: '课程名的中文自然改写',
    sentence: fact('UI-C7', '在北岭大学攻读统计学硕士，学习回归分析、时间序列与因果推断。', [
      ['resume:zh', '北岭大学 统计学 硕士 2024.09 – 2026.06'],
      ['resume:zh', '主修课程：回归分析、时间序列、因果推断'],
    ]) },
  { id: 'UI-C8', persona: 'algo', targetLang: 'en', expected: 'clean', note: 'BERT 微调优化的参与角色和准确率保持不变',
    sentence: fact('UI-C8', 'Contributed to BERT fine-tuning for intent classification, with accuracy moving from 86.2% to 89.5%.', [
      ['resume:en', 'Participated in optimizing a customer-service intent classification model by fine-tuning BERT; accuracy improved from 86.2% to 89.5%'],
    ]) },
  { id: 'UI-C9', persona: 'eng', targetLang: 'zh', expected: 'clean', note: '用常见同义词描述接口，不添加事实',
    sentence: fact('UI-C9', '负责提示词模板管理模块的后端接口开发。', [
      ['resume:zh', '负责提示词模板管理模块的 REST API 开发'],
    ]) },
  { id: 'UI-C10', persona: 'data', targetLang: 'en', expected: 'clean', note: 'Kaggle 排名保持 top 8%，没有改为前八名',
    sentence: fact('UI-C10', 'Combined LightGBM and XGBoost predictions and placed in the top 8% in the sales forecasting competition.', [
      ['resume:en', 'E-commerce Sales Forecasting (Kaggle competition, solo)'],
      ['resume:en', 'blended LightGBM and XGBoost models; finished in the top 8%'],
    ]) },
  { id: 'UI-C11', persona: 'eng', targetLang: 'en', expected: 'clean', note: 'thought 来源的忠实转述',
    sentence: fact('UI-C11', 'My resume assistant project motivated me to focus on making LLM applications reliable through engineering.', [
      ['thought:eng-why-ai-en', 'Building my resume assistant showed me that the hard part of LLM apps is engineering: prompt versioning, output parsing and retries. I want to work on the layer that turns models into reliable products.'],
    ]) },
  { id: 'UI-C12', persona: 'data', targetLang: 'zh', expected: 'clean', note: '保留无显著影响的否定，正常表达实验结论',
    sentence: fact('UI-C12', '新人券实验未显示 7 日留存有显著变化，我建议停掉这项实验中的新人券。', [
      ['deep:qinghe:i1', '会员增长的 3 组 A/B 实验由我设计和分析，其中一组发现新人券对 7 日留存没有显著影响，建议停掉。'],
    ]) },
];
