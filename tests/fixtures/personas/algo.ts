// 虚构应届生 A：偏算法。人名、学校、公司都是编的。
import type { Profile } from '../../../src/contracts';

const resumeZh = `林知夏
电话：138-0000-1024 ｜ 邮箱：zhixia.lin@example.com ｜ GitHub：github.com/lzx-example ｜ 杭州

教育背景
东川大学 计算机科学与技术 硕士 2023.09 – 2026.06
GPA 3.7/4.0 ｜ 主修课程：自然语言处理、深度学习、机器学习
东川大学 软件工程 本科 2019.09 – 2023.06

实习经历
星图科技 NLP 算法实习生 2025.06 – 2025.09
- 参与客服意图分类模型优化，基于 BERT 微调，意图分类准确率从 86.2% 提升到 89.5%
- 负责搭建标注数据清洗流程，清洗并去重 1.2 万条客服对话样本
- 协助完成模型离线评测报告，整理 bad case 共 300 余条

项目经历
基于 RAG 的课程问答助手（课程项目，3 人小组） 2024.10 – 2025.01
- 小组用 Hugging Face Transformers 和 FAISS 搭建检索增强问答系统，覆盖 2 门课程的讲义
- 我负责文档切分和向量检索模块，检索 Top-5 命中率达到 78%
LoRA 微调法律文本摘要模型（个人项目） 2025.02 – 2025.05
- 使用 LoRA 在 Qwen-7B 上微调法律判决书摘要，ROUGE-L 比基线提升 4.3 个点
- 独立完成数据清洗、训练脚本和评测脚本，代码开源在 GitHub

专业技能
Python、PyTorch、Hugging Face Transformers、LoRA、FAISS、Linux、Git

获奖情况
2024 年东川大学研究生学业一等奖学金`;

const resumeEn = `Zhixia Lin
Phone: +86 138-0000-1024 | Email: zhixia.lin@example.com | GitHub: github.com/lzx-example | Hangzhou

EDUCATION
Dongchuan University, M.S. in Computer Science, Sep 2023 – Jun 2026
GPA 3.7/4.0 | Courses: Natural Language Processing, Deep Learning, Machine Learning
Dongchuan University, B.Eng. in Software Engineering, Sep 2019 – Jun 2023

EXPERIENCE
Xingtu Technology, NLP Algorithm Intern, Jun 2025 – Sep 2025
- Participated in optimizing a customer-service intent classification model by fine-tuning BERT; accuracy improved from 86.2% to 89.5%
- Built the data cleaning pipeline for annotation, cleaning and deduplicating 12,000 customer-service dialogue samples
- Assisted in writing the offline evaluation report and collected 300+ bad cases

PROJECTS
RAG-based Course Q&A Assistant (course project, team of 3), Oct 2024 – Jan 2025
- Our team built a retrieval-augmented QA system with Hugging Face Transformers and FAISS covering lecture notes of 2 courses
- I was responsible for document chunking and vector retrieval; Top-5 retrieval hit rate reached 78%
LoRA Fine-tuning for Legal Summarization (personal project), Feb 2025 – May 2025
- Fine-tuned Qwen-7B with LoRA to summarize court judgments; ROUGE-L improved by 4.3 points over the baseline
- Independently wrote the data cleaning, training and evaluation scripts; code is open-sourced on GitHub

SKILLS
Python, PyTorch, Hugging Face Transformers, LoRA, FAISS, Linux, Git

AWARDS
First-class Academic Scholarship for Graduate Students, Dongchuan University, 2024`;

