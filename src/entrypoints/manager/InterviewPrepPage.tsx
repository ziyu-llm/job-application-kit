import { useRef, useState } from 'react';
import {
  addInterviewNote, ANSWER_KIND_LABELS, BASIS_LABELS, basisNote, findingKey, FORM_INFO_KEYS, FORM_INFO_LABELS,
  formInfoFieldId, INTERVIEW_NOTES_MAX, interviewGaps, interviewLang, isHttpUrl, mockInterviewPrompt, notesChangedSince,
  noteTitle, PLACEHOLDER_PATTERN, questionFindings, removeInterviewNote, sourceId, withInterviewPack,
  type CheckFinding, type Citation, type CompanyPack, type EngineApi, type EngineOptions, type InterviewQuestion, type Profile, type Source,
} from '../../contracts';
import { readProfile, readSettings } from '../../storage';
import { fieldLabels } from './model';
import { updatePacks } from './useManagerPacks';

interface Props {
  pack: CompanyPack;
  profile: Profile;
  engineFactory: (options: EngineOptions) => EngineApi;
  onBack: () => void;
}

function prepSourceNames(profile: Profile, jd: Source) {
  const names = new Map<string, string>([
    [sourceId.resume('zh'), '中文简历'], [sourceId.resume('en'), '英文简历'], [jd.id, '岗位描述'],
  ]);
  for (const field of profile.fields) {
    const id = sourceId.profileField(field.id);
    const label = fieldLabels[field.key] ?? '字段';
    if (field.lang === 'shared') {
      for (const lang of ['zh', 'en']) names.set(`${id}:${lang}`, `个人资料 · ${label}`);
    } else names.set(id, `个人资料 · ${label}`);
  }
  for (const key of FORM_INFO_KEYS) {
    for (const lang of ['zh', 'en']) names.set(`${sourceId.profileField(formInfoFieldId(key))}:${lang}`, `网申常用资料 · ${FORM_INFO_LABELS[key].label}`);
  }
  for (const thought of profile.thoughts) names.set(sourceId.profileThought(thought.id), `我的想法 · ${thought.title}`);
  for (const note of profile.deepNotes) {
    for (const item of note.items) names.set(sourceId.deepNote(note.id, item.id), `深度履历 · ${note.title}`);
  }
  return names;
}

function NoteLink({ note, label }: { note: Source; label: string }) {
  return note.url && isHttpUrl(note.url) ? <a href={note.url.trim()} target="_blank" rel="noreferrer">{label}</a> : <span>{label}</span>;
}

function SourceQuote({ citation, names }: { citation: Citation; names: ReadonlyMap<string, string> }) {
  return <div className="prep-quote">
    <p className="caption">{names.get(citation.sourceId) ?? '出处已不在当前资料里'}</p>
    <blockquote>{citation.quote}</blockquote>
  </div>;
}

