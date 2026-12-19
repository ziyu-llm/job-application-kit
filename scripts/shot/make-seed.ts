// 生成截图用的虚构数据（备份文件格式），给 scripts/shot-extension.mjs 灌进插件。
// 不要直接跑，shot-extension.mjs 没收到 --seed 时会自动跑它。不调用模型。
// 人物是 tests/fixtures/personas/pivot（虚构）；岗位描述轮着用 tests/fixtures/jds。SEED_BIG=1 时生成 200 个岗位、10 份简历文件。
// SEED_PERSONA=demo 换成录演示视频用的虚构人物顾清越（personas/demo.ts，简历篇幅照真简历），连同两份简历 PDF 一起放进备份：npm run demo
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { emptyTodos, jobTodo, makeBackup, MATCH_DIMENSIONS, parseBackup, sourceId, withTodoAdded, type Job, type EndReason, type JobGroup, type RadarCategory, type RadarData, type TailoringResult } from '../../src/contracts';
import { localDay } from '../../src/radar';
import { matchFixture } from '../../tests/fixtures/match';
import { jdSource, loadJds } from '../../tests/fixtures/load';
import { demo, DEMO_FILES } from '../../tests/fixtures/personas/demo';
import { pivot } from '../../tests/fixtures/personas/pivot';

const forDemo = process.env.SEED_PERSONA === 'demo';
const person = forDemo ? demo : pivot;

const out = resolve(process.env.SEED_OUT ?? 'private/shot/seed.backup.json');

const big = !!process.env.SEED_BIG;
const now = Date.now();
const ago = (days: number) => new Date(now - days * 864e5).toISOString();

