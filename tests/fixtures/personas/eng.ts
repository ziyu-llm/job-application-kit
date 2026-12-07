// 虚构应届生 B：偏工程。人名、学校、公司都是编的。
import type { Profile } from '../../../src/contracts';

const resumeZh = `周屿
电话：139-0000-2048 ｜ 邮箱：yu.zhou@example.com ｜ GitHub：github.com/zy-example ｜ 深圳

教育背景
临江理工大学 软件工程 本科 2022.09 – 2026.06
GPA 3.6/4.0 ｜ 主修课程：数据结构、操作系统、计算机网络、数据库系统

实习经历
云帆智能 后端开发实习生 2025.07 – 2025.10
- 参与内部 LLM 应用平台的后端开发，技术栈为 Go、MySQL、Redis
- 负责提示词模板管理模块的 REST API 开发，接口平均响应时间从 420ms 降到 180ms
- 编写 Docker 部署脚本，供组内测试环境使用

项目经历
AI 简历助手（个人项目） 2025.03 – 2025.06
- 使用 TypeScript、React 和 Node.js 开发的 Web 应用，调用大模型 API 根据岗位描述给出简历修改建议
- 用 LangChain 编排提示词和输出解析，项目在 GitHub 获得 120 个 star
校园二手交易小程序后端（4 人团队） 2024.03 – 2024.06
- 团队开发校园二手交易小程序，我负责订单模块的 Node.js 接口和 MySQL 表设计

专业技能
TypeScript、React、Node.js、Go、MySQL、Redis、Docker、LangChain、Git

获奖情况
2024 年临江理工大学程序设计竞赛二等奖`;

const resumeEn = `Yu Zhou
Phone: +86 139-0000-2048 | Email: yu.zhou@example.com | GitHub: github.com/zy-example | Shenzhen

EDUCATION
Linjiang University of Technology, B.Eng. in Software Engineering, Sep 2022 – Jun 2026
GPA 3.6/4.0 | Courses: Data Structures, Operating Systems, Computer Networks, Database Systems

EXPERIENCE
Yunfan AI, Backend Development Intern, Jul 2025 – Oct 2025
- Participated in backend development of an internal LLM application platform using Go, MySQL and Redis
- Owned the REST API of the prompt template management module; reduced average API latency from 420ms to 180ms
- Wrote Docker deployment scripts for the team's test environment

PROJECTS
AI Resume Assistant (personal project), Mar 2025 – Jun 2025
- A web app built with TypeScript, React and Node.js that calls an LLM API to suggest resume edits based on a job description
- Used LangChain for prompt orchestration and output parsing; the project received 120 stars on GitHub
Campus Second-hand Marketplace Mini Program Backend (team of 4), Mar 2024 – Jun 2024
- Our team built a second-hand marketplace mini program; I was responsible for the order module's Node.js APIs and MySQL schema

SKILLS
TypeScript, React, Node.js, Go, MySQL, Redis, Docker, LangChain, Git

AWARDS
Second Prize, Linjiang University of Technology Programming Contest, 2024`;

export const eng: Profile = {
  resumes: {
    zh: { lang: 'zh', text: resumeZh, origin: 'paste', warnings: [], importedAt: '2026-11-19T00:00:00.000Z' },
    en: { lang: 'en', text: resumeEn, origin: 'paste', warnings: [], importedAt: '2026-11-19T00:00:00.000Z' },
  },
  fields: [
    { id: 'zh.basic.0.name', section: 'basic', index: 0, key: 'name', value: '周屿', lang: 'zh', quote: '周屿', confirmed: true },
    { id: 'en.basic.0.name', section: 'basic', index: 0, key: 'name', value: 'Yu Zhou', lang: 'en', quote: 'Yu Zhou', confirmed: true },
    { id: 'shared.basic.0.email', section: 'basic', index: 0, key: 'email', value: 'yu.zhou@example.com', lang: 'shared', quote: '邮箱：yu.zhou@example.com', confirmed: true },
    { id: 'en.skill.0.skills', section: 'skill', index: 0, key: 'skills', value: 'TypeScript, React, Node.js, Go, MySQL, Redis, Docker, LangChain, Git', lang: 'en', quote: 'TypeScript, React, Node.js, Go, MySQL, Redis, Docker, LangChain, Git', confirmed: true },
  ],
  thoughts: [
    { id: 'eng-why-ai-zh', lang: 'zh', topic: 'why_ai', title: '为什么做 AI', text: '做简历助手的时候发现，大模型应用真正难的是工程部分：提示词版本管理、输出解析、失败重试。我想做把模型变成可靠产品的那一层。' },
    { id: 'eng-why-ai-en', lang: 'en', topic: 'why_ai', title: 'Why AI', text: 'Building my resume assistant showed me that the hard part of LLM apps is engineering: prompt versioning, output parsing and retries. I want to work on the layer that turns models into reliable products.' },
  ],
  deepNotes: [
    {
      id: 'yunfan',
      title: '云帆智能后端实习',
      org: '云帆智能',
      period: '2025.07 – 2025.10',
      techStack: ['Go', 'MySQL', 'Redis', 'Docker'],
      items: [
        { id: 'i1', ownership: 'participated', text: '平台是组里 5 个人一起做的内部工具，给公司内部的运营同学配置大模型应用，我参与了后端开发。' },
        { id: 'i2', ownership: 'mine', text: '提示词模板管理模块的 REST API 是我写的。原来每次请求都查 MySQL，我加了 Redis 缓存，平均响应时间从 420ms 降到 180ms。' },
        { id: 'i3', ownership: 'mine', text: 'Docker 部署脚本是我写的，只用于组内测试环境，没有上生产。' },
      ],
    },
    {
      id: 'resume-assistant',
      title: 'AI 简历助手',
      period: '2025.03 – 2025.06',
      techStack: ['TypeScript', 'React', 'Node.js', 'LangChain'],
      github: 'github.com/zy-example/resume-assistant',
      items: [
        { id: 'i1', ownership: 'mine', text: '一个人做的个人项目，前后端都是我写的。GitHub 上有 120 个 star，用户主要是同学。' },
      ],
    },
  ],
};
