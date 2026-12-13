// 侧边栏判断「这一页像不像岗位描述」：页面文字里有没有至少 2 个岗位描述常见的小标题（任务单 06）。文字都是虚构的。
import { describe, expect, it } from 'vitest';
import { jobPageHeadings, jobPageSignals, looksLikeJobPage } from './job-page';

const zhJob = `首页　职位　校园招聘
AI 应用开发工程师（2027 届）
北京 · 本科及以上
岗位职责：
1. 参与内部大模型应用的后端开发
2. 和产品一起梳理提示词和评测流程
任职要求
1. 计算机相关专业，熟悉 Python 或 Go
2. 了解常见的大模型应用框架
投递简历`;

const enJob = `Careers  Teams  Locations
Machine Learning Engineer, New Grad
Responsibilities
• Build evaluation pipelines for ranking models
• Work with product teams on experiments
Minimum Qualifications:
• BS in Computer Science or related field
Preferred qualifications
• Experience with PyTorch
Apply now`;

describe('looksLikeJobPage', () => {
  it('中文：有「岗位职责」「任职要求」两个小标题，算像', () => {
    expect(jobPageHeadings(zhJob)).toEqual(['岗位职责', '任职要求']);
    expect(looksLikeJobPage(zhJob)).toBe(true);
  });

  it('中文：只有 1 个小标题、没有别的内容，不像；还写了学历和投递简历就算像', () => {
    expect(looksLikeJobPage('岗位职责\n这个词在招股书里是什么意思')).toBe(false);
    expect(looksLikeJobPage(zhJob.replace('任职要求\n', ''))).toBe(true);
  });

  it('中文：没有小标题的普通文章，不像；句子里提到「岗位职责」「任职要求」不算小标题', () => {
    const article = `今天聊聊怎么写简历
很多同学问岗位职责和任职要求该怎么读。
我的建议是先看岗位职责里反复出现的词。`;
    expect(jobPageHeadings(article)).toEqual([]);
    expect(looksLikeJobPage(article)).toBe(false);
  });

  it('中文：带编号、括号、冒号后面直接写内容的小标题也认', () => {
    const text = '一、工作职责\n负责数据清洗\n【任职资格】\n本科及以上\n加分项：有开源项目经历';
    expect(jobPageHeadings(text)).toEqual(['工作职责', '任职资格', '加分项']);
  });

  it('英文：有 Responsibilities、Qualifications，算像；同一个小标题出现两次只算一个', () => {
    expect(jobPageHeadings(enJob)).toEqual(['responsibilities', 'minimum qualifications', 'preferred qualifications']);
    expect(looksLikeJobPage(enJob)).toBe(true);
    expect(looksLikeJobPage('Responsibilities\nShip features\nRESPONSIBILITIES:\nOwn the roadmap')).toBe(false);
  });

  it('英文：只有 1 个或没有小标题，不像；句子开头是 Requirements 也不算', () => {
    expect(looksLikeJobPage('Our blog\nRequirements\nRead the docs first')).toBe(false);
    expect(looksLikeJobPage('Requirements for the new API are listed below.\nResponsibilities shift every quarter.')).toBe(false);
    expect(looksLikeJobPage('')).toBe(false);
  });

  it('英文：What you\'ll do / What you’ll need 这种写法也认（弯撇号也行）', () => {
    expect(looksLikeJobPage('What you’ll do\nBuild things\nWhat you\'ll need:\n2+ projects')).toBe(true);
  });
});

// 各家公司的小标题写法不一样，固定词表认不全（2026-12-12 产品负责人在领英上发现）。下面的文字都是虚构的，只借用常见的标题写法。
describe('looksLikeJobPage：小标题不在词表里，看讲了哪几类内容', () => {
  const likeByContent = (text: string) => {
    expect(jobPageHeadings(text).length).toBeLessThan(2);
    expect(looksLikeJobPage(text)).toBe(true);
  };

  it('英文：「What we need to see」「Ways to stand out」这种写法也认', () => {
    likeByContent(`Evaluation Engineer
What you’ll be doing:
• Measure how well our tutoring assistant explains algebra
What we need to see:
• Comfortable writing Python every day
Ways to stand out from the crowd:
• You have published a small open dataset`);
  });

  it('中文：编号后面不空格，也认得出是要求', () => {
    expect(jobPageSignals('1、我们希望你熟悉数据分析\n本科及以上学历\n三年以上工作经验')).toEqual(['requirement', 'experience', 'degree']);
  });

  it('英文：带表情的标题、正文里的年限和薪资也算数', () => {
    const text = `🧠 You will...
Turn messy classroom logs into clean tables
✅ You have...
2+ years of hands-on experience with SQL
The salary range for this position is $90,000 - $120,000`;
    expect(jobPageSignals(text)).toEqual(['duty', 'requirement', 'experience', 'pay']);
    likeByContent(text);
  });

  it('中文：「你将负责」写在句首、「对同学的要求」、「者优先」之外的写法也认', () => {
    likeByContent(`提示词工程师
你将参与客服机器人的提示词维护
对同学的要求：
本科及以上学历，有 1 年以上 Python 经验
五险一金，加入我们`);
  });

  it('简历不像岗位描述：有学历、年限，没有「做什么」「要求什么」', () => {
    expect(looksLikeJobPage(`林某某
教育经历
某某大学 本科学历
实习经历
有 1 年以上数据分析经验，期望薪资 10-15k`)).toBe(false);
  });

  it('讲找工作的文章不像：提到招聘、薪资、年限，但没有那样的小标题', () => {
    expect(looksLikeJobPage(`今年的招聘市场怎么样
不少公司只招有 3 年以上经验的人，薪资在 15-20k。
内容来自读者投稿，你会发现要求越来越高。`)).toBe(false);
  });

  it('只凑到 2 类不算：一个「About the team」页面写了在招人', () => {
    expect(looksLikeJobPage('About you\nWe are hiring across every team.\nSee open positions')).toBe(false);
  });
});
