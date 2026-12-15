import { isHttpUrl, noteTitle, notesChangedSince, type Job, type Source } from '../../contracts';

export function InterviewPanel({ job, disabled, onCollect, onRemove }: {
  job: Job; disabled: boolean; onCollect: () => void; onRemove: (note: Source) => void;
}) {
  const { interviewNotes, interviewPack } = job;
  const { added, removed } = notesChangedSince(job);
  const changes = [added ? `加了 ${added} 篇` : '', removed ? `删了 ${removed} 篇` : ''].filter(Boolean).join('、');
  return <>
    <section className="paper step-paper" aria-label="面经">
      <h2>面经{interviewNotes.length === 0 && <span className="cap">（可选）</span>}</h2>
      <p>在网页上选中面经文字，再点击下方按钮。</p>
      <button disabled={disabled} onClick={onCollect}>收进面经</button>
      <p className="cap">已收 {interviewNotes.length} 篇</p>
      {interviewNotes.length > 0 && <ul className="interview-notes">{interviewNotes.map(note => {
        const title = noteTitle(note);
        return <li key={note.id}>
          <p>{title}</p>
          <div className="interview-note-actions">
            {note.url && isHttpUrl(note.url) && <a className="link" href={note.url} target="_blank" rel="noopener noreferrer" aria-label={`打开原文：${title}`}>打开原文</a>}
            <button className="link" disabled={disabled} aria-label={`删除面经：${title}`} onClick={() => onRemove(note)}>删除</button>
          </div>
        </li>;
      })}</ul>}
    </section>
    <section className="paper step-paper" aria-label="模拟面试题库">
      <h2>面试准备</h2>
      <p>{interviewPack ? `题库：${interviewPack.questions.length} 道题` : '到主页面生成模拟面试题库'}</p>
      {changes && <p className="note">之后又{changes}面经，重新生成后生效。</p>}
    </section>
  </>;
}