type Plan = { company: string; role: string; group: JobGroup; endReason?: EndReason; days: number; score?: number; resume?: boolean; opened?: boolean; notes?: number; /** 改动清单已生成，还没决定 */ changes?: boolean };
/** 各种样子都有：没匹配度的、等了很久的、中英文名字、结束的三种原因。公司都是虚构的，和定稿原型里的一样 */
const PLAN: Plan[] = [
  { company: '砚湖智能', role: '大模型算法工程师（自然语言方向）', group: 'todo', days: 8, score: 82, resume: true, opened: true },
  { company: '栖桐科技', role: 'AI 应用开发工程师', group: 'todo', days: 6, score: 76, changes: true },
  { company: 'Brindlemoor Learning', role: 'Data Scientist, Learner Analytics', group: 'todo', days: 3, score: 71 },
  { company: '云杉机器人', role: '感知算法工程师', group: 'todo', days: 2, score: 48, resume: true },
  { company: '霁川科技', role: '多模态算法工程师', group: 'todo', days: 0 },
  { company: '北渚智能', role: '大模型应用工程师', group: 'submitted', days: 2, score: 79 },
  { company: '临溪数据', role: '推荐算法工程师', group: 'submitted', days: 4, score: 74 },
  { company: '檀溪网络', role: '数据挖掘工程师', group: 'submitted', days: 6, score: 66 },
  { company: 'Halden Robotics', role: 'Machine Learning Engineer, Perception', group: 'submitted', days: 13, score: 73 },
  { company: '青柠数科', role: '算法工程师（风控方向）', group: 'submitted', days: 16 },
  { company: '松果智联', role: '语音算法工程师', group: 'submitted', days: 23, score: 61 },
  { company: '渡鸦科技', role: '搜索算法工程师', group: 'submitted', days: 27, score: 72 },
  { company: '知微科技', role: '自然语言处理工程师', group: 'interviewing', days: 5, score: 84, notes: 3 },
  { company: 'Orrin Systems', role: 'Software Engineer, ML Infrastructure', group: 'interviewing', days: 1, score: 77 },
  { company: '青禾互动', role: '机器学习工程师', group: 'ended', endReason: 'rejected', days: 12, score: 58 },
  { company: '远帆教育', role: '数据分析师', group: 'ended', endReason: 'withdrawn', days: 20, score: 55 },
  { company: '望舒医疗', role: '医学影像算法工程师', group: 'ended', endReason: 'offer', days: 3, score: 62 },
];
/** 匹配分析照真实长度写：每段只有一两句时，看不出排版有没有问题 */
const analysis = (score: number) => forDemo ? demoAnalysis(score) : score >= 70 ? {
  overview: '整体方向很接近，问答系统项目能直接对应岗位的主要职责，学历和专业也符合要求。主要不足在大规模训练和线上性能，这两项在面试里很可能被问到。作为应届生，现有经历足以支撑一次认真的申请。',
  strengths: ['做过校园问答系统，从整理语料、微调模型到上线都参与过，和岗位的主要工作接近。', '熟悉 PyTorch 和常用微调方法，岗位列出的核心工具大多用过。', '硕士论文研究长文本摘要，专业方向符合自然语言处理的要求。'],
  gaps: ['没有多机多卡训练的经历，岗位把这一项写成了优先条件。', '项目用户量较小，缺少处理高并发请求的例子。', '没有发表过论文，和同类候选人相比少一项证明。'],
  advice: '建议投递。简历里把问答系统项目放到最前面，写清楚评测方法和上线后的效果，面试前补一遍分布式训练的基础。',
} : {
  overview: '学历符合要求，编程基础也够用，但过往项目和这个岗位的日常工作重合不多。岗位更看重有行业背景的人，目前只有课程作业能沾上边，面试时需要花力气说明为什么能胜任。',
  strengths: ['Python 和常用机器学习工具用得熟，能较快上手基础工作。', '有完整的数据清洗和模型评测经验，可以迁移到这个岗位。'],
  gaps: ['没有做过同类型的项目，岗位写明需要相关实习经历。', '对所在行业的业务和常用指标了解较少。', '岗位要求的部署工具只在课程里接触过。'],
  advice: '可以投，但不用排在前面。先补一个和岗位方向一致的小项目，再改简历会更有说服力。',
};
/** 演示人物的匹配分析：照顾清越的简历写 */
const demoAnalysis = (score: number) => score >= 70 ? {
  overview: '方向很接近：论文阅读助手做过完整的检索增强问答，物流实习里也把大模型用进了真实业务，学历和专业都符合要求。主要不足是没有做过大规模模型训练，线上服务的并发经验也偏少。',
  strengths: ['论文阅读助手从文档解析、混合检索到引用核对都是自己做的，并用 300 道测试题量过效果，和岗位的主要工作对得上。', '物流实习里用大模型补全地址并逐条校验，准确率从 88% 提到 96%，有把模型放进真实业务的经验。', '人工智能硕士在读，深度学习、自然语言处理、信息检索都系统学过。'],
  gaps: ['没有多机多卡训练的经历，岗位把这一项写成了优先条件。', '项目用户量较小，缺少处理高并发请求的例子。', '没有发表过论文。'],
  advice: '建议投递。简历里把论文阅读助手放在项目经历第一位，写清楚评测方法和命中率的提升；面试前补一遍分布式训练和推理加速的基础。',
} : {
  overview: '学历和编程基础符合要求，但过往项目以文本和检索为主，和这个岗位的日常工作重合不多，面试时需要说明为什么能胜任。',
  strengths: ['Python 和 PyTorch 用得熟，能较快上手基础工作。', '有完整的数据标注、模型训练和评测经验，可以迁移到这个岗位。'],
  gaps: ['没有做过同类型的项目，岗位写明需要相关经历。', '对所在行业的业务和常用指标了解较少。'],
  advice: '可以投，但不用排在前面。先补一个和岗位方向一致的小项目，再改简历会更有说服力。',
};
/** 今日待办：加三个不同进度的岗位，再写一句话 */
function seedTodos(jobs: Job[]) {
  const picked = jobs.filter((_, i) => [0, 1, 2].includes(i)).reverse();
  return picked.reduce((state, one) => withTodoAdded(state, jobTodo(one)), withTodoAdded(emptyTodos(localDay()), { id: 'manual:seed', text: '给推荐人回信' }));
}
const LONG: Plan = { company: '星澜未来人工智能科技（上海）有限公司北京第二分公司大模型事业部', role: 'Senior Staff Machine Learning Engineer, 多模态大模型训练与推理基础设施方向（2027 届校园招聘提前批）', group: 'todo', days: 1, score: 100 };
const GROUPS: JobGroup[] = ['todo', 'submitted', 'submitted', 'submitted', 'ended'];

