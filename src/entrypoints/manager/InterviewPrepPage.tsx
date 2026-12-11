import { useEffect, useRef, useState, type JSX, type MouseEvent } from 'react';
import {
  addInterviewNote, answerVersions, basisLine, DRILL_GROUP_LABEL, findingKey, INTERVIEW_NOTES_MAX, interviewGaps, interviewLang, isHttpUrl,
  mockInterviewPrompt, notesChangedSince, noteTitle, PLACEHOLDER_PATTERN, PREP_GROUP_LABELS, prepDeck, prepFindingReason, prepGroups,
  questionFindings, removeInterviewNote, versionFindings, versionSentences, withInterviewPack,
  type AnswerVersion, type CheckFinding, type DrillDown, type EngineApi, type EngineOptions, type InterviewQuestion, type Job, type Lang, type PrepCard,
  type PrepDeckScope, type Profile, type SourcedSentence,
} from '../../contracts';
import { readProfile, readSettings } from '../../storage';
import { updateJobs } from './useManagerJobs';

interface Props {
  job: Job;
  profile: Profile;
  engineFactory: (options: EngineOptions) => EngineApi;
  onBack: () => void;
}

/** 卡片墙，或者「一题一题看」（抽认卡）：哪个范围、第几张 */
type View = { mode: 'wall' } | { mode: 'flash'; scope: PrepDeckScope; index: number; flipped?: boolean };

