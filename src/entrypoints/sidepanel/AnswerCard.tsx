import { useState } from 'react';
import { answerLimit, countByUnit, findingKey, limitOverBy, openAnswerAsk, openAnswerBlanks, openAnswerBlocked, openAnswerSentences, openAnswerText, PLACEHOLDER_PATTERN, unresolvedFindings, type CheckFinding, type Job, type OpenAnswer } from '../../contracts';

/** 还没补的【填：……】标出来 */
function withBlanks(text: string) {
  const blanks = text.match(PLACEHOLDER_PATTERN) ?? [];
  return text.split(PLACEHOLDER_PATTERN).map((part, i) => <span key={i}>{part}{blanks[i] && <mark className="answer-blank">{blanks[i]}</mark>}</span>);
}

export function AnswerCard({ answer, job, busy, failed = false, editable = true, showQuestion = true, fillable, onFill, onCopy, onConfirm, onEdit, onAdd, onDelete }: {
  answer: OpenAnswer; job: Job; busy: boolean; failed?: boolean; editable?: boolean; showQuestion?: boolean; fillable: boolean;
  onFill: () => void; onCopy: () => void; onConfirm: (finding: CheckFinding) => void;
  onEdit: (text: string) => Promise<boolean>; onAdd: (text: string) => Promise<boolean>; onDelete: () => void;
}) {
  const [draft, setDraft] = useState<string>(); const [addition, setAddition] = useState(answer.userAddition ?? '');
  const text = openAnswerText(answer); const limit = answerLimit(answer); const countUnit = limit?.unit ?? (answer.lang === 'en' ? 'words' : 'chars'); const unit = countUnit === 'words' ? '词' : '字';
  const count = countByUnit(text, countUnit); const over = limitOverBy(text, limit);
  const sentences = openAnswerSentences(answer); const ask = openAnswerAsk(answer); const blanks = openAnswerBlanks(answer);
  const findings = answer.userText === undefined ? unresolvedFindings(job, sentences.map(s => s.id)) : [];
  const blocked = openAnswerBlocked(job, answer); const blockedCount = new Set(findings.map(f => f.sentenceId)).size;
  return <article className="answer-card" aria-label={`回答：${answer.question}`}>{showQuestion && <h3>{answer.question}</h3>}
    {blockedCount > 0 && <p className="error">有 {blockedCount} 句被拦下，处理后可填入</p>}
    {blanks.length > 0 && <p className="error">有 {blanks.length} 处【填：…】要你自己补。点「修改」补上或删掉，才能填入和复制</p>}
    {blockedCount > 0 ? <div className="answer-text">{sentences.map((sentence, i) => {
      const own = findings.filter(f => f.sentenceId === sentence.id);
      return <div key={sentence.id}><span className={own.length ? 'blocked-sentence' : ''}>{i > 0 && answer.lang === 'en' ? ' ' : ''}{withBlanks(sentence.text)}</span>{own.map(f => <div className="note bad" key={findingKey(f)}><p><b>未通过诚实检查。</b>{f.reason}</p><button disabled={busy || !editable} onClick={() => onConfirm(f)}>确认没问题</button></div>)}</div>;
    })}{answer.userAddition?.trim() && <div>{answer.userAddition}</div>}</div> : <p className="answer-text">{withBlanks(text)}</p>}
    <p className="cap answer-count">{count} {unit}{limit ? `，网申限 ${limit.max} ${unit}` : ''}{answer.compressedFrom !== undefined ? `。原来 ${answer.compressedFrom} ${unit}，已自动压缩` : ''}{answer.userText !== undefined ? '。已手动修改' : ''}</p>
    {over > 0 && <p className="note warn">超出 {over} {unit}，建议手动修改</p>}
    {ask && editable && draft === undefined && <div className="answer-ask"><label>想补充一句吗？（可不填）<span className="answer-ask-question">{ask}</span><textarea rows={2} value={addition} placeholder={answer.lang === 'en' ? '用英文写，会接在回答最后' : '会接在回答最后'} onChange={e => setAddition(e.target.value)} /></label>{addition.trim() !== (answer.userAddition ?? '').trim() && <button className="ghost" disabled={busy} onClick={() => void onAdd(addition.trim())}>{addition.trim() ? '加进回答' : '从回答中去掉'}</button>}</div>}
    <div className="btns">{fillable && !failed && <button disabled={busy || blocked} onClick={() => { if (!blocked) onFill(); }}>填入</button>}<button className="ghost" disabled={busy || blocked} onClick={() => { if (!blocked) onCopy(); }}>复制</button>
      {draft === undefined && <button className="ghost" disabled={busy || !editable} onClick={() => setDraft(text)}>修改</button>}<button className="ghost" disabled={busy || !editable} onClick={onDelete}>删除</button></div>
    {draft !== undefined && <div className="manual-edit"><label>修改内容<textarea value={draft} onChange={e => setDraft(e.target.value)} /></label><div className="btns"><button disabled={busy} onClick={() => void onEdit(draft).then(saved => { if (saved) setDraft(undefined); })}>保存修改</button><button className="ghost" disabled={busy} onClick={() => setDraft(undefined)}>取消修改</button></div></div>}
  </article>;
}