/** 新岗位：岗位名、摘要都是虚构的，公司是插件会查的三家。[总分, 岗位, 公司, 城市, 几天前发布, 类别, 理由, 摘要] */
const RADAR: [number, string, string, string, number, RadarCategory, string, string][] = [
  [86, 'Deep Learning Software Engineer', 'NVIDIA', 'China, Shanghai', 0, 'tech', '要求的深度学习框架和模型部署经验，简历里的两段项目都对得上。', '负责深度学习推理框架的开发和性能优化。面向应届硕士，要求熟悉 PyTorch 和 C++，有模型部署经验更好。'],
  [78, 'AI Software Solutions Engineer', 'Intel', 'PRC, Beijing', 0, 'tech', '技能基本对得上，但岗位偏向帮客户落地，简历里没有对接客户的经历。', '帮企业客户把 AI 模型部署到英特尔平台上，写示例代码和技术文档。要求会 Python，了解主流深度学习框架。'],
  [71, 'Machine Learning Engineer, Siri', 'Apple', '上海', 0, 'tech', '语音和对话方向的经历偏少，学历和基础技能符合。', '参与语音助手的语言理解模型研发。要求机器学习基础扎实，有自然语言处理项目经历。'],
  [83, 'Applied Research Engineer, Generative AI', 'NVIDIA', 'China, Beijing', 2, 'tech', '检索增强的项目和实习都和这个岗位的方向一致。', '把生成式模型的研究成果做成能用的工具。要求有大模型相关的项目，能读论文、能写工程代码。'],
  [80, 'Machine Learning Engineer, Search', 'Apple', '北京', 3, 'tech', '实习做的就是检索模块，和搜索方向接近。', '负责搜索排序模型的训练和评测。要求了解信息检索的基本方法，有评测经验。'],
  [74, 'Solutions Architect, AI Enterprise', 'NVIDIA', 'China, Shenzhen', 5, 'other', '需要常和客户沟通方案，这方面简历里没写。', '给企业客户设计 AI 方案并支持落地。要求技术面广，表达清楚，能出差。'],
  [72, 'AI Product Manager, Developer Tools', 'Intel', 'PRC, Shanghai', 6, 'product', '是产品岗，简历以算法和开发经历为主。', '负责开发者工具的需求和路线。要求懂 AI 开发流程，能和工程团队配合。'],
  [61, 'Data Scientist, Supply Analytics', 'Intel', 'PRC, Chengdu', 14, 'tech', '是数据分析方向，只有一段数据开发实习相关。', '用数据分析支持供应链决策。要求会 SQL 和 Python，有统计基础。'],
];
function radarSeed(): RadarData {
  const day = (days: number) => localDay(new Date(now - days * 864e5));
  const jobs = RADAR.map(([, title, company, location, days], i) => ({ id: `${company}:seed-${i}`, company, title, location, postedOn: day(days), url: `https://example.com/radar/${i}`, detailUrl: `https://example.com/radar/${i}` }));
  return {
    jobs, seen: Object.fromEntries(jobs.map(job => [job.id, job.postedOn])), details: Object.fromEntries(jobs.map((job, i) => [job.id, RADAR[i]![7]])),
    scores: Object.fromEntries(jobs.map((job, i) => { const [score, , , , , category, reason, summary] = RADAR[i]!; return [job.id, { dimensions: [6, -8, 4, -2].map((d, n) => ({ dimension: MATCH_DIMENSIONS[n]!, score: Math.min(100, score + d) })), aiRelated: true, newGradOk: true, category, reason, summary, scoredAt: ago(0) }]; })),
    lastCheck: { at: ago(0), companies: ['NVIDIA', 'Intel', 'Apple'].map(company => ({ company, status: 'ok' as const, found: jobs.filter(job => job.company === company).length })) },
  };
}
/** 拿虚构简历里的前几行当原句 */
const seedChanges = (): TailoringResult => ({
  lang: 'zh', resumeImportedAt: person.resumes.zh!.importedAt, createdAt: ago(1), perChange: true,
  changes: person.resumes.zh!.text.split('\n').map(line => line.trim()).filter(line => line.length > 20 && (!forDemo || line.startsWith('- '))).slice(0, 3).map(line => forDemo ? line.slice(2) : line).map((before, i) => ({
    id: `seed-change-${i}`, before, reason: '岗位描述提到这一项，改后把做法写在前面。', after: { id: `tailor:seed-change-${i}`, text: before, kind: 'fact', citations: [{ sourceId: sourceId.resume('zh'), quote: before }], placeholder: null },
  })),
});

