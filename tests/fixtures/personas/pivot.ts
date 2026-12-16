// 虚构应届生 D：数据科学硕士，转做 AI，投外企在华的全职岗位。演示数据（npm run shot）用这个人物。
// 人名、学校、公司都是编的，每一句都是从头写的。
import type { Profile } from '../../../src/contracts';

const resumeZh = `许若澜
电话：136-0000-8192 ｜ 邮箱：ruolan.xu@example.com ｜ 苏州

教育背景
澄溪大学 数据科学 硕士 2025.09 – 2027.06
GPA 3.85/4.0 ｜ 主修课程：统计学习、实验设计与因果推断、自然语言处理导论
南汀财经大学 经济统计学 本科 2021.09 – 2025.06

实习经历
Thornbury Insights（上海办公室） 数据科学实习生 2026.06 – 2026.09
- 为客户问卷的开放式回答搭建主题归类流程：先用关键词规则打底，再用 sentence-transformers 句向量加逻辑回归，人工抽检一致率从 71% 提高到 84%
- 参与零售客户的门店促销效果评估，用双重差分法估计促销对周销量的影响
- 用 Superset 搭建项目周报看板，供项目组 6 位同事每周查看交付进度
沐川咨询 研究助理（暑期） 2024.07 – 2024.09
- 用 Stata 清洗和合并 3 轮入户调查数据，整理出约 4800 户的面板数据

项目经历
政务问答机器人回答质量评测（硕士毕业设计，4 人小组） 2026.09 – 至今
- 小组为一个中文政务问答机器人设计评测方案，题库共 600 道
- 我负责抽样方案和人工评分一致性分析，并比较用大模型当评委和人工评分的差异，两者的 Cohen's kappa 为 0.62
问卷开放题自动归类小工具（个人项目） 2026.03 – 2026.05
- 用 Streamlit 写的网页小工具，调用大模型 API 给每条开放题回答打主题标签
- 每次随机抽 200 条人工复核，打错的标签记下来，用来改提示词

专业技能
Python、SQL、pandas、scikit-learn、sentence-transformers、PyTorch（入门）、Stata、Superset、Streamlit、双重差分、假设检验

获奖情况
2026 年澄溪大学数据科学学院优秀助教`;

const resumeEn = `Ruolan Xu
Phone: +86 136-0000-8192 | Email: ruolan.xu@example.com | Suzhou

EDUCATION
Chengxi University, M.S. in Data Science, Sep 2025 – Jun 2027
GPA 3.85/4.0 | Courses: Statistical Learning, Experimental Design and Causal Inference, Introduction to NLP
Nanting University of Finance and Economics, B.Econ. in Economic Statistics, Sep 2021 – Jun 2025

EXPERIENCE
Thornbury Insights (Shanghai office), Data Science Intern, Jun 2026 – Sep 2026
- Built a pipeline that sorts open-ended survey answers into themes: keyword rules as a first pass, then sentence-transformers embeddings with logistic regression; agreement with manual spot checks rose from 71% to 84%
- Contributed to a promotion impact study for a retail client, estimating the effect on weekly store sales with difference-in-differences
- Set up a Superset dashboard for weekly project reports, checked by the 6 people on the project team
Muchuan Consulting, Research Assistant (summer), Jul 2024 – Sep 2024
- Cleaned and merged 3 waves of household survey data in Stata into a panel of about 4,800 households

PROJECTS
Answer Quality Evaluation for a Government Q&A Chatbot (master's capstone, team of 4), Sep 2026 – Present
- Our team designed an evaluation plan for a Chinese government-services chatbot, with a question bank of 600 items
- I owned the sampling plan and the inter-rater agreement analysis, and compared LLM-as-judge scores with human ratings (Cohen's kappa 0.62)
Survey Answer Auto-Tagger (personal project), Mar 2026 – May 2026
- A small Streamlit web tool that calls an LLM API to tag each open-ended survey answer with a theme
- Every run, 200 answers are sampled for manual review; wrong tags are logged and used to revise the prompt

SKILLS
Python, SQL, pandas, scikit-learn, sentence-transformers, PyTorch (beginner), Stata, Superset, Streamlit, Difference-in-Differences, Hypothesis Testing

AWARDS
Outstanding Teaching Assistant, School of Data Science, Chengxi University, 2026`;

