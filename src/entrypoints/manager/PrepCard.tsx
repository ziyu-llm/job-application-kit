import { useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  answerVersions, basisLine, DRILL_GROUP_LABEL, PLACEHOLDER_PATTERN, PREP_GROUP_LABELS, PREP_MARK_LABELS, versionSentences,
  type AnswerVersion, type DrillDown, type InterviewQuestion, type Lang, type PrepCard as Card, type PrepMark,
} from '../../contracts';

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

function QuestionBack({ question, lang, big }: { question: InterviewQuestion; lang: Lang; big?: boolean }) {
  const [position, setPosition] = useState(0);
  const versions = answerVersions(question);
  const shown = versions[Math.min(position, versions.length - 1)]!;
  return <>
    {versions.length > 1 && <div className="vers" role="group" aria-label="回答版本">{versions.map((version, at) => {
      const label = versionLabel(version, at);
      return <button type="button" key={at} aria-pressed={version === shown} title={label.full || undefined} onClick={() => setPosition(at)}>{big ? label.short : `第 ${at + 1} 版`}</button>;
    })}</div>}
    {shown.experience && <section className="exp"><h4>使用的经历</h4><p>{withPlaceholders(shown.experience.text)}</p></section>}
    {shown.outline.length > 0 && <section><h4>回答思路</h4><ol className="outline">{shown.outline.map(line => <li key={line.id}>{withPlaceholders(line.text)}</li>)}</ol></section>}
    <section><h4>参考回答</h4>{shown.answer.length ? <p className="answer">{shown.answer.map((sentence, at) =>
      <span key={sentence.id}>{at > 0 && lang === 'en' && ' '}{withPlaceholders(sentence.text)}</span>)}</p> : <p className="sub">这道题未生成参考回答。</p>}</section>
    {!!shown.suggestions?.length && <section className="suggestions" aria-label="可自行补充"><h4>可自行补充</h4><ul>{shown.suggestions.map(line => <li key={line}>{line}</li>)}</ul></section>}
  </>;
}

/** 追问链：题目墙上三层都列出来；练习时一层一层露出来 */
function DrillBack({ drill, step }: { drill: DrillDown; step: boolean }) {
  const [layer, setLayer] = useState(step ? 1 : drill.chain.length);
  return <section><h4>面试官可能的追问</h4><ol className="outline chain">{drill.chain.slice(0, layer).map((line, at) => <li key={at}>{line}</li>)}</ol>
    {layer < drill.chain.length && <button type="button" className="btn" onClick={() => setLayer(layer + 1)}>继续追问（{layer + 1} / {drill.chain.length}）</button>}</section>;
}

interface Props {
  card: Card;
  lang: Lang;
  mark?: PrepMark;
  flipped: boolean;
  onFlip: () => void;
  /** 练习模式的大卡：追问一层一层露出来 */
  big?: boolean;
  /** 从这一张开始练习 */
  onPractice?: () => void;
}

/** 一张题目卡片，点一下翻面。正面是题目和依据，背面是回答思路和参考回答；背面太长在卡片里滚动 */
export function PrepCard({ card, lang, mark, flipped, onFlip, big, onPractice }: Props) {
  const question = card.kind === 'question' ? card.question : null;
  const title = card.kind === 'question' ? card.question.question : card.drill.projectTitle;
  const basis = card.kind === 'question' ? basisLine(card.question.basis) : `依据：${oneLine(card.drill.basis.quote)}`;
  const versions = question ? answerVersions(question) : [];
  const fills = versions.flatMap(versionSentences).reduce((n, sentence) => n + (sentence.text.match(PLACEHOLDER_PATTERN)?.length ?? 0), 0);
  const front = useRef<HTMLButtonElement>(null); const back = useRef<HTMLButtonElement>(null);
  const shown = useRef(flipped);
  // 用键盘翻面后，原来那一面不能再操作：焦点跟到新的一面。别处翻的（空格快捷键）不抢焦点
  useEffect(() => {
    if (shown.current === flipped) return;
    shown.current = flipped;
    if (document.activeElement === document.body || front.current?.closest('.fc')?.contains(document.activeElement)) (flipped ? back : front).current?.focus({ preventScroll: true });
  }, [flipped]);
  function click(event: MouseEvent) {
    // 卡片里的按钮自己管点击；正在选中文字时不翻面
    if ((event.target as Element).closest('button') || window.getSelection()?.toString()) return;
    onFlip();
  }
  return <article className={`fc${big ? ' bigc' : ''}${flipped ? ' flip' : ''}`} aria-label={title} onClick={click}><div className="fi">
    <div className="ff" inert={flipped}>
      <div className="fh"><span className="tag">{card.kind === 'question' ? PREP_GROUP_LABELS[card.group] : DRILL_GROUP_LABEL}</span>{mark && <span className={`mk ${mark}`}>{PREP_MARK_LABELS[mark]}</span>}</div>
      <button type="button" className="q" ref={front} title={big ? undefined : title} aria-label={`${title}，查看回答`} onClick={onFlip}>{title}</button>
      <div className="bs" title={big ? undefined : basis}>{basis}</div>
      {(versions.length > 1 || fills > 0) && <div className="flags">{[versions.length > 1 && `${versions.length} 版回答`, fills > 0 && `${fills} 处待补充`].filter(Boolean).join('，')}</div>}
    </div>
    <div className="fb" inert={!flipped}>
      <div className="fh"><button type="button" className="lnk" ref={back} onClick={onFlip}>返回题目</button>{onPractice && <button type="button" className="lnk" onClick={onPractice}>从这题开始练习</button>}</div>
      {big && <p className="q2">{title}</p>}
      {question ? <QuestionBack question={question} lang={lang} big={big} /> : card.kind === 'drill' && <DrillBack drill={card.drill} step={!!big} />}
    </div>
  </div></article>;
}