it('生成截图用的虚构数据', async () => {
  const jds = loadJds();
  expect(jds.length, 'tests/fixtures/jds 里没有岗位描述').toBeGreaterThan(0);
  // 大数据：面试中一个都没有，已投递 119 个，第一个名字特别长
  const plans: Plan[] = big ? [LONG, ...Array.from({ length: 199 }, (_, i): Plan => {
    const base = PLAN[i % PLAN.length]!; const group = GROUPS[i % GROUPS.length]!;
    return { company: `${base.company} ${i + 1}`, role: base.role, group, days: i % 60, ...(i % 7 ? { score: 30 + (i * 13) % 70 } : {}), ...(group === 'ended' ? { endReason: 'rejected' as const } : {}) };
  })] : PLAN;
  const files: Record<string, string> = {};
  const jobs: Job[] = plans.map((plan, i) => {
    const jd = jds[i % jds.length]!; const id = `seed-${i + 1}`;
    const lang = /^[\x20-\x7e]+$/.test(plan.company) ? 'en' as const : 'zh' as const;
    const at = ago(plan.days); const applied = plan.group !== 'todo' || plan.resume;
    if (big && i < 10) files[`seed-file-${i}`] = Buffer.alloc(1_500_000, i).toString('base64');
    return {
      id, company: plan.company, role: plan.role, lang, jd: { ...jdSource(jd), id: sourceId.jd(id) },
      interviewNotes: Array.from({ length: plan.notes ?? 0 }, (_, n) => ({ id: sourceId.interviewNote(id, String(n)), kind: 'interview_note' as const, lang: 'zh' as const, text: `虚构面经第 ${n + 1} 篇：问了项目里检索模块怎么评测。` })),
      stage: plan.group === 'todo' && !applied && !plan.changes ? 'collected' : plan.group === 'interviewing' ? 'interviewing' : 'applying',
      createdAt: ago(plan.days + (plan.group === 'todo' ? 0 : 4 + (i * 5) % 19)), group: plan.group,
      ...(plan.endReason ? { endReason: plan.endReason } : {}), groupChangedAt: at,
      ...(applied ? { progress: { resume: 'done' as const, ...(plan.opened || plan.group !== 'todo' ? { applyOpenedAt: ago(plan.days + 1) } : {}), ...(plan.group !== 'todo' ? { formDoneAt: at } : {}) } } : {}),
      ...(plan.changes ? { tailoring: seedChanges() } : {}),
      ...(plan.score === undefined ? {} : { match: matchFixture({ ...analysis(plan.score), jdSourceId: sourceId.jd(id), dimensions: [6, -8, 4, -2].map((d, n) => ({ dimension: MATCH_DIMENSIONS[n]!, score: Math.max(5, Math.min(100, plan.score! + d)) })) }) }),
      ...(big && i < 10 ? { resumeFile: { id: `seed-file-${i}`, name: `Resume_${i}.pdf`, type: 'application/pdf' as const } } : {}),
    };
  });
  if (forDemo) for (const lang of ['zh', 'en'] as const) files[DEMO_FILES[lang].id] = readFileSync(`tests/fixtures/resumes/demo.${lang}.pdf`).toString('base64');
  const backup = makeBackup({ profile: person, packs: jobs, settings: { apiKey: null }, radar: radarSeed(), todos: seedTodos(jobs), ...(big || forDemo ? { files } : {}) });
  const parsed = parseBackup(JSON.stringify(backup));
  expect(parsed.ok ? '' : parsed.error).toBe('');

  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(backup, null, big ? 0 : 2));
  console.log(`虚构数据：${out}（${jobs.length} 个岗位）`);
});
