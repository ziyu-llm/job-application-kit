import { useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  answerVersions, basisLine, DRILL_GROUP_LABEL, PLACEHOLDER_PATTERN, PREP_GROUP_LABELS, PREP_MARK_LABELS, prepCardKey, versionSentences,
  type AnswerVersion, type DrillDown, type InterviewQuestion, type Lang, type PrepCard as Card, type PrepMark,
} from '../../contracts';
import { Dialog } from '../../ui/Dialog';
import { CloseIcon } from '../../ui/Icon';

const oneLine = (text: string) => text.replace(/\s+/gu, ' ').trim();
/** 以前生成的回答里夹在句子中间的【填：……】标出来 */
function withPlaceholders(text: string) {
  let offset = 0;
  const parts = [...text.matchAll(PLACEHOLDER_PATTERN)].map(match => {
    const before = text.slice(offset, match.index);
    offset = match.index + match[0].length;
    return <span key={match.index}>{before}<mark className="fill">{match[0]}</mark></span>;
  });
  return <>{parts}{text.slice(offset)}</>;
}
/** 版本切换上的短名：用的经历截短，完整的放 title 里 */
const VERSION_LABEL_MAX = 16;
function versionLabel(version: AnswerVersion, position: number) {
  const text = version.experience ? oneLine(version.experience.text) : '';
  const chars = Array.from(text);
  const short = chars.length > VERSION_LABEL_MAX ? `${chars.slice(0, VERSION_LABEL_MAX).join('')}…` : text;
  return { short: short ? `第 ${position + 1} 版，${short}` : `第 ${position + 1} 版`, full: text };
}

function QuestionBack({ question, lang }: { question: InterviewQuestion; lang: Lang }) {
  const [position, setPosition] = useState(0);
  const versions = answerVersions(question);
  const shown = versions[Math.min(position, versions.length - 1)]!;
  return <>
    {versions.length > 1 && <div className="vers" role="group" aria-label="回答版本">{versions.map((version, at) => {
      const label = versionLabel(version, at);
      return <button type="button" key={at} aria-pressed={version === shown} title={label.full || undefined} onClick={() => setPosition(at)}>{label.short}</button>;
    })}</div>}
    {shown.experience && <section className="exp"><h4>使用的经历</h4><p>{withPlaceholders(shown.experience.text)}</p></section>}
    {shown.outline.length > 0 && <section><h4>回答思路</h4><ol className="outline">{shown.outline.map(line => <li key={line.id}>{withPlaceholders(line.text)}</li>)}</ol></section>}
    <section><h4>参考回答</h4>{shown.answer.length ? <p className="answer">{shown.answer.map((sentence, at) =>
      <span key={sentence.id}>{at > 0 && lang === 'en' && ' '}{withPlaceholders(sentence.text)}</span>)}</p> : <p className="sub">这道题未生成参考回答。</p>}</section>
    {!!shown.suggestions?.length && <section className="suggestions" aria-label="可自行补充"><h4>可自行补充</h4><ul>{shown.suggestions.map(line => <li key={line}>{line}</li>)}</ul></section>}
  </>;
}

/** 追问链：点开看时三层都列出来；练习时一层一层露出来 */
function DrillBack({ drill, step }: { drill: DrillDown; step: boolean }) {
  const [layer, setLayer] = useState(step ? 1 : drill.chain.length);
  return <section><h4>面试官可能的追问</h4><ol className="outline chain">{drill.chain.slice(0, layer).map((line, at) => <li key={at}>{line}</li>)}</ol>
    {layer < drill.chain.length && <button type="button" className="btn" onClick={() => setLayer(layer + 1)}>继续追问（{layer + 1} / {drill.chain.length}）</button>}</section>;
}

const titleOf = (card: Card) => card.kind === 'question' ? card.question.question : card.drill.projectTitle;
const basisOf = (card: Card) => card.kind === 'question' ? basisLine(card.question.basis) : `依据：${oneLine(card.drill.basis.quote)}`;

/** 类型和练习标记 */
function Labels({ card, mark }: { card: Card; mark?: PrepMark }) {
  return <><span className="tag">{card.kind === 'question' ? PREP_GROUP_LABELS[card.group] : DRILL_GROUP_LABEL}</span>{mark && <span className={`mk ${mark}`}>{PREP_MARK_LABELS[mark]}</span>}</>;
}
function Answer({ card, lang, step }: { card: Card; lang: Lang; step: boolean }) {
  return card.kind === 'question' ? <QuestionBack question={card.question} lang={lang} /> : <DrillBack drill={card.drill} step={step} />;
}