/** 经历描述取简历里那几行 bullet 原文（逐字），`lines(文本, 标题行)` 取标题下面连着的 「- 」行 */
function lines(text: string, header: string): string {
  const all = text.split('\n');
  const start = all.findIndex((l) => l.startsWith(header));
  if (start < 0) throw new Error(`简历里找不到：${header}`);
  const out: string[] = [];
  for (const l of all.slice(start + 1)) {
    if (!l.startsWith('- ')) break;
    out.push(l);
  }
  return out.join('\n');
}
const DESC = {
  zhExp0: lines(resumeZh, 'Thornbury Insights（上海办公室）'),
  zhExp1: lines(resumeZh, '沐川咨询'),
  zhP0: lines(resumeZh, '政务问答机器人回答质量评测'),
  zhP1: lines(resumeZh, '问卷开放题自动归类小工具'),
  enExp0: lines(resumeEn, 'Thornbury Insights (Shanghai office)'),
  enExp1: lines(resumeEn, 'Muchuan Consulting'),
  enP0: lines(resumeEn, 'Answer Quality Evaluation'),
  enP1: lines(resumeEn, 'Survey Answer Auto-Tagger'),
};

type Field = Profile['fields'][number];
const f = (lang: Field['lang'], section: Field['section'], index: number, key: string, value: string, quote = value): Field => ({
  id: `${lang}.${section}.${index}.${key}`, section, index, key, value, lang, quote,
});

