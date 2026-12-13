import { useState } from 'react';
import { answerLimit, countByUnit, limitOverBy, openAnswerAsk, openAnswerBlanks, openAnswerBlocked, openAnswerText, PLACEHOLDER_PATTERN, type OpenAnswer } from '../../contracts';

/** 还没补的【填：……】标出来 */
function withBlanks(text: string) {
  const blanks = text.match(PLACEHOLDER_PATTERN) ?? [];
  return text.split(PLACEHOLDER_PATTERN).map((part, i) => <span key={i}>{part}{blanks[i] && <mark className="answer-blank">{blanks[i]}</mark>}</span>);
}

export function AnswerCard({ answer, busy, failed = false, editable = true, showQuestion = true, fillable, onFill, onCopy, onEdit, onAdd, onDelete }: {
  answer: OpenAnswer; busy: boolean; failed?: boolean; editable?: boolean; showQuestion?: boolean; fillable: boolean;
  onFill: () => void; onCopy: () => void;
  onEdit: (text: string) => Promise<boolean>; onAdd: (text: string) => Promise<boolean>; onDelete: () => void;
}) {
  const [draft, setDraft] = useState<string>(); const [typed, setTyped] = useState<string>();
  // 没在改的时候一直跟着存着的内容：同一道回答可能同时显示两张卡
  const addition = typed ?? answer.userAddition ?? '';
  const text = openAnswerText(answer); const limit = answerLimit(answer); const countUnit = limit?.unit ?? (answer.lang === 'en' ? 'words' : 'chars'); const unit = countUnit === 'words' ? '词' : '字';
  const count = countByUnit(text, countUnit); const over = limitOverBy(text, limit);
  const ask = openAnswerAsk(answer); const blanks = openAnswerBlanks(answer);
  const blocked = openAnswerBlocked(answer);
  return <article className="answer-card" aria-label={`回答：${answer.question}`}>{showQuestion && <h3>{answer.question}</h3>}
    {blanks.length > 0 && <p className="error">有 {blanks.length} 处【填：…】要你自己补。点「修改」补上或删掉，才能填入和复制</p>}
    <p className="answer-text">{withBlanks(text)}</p>
    <p className="cap answer-count">{count} {unit}{limit ? `，网申限 ${limit.max} ${unit}` : ''}{answer.compressedFrom !== undefined ? `。原来 ${answer.compressedFrom} ${unit}，已自动压缩` : ''}{answer.userText !== undefined ? '。已手动修改' : ''}</p>
    {over > 0 && <p className="note warn">超出 {over} {unit}，建议手动修改</p>}
    {ask && editable && draft === undefined && <div className="answer-ask"><label>想补充一句吗？（可不填）<span className="answer-ask-question">{ask}</span><textarea rows={2} value={addition} placeholder={answer.lang === 'en' ? '用英文写，会接在回答最后' : '会接在回答最后'} onChange={e => setTyped(e.target.value)} /></label>{addition.trim() !== (answer.userAddition ?? '').trim() && <button className="ghost" disabled={busy} onClick={() => void onAdd(addition.trim()).then(saved => { if (saved) setTyped(undefined); })}>{addition.trim() ? '加进回答' : '从回答中去掉'}</button>}</div>}
    <div className="btns">{fillable && !failed && <button disabled={busy || blocked} onClick={() => { if (!blocked) onFill(); }}>填入</button>}<button className="ghost" disabled={busy || blocked} onClick={() => { if (!blocked) onCopy(); }}>复制</button>
      {draft === undefined && <button className="ghost" disabled={busy || !editable} onClick={() => setDraft(text)}>修改</button>}<button className="ghost" disabled={busy || !editable} onClick={onDelete}>删除</button></div>
    {draft !== undefined && <div className="manual-edit"><label>修改内容<textarea value={draft} onChange={e => setDraft(e.target.value)} /></label><div className="btns"><button disabled={busy} onClick={() => void onEdit(draft).then(saved => { if (saved) setDraft(undefined); })}>保存修改</button><button className="ghost" disabled={busy} onClick={() => setDraft(undefined)}>取消修改</button></div></div>}
  </article>;
}
