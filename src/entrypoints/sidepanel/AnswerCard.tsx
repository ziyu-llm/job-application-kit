import { useState } from 'react';
import { answerLimit, countByUnit, findingKey, limitOverBy, openAnswerBlocked, openAnswerText, unresolvedFindings, type CheckFinding, type CompanyPack, type OpenAnswer } from '../../contracts';

export function AnswerCard({ answer, pack, busy, failed = false, editable = true, showQuestion = true, fillable, onFill, onCopy, onConfirm, onEdit, onDelete }: {
  answer: OpenAnswer; pack: CompanyPack; busy: boolean; failed?: boolean; editable?: boolean; showQuestion?: boolean; fillable: boolean;
  onFill: () => void; onCopy: () => void; onConfirm: (finding: CheckFinding) => void;
  onEdit: (text: string) => Promise<boolean>; onDelete: () => void;
}) {
  const [draft, setDraft] = useState<string>();
  const text = openAnswerText(answer); const limit = answerLimit(answer); const unit = limit?.unit === 'words' ? '词' : '字';
  const count = countByUnit(text, limit?.unit ?? 'chars'); const over = limitOverBy(text, limit);
  const findings = answer.userText === undefined ? unresolvedFindings(pack, answer.sentences.map(s => s.id)) : [];
  const blocked = openAnswerBlocked(pack, answer); const blockedCount = new Set(findings.map(f => f.sentenceId)).size;
  return <article className="answer-card" aria-label={`回答：${answer.question}`}>{showQuestion && <h3>{answer.question}</h3>}
    {blockedCount > 0 && <p className="error">有 {blockedCount} 句被拦下，处理完才能填入</p>}
    {blocked ? <div className="answer-text">{answer.sentences.map((sentence, i) => {
      const own = findings.filter(f => f.sentenceId === sentence.id);
      return <div key={sentence.id}><span className={own.length ? 'blocked-sentence' : ''}>{i > 0 && answer.lang === 'en' ? ' ' : ''}{sentence.text}</span>{own.map(f => <div className="note bad" key={findingKey(f)}><p><b>没通过第 {f.layer} 层检查。</b>{f.reason}</p><button disabled={busy || !editable} onClick={() => onConfirm(f)}>确认放行</button></div>)}</div>;
    })}</div> : <p className="answer-text">{text}</p>}
    <p className="cap answer-count">{count} {unit}{limit ? `，网申框限 ${limit.max} ${unit}` : ''}{answer.compressedFrom !== undefined ? `。原来 ${answer.compressedFrom} ${unit}，超了，已自动压缩一次` : ''}{answer.userText !== undefined ? '。你改过，以你为准' : ''}</p>
    {over > 0 && <p className="note warn">还超 {over} {unit}，建议手改</p>}
    <div className="btns">{fillable && !failed && <button disabled={busy || blocked} onClick={() => { if (!blocked) onFill(); }}>填入</button>}<button className="ghost" disabled={busy || blocked} onClick={() => { if (!blocked) onCopy(); }}>复制</button>
      {draft === undefined && <button className="ghost" disabled={busy || !editable} onClick={() => setDraft(text)}>手改</button>}<button className="ghost" disabled={busy || !editable} onClick={onDelete}>删除</button></div>
    {draft !== undefined && <div className="manual-edit"><label>手改内容<textarea value={draft} onChange={e => setDraft(e.target.value)} /></label><div className="btns"><button disabled={busy} onClick={() => void onEdit(draft).then(saved => { if (saved) setDraft(undefined); })}>保存手改</button><button className="ghost" disabled={busy} onClick={() => setDraft(undefined)}>取消手改</button></div></div>}
  </article>;
}
