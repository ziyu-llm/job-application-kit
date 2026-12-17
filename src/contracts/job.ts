// 岗位（代码里叫 Job）：一个收进来的招聘岗位，三个阶段的产物都挂在这里。存储 key 和备份里仍叫 packs（ADR 0005）。见 docs/product.md 第 3、5 节。
// 阶段 ② 的类型第 2 轮定稿（2026-11-21）；第 3 轮（2026-11-22）加了「我的投递」四组（progress.ts）和每条改动的决定。
// 阶段 ③（面经、面试准备包）第 4 轮定稿（2026-11-23），类型和写法都在 interview.ts。
import type { Lang } from './common';
import type { InterviewPack } from './interview';
import type { LegacyMatchSummaryV1, MatchSummary } from './match';
import type { JobEvent } from './history';
import type { EndReason, JobGroup } from './progress';
import type { FinalResume, ResumeDraft } from './paper';
import type { ResumeFile } from './resume-file';
import { PLACEHOLDER_PATTERN, wholePlaceholder, type Source, type SourcedSentence } from './source';

// ---------- 阶段 ② 我要投（第 2 轮，2026-11-21 定稿） ----------
// 句子 id 约定（engine 生成）：
//   改动清单 `tailor:<changeId>`；开放题 `answer:<answerId>:<序号>`

/** 改动清单里的一条：简历原句 → 改后句 + 理由 */
export interface TailoringChange {
  id: string;
  /** 简历里的一段，必须是精确子串：basis 是 entries 的对照条目拼成的简历，更早的对照导入的原文（tailoringBase）。engine 用 honesty 的 findQuoteSpan 取那一段，找不到就丢掉这条 */
  before: string;
  /** 改后的句子，id = `tailor:<id>`；null = 建议删掉这句 */
  after: SourcedSentence | null;
  /** 为什么这么改（给用户看，中文） */
  reason: string;
  /** 「可自行补充」：资料里没有、补上会更好的内容，中文（2026-12-13）。以前生成的没有这一项 */
  suggestions?: string[];
  /**
   * 用户手改后的文字。decision = 'edit' 时以它为准，界面标「已手动修改」（2026-11-21 产品负责人定）。
   * 撤回「自己改」以后它还留着（下次点「自己改」时预先填好），但不再用到完整文本里。
   */
  userText?: string;
  /**
   * 第 3 轮（2026-11-22 产品负责人定）：这条改动用不用。没有 = 还未决定（完整文本里按原句算）。
   * 不要直接读这一项，用 changeDecision（旧清单另有规则）；也不要直接写，用 setChangeDecision。
   */
  decision?: ChangeDecision;
}

/** 采用 = 用改后句（建议删掉的就删掉）；不采用 = 留原句；自己改 = 用 userText */
export type ChangeDecision = 'accept' | 'reject' | 'edit';
export const CHANGE_DECISION_LABELS: Record<ChangeDecision, string> = { accept: '采用', reject: '不采用', edit: '手动修改' };

/** 阶段 ②：改简历的改动清单。完整文本不存，用 decidedResumeText 现算 */
export interface TailoringResult {
  /** 这次用哪种语言的简历（默认 job.lang，用户可以在「我要投」里换） */
  lang: Lang;
  /** 生成时那份简历的 importedAt。简历换过以后，界面提示「简历已更新，改动清单可能对不上」 */
  resumeImportedAt: string;
  changes: TailoringChange[];
  createdAt: string;
  /**
   * 第 3 轮起生成的清单（withTailoring 写上）或用户在旧清单上做过决定以后为 true：每条的决定只看 change.decision。
   * 没有 = 2026-11-22 前生成的旧清单，按旧规则读（见 changeDecision）。
   */
  perChange?: true;
  /** entries = 原句来自「我的资料」条目拼成的简历；没有 = 2026-12-16 前生成的，原句来自导入的原文（tailoringBase） */
  basis?: 'entries';
}

