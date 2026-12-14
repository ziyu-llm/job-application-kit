import { useEffect, useRef, useState } from 'react';
import type { Job, Lang } from '../../contracts';
import { readProfile } from '../../storage';
import { runAutofill } from './autofill';
import type { PanelConnection } from './connection';

type State = { phase: 'ready' } | { phase: 'filling'; label: string; filled: number } | { phase: 'done'; filled: number; stopped: boolean } | { phase: 'failed'; message: string };

/** 「自动填写这一页」。v0.3 先做功能，样子等重做界面时一起改 */
export function AutofillCard({ connection, tabId, url, lang, job }: { connection: PanelConnection; tabId?: number; url: string; lang: Lang; job?: Job }) {
  const [state, setState] = useState<State>({ phase: 'ready' });
  const running = useRef<AbortController | null>(null);
  // 换了网页就停下，回到能点的样子
  useEffect(() => { setState({ phase: 'ready' }); return () => { running.current?.abort(); running.current = null; }; }, [tabId, url]);
  async function start() {
    if (tabId === undefined || running.current) return;
    const stop = new AbortController(); running.current = stop;
    const show = (next: State) => { if (running.current === stop) setState(next); };
    show({ phase: 'filling', label: '', filled: 0 });
    try {
      const profile = await readProfile();
      if (!profile.fields.length && !Object.values(profile.formInfo ?? {}).some(Boolean)) throw new Error('还没有个人资料，请先在管理页导入简历。');
      const filled = await runAutofill({ connection, tabId, profile, lang, job, signal: stop.signal, onProgress: (now) => show({ phase: 'filling', ...now }) });
      show({ phase: 'done', filled, stopped: stop.signal.aborted });
    } catch (e) { show({ phase: 'failed', message: e instanceof Error ? e.message : '填写失败，请重试。' }); }
    finally { if (running.current === stop) running.current = null; }
  }
  return <section className="paper autofill" aria-label="自动填写"><div aria-live="polite">
    {state.phase === 'filling' && <><h2>正在填写…</h2><p>{state.label || '正在读取网页'}</p></>}
    {state.phase === 'done' && (state.filled
      ? <><h2>{state.stopped ? '已停下' : '已填好'}</h2><p>请检查后再提交。没填的框，点一下即可从侧边栏选择内容。</p></>
      : <><h2>{state.stopped ? '已停下' : '没有可自动填写的框了'}</h2><p>点击网页上的输入框，可从侧边栏选择内容填入。</p></>)}
    {state.phase === 'failed' && <p className="error" role="alert">{state.message}</p>}
  </div>
    {state.phase === 'filling' ? <button className="big ghost" onClick={() => running.current?.abort()}>停下</button>
      : <button className="big" disabled={tabId === undefined} onClick={() => void start()}>{state.phase === 'ready' ? '自动填写这一页' : '再填一次'}</button>}
  </section>;
}