function PrepQuestion({ question, index, note, findings, names, disabled, onConfirm }: {
  question: InterviewQuestion;
  index: number;
  note?: Source;
  findings: CheckFinding[];
  names: ReadonlyMap<string, string>;
  disabled: boolean;
  onConfirm: (finding: CheckFinding) => void;
}) {
  const headingId = `prep-question-${index + 1}`;
  return <section className="prep-question" aria-labelledby={headingId}>
    <h3 id={headingId} tabIndex={-1}><span className="prep-number">{index + 1}</span>{' '}{question.question}</h3>
    <div className="prep-quote">
      <p className="caption">依据：{BASIS_LABELS[question.basis.kind]}{note && <> · <NoteLink note={note} label={noteTitle(note)} /></>}</p>
      <blockquote>{question.basis.quote}</blockquote>
    </div>
    {question.outline.length > 0 && <div>
      <h4>回答思路</h4>
      <ol className="prep-outline">{question.outline.map((line, position) => <li key={position}>{line}</li>)}</ol>
    </div>}
    <div>
      <h4>参考回答</h4>
      {question.answer.length === 0 ? <p className="caption">这道题没有生成参考回答</p> : <ul className="prep-answer">
        {question.answer.map(sentence => {
          const issues = findings.filter(finding => finding.sentenceId === sentence.id);
          const label = ANSWER_KIND_LABELS[sentence.kind];
          let offset = 0;
          const content = [...sentence.text.matchAll(PLACEHOLDER_PATTERN)].map(match => {
            const before = sentence.text.slice(offset, match.index);
            offset = match.index + match[0].length;
            return <span key={match.index}>{before}<mark className="prep-placeholder">{match[0]}</mark></span>;
          });
          return <li key={sentence.id}>
            <p>{label && <span className="prep-kind">{label}</span>}
              <span className={issues.length ? 'prep-blocked' : undefined}>{content}{sentence.text.slice(offset)}</span>
            </p>
            {sentence.citations.length > 0 && <details className="prep-citations">
              <summary>出处</summary>
              {sentence.citations.map((citation, position) => <SourceQuote key={position} citation={citation} names={names} />)}
            </details>}
            {issues.map(finding => <div className="prep-finding" key={findingKey(finding)}>
              <p>{finding.reason}</p>
              <button type="button" className="secondary sm" disabled={disabled} onClick={() => onConfirm(finding)}>确认没问题</button>
            </div>)}
          </li>;
        })}
      </ul>}
    </div>
  </section>;
}