/** 阶段 ②：一道开放题的回答 */
export interface OpenAnswer {
  id: string;
  question: string;
  lang: Lang;
  /**
   * 字数限制；null 或没有 = 不限。第 2 轮收尾起（2026-11-21 产品负责人定）用户不再手填，
   * 由网申框决定：limitFromField（maxlength > 框标题 > 框里灰字），手动加的题目用 parseLimitText(题目)。
   */
  limit?: AnswerLimit | null;
  /** 旧数据（第 2 轮早期，用户手填的上限，按字符算）。读限制一律用 answerLimit()，新数据不要再写 */
  maxChars?: number | null;
  /** 第一次生成超了限制、engine 自动压缩过一次：压缩前的字数（按 limit.unit 数）。界面显示「原来 N 字，已自动压缩」 */
  compressedFrom?: number;
  /** id = `answer:<answerId>:<序号>` */
  sentences: SourcedSentence[];
  /** 资料里没有、要用户自己补的一件事（一句中文问话），界面单独给一个框，可以不填。没有 = 不用补，或者 2026-12-12 前生成的 */
  ask?: string;
  /** 用户对 ask 的回答，接在回答最后。是用户自己写的 */
  userAddition?: string;
  /** 用户手改后的整段文字（已经包含 userAddition）。有它就以它为准 */
  userText?: string;
  createdAt: string;
}

/** 字数限制。chars = 按字符数（一个汉字、字母、空格都算 1）；words = 按英文单词数（空白分隔） */
export interface AnswerLimit {
  max: number;
  unit: 'chars' | 'words';
}

/** 读一道回答的字数限制，兼容只有 maxChars 的旧数据 */
export function answerLimit(answer: Pick<OpenAnswer, 'limit' | 'maxChars'>): AnswerLimit | null {
  if (answer.limit !== undefined) return answer.limit;
  return typeof answer.maxChars === 'number' && answer.maxChars > 0 ? { max: answer.maxChars, unit: 'chars' } : null;
}

// ---------- 投递进度（第 2 轮收尾，2026-11-21 产品负责人定） ----------

/** 改简历这一步：没做 / 看完点了「改完了」/ 点了「跳过，不改简历」 */
export type ResumeStep = 'todo' | 'done' | 'skipped';

export interface ApplyProgress {
  resume: ResumeStep;
  /** 第一次从岗位点「打开投递页」的时间 */
  applyOpenedAt?: string;
  /** 用户点「填完了」的时间。插件看不到用户有没有点提交，所以只认这个按钮，不自己判断 */
  formDoneAt?: string;
}

/** 岗位顶部的 5 步。interview = 面试准备（第 4 轮），生成了准备包算做完 */
export type JobStep = 'match' | 'tailor' | 'go' | 'fill' | 'interview';
export const JOB_STEPS: readonly JobStep[] = ['match', 'tailor', 'go', 'fill', 'interview'];
export const JOB_STEP_LABELS: Record<JobStep, string> = {
  match: '匹配', tailor: '改简历', go: '去投递', fill: '填网申', interview: '面试',
};

/**
 * 点没点「我要投」：collected = 只收了；applying = 点了「我要投」（或在管理页点了「改简历」），后面几步才能点。
 * 'interviewing' 是第 3 轮之前的旧值，新代码不再写；在哪一组看 group（progress.ts 的 groupOf），不看 stage。
 */
export type JobStage = 'collected' | 'applying' | 'interviewing';

