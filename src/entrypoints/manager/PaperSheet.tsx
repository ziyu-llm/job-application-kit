// 纸面：字体、字号、边距和 resume.typ 一样，每处文字点进去就能改。
import { Fragment, useEffect, useLayoutEffect, useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { addPaperLine, boldSpans, entryBold, entryRows, sectionKey, isPending, NAME, spaced, removePaperLine, reopenable, reopenOnPaper, setPaperText, type PaperField, type PaperLine, type PaperSpot } from '../../contracts';
import type { Caret, Draft, DraftStep } from './useDraft';

const PLACEHOLDER: Record<PaperField, string> = { text: '输入内容', org: '名称', role: '职位或专业', date: '时间', place: '地点' };
const spotKey = ({ id, field }: PaperSpot) => `${id}.${field}`;
/** 光标前面有几个字 */
function caretOf(el: HTMLElement): number {
  const selection = getSelection(); if (!selection?.rangeCount || !el.contains(selection.anchorNode)) return el.textContent!.length;
  const range = selection.getRangeAt(0).cloneRange(); range.setStart(el, 0); return range.toString().length;
}

/** 光标放到第几个字后面（里面可能分成加粗的小标题和后面的字两段） */
function putCaret(el: HTMLElement, offset: number) {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let left = offset; let last: Text | null = null;
  for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) { last = node; if (left <= node.length) { getSelection()?.collapse(node, left); return; } left -= node.length; }
  getSelection()?.collapse(last ?? el, last ? last.length : 0);
}
type Spans = readonly (readonly [number, number])[];
/** 写进去：加粗的几段放在 <b> 里，和 PDF 一样（contracts 的 boldSpans） */
function render(el: HTMLElement, value: string, spans: Spans) {
  if (!spans.length) { el.textContent = value; return; }
  const nodes: (Node | string)[] = []; let at = 0;
  for (const [a, b] of spans) { if (a > at) nodes.push(value.slice(at, a)); const bold = document.createElement('b'); bold.textContent = value.slice(a, b); nodes.push(bold); at = b; }
  if (at < value.length) nodes.push(value.slice(at));
  el.replaceChildren(...nodes);
}
/** 现在纸上哪几段是加粗的 */
function shownSpans(el: HTMLElement): string {
  const out: [number, number][] = []; let at = 0;
  for (const node of el.childNodes) { const n = node.textContent?.length ?? 0; if (node.nodeName === 'B' && n) out.push([at, at + n]); at += n; }
  return JSON.stringify(out);
}
/** 一处能改的文字。内容由浏览器自己编辑，只有和这边对不上时才写回去，光标才不会跳；加粗的几段在不打字的时候才重新划分 */
function Editable({ spot, value, label, className = '', spans = [], onInput }: { spot: PaperSpot; value: string; label: string; className?: string; spans?: Spans; onInput: (spot: PaperSpot, value: string, caret: number) => void }) {
  const el = useRef<HTMLSpanElement>(null); const want = JSON.stringify(spans);
  useLayoutEffect(() => {
    const now = el.current!;
    if (now.textContent !== value || (shownSpans(now) !== want && document.activeElement !== now)) render(now, value, spans);
  });
  return <span ref={el} className={`e ${className}`} onBlur={event => { if (shownSpans(event.currentTarget) !== want) render(event.currentTarget, value, spans); }} contentEditable="plaintext-only" suppressContentEditableWarning spellCheck={false} role="textbox" tabIndex={0} data-spot={spotKey(spot)} data-ph={label} aria-label={label}
    onInput={event => { const text = event.currentTarget.textContent ?? ''; if (!text) event.currentTarget.textContent = ''; onInput(spot, text, caretOf(event.currentTarget)); }} />;
}