export function InterviewPrepPage({ pack, profile, engineFactory, onBack }: Props) {
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<'generate' | 'other' | null>(null);
  const inFlight = useRef(false);
  const prep = pack.interviewPack;
  const changes = notesChangedSince(pack);
  const names = prepSourceNames(profile, pack.jd);
  const mockPrompt = mockInterviewPrompt(pack, profile);
  const outlinedQuestions = prep?.questions.map(question => ({ question, findings: questionFindings(pack, question) })) ?? [];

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
        jd: pack.jd, notes: pack.interviewNotes, gaps: interviewGaps(pack), profile: await readProfile(), lang: interviewLang(pack),
      });
      await updatePacks([pack.id], current => withInterviewPack(current, result));
      setNotice(result.dropped > 0 ? `有 ${result.dropped} 道题找不到依据，已丢掉` : '面试准备包已生成。');
    }, 'generate');
  }

  function confirmFinding(finding: CheckFinding) {
    return run(() => updatePacks([pack.id], current => {
      if (current.interviewPack?.createdAt !== prep?.createdAt) throw new Error('面试准备包已更新，请重新核对。');
      return { ...current, confirmedFindings: [...new Set([...current.confirmedFindings, findingKey(finding)])] };
    }));
  }

  return <main className="tailor-page prep-page">
    <button type="button" className="link back-link" onClick={onBack}>‹ 我的投递</button>
    <header className="tailor-head">
      <div><p className="role-line"><strong>{pack.company || '公司名待填写'}</strong>　{pack.role || '岗位名待填写'}</p><h1>准备面试</h1></div>
      {mockPrompt && <button type="button" className="secondary" disabled={!!busy} onClick={() => run(async () => {
        await navigator.clipboard.writeText(mockPrompt);
        setNotice('模拟面试提示词已复制。');
      })}>复制模拟面试提示词</button>}
    </header>
    {notice && <p className="note prep-feedback" role="status">{notice}</p>}
    {error && <p className="note error prep-feedback" role="alert">{error}</p>}
    <div className="prep-layout" data-index={outlinedQuestions.length > 0}>
      <section className="paper prep-notes" aria-labelledby="prep-notes-title">
        <header className="prep-section-head"><h2 id="prep-notes-title">面经</h2><p className="caption">已收 {pack.interviewNotes.length} 篇，最多 {INTERVIEW_NOTES_MAX} 篇</p></header>
        {pack.interviewNotes.length > 0 && <ul className="prep-note-list">{pack.interviewNotes.map(note => <li key={note.id}>
          <strong>{noteTitle(note)}</strong>
          <div className="btns">
            {note.url && isHttpUrl(note.url) && <NoteLink note={note} label="打开原文" />}
            <button type="button" className="link" disabled={!!busy} aria-label={`删除面经：${noteTitle(note)}`} onClick={() => {
              if (window.confirm('删除这篇面经？')) void run(() => updatePacks([pack.id], current => removeInterviewNote(current, note.id)));
            }}>删除</button>
          </div>
        </li>)}</ul>}
        <form className="prep-note-form" onSubmit={event => {
          event.preventDefault();
          void run(async () => {
            const noteId = crypto.randomUUID();
            await updatePacks([pack.id], current => addInterviewNote(current, { text, url }, noteId));
            setText(''); setUrl('');
            setNotice('面经已收下。');
          });
        }}>
          <label className="cell"><span>面经文字</span><textarea rows={3} value={text} onChange={event => setText(event.target.value)} disabled={!!busy} /></label>
          <div className="prep-note-actions">
            <label className="cell"><span>原文链接（可选）</span><input value={url} onChange={event => setUrl(event.target.value)} disabled={!!busy} /></label>
            <button type="submit" className="secondary" disabled={!!busy}>收下面经</button>
          </div>
        </form>
      </section>
      {outlinedQuestions.length > 0 && <nav className="paper prep-index" aria-labelledby="prep-index-title">
        <h2 id="prep-index-title">题目清单 <span className="display-count">{outlinedQuestions.length}</span></h2>
        <ol>{outlinedQuestions.map(({ question, findings }, index) => <li key={question.id}>
          <button type="button" className="link" aria-controls={`prep-question-${index + 1}`} onClick={() => document.getElementById(`prep-question-${index + 1}`)?.focus()}>
            <span className="prep-number">{index + 1}</span><span>{question.question}{findings.length > 0 && <small className="error">待核对</small>}</span>
          </button>
        </li>)}</ol>
      </nav>}
      <article className="paper prep-paper" aria-labelledby="prep-paper-title">
        <header className="prep-section-head">
          <h2 id="prep-paper-title">面试准备包</h2>
          <button type="button" disabled={!!busy} onClick={generate}>{busy === 'generate' ? '正在生成面试准备包…' : prep ? '重新生成' : '生成面试准备包'}</button>
        </header>
        {busy === 'generate' ? <p className="caption" role="status">正在出题、写回答和核对出处，请稍候。</p>
          : !prep && <p className="caption">最多 6 次模型调用（出题 1 次，写回答每 5 道题 1 次，检查 1 次）</p>}
        {(changes.added > 0 || changes.removed > 0) && <p className="note prep-note-change" role="status">
          生成以后{[changes.added ? `又加了 ${changes.added} 篇` : '', changes.removed ? `删了 ${changes.removed} 篇` : ''].filter(Boolean).join('、')}面经，重新生成才会用上
        </p>}
        {prep && outlinedQuestions.length === 0 && <p className="caption">这次没有生成可用的题目。</p>}
        {outlinedQuestions.map(({ question, findings }, index) => <PrepQuestion key={question.id} question={question} index={index}
          note={basisNote(pack, question.basis)} findings={findings} names={names} disabled={!!busy} onConfirm={confirmFinding} />)}
        {prep && prep.drillDowns.length > 0 && <section className="prep-drills" aria-label="项目追问链">
          <h2>项目追问链</h2>
          {prep.drillDowns.map(drill => <div className="prep-drill" key={drill.projectId}>
            <h3>{drill.projectTitle}</h3>
            <SourceQuote citation={drill.basis} names={names} />
            <ol className="prep-outline">{drill.chain.map((step, index) => <li key={index}>{step}</li>)}</ol>
          </div>)}
        </section>}
      </article>
    </div>
  </main>;
}