export interface Job {
  id: string;
  /** 这个岗位专用的简历文件（按岗位改过的那份），网申时优先传它（v0.3 加） */
  resumeFile?: ResumeFile;
  company: string;
  role: string;
  lang: Lang;
  jd: Source;
  /** 用户改过岗位描述时，留着原先收进来的那份：再打开那一页，靠它认出收过（v0.3 加） */
  jdRead?: string;
  interviewNotes: Source[];
  stage: JobStage;
  createdAt: string;
  /** 用户粘贴的投递链接（投递页和岗位页不是同一个网址时）。没有就用 jd.url，见 applyUrlOf */
  applyUrl?: string;
  /** 「我要投」三步做到哪了。旧数据里的岗位没有，读的时候用 progressOf */
  progress?: ApplyProgress;
  /** 用 isMatchV2 区分新旧格式；旧格式界面只提示「重新收一次」。没导入简历时为空 */
  match?: MatchSummary | LegacyMatchSummaryV1;
  tailoring?: TailoringResult;
  /** 改简历页纸上改到一半的样子（v0.3 任务单 18），没动过就没有 */
  resumeDraft?: ResumeDraft;
  /** 「我的资料」更新时选了「保持不变」：当时资料的样子（paperBasis），中英文分开记。又变了才再提醒 */
  resumeKept?: Partial<Record<Lang, string>>;
  /** 这个岗位的定稿。resumeFile.id = finalResume.fileId 时，网申传的就是它 */
  finalResume?: FinalResume;
  openAnswers?: OpenAnswer[];
  interviewPack?: InterviewPack;
  /** 第 3 轮：「我的投递」里在哪一组。旧数据没有，一律用 groupOf 读，用 advanceGroup / setGroup 写 */
  group?: JobGroup;
  /** group = 'ended' 时必有：没通过 / 拿到 offer / 不投了 */
  endReason?: EndReason;
  /** 最近一次换组（自动或手动）的时间 */
  groupChangedAt?: string;
  /** 进度记录（v0.3 加）：什么时候换组、改完简历、填完网申……旧岗位没有，一律用 jobHistory 读。存岗位时自动记，不要自己写 */
  log?: JobEvent[];
}

// ---------- 投递链接和进度 ----------

/** 投递页网址：用户粘贴的 > 收岗位时的网址 > 没有 */
export function applyUrlOf(job: Pick<Job, 'applyUrl' | 'jd'>): string | null {
  return job.applyUrl ?? job.jd.url ?? null;
}

