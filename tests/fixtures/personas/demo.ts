// 演示视频用的虚构人物「顾清越」（2026-12-18 加）：人工智能硕士，投大模型应用、算法岗。
// 简历的篇幅和结构照产品负责人真简历的样子（中文一页满、两段实习各 3 条、两个项目带「项目概览」；英文一段实习 4 条、三个项目），
// 内容每一句都是从头写的，人名、学校、公司、项目都是编的。原件是同目录 resumes/demo.{zh,en}.html 排出来的 PDF。
// 简历条目是拿那两份 PDF 真走了一遍插件的识别（对照页面整理 + 识别，tests/acceptance/public-resumes-live.test.ts）存下来的结果，
// 再照插件导入时的顺序（先中文后英文）用 mergeResume 合进资料。想法、深度履历、网申常用资料是手写的。
import type { Profile, ProfileField, ResumeDoc } from '../../../src/contracts';
import { mergeResume } from '../../../src/entrypoints/manager/resume-merge';
import zhResume from './demo/zh.resume.json';
import zhFields from './demo/zh.fields.json';
import enResume from './demo/en.resume.json';
import enFields from './demo/en.fields.json';

const IMPORTED_AT = '2026-12-01T00:00:00.000Z';
/** 网申时自动上传的文件：id 对上备份里 files 的键 */
export const DEMO_FILES = { zh: { id: 'demo-resume-zh', name: '顾清越_简历.pdf', type: 'application/pdf' }, en: { id: 'demo-resume-en', name: 'Qingyue_Gu_Resume.pdf', type: 'application/pdf' } } as const;

const doc = (raw: unknown, lang: 'zh' | 'en'): ResumeDoc => ({ ...(raw as ResumeDoc), lang, fileName: DEMO_FILES[lang].name, file: DEMO_FILES[lang], importedAt: IMPORTED_AT });

const empty: Profile = { resumes: {}, fields: [], thoughts: [], deepNotes: [] };
const imported = mergeResume(mergeResume(empty, doc(zhResume, 'zh'), zhFields as ProfileField[]), doc(enResume, 'en'), enFields as ProfileField[]);

export const demo: Profile = {
  ...imported,
  thoughts: [
    { id: 'demo-why-ai-zh', lang: 'zh', topic: 'why_ai', title: '求职动机', text: '在物流公司实习时，地址解析用规则补了几百条还是漏，加上大模型补全以后准确率一下子上去了，但它偶尔会编出不存在的区县。那之后我最想做的事，就是让大模型在真实业务里既好用又靠得住。' },
    { id: 'demo-why-ai-en', lang: 'en', topic: 'why_ai', title: 'Why AI', text: 'At my logistics internship, hundreds of hand-written rules still missed messy addresses. Adding an LLM fixed most of them at once, but it sometimes invented districts that do not exist. Since then I have wanted to build LLM features that are both useful and trustworthy in real products.' },
    { id: 'demo-career-zh', lang: 'zh', topic: 'career_direction', title: '职业规划', text: '前两年想扎实做大模型应用的工程和评测：把检索、提示词、校验和监控做成一套能长期维护的流程。之后希望能带一个小方向，负责从需求到上线的完整链路。' },
    { id: 'demo-career-en', lang: 'en', topic: 'career_direction', title: 'Career direction', text: 'For the first two years I want to get solid at engineering and evaluating LLM applications: retrieval, prompts, output checks and monitoring that a team can maintain. Later I hope to own a small area from requirements to launch.' },
    { id: 'demo-strength-zh', lang: 'zh', topic: 'strength', title: '个人优势', text: '做东西习惯先想怎么验证。论文阅读助手先建了 300 道测试题再调检索，地址解析上线前先搭好了每日回归，所以每次改动是变好还是变坏都说得清。' },
  ],
  deepNotes: [
    {
      id: 'qian-logistics',
      title: '栖岸物流科技算法实习',
      org: '栖岸物流科技',
      period: '2026.05 – 2026.10',
      techStack: ['Python', 'LightGBM', '大模型 API', 'SQL'],
      items: [
        { id: 'i1', ownership: 'mine', text: '地址解析的两段式流程是我设计和实现的：先用规则切出省市区里明显的部分，剩下的交给大模型补全，再拿行政区划表逐条核对，核对不过的退回人工。准确率从 88% 到 96%。' },
        { id: 'i2', ownership: 'participated', text: '送达时效模型是导师定的方向，我负责整理数据、做特征和训练分线路的 LightGBM 模型，上线接入客服查询页面是工程组做的。' },
        { id: 'i3', ownership: 'mine', text: '离线评测集和每日回归脚本是我搭的，按线路和天气分桶看误差，超阈值就在群里提醒。上线两个月抓到 3 次网点调整引起的数据漂移。' },
        { id: 'i4', ownership: 'team', text: '每天约 40 万条运单的数据管道是公司数据平台组维护的，我只是在上面取数。' },
      ],
    },
    {
      id: 'paper-assistant',
      title: '论文阅读助手',
      period: '2026.02 – 2026.04',
      techStack: ['FastAPI', 'LangChain', 'FAISS', 'PyMuPDF', 'Docker'],
      github: 'https://github.com/example/paper-reading-assistant',
      items: [
        { id: 'i1', ownership: 'mine', text: '个人项目，从解析 PDF、分块、混合检索到引用核对都是我一个人写的。自建了 300 道问答测试题，命中率从 71% 调到 89%。' },
        { id: 'i2', ownership: 'mine', text: '引用核对的做法：让模型每句话标出处，程序去原文里逐字找引用片段，找不到就标灰。主要是为了防止它编实验数字。' },
        { id: 'i3', ownership: 'participated', text: '实验室 15 位同学在用，两位师兄帮我测过部署流程，提了几条改进意见。' },
      ],
    },
    {
      id: 'campus-market',
      title: '校园二手平台违规帖子识别',
      org: '东屿外国语大学',
      period: '2024.09 – 2025.01',
      techStack: ['RoBERTa', 'PyTorch', 'Flask'],
      items: [
        { id: 'i1', ownership: 'team', text: '标注是 3 位同学和我一起做的，共 8000 条历史帖子；违规类型的定义是和平台管理员一起商量的。' },
        { id: 'i2', ownership: 'mine', text: '模型是我训练的：中文 RoBERTa 多标签分类，违规样本少，用了过采样和按类别调阈值，高风险类召回 93%。' },
        { id: 'i3', ownership: 'participated', text: '接口接入小程序后台时，小程序那边的改动是平台的同学做的，我配合联调。' },
      ],
    },
  ],
  formInfo: {
    firstName: 'Qingyue',
    lastName: 'Gu',
    gender: '女',
    birthDate: '2003-04-11',
    politicalStatus: '共青团员',
    ethnicity: '汉族',
    nativePlace: '江苏扬州',
    hukou: '江苏省南京市',
    country: '中国大陆',
    province: '江苏',
    address: 'Room 202, 8 Example Avenue',
    postalCode: '210000',
    expectedCity: '上海、杭州、南京',
    expectedSalary: '面议',
    availableFrom: '2027-07',
    internDaysPerWeek: '5 天',
    expectedRole: '技术',
    acceptTransfer: '接受',
    relocate: '愿意',
    usWorkAuth: '没有',
    usSponsorship: '需要',
    language: '英语',
    languageLevel: '熟练（C1）',
    languageScores: '雅思 7.5，CET-6 598',
    gradeRank: '前 10%（6/64）',
    emergencyContactName: '顾某（母亲）',
    emergencyContactPhone: '139-0000-2147',
    linkedin: 'https://linkedin.example.com/in/qingyue-gu',
  },
};
