// 虚构应届生 C：偏数据。人名、学校、公司都是编的。
import type { Profile } from '../../../src/contracts';

const resumeZh = `陈可
电话：137-0000-4096 ｜ 邮箱：ke.chen@example.com ｜ 上海

教育背景
北岭大学 统计学 硕士 2024.09 – 2026.06
GPA 3.8/4.0 ｜ 主修课程：回归分析、时间序列、因果推断
北岭大学 数学与应用数学 本科 2020.09 – 2024.06

实习经历
青禾数据 数据分析实习生 2025.05 – 2025.08
- 负责会员增长业务的 A/B 测试分析，设计并分析 3 组实验
- 使用 Hive 和 Spark SQL 处理日均 2000 万行的用户行为日志
- 搭建 Tableau 看板，供运营组内部每周复盘使用
- 参与用户流失预测模型的特征工程，模型使用 XGBoost，验证集 AUC 0.81

项目经历
电商销量预测（Kaggle 比赛，个人参赛） 2024.11 – 2025.01
- 使用 pandas 做特征工程，LightGBM 和 XGBoost 融合建模，最终排名前 8%
共享单车调度分析（课程项目，3 人小组） 2025.03 – 2025.06
- 小组用 R 和 Python 分析校园共享单车骑行数据，提出早高峰调度建议
- 我负责数据清洗和可视化部分

专业技能
SQL、Python、pandas、Spark、Hive、XGBoost、Tableau、A/B 测试、R`;

const resumeEn = `Ke Chen
Phone: +86 137-0000-4096 | Email: ke.chen@example.com | Shanghai

EDUCATION
Beiling University, M.S. in Statistics, Sep 2024 – Jun 2026
GPA 3.8/4.0 | Courses: Regression Analysis, Time Series, Causal Inference
Beiling University, B.S. in Mathematics and Applied Mathematics, Sep 2020 – Jun 2024

EXPERIENCE
Qinghe Data, Data Analyst Intern, May 2025 – Aug 2025
- Owned A/B testing analysis for the membership growth team; designed and analyzed 3 experiments
- Processed 20 million rows of daily user behavior logs with Hive and Spark SQL
- Built a Tableau dashboard used by the operations team for weekly internal reviews
- Contributed to feature engineering for a churn prediction model using XGBoost; validation AUC 0.81

PROJECTS
E-commerce Sales Forecasting (Kaggle competition, solo), Nov 2024 – Jan 2025
- Feature engineering with pandas; blended LightGBM and XGBoost models; finished in the top 8%
Bike-sharing Dispatch Analysis (course project, team of 3), Mar 2025 – Jun 2025
- Our team analyzed campus bike-sharing trip data with R and Python and proposed morning-peak dispatch suggestions
- I was responsible for data cleaning and visualization

SKILLS
SQL, Python, pandas, Spark, Hive, XGBoost, Tableau, A/B Testing, R`;

export const data: Profile = {
  resumes: {
    zh: { lang: 'zh', text: resumeZh, origin: 'paste', warnings: [], importedAt: '2026-11-19T00:00:00.000Z' },
    en: { lang: 'en', text: resumeEn, origin: 'paste', warnings: [], importedAt: '2026-11-19T00:00:00.000Z' },
  },
  fields: [
    { id: 'zh.basic.0.name', section: 'basic', index: 0, key: 'name', value: '陈可', lang: 'zh', quote: '陈可', confirmed: true },
    { id: 'en.basic.0.name', section: 'basic', index: 0, key: 'name', value: 'Ke Chen', lang: 'en', quote: 'Ke Chen', confirmed: true },
    { id: 'shared.basic.0.email', section: 'basic', index: 0, key: 'email', value: 'ke.chen@example.com', lang: 'shared', quote: '邮箱：ke.chen@example.com', confirmed: true },
  ],
  thoughts: [
    { id: 'data-why-ai-zh', lang: 'zh', topic: 'why_ai', title: '为什么做 AI', text: '做 A/B 测试时发现很多实验结论被样本偏差带偏了，我想把统计学的严谨带进机器学习的评估里。' },
    { id: 'data-why-ai-en', lang: 'en', topic: 'why_ai', title: 'Why AI', text: 'Running A/B tests showed me how often conclusions are skewed by sample bias. I want to bring statistical rigor into how machine learning systems are evaluated.' },
  ],
  deepNotes: [
    {
      id: 'qinghe',
      title: '青禾数据数据分析实习',
      org: '青禾数据',
      period: '2025.05 – 2025.08',
      techStack: ['Hive', 'Spark SQL', 'Tableau', 'XGBoost'],
      items: [
        { id: 'i1', ownership: 'mine', text: '会员增长的 3 组 A/B 实验由我设计和分析，其中一组发现新人券对 7 日留存没有显著影响，建议停掉。' },
        { id: 'i2', ownership: 'mine', text: 'Tableau 看板是我搭的，只给运营组内部每周复盘用，大概 10 个人看。' },
        { id: 'i3', ownership: 'participated', text: '流失预测模型由组里的算法同学主导，我参与了特征工程，做了 20 多个行为特征，验证集 AUC 0.81。' },
      ],
    },
    {
      id: 'kaggle-sales',
      title: '电商销量预测 Kaggle 比赛',
      period: '2024.11 – 2025.01',
      techStack: ['pandas', 'LightGBM', 'XGBoost'],
      items: [
        { id: 'i1', ownership: 'mine', text: '个人参赛，用 LightGBM 和 XGBoost 融合，最终排名前 8%。' },
      ],
    },
  ],
};