export const pivot: Profile = {
  resumes: {
    zh: { lang: 'zh', text: resumeZh, origin: 'paste', warnings: [], importedAt: '2026-12-01T00:00:00.000Z' },
    en: { lang: 'en', text: resumeEn, origin: 'paste', warnings: [], importedAt: '2026-12-01T00:00:00.000Z' },
  },
  fields: [
    f('zh', 'basic', 0, 'name', '许若澜'),
    f('zh', 'basic', 0, 'city', '苏州', '邮箱：ruolan.xu@example.com ｜ 苏州'),
    f('shared', 'basic', 0, 'phone', '136-0000-8192', '电话：136-0000-8192'),
    f('shared', 'basic', 0, 'email', 'ruolan.xu@example.com', '邮箱：ruolan.xu@example.com'),
    f('zh', 'education', 0, 'school', '澄溪大学', '澄溪大学 数据科学 硕士 2025.09 – 2027.06'),
    f('zh', 'education', 0, 'major', '数据科学', '澄溪大学 数据科学 硕士 2025.09 – 2027.06'),
    f('zh', 'education', 0, 'degree', '硕士', '澄溪大学 数据科学 硕士 2025.09 – 2027.06'),
    f('zh', 'education', 0, 'start', '2025.09', '澄溪大学 数据科学 硕士 2025.09 – 2027.06'),
    f('zh', 'education', 0, 'end', '2027.06', '澄溪大学 数据科学 硕士 2025.09 – 2027.06'),
    f('zh', 'education', 0, 'gpa', '3.85/4.0', 'GPA 3.85/4.0'),
    f('zh', 'education', 1, 'school', '南汀财经大学', '南汀财经大学 经济统计学 本科 2021.09 – 2025.06'),
    f('zh', 'education', 1, 'major', '经济统计学', '南汀财经大学 经济统计学 本科 2021.09 – 2025.06'),
    f('zh', 'education', 1, 'degree', '本科', '南汀财经大学 经济统计学 本科 2021.09 – 2025.06'),
    f('zh', 'experience', 0, 'company', 'Thornbury Insights（上海办公室）', 'Thornbury Insights（上海办公室） 数据科学实习生 2026.06 – 2026.09'),
    f('zh', 'experience', 0, 'title', '数据科学实习生', 'Thornbury Insights（上海办公室） 数据科学实习生 2026.06 – 2026.09'),
    f('zh', 'experience', 0, 'start', '2026.06', 'Thornbury Insights（上海办公室） 数据科学实习生 2026.06 – 2026.09'),
    f('zh', 'experience', 0, 'end', '2026.09', 'Thornbury Insights（上海办公室） 数据科学实习生 2026.06 – 2026.09'),
    f('zh', 'experience', 1, 'company', '沐川咨询', '沐川咨询 研究助理（暑期） 2024.07 – 2024.09'),
    f('zh', 'experience', 1, 'title', '研究助理（暑期）', '沐川咨询 研究助理（暑期） 2024.07 – 2024.09'),
    f('zh', 'project', 0, 'name', '政务问答机器人回答质量评测', '政务问答机器人回答质量评测（硕士毕业设计，4 人小组） 2026.09 – 至今'),
    f('zh', 'project', 1, 'name', '问卷开放题自动归类小工具', '问卷开放题自动归类小工具（个人项目） 2026.03 – 2026.05'),
    f('zh', 'education', 0, 'courses', '统计学习、实验设计与因果推断、自然语言处理导论', '主修课程：统计学习、实验设计与因果推断、自然语言处理导论'),
    f('zh', 'education', 1, 'start', '2021.09', '南汀财经大学 经济统计学 本科 2021.09 – 2025.06'),
    f('zh', 'education', 1, 'end', '2025.06', '南汀财经大学 经济统计学 本科 2021.09 – 2025.06'),
    f('zh', 'experience', 0, 'description', DESC.zhExp0),
    f('zh', 'experience', 1, 'start', '2024.07', '沐川咨询 研究助理（暑期） 2024.07 – 2024.09'),
    f('zh', 'experience', 1, 'end', '2024.09', '沐川咨询 研究助理（暑期） 2024.07 – 2024.09'),
    f('zh', 'experience', 1, 'description', DESC.zhExp1),
    f('zh', 'project', 0, 'role', '我负责抽样方案和人工评分一致性分析'),
    f('zh', 'project', 0, 'start', '2026.09', '政务问答机器人回答质量评测（硕士毕业设计，4 人小组） 2026.09 – 至今'),
    f('zh', 'project', 0, 'end', '至今', '政务问答机器人回答质量评测（硕士毕业设计，4 人小组） 2026.09 – 至今'),
    f('zh', 'project', 0, 'description', DESC.zhP0),
    f('zh', 'project', 1, 'role', '个人项目', '问卷开放题自动归类小工具（个人项目） 2026.03 – 2026.05'),
    f('zh', 'project', 1, 'start', '2026.03', '问卷开放题自动归类小工具（个人项目） 2026.03 – 2026.05'),
    f('zh', 'project', 1, 'end', '2026.05', '问卷开放题自动归类小工具（个人项目） 2026.03 – 2026.05'),
    f('zh', 'project', 1, 'description', DESC.zhP1),
    f('zh', 'skill', 0, 'skills', 'Python、SQL、pandas、scikit-learn、sentence-transformers、PyTorch（入门）、Stata、Superset、Streamlit、双重差分、假设检验'),
    f('zh', 'award', 0, 'award', '2026 年澄溪大学数据科学学院优秀助教'),

    f('en', 'basic', 0, 'name', 'Ruolan Xu'),
    f('en', 'basic', 0, 'city', 'Suzhou', 'Email: ruolan.xu@example.com | Suzhou'),
    f('en', 'education', 0, 'school', 'Chengxi University', 'Chengxi University, M.S. in Data Science, Sep 2025 – Jun 2027'),
    f('en', 'education', 0, 'degree', 'M.S.', 'Chengxi University, M.S. in Data Science, Sep 2025 – Jun 2027'),
    f('en', 'education', 0, 'major', 'Data Science', 'Chengxi University, M.S. in Data Science, Sep 2025 – Jun 2027'),
    f('en', 'education', 1, 'school', 'Nanting University of Finance and Economics', 'Nanting University of Finance and Economics, B.Econ. in Economic Statistics, Sep 2021 – Jun 2025'),
    f('en', 'experience', 0, 'company', 'Thornbury Insights (Shanghai office)', 'Thornbury Insights (Shanghai office), Data Science Intern, Jun 2026 – Sep 2026'),
    f('en', 'experience', 0, 'title', 'Data Science Intern', 'Thornbury Insights (Shanghai office), Data Science Intern, Jun 2026 – Sep 2026'),
    f('en', 'experience', 1, 'company', 'Muchuan Consulting', 'Muchuan Consulting, Research Assistant (summer), Jul 2024 – Sep 2024'),
    f('en', 'project', 0, 'name', 'Answer Quality Evaluation for a Government Q&A Chatbot', 'Answer Quality Evaluation for a Government Q&A Chatbot (master\'s capstone, team of 4), Sep 2026 – Present'),
    f('en', 'project', 1, 'name', 'Survey Answer Auto-Tagger', 'Survey Answer Auto-Tagger (personal project), Mar 2026 – May 2026'),
    f('en', 'education', 0, 'start', 'Sep 2025', 'Chengxi University, M.S. in Data Science, Sep 2025 – Jun 2027'),
    f('en', 'education', 0, 'end', 'Jun 2027', 'Chengxi University, M.S. in Data Science, Sep 2025 – Jun 2027'),
    f('en', 'education', 0, 'gpa', '3.85/4.0', 'GPA 3.85/4.0'),
    f('en', 'education', 0, 'courses', 'Statistical Learning, Experimental Design and Causal Inference, Introduction to NLP', 'Courses: Statistical Learning, Experimental Design and Causal Inference, Introduction to NLP'),
    f('en', 'education', 1, 'degree', 'B.Econ.', 'Nanting University of Finance and Economics, B.Econ. in Economic Statistics, Sep 2021 – Jun 2025'),
    f('en', 'education', 1, 'major', 'Economic Statistics', 'Nanting University of Finance and Economics, B.Econ. in Economic Statistics, Sep 2021 – Jun 2025'),
    f('en', 'education', 1, 'start', 'Sep 2021', 'Nanting University of Finance and Economics, B.Econ. in Economic Statistics, Sep 2021 – Jun 2025'),
    f('en', 'education', 1, 'end', 'Jun 2025', 'Nanting University of Finance and Economics, B.Econ. in Economic Statistics, Sep 2021 – Jun 2025'),
    f('en', 'experience', 0, 'start', 'Jun 2026', 'Thornbury Insights (Shanghai office), Data Science Intern, Jun 2026 – Sep 2026'),
    f('en', 'experience', 0, 'end', 'Sep 2026', 'Thornbury Insights (Shanghai office), Data Science Intern, Jun 2026 – Sep 2026'),
    f('en', 'experience', 0, 'description', DESC.enExp0),
    f('en', 'experience', 1, 'title', 'Research Assistant (summer)', 'Muchuan Consulting, Research Assistant (summer), Jul 2024 – Sep 2024'),
    f('en', 'experience', 1, 'start', 'Jul 2024', 'Muchuan Consulting, Research Assistant (summer), Jul 2024 – Sep 2024'),
    f('en', 'experience', 1, 'end', 'Sep 2024', 'Muchuan Consulting, Research Assistant (summer), Jul 2024 – Sep 2024'),
    f('en', 'experience', 1, 'description', DESC.enExp1),
    f('en', 'project', 0, 'role', 'I owned the sampling plan and the inter-rater agreement analysis'),
    f('en', 'project', 0, 'start', 'Sep 2026', 'Answer Quality Evaluation for a Government Q&A Chatbot (master\'s capstone, team of 4), Sep 2026 – Present'),
    f('en', 'project', 0, 'end', 'Present', 'Answer Quality Evaluation for a Government Q&A Chatbot (master\'s capstone, team of 4), Sep 2026 – Present'),
    f('en', 'project', 0, 'description', DESC.enP0),
    f('en', 'project', 1, 'role', 'personal project', 'Survey Answer Auto-Tagger (personal project), Mar 2026 – May 2026'),
    f('en', 'project', 1, 'start', 'Mar 2026', 'Survey Answer Auto-Tagger (personal project), Mar 2026 – May 2026'),
    f('en', 'project', 1, 'end', 'May 2026', 'Survey Answer Auto-Tagger (personal project), Mar 2026 – May 2026'),
    f('en', 'project', 1, 'description', DESC.enP1),
    f('en', 'skill', 0, 'skills', 'Python, SQL, pandas, scikit-learn, sentence-transformers, PyTorch (beginner), Stata, Superset, Streamlit, Difference-in-Differences, Hypothesis Testing'),
    f('en', 'award', 0, 'award', 'Outstanding Teaching Assistant, School of Data Science, Chengxi University, 2026'),
  ],
  thoughts: [
    { id: 'pivot-why-ai-zh', lang: 'zh', topic: 'why_ai', title: '为什么做 AI', text: '实习时给几千条问卷回答归类，规则怎么补都漏一截，换成句向量以后一下子顺了很多。那次之后我想知道这些模型到底在什么时候靠得住、什么时候会骗人。' },
    { id: 'pivot-why-ai-en', lang: 'en', topic: 'why_ai', title: 'Why AI', text: 'During my internship I sorted thousands of survey answers. Keyword rules always missed a chunk, and switching to sentence embeddings fixed most of it at once. Since then I have wanted to know when these models can be trusted and when they quietly get things wrong.' },
    { id: 'pivot-career-zh', lang: 'zh', topic: 'career_direction', title: '职业方向', text: '想做大模型的评测和数据分析：设计评测题、判断评委打分靠不靠得住、把结论讲给产品同事听。统计背景在这里最用得上。' },
    { id: 'pivot-career-en', lang: 'en', topic: 'career_direction', title: 'Career direction', text: 'I want to work on evaluating LLM products: writing test sets, checking whether automated judges agree with people, and explaining the results to product teams. That is where my statistics training helps most.' },
    { id: 'pivot-strength-zh', lang: 'zh', topic: 'strength', title: '我的长处', text: '习惯先问「这个数字是怎么来的」。做毕业设计时我先算了人工评分之间的一致性，才去比大模型评委，不然比出来的差距说明不了什么。' },
  ],
  deepNotes: [
    {
      id: 'thornbury',
      title: 'Thornbury Insights 数据科学实习',
      org: 'Thornbury Insights（上海办公室）',
      period: '2026.06 – 2026.09',
      techStack: ['Python', 'sentence-transformers', 'scikit-learn', 'Superset'],
      items: [
        { id: 'i1', ownership: 'mine', text: '问卷开放题归类流程是我从头搭的。一开始只用关键词规则，人工抽检只有 71% 对得上；我加了句向量和逻辑回归，规则只管几个固定说法，抽检一致率到了 84%。剩下错的大多是一句话里说了两件事。' },
        { id: 'i2', ownership: 'participated', text: '门店促销效果评估是项目经理牵头的，我参与了建模：挑了没做促销的门店当对照组，用双重差分估计周销量的变化。最后的结论和给客户的报告是经理写的。' },
        { id: 'i3', ownership: 'mine', text: '项目周报看板是我用 Superset 搭的，只在项目组内部用，大概 6 个人每周看一次。' },
        { id: 'i4', ownership: 'team', text: '客户那边的问卷是另一个小组设计和发放的，我们组拿到的是已经收回来的数据。' },
      ],
    },
    {
      id: 'gov-qa-eval',
      title: '政务问答机器人回答质量评测（毕业设计）',
      org: '澄溪大学',
      period: '2026.09 – 至今',
      techStack: ['Python', 'pandas', '大模型 API'],
      items: [
        { id: 'i1', ownership: 'team', text: '4 人小组一起做，题库 600 道是大家分头从公开的办事指南里出的，每人负责一类事项。' },
        { id: 'i2', ownership: 'mine', text: '抽样方案是我定的：按事项类别分层抽题，保证冷门事项也有足够的题。人工评分一致性也是我算的，三位同学两两之间的一致性先过关，才拿来和大模型评委比。' },
        { id: 'i3', ownership: 'mine', text: '大模型评委和人工评分的 Cohen\'s kappa 是 0.62。差距主要在「回答对但没给办理地址」这类题上，人工会扣分，大模型评委常常不扣。' },
        { id: 'i4', ownership: 'participated', text: '评测结果的网页展示由另一位同学主做，我参与了定展示哪些指标。' },
      ],
    },
    {
      id: 'survey-tagger',
      title: '问卷开放题自动归类小工具',
      period: '2026.03 – 2026.05',
      techStack: ['Streamlit', 'Python', '大模型 API'],
      items: [
        { id: 'i1', ownership: 'mine', text: '个人项目，一个人写的。上传一份问卷回答，调大模型 API 给每条打主题标签；每次随机抽 200 条自己复核，错的记下来改提示词。用的人主要是我自己和两个做社会调查的同学。' },
      ],
    },
    {
      id: 'muchuan',
      title: '沐川咨询暑期研究助理',
      org: '沐川咨询',
      period: '2024.07 – 2024.09',
      techStack: ['Stata'],
      items: [
        { id: 'i1', ownership: 'mine', text: '3 轮入户调查数据是我用 Stata 清洗和合并的，主要麻烦是每一轮的家庭编号规则不一样，最后整理出大约 4800 户的面板数据。' },
      ],
    },
  ],
  formInfo: {
    firstName: 'Ruolan',
    lastName: 'Xu',
    gender: '女',
    birthDate: '2002-08-16',
    politicalStatus: '共青团员',
    ethnicity: '汉族',
    nativePlace: '江苏南通',
    hukou: '江苏省苏州市',
    country: '中国大陆',
    province: '江苏',
    address: 'Room 101, 1 Example Road',
    postalCode: '215000',
    expectedCity: '上海、苏州',
    expectedSalary: '面议',
    availableFrom: '2027-07',
    internDaysPerWeek: '4 天',
    jobSource: '公司官网',
    workedBefore: '没有',
    expectedRole: '产品、技术',
    relatives: '没有',
    acceptTransfer: '接受',
    relocate: '愿意',
    usWorkAuth: '没有',
    usSponsorship: '需要',
    language: '英语',
    languageLevel: '熟练（C1）',
    languageScores: '雅思 7.5，CET-6 602',
    gradeRank: '前 15%（9/61）',
    emergencyContactName: '许某（父亲）',
    emergencyContactPhone: '136-0000-4410',
    linkedin: 'https://linkedin.example.com/in/ruolan-xu',
  },
};