export function PaperSheet({ draft: state, ids, currentId, onPick, onNotice }: { draft: Draft; /** 全部建议的 id */ ids: readonly string[]; currentId?: string; onPick: (id: string) => void; onNotice: (text: string, step: DraftStep) => void }) {
  const { draft } = state; const { doc } = draft; const sheet = useRef<HTMLDivElement>(null);
  const focus = useRef<Caret>(undefined);
  useLayoutEffect(() => {
    const to = focus.current; if (!to) return; focus.current = undefined;
    const el = sheet.current!.querySelector<HTMLElement>(`[data-spot="${CSS.escape(spotKey(to.spot))}"]`); if (!el) return;
    el.focus(); putCaret(el, to.offset);
  });
  // 联系方式一行放不下时在两项之间换行，行头不留竖线，和 PDF 一样
  const contact = JSON.stringify(doc.contact);
  useLayoutEffect(() => {
    const row = sheet.current!.querySelector<HTMLElement>('.ct')!;
    const wrap = () => {
      const all = [...row.querySelectorAll<HTMLElement>('.c')]; for (const el of row.querySelectorAll<HTMLElement>('br, i')) el.hidden = el.tagName === 'BR';
      const widths = all.map(el => el.getBoundingClientRect().width); const bars = all.map(el => { const bar = el.querySelector('i'); return bar ? bar.getBoundingClientRect().width + 2 * parseFloat(getComputedStyle(bar).marginLeft) : 0; });
      let used = 0; all.forEach((el, n) => { const breaks = n > 0 && used + widths[n]! > row.clientWidth + .5; used = breaks ? widths[n]! - bars[n]! : used + widths[n]!;
        if (n > 0) { (el.previousElementSibling as HTMLElement).hidden = !breaks; el.querySelector('i')!.hidden = breaks; } });
    };
    wrap(); const sizes = new ResizeObserver(wrap); sizes.observe(row); document.fonts?.addEventListener?.('loadingdone', wrap);
    return () => { sizes.disconnect(); document.fonts?.removeEventListener?.('loadingdone', wrap); };
  }, [contact, doc.lang]);
  const go = (id: string, offset: number, field: PaperField = 'text') => { focus.current = { spot: { id, field }, offset }; };
  const lines = doc.sections.flatMap(s => s.items); const pending = new Map<string, string>();
  for (const id of ids) if (isPending(draft, id)) for (const line of draft.marks[id]!.lines) if (!pending.has(line.id)) pending.set(line.id, id);
  // 当前这条和别的建议在同一句上：算当前这条的
  if (currentId && isPending(draft, currentId)) for (const line of draft.marks[currentId]!.lines) pending.set(line.id, currentId);
  const reopen = reopenable(draft);

  function input(spot: PaperSpot, value: string, offset: number) {
    state.edit({ ...state.current(), doc: setPaperText(state.current().doc, spot, value) }, { key: spotKey(spot), caret: { spot, offset } });
  }
  function turn(step: DraftStep | undefined) { if (step?.caret) focus.current = step.caret; }
  function add(after: string, caret?: Caret, text = '', keep?: PaperSpot & { text: string }) {
    const now = state.current(); const doc = keep ? setPaperText(now.doc, keep, keep.text) : now.doc;
    const [next, id] = addPaperLine(doc, after, text); go(id, 0); state.edit({ ...now, doc: next }, { caret });
  }
  function remove(line: PaperLine) {
    const now = state.current(); const step = state.edit({ ...now, doc: removePaperLine(now.doc, line.id) });
    onNotice(line.kind === 'entry' ? `已删除「${line.org || '这一段'}」` : '已删除一句', step);
  }
  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const el = (event.target as HTMLElement).closest<HTMLElement>('[data-spot]'); if (!el) return;
    const [id, field] = el.dataset.spot!.split('.') as [string, PaperField]; const offset = caretOf(el); const caret: Caret = { spot: { id, field }, offset };
    if (event.key === 'Enter') {
      event.preventDefault(); const line = lines.find(x => x.id === id); if (!line) return;
      // 有建议的那句不拆开，不然建议找不到它
      if (line.kind === 'entry' || pending.has(id)) add(id, caret);
      else add(id, caret, line.text.slice(offset), { id, field, text: line.text.slice(0, offset) });
      return;
    }
    if (event.key !== 'Backspace' || offset || !getSelection()?.isCollapsed) return;
    const now = state.current(); const contact = now.doc.contact.findIndex(c => c.id === id);
    if (contact >= 0) {
      if (el.textContent) return;
      event.preventDefault(); if (contact) go(now.doc.contact[contact - 1]!.id, 1e9); else go(NAME, 1e9);
      state.edit({ ...now, doc: removePaperLine(now.doc, id) }, { caret }); return;
    }
    const items = now.doc.sections.find(s => s.items.some(x => x.id === id))?.items; if (!items || field !== 'text') return;
    const at = items.findIndex(x => x.id === id); const line = items[at]!; const above = items[at - 1]; if (line.kind === 'entry') return;
    const joins = above && above.kind !== 'entry';
    if (line.text && (!joins || pending.has(id) || pending.has(above.id))) return;
    event.preventDefault();
    let next = removePaperLine(now.doc, id);
    if (joins) { go(above.id, above.text.length); next = setPaperText(next, { id: above.id, field: 'text' }, above.text + line.text); }
    else if (above) go(above.id, 1e9, 'org');
    state.edit({ ...now, doc: next }, { caret });
  }
  function paste(event: ClipboardEvent) {
    if (!(event.target as HTMLElement).closest('[data-spot]')) return;
    event.preventDefault(); document.execCommand('insertText', false, event.clipboardData.getData('text/plain').replace(/\s*\n\s*/g, ' ').trim());
  }
  // 菜单里的「撤销」「重做」也走这边的记录：拆句、采用建议这些，浏览器自己退不回去
  const history = useRef<(back: boolean) => void>(() => {}); history.current = back => turn(back ? state.undo() : state.redo());
  useEffect(() => {
    const el = sheet.current!; const before = (event: InputEvent) => { if (/^history/.test(event.inputType)) { event.preventDefault(); history.current(event.inputType === 'historyUndo'); } };
    // 刚点完「采用」，光标不在纸上，⌘Z 也要能退回去；弹窗和别的输入框里不管
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing || !(event.metaKey || event.ctrlKey) || event.altKey || !/^[zy]$/i.test(event.key) || (event.target as HTMLElement).closest?.('dialog, input, textarea, select')) return;
      event.preventDefault(); history.current(!event.shiftKey && !/y/i.test(event.key));
    };
    el.addEventListener('beforeinput', before); window.addEventListener('keydown', key); return () => { el.removeEventListener('beforeinput', before); window.removeEventListener('keydown', key); };
  }, []);

  const tools = (line: PaperLine) => <span className="tl">{reopen.has(line.id) && <button type="button" title="重新查看建议" aria-label="重新查看建议" onClick={() => { const id = reopen.get(line.id)!; state.edit(reopenOnPaper(state.current(), id)); onPick(id); }}>↺</button>}
    <button type="button" title="在下面加一句" aria-label="在下面加一句" onClick={() => add(line.id)}>＋</button>
    <button type="button" title={line.kind === 'entry' ? '删除这一段' : '删除这一句'} aria-label={line.kind === 'entry' ? '删除这一段' : '删除这一句'} onClick={() => remove(line)}>×</button></span>;
  const field = (line: PaperLine, key: PaperField, value: string, className: string) => <Editable spot={{ id: line.id, field: key }} value={value} label={PLACEHOLDER[key]} className={className} spans={key === 'text' && line.kind !== 'entry' ? boldSpans(value, line.bold) : []} onInput={input} />;
  // 经历标题行：和 PDF 一样照 entryRows 摆，左边一两行，右边时间、地点
  const head = (line: PaperLine & { kind: 'entry' }) => {
    const { first, second, split, right } = entryRows(line, doc.lang); const bold = entryBold(line, doc.lang); const b = (on: boolean) => (on ? ' b' : '');
    // 地点和时间在同一行、原文中间有分隔符的，照原文印上（和 PDF 一样）
    const side = (keys: readonly ('date' | 'place')[]) => <span className="rt">{keys.map((key, n) => <Fragment key={key}>{n > 0 && line.rsep && line.place && line.date && <i className={`sp${b(bold.rsep)}`}>{spaced(line.rsep)}</i>}{field(line, key, line[key] ?? '', (key === 'date' ? 'dt' : 'pl') + b(bold[key]))}</Fragment>)}</span>;
    return <>
      <span className="lf">{field(line, first, line[first], first + b(bold[first]))}{!split && <>{line.sep && line.org && line.role && <i className={`sp${b(bold.sep)}`}>{spaced(line.sep)}</i>}{field(line, second, line[second], (line.sep || line[second].startsWith('（') ? second : `${second} gap`) + b(bold[second]))}</>}</span>
      {side(right[0])}
      {split && <><span className="lf2">{field(line, second, line[second], second + b(bold[second]))}</span>{side(right[1])}</>}
    </>;
  };
  return <div className={`a4 ${doc.lang}`} ref={sheet} role="group" aria-label="简历" lang={doc.lang === 'zh' ? 'zh-CN' : 'en'} onKeyDown={keyDown} onPaste={paste}
    onFocus={event => { const id = (event.target as HTMLElement).closest<HTMLElement>('[data-change]')?.dataset.change; if (id && id !== currentId) onPick(id); }}>
    <h2><Editable spot={{ id: NAME, field: 'text' }} value={doc.name} label="姓名" onInput={input} /></h2>
    <div className="ct">{doc.contact.map(({ id, text }, index) => <Fragment key={id}>{index > 0 && <br hidden />}<span className="c">{index > 0 && <i>|</i>}<Editable spot={{ id, field: 'text' }} value={text} label="联系方式" onInput={input} /></span></Fragment>)}</div>
    {doc.sections.filter(s => s.items.length).map(s => <section key={sectionKey(s)} aria-label={s.title || undefined}>{s.title && <h4>{s.title}</h4>}{s.items.map(line => { const change = pending.get(line.id);
      return <div key={line.id} className={`r ${line.kind === 'entry' ? 'en' : line.kind === 'bullet' ? 'bu' : ''}${change ? ' sgd' : ''}${change && change === currentId ? ' cur' : ''}`} data-change={change}>
        {line.kind === 'entry' ? head(line) : field(line, 'text', line.text, 'tx')}
        {tools(line)}</div>; })}</section>)}
  </div>;
}
