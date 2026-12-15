// 查询新岗位、评分的整个过程（任务单 16）：边拉岗位描述边打分，每一步都存。主页面和后台（浮窗里点的「开始查询」）共用
import { browser } from 'wxt/browser';
import type { RadarData } from '../contracts';
import { createScorer, localDay, pruneRadar, runRadar, withScores, type ScoreBatch } from '../radar';
import { readRadar, tryRadarRun, updateRadar } from './index';

/**
 * 跑一次「查一下」：先查各家列表，再一个个拉岗位描述全文。
 * save 在每次数据有变化时被叫（查完列表、每拉到一个全文），返回最后的数据。
 */
export type RadarCheck = (before: RadarData, hooks: { onProgress: (text: string) => void; save: (data: RadarData) => Promise<void> }) => Promise<RadarData>;

/** 真的去各家招聘网站查 */
export const realRadarCheck: RadarCheck = (before, { onProgress, save }) => runRadar(before, {
  fetch: (input, init) => fetch(input, init),
  wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
  today: localDay(),
  onProgress,
}, save);

export interface RadarRunOptions {
  /** false：不查岗位，只把还没打的分打完 */
  fetchFirst: boolean;
  check: RadarCheck; score: ScoreBatch;
  onSaved?: (radar: RadarData) => void;
  /** 一句进度；跑完是 null */
  onProgress: (text: string | null) => void;
  onError: (text: string) => void;
}

export async function runRadarCheck(opts: RadarRunOptions): Promise<void> {
  const { ran } = await tryRadarRun(() => runOnce(opts));
  if (!ran) opts.onError('另一个页面正在查询新岗位或导入备份，请等它结束后再试。');
}

async function runOnce({ fetchFirst, check, score, onSaved, onProgress, onError }: RadarRunOptions) {
  let fetching: string | null = fetchFirst ? '查询中…' : null;
  let scoring: { done: number; total: number } | null = null;
  const tell = () => onProgress(fetching ? scoring?.total ? `${fetching.replace(/…$/, '')} · 已评分 ${scoring.done} 个…` : fetching
    : scoring ? `正在评分 ${scoring.done} / ${scoring.total}…` : '正在评分…');
  const fail = (problem: unknown) => onError(problem instanceof Error ? problem.message : '出错了，请重试。');
  tell();
  const today = localDay();
  const scorer = createScorer({
    today, now: () => new Date().toISOString(), scoreBatch: score,
    save: async batch => { const next = await updateRadar(current => withScores(current, batch)); onSaved?.(next); },
    onProgress: (done, total) => { scoring = { done, total }; tell(); }, onError: fail,
  });
  // 查询和打分同时在存，用户也可能正在点「不感兴趣」或改设置：查询只管岗位和全文，其余以本机现在的为准
  const save = async (data: RadarData) => {
    const { off: _off, dismissed: _dismissed, scores, scoreProblems, ...rest } = data;
    const next = await updateRadar(current => pruneRadar({
      ...rest,
      ...(current.off ? { off: current.off } : {}),
      ...(current.dismissed ? { dismissed: current.dismissed } : {}),
      ...(scores || current.scores ? { scores: { ...scores, ...current.scores } } : {}),
      ...(scoreProblems || current.scoreProblems ? { scoreProblems: { ...scoreProblems, ...current.scoreProblems } } : {}),
    }, today));
    onSaved?.(next);
    scorer.offer(next);
  };
  try {
    if (fetchFirst) {
      try { await check(await readRadar(), { onProgress: text => { fetching = text; tell(); }, save }); } finally { fetching = null; tell(); }
    } else scorer.offer(await readRadar());
  } catch (problem) { fail(problem); }
  // 查到一半出错，已经拉到的照样打完
  try { await scorer.finish(); } catch (problem) { fail(problem); }
  onProgress(null);
}

/** 后台正在查的进度，给浮窗看。放在 session 里，关掉浏览器就没了 */
export interface RadarProgress { text: string | null; error: string }
const KEY = 'radarRun';
export const writeRadarProgress = (progress: RadarProgress) => browser.storage.session.set({ [KEY]: progress });
/** 后台被 Chrome 停掉时来不及说一声：写着正在查、锁却没人拿着，就是断了 */
export async function readRadarProgress(): Promise<RadarProgress> {
  const progress = (await browser.storage.session.get(KEY))[KEY] as RadarProgress | undefined ?? { text: null, error: '' };
  if (progress.text === null) return progress;
  const { held } = await navigator.locks.query();
  return held?.some(lock => lock.name === 'radar-run') ? progress : { text: null, error: '查询中断，请重试。' };
}
export function watchRadarProgress(callback: () => void): () => void {
  const listener = (changes: Record<string, unknown>, area: string) => { if (area === 'session' && KEY in changes) callback(); };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
