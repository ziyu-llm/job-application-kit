// 主页面里的查询和打分（任务单 16）。过程在 storage/radar-run.ts，和后台共用。
// 状态放在主页面的 App 里：查的时候切到别的页再回来，进度还在，也不会又点一次、重复花钱。
import { useRef, useState } from 'react';
import type { RadarData } from '../../contracts';
import type { ScoreBatch } from '../../radar';
import { runRadarCheck, type RadarCheck } from '../../storage/radar-run';

export type { RadarCheck };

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
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState('');
  const busy = useRef(false);
  async function run(fetchFirst: boolean) {
    if (busy.current) return;
    busy.current = true; setError('');
    try { await runRadarCheck({ ...opts, fetchFirst, onProgress: setProgress, onError: setError }); } finally { busy.current = false; }
  }
  return { progress, error, check: () => void run(true), score: () => void run(false) };
}