export const algo: Profile = {
  resumes: {
    zh: { lang: 'zh', text: resumeZh, origin: 'paste', warnings: [], importedAt: '2026-11-19T00:00:00.000Z' },
    en: { lang: 'en', text: resumeEn, origin: 'paste', warnings: [], importedAt: '2026-11-19T00:00:00.000Z' },
  },
  fields: [
    { id: 'zh.basic.0.name', section: 'basic', index: 0, key: 'name', value: '林知夏', lang: 'zh', quote: '林知夏', confirmed: true },
    { id: 'en.basic.0.name', section: 'basic', index: 0, key: 'name', value: 'Zhixia Lin', lang: 'en', quote: 'Zhixia Lin', confirmed: true },
    { id: 'shared.basic.0.email', section: 'basic', index: 0, key: 'email', value: 'zhixia.lin@example.com', lang: 'shared', quote: '邮箱：zhixia.lin@example.com', confirmed: true },
    { id: 'zh.education.0.school', section: 'education', index: 0, key: 'school', value: '东川大学', lang: 'zh', quote: '东川大学 计算机科学与技术 硕士 2023.09 – 2026.06', confirmed: true },
    { id: 'zh.skill.0.skills', section: 'skill', index: 0, key: 'skills', value: 'Python、PyTorch、Hugging Face Transformers、LoRA、FAISS、Linux、Git', lang: 'zh', quote: 'Python、PyTorch、Hugging Face Transformers、LoRA、FAISS、Linux、Git', confirmed: true },
  ],
  thoughts: [
    { id: 'algo-why-ai-zh', lang: 'zh', topic: 'why_ai', title: '为什么做 AI', text: '本科做课程设计时第一次用 BERT 做文本分类，发现模型能从很少的标注里学到规律，从那以后就想往 NLP 方向深入。' },
    { id: 'algo-why-ai-en', lang: 'en', topic: 'why_ai', title: 'Why AI', text: 'I first used BERT for text classification in an undergraduate course project and was surprised how much a model could learn from few labels. Since then I have wanted to go deeper into NLP.' },
    { id: 'algo-career-zh', lang: 'zh', topic: 'career_direction', title: '职业方向', text: '希望做大模型落地相关的算法工作，尤其是数据质量和微调方向。' },
  ],
  deepNotes: [
    {
      id: 'xingtu',
      title: '星图科技 NLP 算法实习',
      org: '星图科技',
      period: '2025.06 – 2025.09',
      techStack: ['Python', 'PyTorch', 'BERT'],
      items: [
        { id: 'i1', ownership: 'participated', text: '意图分类模型优化是组里的项目，我参与了其中的数据和微调实验部分，组里最终把准确率从 86.2% 提升到 89.5%。' },
        { id: 'i2', ownership: 'mine', text: '标注数据清洗流程是我一个人搭的：写规则去掉空对话和重复样本，最后保留 1.2 万条。难点是客服话术高度重复，用编辑距离去重时阈值调了好几轮。' },
        { id: 'i3', ownership: 'participated', text: '离线评测报告由导师主笔，我负责整理 bad case，共 300 余条，按错误类型分了 6 类。' },
      ],
    },
    {
      id: 'rag-course',
      title: '基于 RAG 的课程问答助手',
      period: '2024.10 – 2025.01',
      techStack: ['Hugging Face Transformers', 'FAISS'],
      items: [
        { id: 'i1', ownership: 'team', text: '三人小组一起搭的系统，覆盖 2 门课程讲义，前端和问答生成由另外两位同学负责。' },
        { id: 'i2', ownership: 'mine', text: '我负责文档切分和向量检索，比较了按段落切分和固定长度切分，最后 Top-5 命中率 78%。' },
      ],
    },
    {
      id: 'lora-legal',
      title: 'LoRA 微调法律文本摘要',
      period: '2025.02 – 2025.05',
      techStack: ['PyTorch', 'LoRA', 'Qwen-7B'],
      github: 'github.com/lzx-example/legal-sum',
      items: [
        { id: 'i1', ownership: 'mine', text: '个人项目，在单张 24G 显卡上用 LoRA 微调 Qwen-7B，ROUGE-L 比基线高 4.3 个点。' },
      ],
    },
  ],
};
