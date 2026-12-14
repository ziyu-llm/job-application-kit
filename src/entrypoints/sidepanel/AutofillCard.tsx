import { useEffect, useRef, useState } from 'react';
import { FORM_INFO_LABELS, managerHash, type Job, type Lang } from '../../contracts';
import { readProfile } from '../../storage';
import { runAutofill, type AutofillResult, type ResumeProblem } from './autofill';
import type { PanelConnection } from './connection';
import { isEmptyProfile, isNewPage, lookAtForm, type FormLook } from './form-watch';

type State = { phase: 'ready' } | { phase: 'filling'; label: string; filled: number; total: number }
  | AutofillResult & { phase: 'done'; stopped: boolean; /** 填完那一刻网页的样子，用来认出翻页 */ look: FormLook | null }
  | { phase: 'failed'; message: string; look: FormLook | null };

const RESUME_PROBLEMS: Record<ResumeProblem, string> = {
  missing: '无法上传简历：本机还没有对应语言的简历文件。', format: '无法上传简历：网站不接受这份文件的格式。', failed: '没能确认简历已传上，请看一眼上传框。',
};

/** 「自动填写这一页」：一张卡片，准备填 → 正在填 → 填完，照 2026-12-13 定的方案 A。翻到下一页自己回到准备填 */
export function AutofillCard({ connection, tabId, url, title, lang, job, look, settling = false }: { connection: PanelConnection; tabId?: number; url: string; title?: string; lang: Lang; job?: Job; /** 侧边栏刚看到的网页，见 form-watch.ts */ look: FormLook | null; settling?: boolean }) {
  const [state, setState] = useState<State>({ phase: 'ready' });
  const running = useRef<AbortController | null>(null);
  const latest = useRef(look); latest.current = look;
  // 换了网页就停下，回到能点的样子
  useEffect(() => { setState({ phase: 'ready' }); return () => { running.current?.abort(); running.current = null; }; }, [tabId, url]);
  // 网址没变、框换了一批（Workday 点 Save and Continue 就是这样）：也是新的一页
  useEffect(() => { setState((now) => ((now.phase === 'done' || now.phase === 'failed') && look && now.look && isNewPage(now.look, look) ? { phase: 'ready' } : now)); }, [look]);
  async function start() {
    if (tabId === undefined || running.current) return;
    const stop = new AbortController(); running.current = stop; const before = latest.current;
    const show = (next: State) => { if (running.current === stop) setState(next); };
    show({ phase: 'filling', label: '', filled: 0, total: 0 });
    try {
      const profile = await readProfile();
      if (isEmptyProfile(profile)) throw new Error('还没有个人资料，请先在管理页导入简历。');
      const result = await runAutofill({ connection, tabId, profile, lang, job, signal: stop.signal, onProgress: (now) => show({ phase: 'filling', ...now }) });
      const after = await connection.frames(tabId).then((frames) => lookAtForm(connection, tabId, frames, { profile, lang, job })).catch(() => null);
      show({ phase: 'done', ...result, stopped: stop.signal.aborted, look: after ?? latest.current });
    } catch (e) { show({ phase: 'failed', message: e instanceof Error ? e.message : '填写失败，请重试。', look: before }); }
    finally { if (running.current === stop) running.current = null; }
  }
  const again = (text: string) => <button className="ghost" onClick={() => void start()}>{text}</button>;
  // 看过了，这一页一个能填的都没有（开放题、同意条款，或者都填过了）
  const nothing = state.phase === 'ready' && !!look && !look.noProfile && !look.pending.length;
  const resumeProblem = state.phase === 'ready' ? look?.resumeProblem : state.phase === 'done' && !state.stopped ? state.resumeProblem : undefined;
  return <section className="paper now autofill" aria-label="自动填写">
    <p className="cap">你正在看的网页</p>
    <div aria-live="polite">
      {state.phase === 'ready' && <><h2>{nothing ? (settling ? '正在读取网页…' : '没有可自动填写的框') : '这一页可以自动填写'}</h2>{title && <p className="page-title">{title}</p>}{!nothing && look?.upload && <p className="page-title">将上传简历：{look.upload}</p>}</>}
      {state.phase === 'filling' && <><h2>正在填写</h2><div className="af-now"><strong>{state.label || '正在读取网页'}</strong><button className="link" onClick={() => running.current?.abort()}>停止</button></div></>}
      {state.phase === 'done' && <h2>{state.stopped ? '已停止' : state.filled ? '已填好，请检查后再提交' : '没有可自动填写的框了'}</h2>}
      {state.phase === 'done' && !state.stopped && state.missing.length > 0 && <p>资料里缺{state.missing.map((key) => `「${FORM_INFO_LABELS[key].label}」`).join('')}。<a href={`/manager.html${managerHash({ page: 'form' })}`} target="_blank" rel="noreferrer">补充一次</a>，以后会自动填。</p>}
      {state.phase === 'failed' && <p className="error" role="alert">{state.message}</p>}
      {resumeProblem && <p>{RESUME_PROBLEMS[resumeProblem]}{resumeProblem !== 'failed' && <a href={`/manager.html${managerHash({ page: 'resume' })}`} target="_blank" rel="noreferrer">去管理页选文件</a>}</p>}
    </div>
    {state.phase === 'ready' && !nothing && <button className="big" disabled={tabId === undefined} onClick={() => void start()}>自动填写这一页</button>}
    {state.phase === 'filling' && <div className="af-line" aria-hidden="true"><i style={{ width: `${state.total ? Math.min(100, state.filled / state.total * 100) : 0}%` }} /></div>}
    {state.phase === 'done' && <div className="row-btns">{again(state.stopped ? '继续填写' : '再填一次')}</div>}
    {state.phase === 'failed' && <div className="row-btns">{again('重试')}</div>}
  </section>;
}
