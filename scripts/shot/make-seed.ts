// 生成截图用的虚构数据（备份文件格式），给 scripts/shot-extension.mjs 灌进插件。
// 不要直接跑，shot-extension.mjs 没收到 --seed 时会自动跑它。不调用模型。
// 人物是 tests/fixtures/personas/pivot（虚构）；岗位描述轮着用 tests/fixtures/jds。SEED_BIG=1 时生成 200 个岗位、10 份简历文件。
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { makeBackup, MATCH_DIMENSIONS, parseBackup, sourceId, type Job, type EndReason, type JobGroup } from '../../src/contracts';
import { matchFixture } from '../../src/entrypoints/sidepanel/match.test-fixtures';
import { jdSource, loadJds } from '../../tests/fixtures/load';
import { pivot } from '../../tests/fixtures/personas/pivot';

const out = resolve(process.env.SEED_OUT ?? 'private/shot/seed.backup.json');

const big = !!process.env.SEED_BIG;
const now = Date.now();
const ago = (days: number) => new Date(now - days * 864e5).toISOString();

type Plan = { company: string; role: string; group: JobGroup; endReason?: EndReason; days: number; score?: number; resume?: boolean; opened?: boolean; notes?: number };
/** 各种样子都有：没匹配度的、等了很久的、中英文名字、结束的三种原因。公司都是虚构的，和定稿原型里的一样 */
const PLAN: Plan[] = [
  { company: '砚湖智能', role: '大模型算法工程师（自然语言方向）', group: 'todo', days: 8, score: 82, resume: true, opened: true },
  { company: '栖桐科技', role: 'AI 应用开发工程师', group: 'todo', days: 6, score: 76 },
  { company: 'Brindlemoor Learning', role: 'Data Scientist, Learner Analytics', group: 'todo', days: 3, score: 71 },
  { company: '云杉机器人', role: '感知算法工程师', group: 'todo', days: 2, score: 48 },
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
const analysis = (score: number) => score >= 70 ? {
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
const LONG: Plan = { company: '星澜未来人工智能科技（上海）有限公司北京第二分公司大模型事业部', role: 'Senior Staff Machine Learning Engineer, 多模态大模型训练与推理基础设施方向（2027 届校园招聘提前批）', group: 'todo', days: 1, score: 100 };
const GROUPS: JobGroup[] = ['todo', 'submitted', 'submitted', 'submitted', 'ended'];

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
      stage: plan.group === 'todo' && !applied ? 'collected' : plan.group === 'interviewing' ? 'interviewing' : 'applying',
      createdAt: ago(plan.days + (plan.group === 'todo' ? 0 : 6)), group: plan.group,
      ...(plan.endReason ? { endReason: plan.endReason } : {}), groupChangedAt: at,
      ...(applied ? { progress: { resume: 'done' as const, applyOpenedAt: ago(plan.days + 1), ...(plan.group !== 'todo' ? { formDoneAt: at } : {}) } } : {}),
      ...(plan.score === undefined ? {} : { match: matchFixture({ ...analysis(plan.score), jdSourceId: sourceId.jd(id), dimensions: [6, -8, 4, -2].map((d, n) => ({ dimension: MATCH_DIMENSIONS[n]!, score: Math.max(5, Math.min(100, plan.score! + d)) })) }) }),
      ...(big && i < 10 ? { resumeFile: { id: `seed-file-${i}`, name: `Resume_${i}.pdf`, type: 'application/pdf' as const } } : {}),
    };
  });
  const backup = makeBackup({ profile: pivot, packs: jobs, settings: { apiKey: null }, ...(big ? { files } : {}) });
  const parsed = parseBackup(JSON.stringify(backup));
  expect(parsed.ok ? '' : parsed.error).toBe('');

  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(backup, null, big ? 0 : 2));
  console.log(`虚构数据：${out}（${jobs.length} 个岗位）`);
});