/** 题目墙上的小卡片：只放题目和依据，点开看回答 */
export function PrepTile({ card, mark, onOpen }: { card: Card; mark?: PrepMark; onOpen: () => void }) {
  const versions = card.kind === 'question' ? answerVersions(card.question) : [];
  const fills = versions.flatMap(versionSentences).reduce((n, sentence) => n + (sentence.text.match(PLACEHOLDER_PATTERN)?.length ?? 0), 0);
  return <button type="button" className="qc" aria-haspopup="dialog" onClick={onOpen}>
    <span className="fh"><Labels card={card} mark={mark} /></span>
    <span className="q">{titleOf(card)}</span>
    <span className="bs">{basisOf(card)}</span>
    {(versions.length > 1 || fills > 0) && <span className="flags">{[versions.length > 1 && `${versions.length} 版回答`, fills > 0 && `${fills} 处待补充`].filter(Boolean).join('，')}</span>}
  </button>;
}

interface DialogProps { deck: Card[]; index: number; lang: Lang; marks: Partial<Record<string, PrepMark>>; onMove: (index: number) => void; onPractice: () => void; onClose: () => void }

/** 点开小卡片后放大看：题目、依据和完整回答，能直接切到上一题、下一题 */
export function PrepDialog({ deck, index, lang, marks, onMove, onPractice, onClose }: DialogProps) {
  const card = deck[index]!; const key = prepCardKey(card);
  const body = useRef<HTMLDivElement>(null);
  // 打开和换题后从头看起。焦点放在正文上：能直接用键盘滚动，也不会有按钮带着蓝框
  useEffect(() => { body.current!.scrollTop = 0; body.current!.focus({ preventScroll: true }); }, [key]);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const to = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1 : -1;
      if (to >= 0 && to < deck.length) onMove(to);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
  return <Dialog className="qa" outsideCloses title={titleOf(card)} onClose={onClose}
    head={<div className="hd"><Labels card={card} mark={marks[key]} /><span className="sub count">第 {index + 1} / {deck.length} 题</span><button type="button" className="dots" aria-label="关闭" onClick={onClose}><CloseIcon /></button></div>}>
    <div className="ans" ref={body} tabIndex={-1} key={key}><h3>{titleOf(card)}</h3><p className="bs">{basisOf(card)}</p><Answer card={card} lang={lang} step={false} /></div>
    <div className="ft"><button type="button" className="btn big2" disabled={index === 0} onClick={() => onMove(index - 1)}>上一题</button><button type="button" className="btn big2" disabled={index === deck.length - 1} onClick={() => onMove(index + 1)}>下一题</button>
      <button type="button" className="btn pri big2" onClick={onPractice}>从这题开始练习</button></div>
  </Dialog>;
}

/** 练习模式的大卡，点一下翻面。正面只有题目，背面是依据和回答；追问一层一层露出来，太长在卡片里滚动 */
export function PrepCard({ card, lang, mark, flipped, onFlip }: { card: Card; lang: Lang; mark?: PrepMark; flipped: boolean; onFlip: () => void }) {
  const title = titleOf(card);
  const box = useRef<HTMLElement>(null);
  // 焦点放在整张卡片上，不放在某个按钮上：换题、翻面后空格接着翻面，也不会有按钮带着蓝框
  useEffect(() => { box.current!.focus({ preventScroll: true }); }, [flipped]);
  function click(event: MouseEvent) {
    // 卡片里的按钮自己管点击。鼠标点过以后焦点还给卡片，空格接着翻面；用键盘按的（detail 是 0）留在原处
    if ((event.target as Element).closest('button')) { if (event.detail) box.current!.focus({ preventScroll: true }); return; }
    // 正在选中文字时不翻面
    if (window.getSelection()?.toString()) return;
    onFlip();
  }
  return <article className={`fc${flipped ? ' flip' : ''}`} aria-label={title} ref={box} tabIndex={-1} onClick={click}><div className="fi">
    <div className="ff" inert={flipped}>
      <div className="fh"><Labels card={card} mark={mark} /></div>
      <button type="button" className="q" aria-label={`${title}，查看回答`} onClick={onFlip}>{title}</button>
    </div>
    <div className="fb ans" inert={!flipped}>
      <div className="fh"><button type="button" className="lnk" onClick={onFlip}>返回题目</button></div>
      <p className="q2">{title}</p><p className="bs">{basisOf(card)}</p>
      <Answer card={card} lang={lang} step />
    </div>
  </div></article>;
}
