import { useEffect, useRef, useState } from 'react';
import type { Job, Lang } from '../../contracts';
import { readProfile } from '../../storage';
import { runAutofill, type AutofillResult } from './autofill';
import type { PanelConnection } from './connection';
import { isEmptyProfile, isNewPage, lookAtForm, type FormLook } from './form-watch';

export type FillState = { phase: 'ready' } | { phase: 'filling'; label: string; percent: number; filled: number }
  | AutofillResult & { phase: 'done'; stopped: boolean; /** 填完那一刻网页的样子，用来认出翻页 */ look: FormLook | null }
  | { phase: 'failed'; message: string; /** 断之前填好了几格 */ filled: number; look: FormLook | null };
export interface FillRecord { url: string; state: FillState }
/** 浮窗用：关掉、刷新后浮窗会重新加载，填到哪一步要记在外面。按标签页分开存 */
export interface FillMemory { read(): Promise<FillRecord | null>; write(record: FillRecord): Promise<void> }
export const INTERRUPTED = '点击重试，接着填写';

/** 自动填写这一页：准备填 → 正在填 → 填完，能停、能接着填。翻到下一页自己回到准备填。侧边栏和浮窗共用 */
export function useAutofill({ connection, tabId, url, lang, job, look, memory }: { connection: PanelConnection; tabId?: number; url: string; lang: Lang; job?: Job; /** 刚看到的网页，见 form-watch.ts */ look: FormLook | null; memory?: FillMemory }) {
  const [state, setState] = useState<FillState>({ phase: 'ready' });
  const [restored, setRestored] = useState(!memory);
  const running = useRef<AbortController | null>(null);
  const latest = useRef(look); latest.current = look;
  // 换了网页就停下，回到能点的样子；是同一页重新打开的，接着上次的状态
  useEffect(() => {
    let active = true;
    setState({ phase: 'ready' });
    if (memory) {
      setRestored(false);
      void memory.read().catch(() => null).then((record) => {
        if (!active) return;
        if (record?.url === url) setState(record.state.phase === 'filling' ? { phase: 'failed', message: INTERRUPTED, filled: record.state.filled, look: null } : record.state);
        setRestored(true);
      });
    }
    return () => { active = false; running.current?.abort(); running.current = null; };
  }, [tabId, url]);
  const save = (next: FillState) => { setState(next); void memory?.write({ url, state: next }).catch(() => {}); };
  // 网址没变、框换了一批（Workday 点 Save and Continue 就是这样）：也是新的一页。
  // 只在看到新的样子（或刚接上上次的状态）时比：刚填完时手里的还是填之前那一眼，在后台标签页里会一直是
  useEffect(() => {
    // 断了以后重新打开的：第一眼看到的就当作断在的那一页，之后再翻页才认得出
    if (state.phase === 'failed' && !state.look && look) { save({ ...state, look }); return; }
    if ((state.phase === 'done' || state.phase === 'failed') && look && state.look && isNewPage(state.look, look)) save({ phase: 'ready' });
  }, [look, restored]);
  async function start() {
    if (tabId === undefined || running.current) return;
    const stop = new AbortController(); running.current = stop; const before = latest.current; const last = state; let percent = 0; let filledNow = 0;
    const mine = () => running.current === stop;
    // 先记下「正在填」再动手：中途浮窗没了，重新打开才知道是断了
    const first: FillState = { phase: 'filling', label: '', percent, filled: 0 };
    setState(first);
    try {
      await memory?.write({ url, state: first });
      const profile = await readProfile();
      if (isEmptyProfile(profile)) throw new Error('还没有个人资料，请先在主页面导入简历。');
      const result = await runAutofill({ connection, tabId, profile, lang, job, signal: stop.signal, onProgress: ({ label, done, total, filled }) => {
        filledNow = filled;
        // 填着填着会冒出新的框，总数变多时进度不往回退
        percent = Math.max(percent, total ? Math.min(99, Math.round(done / total * 100)) : 0);
        if (mine()) save({ phase: 'filling', label, percent, filled });
      } });
      const after = await connection.frames(tabId).then((frames) => lookAtForm(connection, tabId, frames, { profile, lang, job })).catch(() => null);
      // 这一页之前填过一部分，这次没有要补的：还是「已填好」，传过的简历也还在
      // 断过的要看这一页还是不是网申表：可能已经变成登录页了
      const earlier = last.phase === 'done' || (last.phase === 'failed' && after?.formLike) ? last.filled : 0;
      const filled = result.filled + earlier;
      const uploaded = result.uploaded ?? (last.phase === 'done' && !result.resumeProblem ? last.uploaded : undefined);
      if (mine()) save({ phase: 'done', ...result, filled, ...(uploaded ? { uploaded } : {}), stopped: stop.signal.aborted, look: after ?? latest.current });
    } catch (e) { if (mine()) save({ phase: 'failed', message: e instanceof Error ? e.message : '填写失败，请重试。', filled: filledNow, look: before }); }
    finally { if (mine()) running.current = null; }
  }
  return { state, restored, start, stop: () => running.current?.abort(), reset: () => save({ phase: 'ready' }) };
}
