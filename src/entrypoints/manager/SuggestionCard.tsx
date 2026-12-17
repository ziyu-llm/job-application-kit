// 改简历页右边的建议卡片，一次一条；以及从句子连到卡片的虚线。
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { markText, PLACEHOLDER_PATTERN, withoutBullet, type PaperMark, type Source, type SourceKind, type TailoringChange } from '../../contracts';
import { foundCitations } from '../../honesty';

const SOURCE_NAMES: Record<SourceKind, string> = { resume: '简历', profile_field: '个人资料', profile_thought: '开放题', deep_notes: '深度履历', jd: '岗位描述', interview_note: '面经' };

export function SuggestionCard({ change, mark, handled, total, sources, onMove, onDecide }: {
  change: TailoringChange; mark: PaperMark; handled: number; total: number; sources: ReadonlyMap<string, Source>; onMove?: (step: 1 | -1) => void; onDecide: (use: boolean) => void;
}) {
  const citations = foundCitations(change.after?.citations ?? [], sources);
  const text = markText(mark); const original = mark.lines.map(line => line.kind === 'entry' ? line.org : line.text).join('\n');
  return <section className={`tile sgc${onMove ? ' more' : ''}`} aria-label="修改建议"><header><h3>修改建议</h3><span className="sub">已处理 {handled} / {total}</span>
    {onMove && <span className="pn"><button type="button" className="cb" aria-label="上一条建议" onClick={() => onMove(-1)}>‹</button><button type="button" className="cb" aria-label="下一条建议" onClick={() => onMove(1)}>›</button></span>}</header>
    <div aria-live="polite">{mark.next.length ? <p className="nw">{text}</p> : <p className="nw cut">建议删除这一句</p>}
      {text.match(PLACEHOLDER_PATTERN) && <p className="warn">【填：…】需自行补充，采用后请在简历上补全。</p>}</div>
    <dl><dt>修改理由</dt><dd>{change.reason}</dd>
      <dt>出处</dt>{citations.length ? citations.map(({ source, quote }, at) => <dd key={at}>{SOURCE_NAMES[source.kind]}「{withoutBullet(quote)}」</dd>)
        : !change.after ? <dd>简历「{original}」</dd> : change.after.kind === 'general' ? <dd>通用知识</dd> : <dd className="warn">未找到出处，使用前请核对。</dd>}
      {change.after?.kind === 'company' && <dd>关于公司的内容，引用自岗位描述</dd>}
      {!!change.suggestions?.length && <><dt>可自行补充</dt>{change.suggestions.map(line => <dd key={line}>{line}</dd>)}</>}</dl>
    <div className="sga"><button type="button" className="btn pri" onClick={() => onDecide(true)}>采用</button><button type="button" className="btn" onClick={() => onDecide(false)}>不采用</button></div>
  </section>;
}

const rowOf = (box: HTMLElement | null, id: string | undefined) => (id ? box?.querySelector<HTMLElement>(`.a4 [data-change="${CSS.escape(id)}"]`) : null) ?? null;
export const onScreen = (el: Element | null) => { const r = el?.getBoundingClientRect(); return !!r && r.bottom > 24 && r.top < innerHeight - 24; };
export { rowOf };

/** 虚线：卡片停在屏幕上，句子跟着页面滚动，线随之伸缩 */
export function Wire({ box, currentId, onScroll }: { box: RefObject<HTMLDivElement | null>; currentId?: string; onScroll: () => void }) {
  const svg = useRef<SVGSVGElement>(null); const latest = useRef({ currentId, onScroll }); latest.current = { currentId, onScroll };
  const draw = useRef(() => {
    const root = box.current; const el = svg.current; if (!root || !el) return;
    const row = rowOf(root, latest.current.currentId); const card = root.querySelector('.sgc'); const paper = root.querySelector('.a4');
    el.style.display = row && card && paper ? '' : 'none'; if (!row || !card || !paper) return;
    const o = root.getBoundingClientRect(); const a = row.getBoundingClientRect(); const b = card.getBoundingClientRect(); const edge = paper.getBoundingClientRect().right;
    // 鼠标在那句上时右边有两三个小按钮，线从纸边开始，不压住它们
    const x1 = (row.matches(':hover, :focus-within') ? edge : a.right + 3) - o.left; const y1 = a.top + a.height / 2 - o.top; const x2 = b.left - o.left; const y2 = b.top - o.top + 36;
    const m = (Math.max(x1, edge - o.left) + x2) / 2; const k = Math.min(Math.abs(y2 - y1) / 2, 20); const g = Math.sign(y2 - y1);
    el.firstElementChild!.setAttribute('d', `M${x1} ${y1}H${m - k}Q${m} ${y1} ${m} ${y1 + g * k}V${y2 - g * k}Q${m} ${y2} ${m + k} ${y2}H${x2}`);
    el.lastElementChild!.setAttribute('cx', String(x2)); el.lastElementChild!.setAttribute('cy', String(y2));
  });
  useLayoutEffect(() => draw.current());
  useEffect(() => {
    const again = () => draw.current(); const later = () => { setTimeout(again); }; const scrolled = () => { latest.current.onScroll(); again(); };
    const sizes = new ResizeObserver(again); for (const el of box.current?.querySelectorAll('.a4, .sd') ?? []) sizes.observe(el);
    window.addEventListener('scroll', scrolled, { passive: true, capture: true }); window.addEventListener('resize', again);
    document.addEventListener('mouseover', again); document.addEventListener('focusin', later); document.addEventListener('focusout', later); document.fonts?.addEventListener?.('loadingdone', again);
    return () => { sizes.disconnect(); window.removeEventListener('scroll', scrolled, { capture: true }); window.removeEventListener('resize', again);
      document.removeEventListener('mouseover', again); document.removeEventListener('focusin', later); document.removeEventListener('focusout', later); document.fonts?.removeEventListener?.('loadingdone', again); };
  }, []);
  return <svg className="wire" ref={svg} aria-hidden="true"><path /><circle r="4" /></svg>;
}
