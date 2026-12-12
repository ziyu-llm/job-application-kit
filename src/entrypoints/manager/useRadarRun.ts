// 岗位雷达的查询和打分（任务单 16）：边拉岗位描述边打分，不弹窗问。
// 状态放在管理页的 App 里：查的时候切到别的页再回来，进度还在，也不会又点一次、重复花钱。
import { useRef, useState } from 'react';
import type { RadarData } from '../../contracts';
import { createScorer, localDay, pruneRadar, withScores, type ScoreBatch } from '../../radar';
import { readRadar, tryRadarRun, updateRadar } from '../../storage';

/**
 * 跑一次「查一下」：先查各家列表，再一个个拉岗位描述全文。
 * save 在每次数据有变化时被叫（查完列表、每拉到一个全文），返回最后的数据。
 */
export type RadarCheck = (before: RadarData, hooks: { onProgress: (text: string) => void; save: (data: RadarData) => Promise<void> }) => Promise<RadarData>;

export interface RadarRun {
  /** 正在查或打分时的一句进度；没在跑是 null */
  progress: string | null;
  error: string;
  /** 查岗位，边拉边打分 */
  check: () => void;
  /** 「继续评分」：把还没打的打完，不查岗位 */
  score: () => void;
}

export function useRadarRun(opts: { check: RadarCheck; score: ScoreBatch; onSaved: (radar: RadarData) => void }): RadarRun {
  const [fetching, setFetching] = useState<string | null>(null);
  const [scoring, setScoring] = useState<{ done: number; total: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);

  async function run(fetchFirst: boolean) {
    if (busy.current) return;
    busy.current = true;
    try {
      const { ran } = await tryRadarRun(() => runOnce(fetchFirst));
      if (!ran) setError('另一个页面正在查询新岗位或导入备份，请等它结束后再试。');
    } finally { busy.current = false; }
  }
  async function runOnce(fetchFirst: boolean) {
    const fail = (problem: unknown) => setError(problem instanceof Error ? problem.message : '出错了，请重试。');
    setRunning(true); setError(''); setScoring(null); setFetching(fetchFirst ? '查询中…' : null);
    const today = localDay();
    const scorer = createScorer({
      today, now: () => new Date().toISOString(), scoreBatch: opts.score,
      save: async batch => opts.onSaved(await updateRadar(current => withScores(current, batch))),
      onProgress: (done, total) => setScoring({ done, total }), onError: fail,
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
      opts.onSaved(next);
      scorer.offer(next);
    };
    try {
      if (fetchFirst) {
        try { await opts.check(await readRadar(), { onProgress: setFetching, save }); } finally { setFetching(null); }
      } else scorer.offer(await readRadar());
    } catch (problem) { fail(problem); }
    // 查到一半出错，已经拉到的照样打完
    try { await scorer.finish(); } catch (problem) { fail(problem); }
    setRunning(false); setFetching(null);
  }

  const progress = !running ? null
    : fetching ? scoring?.total ? `${fetching.replace(/…$/, '')} · 已评分 ${scoring.done} 个…` : fetching
    : scoring ? `正在评分 ${scoring.done} / ${scoring.total}…` : '正在评分…';
  return { progress, error, check: () => void run(true), score: () => void run(false) };
}
