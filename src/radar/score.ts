// 岗位雷达打分（任务单 09、16）：哪些岗位要打分、大约多少钱、怎么边拉边打。
// 调模型的那一步从外面传进来（scoreBatch），这里不碰网络和界面。见 docs/product.md 第 6 节「花多少钱」、docs/tech.md 第 8 节「打分」。
import { estimateScoreCost, RADAR_BATCH_SIZE, type RadarBatchResult, type RadarData, type RadarJob, type RadarScore, type RadarScoreInput } from '../contracts';
import { radarList } from './radar';

/** 一批岗位打一次分（真的是 engine.scoreRadarBatch）。不合格的岗位写在 problems 里；调用本身失败才抛错 */
export type ScoreBatch = (jobs: RadarScoreInput[]) => Promise<RadarBatchResult>;

/** 同时最多几批在打 */
export const SCORE_PARALLEL = 2;
/** 重打时几个一批：比第一次少，免得同一个岗位又连累一整批 */
export const RETRY_BATCH_SIZE = 5;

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

/** 打这么多个岗位大约多少钱（美元，估算） */
export const scoreCost = (jobs: number): number => estimateScoreCost(batchesOf(Array.from({ length: jobs })).map(b => b.length));

/** 一批打完要存的：合格的分数、不合格的原因 */
export interface ScoredBatch { scores: Record<string, RadarScore>; problems: Record<string, string> }

/** 把一批打完的并进本机现在的数据 */
export const withScores = (data: RadarData, { scores, problems }: ScoredBatch): RadarData => ({
  ...data,
  scores: { ...data.scores, ...scores },
  ...(data.scoreProblems || Object.keys(problems).length ? { scoreProblems: { ...data.scoreProblems, ...problems } } : {}),
});

export interface ScorerOptions {
  today: string;
  /** 打分时间（ISO） */
  now: () => string;
  scoreBatch: ScoreBatch;
  /** 每打完一批存一次（页面中途关了也不白花钱） */
  save: (batch: ScoredBatch) => Promise<void>;
  /** done：有结果的岗位数（打上了，或重打过还是不合格）；total：交进来的岗位数 */
  onProgress?: (done: number, total: number) => void;
  /** 调用本身失败（网络、key、额度）：马上告诉界面，不等全部拉完 */
  onError?: (problem: unknown) => void;
}

export interface Scorer {
  /** 把数据里要打分的岗位交进来（交过的不重复算）。攒够一批就开始打 */
  offer: (data: RadarData) => void;
  /** 没有新的了：剩下不够一批的也打掉，等全部打完。调用本身失败过就抛那个错误（打完的都存着） */
  finish: () => Promise<void>;
}

/**
 * 边拉边打：拉到一个岗位描述就 offer 一次，攒够 10 个打一批，最多同时打 SCORE_PARALLEL 批。
 * 不合格的岗位自动再打一次（RETRY_BATCH_SIZE 个一批），还不合格就算了，记下原因、下次查的时候再打。
 * 调用本身失败：不再开始新的，正在打的照常打完存下。
 */
export function createScorer(opts: ScorerOptions): Scorer {
  const offered = new Set<string>();
  const waiting: RadarScoreInput[] = [];
  const retries: RadarScoreInput[][] = [];
  const running = new Set<Promise<void>>();
  let done = 0;
  let closing = false;
  let failure: { problem: unknown } | null = null;

  const nextBatch = (): { batch: RadarScoreInput[]; retry: boolean } | null => {
    const retry = retries.shift();
    if (retry) return { batch: retry, retry: true };
    if (waiting.length >= RADAR_BATCH_SIZE || (closing && waiting.length > 0)) return { batch: waiting.splice(0, RADAR_BATCH_SIZE), retry: false };
    return null;
  };

  async function scoreOne(batch: RadarScoreInput[], retry: boolean): Promise<void> {
    const { scores, problems } = await opts.scoreBatch(batch);
    const scoredAt = opts.now();
    await opts.save({ scores: Object.fromEntries(Object.entries(scores).map(([id, score]) => [id, { ...score, scoredAt }])), problems });
    const failed = batch.filter(job => !scores[job.id]);
    if (!retry) retries.push(...batchesOf(failed, RETRY_BATCH_SIZE));
    done += retry ? batch.length : batch.length - failed.length;
    opts.onProgress?.(done, offered.size);
  }

  function pump(): void {
    while (!failure && running.size < SCORE_PARALLEL) {
      const next = nextBatch();
      if (!next) return;
      const work: Promise<void> = scoreOne(next.batch, next.retry)
        .catch(problem => { if (!failure) { failure = { problem }; opts.onError?.(problem); } })
        .finally(() => { running.delete(work); pump(); });
      running.add(work);
    }
  }

  return {
    offer(data) {
      for (const job of scoreTodo(data, opts.today)) {
        if (offered.has(job.id)) continue;
        offered.add(job.id);
        waiting.push({ id: job.id, company: job.company, title: job.title, location: job.location, text: data.details![job.id]! });
      }
      opts.onProgress?.(done, offered.size);
      pump();
    },
    async finish() {
      closing = true;
      pump();
      while (running.size) await Promise.race(running);
      if (failure) throw (failure as { problem: unknown }).problem;
    },
  };
}
