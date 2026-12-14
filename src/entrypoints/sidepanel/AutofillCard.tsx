import { useEffect, useRef, useState } from 'react';
import { FORM_INFO_LABELS, managerHash, type FormInfoKey, type Job, type Lang } from '../../contracts';
import { readProfile } from '../../storage';
import { runAutofill } from './autofill';
import type { PanelConnection } from './connection';

type State = { phase: 'ready' } | { phase: 'filling'; label: string; filled: number; total: number } | { phase: 'done'; filled: number; stopped: boolean; missing: FormInfoKey[] } | { phase: 'failed'; message: string };

/** 「自动填写这一页」：一张卡片，准备填 → 正在填 → 填完，照 2026-12-13 定的方案 A */
export function AutofillCard({ connection, tabId, url, title, lang, job }: { connection: PanelConnection; tabId?: number; url: string; title?: string; lang: Lang; job?: Job }) {
  const [state, setState] = useState<State>({ phase: 'ready' });
  const running = useRef<AbortController | null>(null);
  // 换了网页就停下，回到能点的样子
  useEffect(() => { setState({ phase: 'ready' }); return () => { running.current?.abort(); running.current = null; }; }, [tabId, url]);
  async function start() {
    if (tabId === undefined || running.current) return;
    const stop = new AbortController(); running.current = stop;
    const show = (next: State) => { if (running.current === stop) setState(next); };
    show({ phase: 'filling', label: '', filled: 0, total: 0 });
    try {
      const profile = await readProfile();
      if (!profile.fields.length && !Object.values(profile.formInfo ?? {}).some(Boolean)) throw new Error('还没有个人资料，请先在管理页导入简历。');
      const result = await runAutofill({ connection, tabId, profile, lang, job, signal: stop.signal, onProgress: (now) => show({ phase: 'filling', ...now }) });
      show({ phase: 'done', ...result, stopped: stop.signal.aborted });
    } catch (e) { show({ phase: 'failed', message: e instanceof Error ? e.message : '填写失败，请重试。' }); }
    finally { if (running.current === stop) running.current = null; }
  }
  const again = (text: string) => <button className="ghost" onClick={() => void start()}>{text}</button>;
  return <section className="paper now autofill" aria-label="自动填写">
    <p className="cap">你正在看的网页</p>
    <div aria-live="polite">
      {state.phase === 'ready' && <><h2>这一页可以自动填写</h2>{title && <p className="page-title">{title}</p>}</>}
      {state.phase === 'filling' && <><h2>正在填写</h2><div className="af-now"><strong>{state.label || '正在读取网页'}</strong><button className="link" onClick={() => running.current?.abort()}>停止</button></div></>}
      {state.phase === 'done' && <h2>{state.stopped ? '已停止' : state.filled ? '已填好，请检查后再提交' : '没有可自动填写的框了'}</h2>}
      {state.phase === 'done' && !state.stopped && state.missing.length > 0 && <p>资料里缺{state.missing.map((key) => `「${FORM_INFO_LABELS[key].label}」`).join('')}。<a href={`/manager.html${managerHash({ page: 'form' })}`} target="_blank" rel="noreferrer">补充一次</a>，以后会自动填。</p>}
      {state.phase === 'failed' && <p className="error" role="alert">{state.message}</p>}
    </div>
    {state.phase === 'ready' && <button className="big" disabled={tabId === undefined} onClick={() => void start()}>自动填写这一页</button>}
    {state.phase === 'filling' && <div className="af-line" aria-hidden="true"><i style={{ width: `${state.total ? Math.min(100, state.filled / state.total * 100) : 0}%` }} /></div>}
    {state.phase === 'done' && <div className="row-btns">{again(state.stopped ? '继续填写' : '再填一次')}</div>}
    {state.phase === 'failed' && <div className="row-btns">{again('重试')}</div>}
  </section>;
}
