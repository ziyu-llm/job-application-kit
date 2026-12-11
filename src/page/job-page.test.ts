// 侧边栏判断「这一页像不像岗位描述」：页面文字里有没有至少 2 个岗位描述常见的小标题（任务单 06）。文字都是虚构的。
import { describe, expect, it } from 'vitest';
import { jobPageHeadings, looksLikeJobPage } from './job-page';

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

  it('中文：只有 1 个小标题，不像', () => {
    expect(looksLikeJobPage(zhJob.replace('任职要求\n', ''))).toBe(false);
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
