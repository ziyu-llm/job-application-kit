// 岗位雷达打分（任务单 09）：哪些岗位要打分、分几批、今天还能自动发几次、一批批打完怎么存。
// 调模型的那一步从外面传进来（scoreBatch），这里不碰网络和界面。见 docs/product.md 第 6 节「花多少钱」、docs/tech.md 第 8 节「打分」。
import { estimateScoreCost, RADAR_BATCH_SIZE, RADAR_DAILY_CALLS, RadarFormatError, type RadarData, type RadarJob, type RadarScoreInput, type RadarScoreResult } from '../contracts';
import { localDay, radarList } from './radar';

/** 一批岗位打一次分（真的是 engine.scoreRadarBatch）。格式不对抛 RadarFormatError */
export type ScoreBatch = (jobs: RadarScoreInput[]) => Promise<Record<string, RadarScoreResult>>;

/** 要打分的岗位：清单上列着的（通过规则、14 天内、公司勾着）、已经拉到全文、还没判过的 */
export function scoreTodo(data: RadarData, today: string): RadarJob[] {
  return radarList(data, today).map(row => row.job)
    .filter(job => data.details?.[job.id] !== undefined && data.scores?.[job.id] === undefined);
}

/** 每 RADAR_BATCH_SIZE 个一批 */
export function batchesOf<T>(items: readonly T[], size = RADAR_BATCH_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** 今天已经发了几次打分调用（第一次运行那次不算） */
export const usedToday = (data: RadarData, today: string): number => (data.scoreCalls?.day === today ? data.scoreCalls.count : 0);

export interface ScorePlan {
  /** 等打分的岗位数 */
  pending: number;
  /** 全打完要几次调用 */
  calls: number;
  /** 全打完约多少钱（美元，估算） */
  cost: number;
  /** 还没跑过第一次：要先弹窗问，点头才跑，这一次不受每天上限 */
  firstRun: boolean;
  /** 不问用户、查完自动发的次数：第一次运行前是 0；之后是今天剩下的额度和要的次数里小的那个 */
  autoCalls: number;
  usedToday: number;
  /** 今天（按打分时间的本机日期）已经打完几个岗位。「今天新岗位比较多」的弹窗里写 */
  scoredToday: number;
}

export function scorePlan(data: RadarData, today: string): ScorePlan {
  const batches = batchesOf(scoreTodo(data, today));
  const used = usedToday(data, today);
  const firstRun = !data.firstScoreDone;
  return {
    pending: batches.reduce((n, b) => n + b.length, 0),
    calls: batches.length,
    cost: estimateScoreCost(batches.map(b => b.length)),
    firstRun,
    autoCalls: firstRun ? 0 : Math.min(batches.length, Math.max(0, RADAR_DAILY_CALLS - used)),
    usedToday: used,
    scoredToday: Object.values(data.scores ?? {}).filter(s => localDay(new Date(s.scoredAt)) === today).length,
  };
}

/** 估算前 n 次调用要多少钱（「继续打分」只打一部分时用） */
export function planCost(data: RadarData, today: string, calls: number): number {
  return estimateScoreCost(batchesOf(scoreTodo(data, today)).slice(0, calls).map(b => b.length));
}

export interface ScoringOptions {
  today: string;
  /** 打分时间（ISO） */
  now: () => string;
  scoreBatch: ScoreBatch;
  /** 每打完一批存一次（页面中途关了也不白花钱） */
  save: (data: RadarData) => Promise<void>;
  /** 最多发几次调用 */
  maxCalls: number;
  /** 算不算进今天的次数（第一次运行那次不算） */
  count: boolean;
  onProgress?: (text: string) => void;
}

export interface ScoringOutcome {
  data: RadarData;
  /** 发出去、拿到回复的调用次数（格式不对的也算，钱花了） */
  calls: number;
  /** 格式不对、这次没打上分的批数 */
  formatFailed: number;
  /** 格式不对、这次没打上分的岗位数（界面上说岗位数，不说调用次数） */
  formatFailedJobs: number;
}

/**
 * 一批批打分，最多 maxCalls 次。每批打完马上存。
 * 回复格式不对（RadarFormatError）：这一批不记「判过」，下次重来；接着打下一批。
 * 调用本身失败（网络、key、额度）：存下已经打完的，把错误抛出去（这次没拿到回复，不算次数）。
 */
export async function runScoring(before: RadarData, opts: ScoringOptions): Promise<ScoringOutcome> {
  const batches = batchesOf(scoreTodo(before, opts.today)).slice(0, Math.max(0, opts.maxCalls));
  let data = before;
  let calls = 0;
  let formatFailed = 0;
  let formatFailedJobs = 0;
  let done = 0;
  const total = batches.reduce((n, b) => n + b.length, 0);
  for (const batch of batches) {
    opts.onProgress?.(`正在打分，已打完 ${done} / ${total} 个岗位…`);
    done += batch.length;
    const input = batch.map(job => ({ id: job.id, company: job.company, title: job.title, location: job.location, text: data.details![job.id]! }));
    let results: Record<string, RadarScoreResult> | null = null;
    try {
      results = await opts.scoreBatch(input);
    } catch (problem) {
      if (!(problem instanceof RadarFormatError)) throw problem;
      formatFailed++;
      formatFailedJobs += batch.length;
    }
    calls++;
    const at = opts.now();
    const scores = { ...data.scores };
    if (results) for (const job of batch) if (results[job.id]) scores[job.id] = { ...results[job.id]!, scoredAt: at };
    data = {
      ...data, scores,
      ...(opts.count ? { scoreCalls: { day: opts.today, count: usedToday(data, opts.today) + 1 } } : {}),
    };
    await opts.save(data);
  }
  return { data, calls, formatFailed, formatFailedJobs };
}
