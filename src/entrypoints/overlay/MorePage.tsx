// 其他开放题：以前生成过、不在这一页上的回答；网页上没列出来的题，手动添加
import { answerLimit, countByUnit, openAnswerText, parseLimitText, questionTitle, type Job, type Lang, type OpenAnswer } from '../../contracts';
import { Back, Line, PEN } from './parts';
import { unitName, type Asked } from './AnswerPage';

export function MorePage({ job, lang, answers, draft, setDraft, onOpen, onBack }: { /** 写到一半的题目 */ draft: string; setDraft: (text: string) => void; job: Job; lang: Lang; answers: readonly OpenAnswer[]; onOpen: (asked: Asked, generate: boolean) => void; onBack: () => void }) {
  const question = questionTitle(draft);
  return <><Back onClick={onBack} /><div className="pq">其他开放题</div><p className="sub note">{job.company || '此岗位'}的回答，以及网页上未列出的题目</p>
    <textarea className="jdt" style={{ height: 96 }} aria-label="题目" placeholder="粘贴题目" value={draft} onChange={event => setDraft(event.target.value)} />
    <button type="button" className="btn pri cta" disabled={!question} onClick={() => { setDraft(''); onOpen({ question, lang, limit: parseLimitText(question) }, true); }}>生成回答</button>
    <div className="pgl">{answers.map(answer => { const unit = answer.lang === 'en' ? 'words' : 'chars'; return <div className="pgr" key={answer.id}><Line>{PEN}</Line><div title={answer.question}><b>{answer.question}</b><small>{answer.lang === 'zh' ? '中文' : '英文'}，{countByUnit(openAnswerText(answer), unit)} {unitName(unit)}</small></div>
      <button type="button" className="r" aria-label={`查看回答：${answer.question}`} onClick={() => onOpen({ question: answer.question, lang: answer.lang, limit: answerLimit(answer) }, false)}>查看回答</button></div>; })}</div></>;
}