/** 粘贴的投递链接能不能存：只收 http / https（防止 javascript: 之类的链接被点开） */
export function isHttpUrl(text: string): boolean {
  try {
    const u = new URL(text.trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * 当前网页是不是这家公司的投递页：去掉 # 后面的部分，网址开头和投递链接一样，
 * 并且接下来是 / ? & 或结尾（免得把 id=12 认成 id=123）。
 * 侧边栏另外记住「从岗位点打开投递页打开的那个标签页」，那个标签页里怎么翻页都算（不靠这个函数）。
 */
export function isApplyPageUrl(pageUrl: string, job: Pick<Job, 'applyUrl' | 'jd'>): boolean {
  const target = applyUrlOf(job);
  if (!target) return false;
  const page = pageUrl.split('#')[0]!;
  const prefix = target.split('#')[0]!.replace(/\/+$/, '');
  if (!prefix || !page.startsWith(prefix)) return false;
  const next = page.charAt(prefix.length);
  return next === '' || '/?&'.includes(next);
}

export function progressOf(job: Pick<Job, 'progress'>): ApplyProgress {
  return job.progress ?? { resume: 'todo' };
}

/** 「投递中 N/3」的 N：改简历（做完或跳过）、打开过投递页、点过填完了 */
export function applyStepsDone(job: Pick<Job, 'progress'>): number {
  const p = progressOf(job);
  return (p.resume !== 'todo' ? 1 : 0) + (p.applyOpenedAt ? 1 : 0) + (p.formDoneAt ? 1 : 0);
}

/**
 * 打开岗位时默认停在哪一步。没点「我要投」→ 匹配（后 4 步点不了）；之后停在第一件没做的事，都做完停在填网申。
 * 当前网页是这家的投递页时，侧边栏直接切到 fill，不看这个函数。
 */
export function currentJobStep(job: Pick<Job, 'stage' | 'progress'>): JobStep {
  if (job.stage === 'collected') return 'match';
  const p = progressOf(job);
  if (p.resume === 'todo') return 'tailor';
  if (!p.applyOpenedAt) return 'go';
  return 'fill';
}

// ---------- 阶段 ②：拼接 ----------
// 2026-12-12 起不再做诚实检查（ADR 0007）。以前存的岗位里还带着 findings、confirmedFindings 两项，读的时候不看，存着的数据不改（ADR 0005）。

/**
 * 会交出去的句子：整句只有【填：……】的不算，那是要用户补的内容（见 openAnswerAsk）。
 * 2026-12-12 前生成的回答会把它写成最后一句，读的时候这样拆开，存着的数据不改（ADR 0005）。
 */
export function openAnswerSentences(answer: Pick<OpenAnswer, 'sentences'>): SourcedSentence[] {
  return answer.sentences.filter((s) => wholePlaceholder(s.text) === null);
}

/** 要问用户补什么；手改过整段的不再问 */
export function openAnswerAsk(answer: OpenAnswer): string | null {
  if (answer.userText !== undefined) return null;
  const old = answer.sentences.map((s) => wholePlaceholder(s.text)).filter((text) => !!text).join('；');
  return answer.ask?.trim() || old || null;
}

/** 正文里还没补的【填：……】。不管是生成的还是用户手改留下的，都不能原样交出去 */
export function openAnswerBlanks(answer: OpenAnswer): string[] {
  return openAnswerText(answer).match(PLACEHOLDER_PATTERN) ?? [];
}

/** 这道开放题回答不能复制 / 填入：是空的，或者还有没补的【填：……】 */
export function openAnswerBlocked(answer: OpenAnswer): boolean {
  return !openAnswerText(answer).trim() || openAnswerBlanks(answer).length > 0;
}

/** 一段句子拼成文字：中文直接连，英文用空格连 */
export function joinSentences(sentences: readonly SourcedSentence[], lang: Lang): string {
  return sentences.map((s) => s.text.trim()).filter(Boolean).join(lang === 'zh' ? '' : ' ');
}

export function openAnswerText(answer: OpenAnswer): string {
  if (answer.userText !== undefined) return answer.userText;
  return [joinSentences(openAnswerSentences(answer), answer.lang), answer.userAddition?.trim() ?? '']
    .filter(Boolean).join(answer.lang === 'zh' ? '' : ' ');
}

/** 字数：按字符算（一个汉字、一个字母、一个空格都算 1） */
export function countChars(text: string): number {
  return Array.from(text).length;
}

// ---------- 第 3 轮：每条改动的决定（2026-11-22 产品负责人定，docs/product.md 第 5 节） ----------

type DecisionState = Pick<Job, 'tailoring' | 'progress'>;

/**
 * 这条改动现在的决定，null = 还未决定。
 * - 新清单（tailoring.perChange）：只看 change.decision；'edit' 但没有 userText 的当未决定。
 * - 旧清单（2026-11-22 前生成）：手改过的算「自己改」；点过「改完了」的岗位，其余整份算「采用」；
 *   生成了但没点「改完了」的算未决定。旧数据不改，读的时候按这条补（2026-11-22 产品负责人定）。
 */
export function changeDecision(job: DecisionState, change: TailoringChange): ChangeDecision | null {
  if (job.tailoring?.perChange) {
    if (change.decision === 'edit' && change.userText === undefined) return null;
    return change.decision ?? null;
  }
  if (change.userText !== undefined) return 'edit';
  return progressOf(job).resume === 'done' ? 'accept' : null;
}

/**
 * 这条改动已经采用或自己改了，但用进简历的文字里还有没补的【填：……】。
 * 只提醒，不拦采用和复制（简历是用户拿到 Word 里接着改的）。
 */
export function changeHasBlank(job: DecisionState, change: TailoringChange): boolean {
  const d = changeDecision(job, change);
  return (d === 'accept' || d === 'edit') && !!decidedChangeText(job, change).match(PLACEHOLDER_PATTERN);
}

/**
 * 改一条改动的决定，返回新的 job（不改原对象）。decision = null 是撤回（「再点一次已选的可以反悔」）。
 * 'edit' 必须带 userText；其他决定不动已有的 userText。
 * 旧清单上第一次做决定时，先按 changeDecision 把每条的决定都写下来，再设 perChange，免得新旧规则混在一起。
 */
export function setChangeDecision<P extends DecisionState>(job: P, changeId: string, decision: ChangeDecision | null, userText?: string): P {
  const t = job.tailoring;
  if (!t) return job;
  if (decision === 'edit' && userText === undefined) throw new Error('「自己改」要带上改后的文字');
  const changes = t.changes.map((c) => {
    const base: TailoringChange = { ...c };
    const now = changeDecision(job, c);
    if (now) base.decision = now; else delete base.decision;
    if (c.id !== changeId) return base;
    if (decision) base.decision = decision; else delete base.decision;
    if (decision === 'edit') base.userText = userText;
    return base;
  });
  return { ...job, tailoring: { ...t, changes, perChange: true } };
}

/** 这条改动最后放进完整文本的文字：采用 → 改后句（删除建议是空）；自己改 → userText；不采用 / 未决定 → 原句 */
export function decidedChangeText(job: DecisionState, change: TailoringChange): string {
  const d = changeDecision(job, change);
  if (d === 'accept') return change.after?.text ?? '';
  if (d === 'edit') return change.userText ?? change.before;
  return change.before;
}

/** 简历换过以后（resumeImportedAt 对不上），原句在新简历里找不到的那几条要拿掉 */
export function tailoringStale(tailoring: Pick<TailoringResult, 'resumeImportedAt'>, resume: { importedAt: string } | undefined): boolean {
  return !!resume && resume.importedAt !== tailoring.resumeImportedAt;
}

/** 界面要列出来的改动：原句在这份简历文字（tailoringBase）里找得到的。简历没换过时就是全部 */
export function visibleChanges(tailoring: Pick<TailoringResult, 'changes'>, resumeText: string): TailoringChange[] {
  return tailoring.changes.filter((c) => resumeText.includes(c.before));
}

/**
 * 改后全文：只套用采用了的和自己改的，未决定和不采用的留原句。
 * 按顺序替换每条 before 第一次出现的位置；找不到的跳过。删掉后留下的空行合并。
 */
export function decidedResumeText(resumeText: string, job: DecisionState): string {
  let text = resumeText;
  for (const c of job.tailoring?.changes ?? []) {
    const d = changeDecision(job, c);
    if (d !== 'accept' && d !== 'edit') continue;
    const at = text.indexOf(c.before);
    if (at < 0) continue;
    const replacement = decidedChangeText(job, c);
    let end = at + c.before.length;
    // 删掉的是整整一行：连这一行的换行一起删，不留空行
    if (!replacement && (at === 0 || text[at - 1] === '\n') && text[end] === '\n') end++;
    text = text.slice(0, at) + replacement + text.slice(end);
  }
  return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
}

/** 右上角「几条采用、几条不采用、几条未决定」（自己改的算进采用）。传 resumeText 时只数找得到原句的 */
export function decisionCounts(job: DecisionState, resumeText?: string): { accepted: number; rejected: number; undecided: number } {
  const t = job.tailoring;
  const list = !t ? [] : resumeText === undefined ? t.changes : visibleChanges(t, resumeText);
  const out = { accepted: 0, rejected: 0, undecided: 0 };
  for (const c of list) {
    const d = changeDecision(job, c);
    if (d === 'reject') out.rejected++; else if (d) out.accepted++; else out.undecided++;
  }
  return out;
}

// ---------- 第 3 轮：两边共用的写法（侧边栏和管理页都调这些，别各写一份） ----------

/**
 * 生成（或重新生成）改动清单以后存进 job：换掉旧清单，新清单标 perChange（每条都还未决定）。
 * 第 2 轮这段在 sidepanel/apply-model.ts，第 3 轮挪到这里给管理页的改简历页共用。
 */
export function withTailoring<P extends Job>(job: P, result: { tailoring: TailoringResult }): P {
  // 草稿是照旧建议改的，一起换掉（点之前说明过）；定稿不动
  const { resumeDraft: _replaced, ...rest } = job;
  return { ...rest as P, tailoring: { ...result.tailoring, perChange: true } };
}

/** 点了「我要投」（或在管理页点了「改简历」，2026-11-22 定）：解锁后面几步。已经点过的原样返回 */
export function withApplyStarted<P extends Pick<Job, 'stage' | 'progress'>>(job: P): P {
  if (job.stage !== 'collected') return job;
  return { ...job, stage: 'applying', progress: progressOf(job) };
}

/** 改简历这一步：点了「改完了」（done）或「跳过，不改简历」（skipped） */
export function withResumeStep<P extends Pick<Job, 'progress'>>(job: P, resume: ResumeStep): P {
  return { ...job, progress: { ...progressOf(job), resume } };
}