const scopeLabel = (scope: PrepDeckScope) => (scope === 'all' ? '全部' : scope === 'drill' ? DRILL_GROUP_LABEL : PREP_GROUP_LABELS[scope]);
const oneLine = (text: string) => text.replace(/\s+/gu, ' ').trim();
const pad = (n: number) => String(n).padStart(2, '0');
function shortTime(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
/** 留给用户自己补的【填：……】绿底高亮 */
function withPlaceholders(text: string) {
  let offset = 0;
  const parts = [...text.matchAll(PLACEHOLDER_PATTERN)].map(match => {
    const before = text.slice(offset, match.index);
    offset = match.index + match[0].length;
    return <span key={match.index}>{before}<mark className="prep-placeholder">{match[0]}</mark></span>;
  });
  return <>{parts}{text.slice(offset)}</>;
}
/** 卡片上的按钮、链接自己管点击，不算「点这张卡片」 */
const fromControl = (event: MouseEvent) => !!(event.target as Element).closest('button, a, summary');

function Basis({ text }: { text: string }) {
  return <p className="prep-basis" title={text}>{text}</p>;
}

/** 被拦下的原因和「确认没问题」 */
function FindingRows({ findings, disabled, onConfirm }: { findings: CheckFinding[]; disabled: boolean; onConfirm: (finding: CheckFinding) => void }) {
  return <>{findings.map(finding => <div className="prep-finding" key={findingKey(finding)}>
    <span>{prepFindingReason(finding)}</span>
    <button type="button" className="secondary sm" disabled={disabled} onClick={() => onConfirm(finding)}>确认没问题</button>
  </div>)}</>;
}

type SentenceProps = { findings: CheckFinding[]; disabled: boolean; onConfirm: (finding: CheckFinding) => void };

/** 一句话：【填】高亮；被拦下的画红色波浪线 */
function Said({ sentence, findings }: { sentence: SourcedSentence; findings: CheckFinding[] }) {
  return <span className={findings.some(finding => finding.sentenceId === sentence.id) ? 'prep-blocked' : undefined}>{withPlaceholders(sentence.text)}</span>;
}

/** 回答思路：一条一行；被拦下的那条下面跟着原因和「确认没问题」（任务单 14 起思路里点名具体事的那条也查出处） */
function Outline({ lines, findings, disabled, onConfirm }: { lines: SourcedSentence[] } & SentenceProps) {
  return lines.length > 0 ? <ol className="prep-outline">{lines.map(line => <li key={line.id}>
    <Said sentence={line} findings={findings} />
    <FindingRows findings={findings.filter(finding => finding.sentenceId === line.id)} disabled={disabled} onConfirm={onConfirm} />
  </li>)}</ol> : null;
}

/**
 * 参考回答：一段连续的话，不带「通用知识」这类标签和出处（标签和出处照存，只是不显示）。
 * 被拦下的句子画红色波浪线；在它后面断开，原因和「确认没问题」紧跟着插在那句下面，后面的句子接着往下排
 * （2026-12-11 产品负责人定，照原型 ?v=c）。
 */
function Answer({ sentences, lang, findings, disabled, onConfirm }: { sentences: SourcedSentence[]; lang: Lang } & SentenceProps) {
  if (sentences.length === 0) return <p className="caption">这道题没有生成参考回答</p>;
  const gap = lang === 'en' ? ' ' : '';
  const blocks: JSX.Element[] = [];
  let run: JSX.Element[] = [];
  const flush = (key: string) => {
    if (run.length) blocks.push(<p className="prep-answer-run" key={`run:${key}`}>{run}</p>);
    run = [];
  };
  for (const sentence of sentences) {
    const issues = findings.filter(finding => finding.sentenceId === sentence.id);
    run.push(<span key={sentence.id}>{run.length > 0 && gap}<Said sentence={sentence} findings={issues} /></span>);
    if (!issues.length) continue;
    flush(sentence.id);
    blocks.push(<FindingRows key={`f:${sentence.id}`} findings={issues} disabled={disabled} onConfirm={onConfirm} />);
  }
  flush('end');
  return <div className="prep-answer">{blocks}</div>;
}

/** 标记行：几版回答、待核对、要你补（所有版本加起来） */
function Flags({ question, findings }: { question: InterviewQuestion; findings: CheckFinding[] }) {
  const versions = answerVersions(question);
  const fills = versions.flatMap(versionSentences).reduce((n, sentence) => n + (sentence.text.match(PLACEHOLDER_PATTERN)?.length ?? 0), 0);
  if (versions.length < 2 && !findings.length && !fills) return null;
  return <p className="prep-flags">
    {versions.length > 1 && <span className="ver">{versions.length} 版回答</span>}
    {findings.length > 0 && <span className="red">{findings.length} 处待核对</span>}
    {fills > 0 && <span className="fill">{fills} 处要你补</span>}
  </p>;
}

/** 版本切换上的短名：用的经历截短，完整的放 title 里 */
const VERSION_LABEL_MAX = 16;
function versionLabel(version: AnswerVersion, position: number) {
  const text = version.experience ? oneLine(version.experience.text) : '';
  const chars = Array.from(text);
  const short = chars.length > VERSION_LABEL_MAX ? `${chars.slice(0, VERSION_LABEL_MAX).join('')}…` : text;
  return { short: short ? `第 ${position + 1} 版 · ${short}` : `第 ${position + 1} 版`, full: text };
}

/**
 * 卡片墙上的一道题：题目；依据一行小字；待核对 / 要你补（回答思路只在抽认卡翻面里，2026-12-11 定）。
 * 点卡片从这张开始一题一题看；点「看参考回答」打开这张抽认卡、直接翻到回答面，墙上的卡片不展开（2026-12-10 产品负责人定）
 */
function QuestionCard({ question, findings, onStart, onAnswer }: {
  question: InterviewQuestion; findings: CheckFinding[]; onStart: () => void; onAnswer: () => void;
}) {
  return <article className="paper prep-card" onClick={event => { if (!fromControl(event)) onStart(); }}>
    <h3><button type="button" className="prep-card-q" title="从这张开始一题一题看" onClick={onStart}>{question.question}</button></h3>
    {/* 依据、标记、「看参考回答」贴卡片底部（照原型）；同一行卡片一样高 */}
    <div className="prep-card-foot">
      <Basis text={basisLine(question.basis)} />
      <Flags question={question} findings={findings} />
      <button type="button" className="link prep-answer-toggle" onClick={onAnswer}>看参考回答</button>
    </div>
  </article>;
}

/** 卡片墙上的追问链：三层全摊开 */
function DrillCard({ drill, onStart }: { drill: DrillDown; onStart: () => void }) {
  return <article className="paper prep-card prep-drill" onClick={event => { if (!fromControl(event)) onStart(); }}>
    <h3><button type="button" className="prep-card-q" title="从这张开始一题一题看" onClick={onStart}>{drill.projectTitle}</button></h3>
    <Basis text={`从你资料里这句问起：${oneLine(drill.basis.quote)}`} />
    <ol className="prep-outline">{drill.chain.map((step, position) => <li key={position}>{step}</li>)}</ol>
  </article>;
}

/** 抽认卡：正面是题目和一行依据，翻面是回答思路和参考回答；追问链一层一层露出来 */
function Flashcards({ cards, scope, index, startFlipped, lang, findingsOf, disabled, onConfirm, onMove, onExit }: {
  cards: PrepCard[]; scope: PrepDeckScope; index: number; startFlipped: boolean; lang: Lang;
  findingsOf: (version: AnswerVersion) => CheckFinding[]; disabled: boolean;
  onConfirm: (finding: CheckFinding) => void; onMove: (index: number) => void; onExit: () => void;
}) {
  const [flipped, setFlipped] = useState(startFlipped);
  const [layer, setLayer] = useState(1);
  /** 回答面看的是第几版（从 0 数）。换到别的卡片回到第 1 版（任务单 14） */
  const [version, setVersion] = useState(0);
  const card = cards[index];
  const turn = () => (card?.kind === 'drill' ? setLayer(current => Math.min(3, current + 1)) : setFlipped(current => !current));
  function move(to: number) {
    if (to < 0 || to >= cards.length) return;
    setFlipped(false); setLayer(1); setVersion(0); onMove(to);
  }
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as Element | null;
      if (target?.closest?.('input, textarea, select')) return;
      if (event.key === 'ArrowRight') move(index + 1);
      else if (event.key === 'ArrowLeft') move(index - 1);
      // 焦点在按钮上时空格是按那个按钮，不翻面
      else if (event.key === ' ' && !target?.closest?.('button, a')) { event.preventDefault(); turn(); }
      else if (event.key === 'Escape') onExit();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
  if (!card) return null;
  const noun = card.kind === 'drill' ? '个' : '题';
  let body;
  if (card.kind === 'drill') {
    body = <article className="paper prep-fc prep-fc-drill">
      <p className="prep-kicker">{DRILL_GROUP_LABEL}</p>
      <p className="prep-fc-q">{card.drill.projectTitle}</p>
      <Basis text={`从你资料里这句问起：${oneLine(card.drill.basis.quote)}`} />
      <ol className="prep-layers">{card.drill.chain.map((step, position) => <li key={position}
        className={position + 1 < layer ? 'done' : position + 1 === layer ? 'now' : 'next'}>
        <span className="lv">第 {position + 1} 层</span><p>{position + 1 <= layer ? step : '……'}</p>
      </li>)}</ol>
      <p className="prep-fc-hint">{layer < 3
        ? <button type="button" className="secondary" onClick={turn}>再追问一层（{layer + 1} / 3）</button>
        : '三层都问完了，换下一个'}</p>
    </article>;
  } else if (!flipped) {
    body = <article className="paper prep-fc prep-fc-front" onClick={event => { if (!fromControl(event)) turn(); }}>
      <p className="prep-fc-no">{index + 1}<small>/ {cards.length}</small></p>
      <p className="prep-fc-q">{card.question.question}</p>
      <Basis text={basisLine(card.question.basis)} />
      <p className="prep-fc-hint">先自己想一想，再<button type="button" className="link" onClick={turn}>点一下翻面</button>看思路和参考回答</p>
    </article>;
  } else {
    const versions = answerVersions(card.question);
    const shown = versions[Math.min(version, versions.length - 1)]!;
    const findings = findingsOf(shown);
    const sentenceProps = { findings, disabled, onConfirm };
    body = <article className="paper prep-fc prep-fc-back">
      <p className="prep-fc-q-small">{card.question.question}</p>
      {versions.length > 1 && <div className="prep-versions" role="tablist" aria-label="几版回答">{versions.map((entry, position) => {
        const label = versionLabel(entry, position);
        return <button type="button" role="tab" key={position} className="prep-version" aria-selected={entry === shown}
          title={label.full || undefined} onClick={() => setVersion(position)}>{label.short}</button>;
      })}</div>}
      {shown.experience && <section className="prep-exp"><h4>这版用的经历</h4>
        <p><Said sentence={shown.experience} findings={findings} /></p>
        <FindingRows findings={findings.filter(finding => finding.sentenceId === shown.experience!.id)} disabled={disabled} onConfirm={onConfirm} />
      </section>}
      {shown.outline.length > 0 && <section><h4>回答思路</h4><Outline lines={shown.outline} {...sentenceProps} /></section>}
      <section><h4>参考回答</h4>
        <Answer sentences={shown.answer} lang={lang} {...sentenceProps} />
      </section>
      <p className="prep-fc-hint"><button type="button" className="link" onClick={turn}>翻回题目</button></p>
    </article>;
  }
  return <section className="prep-flash" aria-label="一题一题看">
    <div className="prep-flash-bar">
      <button type="button" className="link" onClick={onExit}>‹ 回到卡片墙</button>
      <span className="caption prep-flash-count">{scopeLabel(scope)} · 第 {index + 1} / {cards.length} 张</span>
    </div>
    {body}
    <nav className="prep-flash-nav" aria-label="切换卡片">
      <button type="button" className="secondary" disabled={index === 0} onClick={() => move(index - 1)}>‹ 上一{noun}</button>
      <div className="prep-dots" aria-hidden="true">{cards.map((_, position) => <i key={position} className={position === index ? 'on' : undefined} />)}</div>
      <button type="button" className="secondary" disabled={index === cards.length - 1} onClick={() => move(index + 1)}>下一{noun} ›</button>
    </nav>
    <p className="prep-keys">← → 切换　空格翻面</p>
  </section>;
}

export function InterviewPrepPage({ job, profile, engineFactory, onBack }: Props) {
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<'generate' | 'other' | null>(null);
  const [adding, setAdding] = useState(false);
  const [view, setView] = useState<View>({ mode: 'wall' });
  const inFlight = useRef(false);
  const prep = job.interviewPack;
  const changes = notesChangedSince(job);
  const mockPrompt = mockInterviewPrompt(job, profile);
  const groups = prep ? prepGroups(prep) : [];
  const fullDeck = prep ? prepDeck(prep, 'all') : [];
  const findingsOf = (question: InterviewQuestion) => questionFindings(job, question);
  const versionFindingsOf = (version: AnswerVersion) => versionFindings(job, version);
  const deck = prep && view.mode === 'flash' ? prepDeck(prep, view.scope) : [];
  const flash = view.mode === 'flash' && deck.length > 0 ? { scope: view.scope, index: Math.min(view.index, deck.length - 1) } : null;
  const showForm = adding || job.interviewNotes.length === 0;

  async function run(work: () => Promise<void>, task: 'generate' | 'other' = 'other') {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(task); setError(''); setNotice('');
    try {
      await work();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '操作失败，请重试。');
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  function generate() {
    if (inFlight.current) return;
    if (prep && !window.confirm('重新生成会换掉整份面试准备包，并再次消耗模型调用额度。继续吗？')) return;
    return run(async () => {
      const settings = await readSettings();
      if (!settings.apiKey) throw new Error('请先在管理页填写 API key。');
      const result = await engineFactory({ apiKey: settings.apiKey }).buildInterviewPack({
        jd: job.jd, notes: job.interviewNotes, gaps: interviewGaps(job), profile: await readProfile(), lang: interviewLang(job),
      });
      await updateJobs([job.id], current => withInterviewPack(current, result));
      setView({ mode: 'wall' });
      setNotice(result.dropped > 0 ? `有 ${result.dropped} 道题找不到依据，已丢掉` : '面试准备包已生成。');
    }, 'generate');
  }

  function confirmFinding(finding: CheckFinding) {
    return run(() => updateJobs([job.id], current => {
      if (current.interviewPack?.createdAt !== prep?.createdAt) throw new Error('面试准备包已更新，请重新核对。');
      return { ...current, confirmedFindings: [...new Set([...current.confirmedFindings, findingKey(finding)])] };
    }));
  }

  /** 点一张卡片：在「全部」里从这张开始；flipped 时直接翻到回答面 */
  function startAt(match: (card: PrepCard) => boolean, flipped = false) {
    setView({ mode: 'flash', scope: 'all', index: Math.max(0, fullDeck.findIndex(match)), flipped });
  }

  return <main className="tailor-page prep-page">
    <button type="button" className="link back-link" onClick={onBack}>‹ 我的投递</button>
    <header className="tailor-head">
      <div><p className="role-line"><strong>{job.company || '公司名待填写'}</strong>　{job.role || '岗位名待填写'}</p><h1>准备面试</h1></div>
      <div className="prep-head-btns">
        {mockPrompt && <button type="button" className="secondary" disabled={!!busy} onClick={() => run(async () => {
          await navigator.clipboard.writeText(mockPrompt);
          setNotice('模拟面试提示词已复制。');
        })}>复制模拟面试提示词</button>}
        {!flash && fullDeck.length > 0 && <button type="button" onClick={() => setView({ mode: 'flash', scope: 'all', index: 0 })}>一题一题看 ›</button>}
      </div>
    </header>
    {notice && <p className="note prep-feedback" role="status">{notice}</p>}
    {error && <p className="note error prep-feedback" role="alert">{error}</p>}
    <section className="paper prep-strip" aria-label="面经和生成">
      <div className="prep-notes">
        <div className="prep-note-row">
          <h2>面经</h2>
          {job.interviewNotes.length > 0 && <ul className="prep-note-list">{job.interviewNotes.map(note => <li key={note.id}>
            <span>{noteTitle(note)}</span>
            <span className="prep-note-acts">
              {note.url && isHttpUrl(note.url) && <a href={note.url.trim()} target="_blank" rel="noreferrer" aria-label={`打开原文：${noteTitle(note)}`}>原文</a>}
              <button type="button" className="link" disabled={!!busy} aria-label={`删除面经：${noteTitle(note)}`} onClick={() => {
                if (window.confirm('删除这篇面经？')) void run(() => updateJobs([job.id], current => removeInterviewNote(current, note.id)));
              }}>删除</button>
            </span>
          </li>)}</ul>}
          {job.interviewNotes.length > 0 && <button type="button" className="link prep-add-note" aria-expanded={showForm} onClick={() => setAdding(!adding)}>
            {adding ? '收起' : '＋ 加一篇'}</button>}
        </div>
        {showForm && <form className="prep-note-form" onSubmit={event => {
          event.preventDefault();
          void run(async () => {
            const noteId = crypto.randomUUID();
            await updateJobs([job.id], current => addInterviewNote(current, { text, url }, noteId));
            setText(''); setUrl(''); setAdding(false);
            setNotice('面经已收下。');
          });
        }}>
          <label className="cell"><span>面经文字</span><textarea rows={3} value={text} onChange={event => setText(event.target.value)} disabled={!!busy} /></label>
          <div className="prep-note-actions">
            <label className="cell"><span>原文链接（可选）</span><input value={url} onChange={event => setUrl(event.target.value)} disabled={!!busy} /></label>
            <button type="submit" className="secondary" disabled={!!busy}>收下面经</button>
          </div>
          <p className="caption">已收 {job.interviewNotes.length} 篇，最多 {INTERVIEW_NOTES_MAX} 篇</p>
        </form>}
      </div>
      <div className="prep-gen">
        <span className="caption">{busy === 'generate' ? '正在出题、写回答和核对出处，请稍候。'
          : prep ? `${prep.questions.length} 道题 · ${prep.drillDowns.length} 条项目追问 · 生成于 ${shortTime(prep.createdAt)}`
            : '最多 9 次模型调用（出题 1 次，写回答每 3 道题 1 次，检查 1 次）'}</span>
        <button type="button" className={prep ? 'secondary sm' : undefined} disabled={!!busy} onClick={generate}>
          {busy === 'generate' ? '正在生成面试准备包…' : prep ? '重新生成' : '生成面试准备包'}</button>
      </div>
    </section>
    {(changes.added > 0 || changes.removed > 0) && <p className="note prep-note-change" role="status">
      生成以后{[changes.added ? `又加了 ${changes.added} 篇` : '', changes.removed ? `删了 ${changes.removed} 篇` : ''].filter(Boolean).join('、')}面经，重新生成才会用上
    </p>}
    {prep && fullDeck.length === 0 && <p className="caption">这次没有生成可用的题目。</p>}
    {prep && flash && <Flashcards cards={deck} scope={flash.scope} index={flash.index} startFlipped={view.mode === 'flash' && !!view.flipped} lang={prep.lang} findingsOf={versionFindingsOf}
      disabled={!!busy} onConfirm={confirmFinding} onMove={index => setView({ mode: 'flash', scope: flash.scope, index })} onExit={() => setView({ mode: 'wall' })} />}
    {prep && !flash && <>
      {groups.map(group => <section className="prep-group" key={group.key} aria-label={group.label}>
        <div className="prep-group-head">
          <h2>{group.label}</h2><span className="display-count">{group.questions.length}</span>
          <button type="button" className="link" onClick={() => setView({ mode: 'flash', scope: group.key, index: 0 })}>这一组一题一题看 ›</button>
        </div>
        <div className="prep-wall">{group.questions.map(question => <QuestionCard key={question.id} question={question}
          findings={findingsOf(question)}
          onStart={() => startAt(card => card.kind === 'question' && card.question.id === question.id)}
          onAnswer={() => startAt(card => card.kind === 'question' && card.question.id === question.id, true)} />)}</div>
      </section>)}
      {prep.drillDowns.length > 0 && <section className="prep-group" aria-label={DRILL_GROUP_LABEL}>
        <div className="prep-group-head">
          <h2>{DRILL_GROUP_LABEL}</h2><span className="display-count">{prep.drillDowns.length}</span>
          <button type="button" className="link" onClick={() => setView({ mode: 'flash', scope: 'drill', index: 0 })}>这一组一题一题看 ›</button>
        </div>
        <div className="prep-wall">{prep.drillDowns.map(drill => <DrillCard key={drill.projectId} drill={drill}
          onStart={() => startAt(card => card.kind === 'drill' && card.drill.projectId === drill.projectId)} />)}</div>
      </section>}
    </>}
  </main>;
}
