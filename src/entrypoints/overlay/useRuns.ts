// 后台生成到哪了。点一下只发一句话给后台，浮窗关了也会跑完
import { useEffect, useRef, useState } from 'react';
import type { OverlayMessage } from '../../contracts';
import type { RunProblem, Runs } from '../../storage/runs';
import { useStored } from './useStored';

export interface RunState { working: boolean; problem?: RunProblem }
export function useRuns(read: () => Promise<Runs>, watch: (changed: () => void) => () => void): { of: (id: string) => RunState; ask: (id: string, message: OverlayMessage) => void } {
  const runs = useStored(read, watch);
  const [asked, setAsked] = useState<string | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const giveUp = useRef<ReturnType<typeof setTimeout>>(undefined);
  const working = runs.value?.working ?? [];
  useEffect(() => { setAsked(null); clearTimeout(giveUp.current); }, [runs.value]);
  // 后台万一被停掉，不会有人来说一声，隔一会儿自己看看
  useEffect(() => { if (!working.length) return; const timer = setInterval(runs.retry, 5000); return () => clearInterval(timer); }, [working.length > 0]);
  useEffect(() => () => clearTimeout(giveUp.current), []);
  return {
    of: id => ({ working: working.includes(id) || asked === id, problem: runs.value?.problems[id] ?? (lost === id ? { text: '未能开始生成，请重试。' } : undefined) }),
    ask: (id, message) => {
      const failed = () => { setAsked(null); setLost(id); };
      setAsked(id); setLost(null);
      clearTimeout(giveUp.current); giveUp.current = setTimeout(failed, 5000);
      try { browser.runtime.sendMessage(message).catch(failed); } catch { failed(); }
    },
  };
}
