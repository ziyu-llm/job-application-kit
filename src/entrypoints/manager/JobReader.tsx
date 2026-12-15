import { useState } from 'react';
import { isMatchV2, jobScore, MATCH_VERDICT_LABELS, matchVerdict, type Job } from '../../contracts';
import { Dialog } from '../../ui/Dialog';
import { CloseIcon } from '../../ui/Icon';

export type ReaderTab = 'analysis' | 'jd';
const LABELS: Record<ReaderTab, string> = { analysis: '匹配分析', jd: '岗位描述' };

/** 匹配分析和岗位描述放在一个弹窗里，上面切换，对照着看不用关掉再开。没有匹配度时只有岗位描述 */
export function JobReader({ job, start, onClose }: { job: Job; start: ReaderTab; onClose: () => void }) {
  const match = isMatchV2(job.match) ? job.match : null;
  const score = jobScore(job);
  const [picked, setPicked] = useState(start);
  const tab = match ? picked : 'jd';
  return <Dialog wide title={LABELS[tab]} onClose={onClose} head={<div className="hd">
    {match ? <div className="seg" role="group" aria-label="查看内容">{(['analysis', 'jd'] as const).map(key => <button key={key} type="button" autoFocus={key === start} aria-current={key === tab ? 'page' : undefined} onClick={() => setPicked(key)}>{LABELS[key]}</button>)}</div> : <h3>{LABELS.jd}</h3>}
    <button type="button" className="dots" aria-label="关闭" onClick={onClose}><CloseIcon /></button>
  </div>}>
    {tab === 'jd' || !match || score === null ? <pre className="jd">{job.jd.text}</pre> : <div className="analysis">
      <div className="concl"><div><b>{score}</b><small>{MATCH_VERDICT_LABELS[matchVerdict(score)].zh}</small></div><p>{match.advice}</p></div>
      <div className="two">{([['优势', 'good', match.strengths], ['差距', 'gap', match.gaps]] as const).map(([label, kind, list]) => list.length > 0 && <section key={label} className={kind}><h4>{label}</h4><ul>{list.map((item, index) => <li key={index}>{item}</li>)}</ul></section>)}</div>
      <section className="ov"><h4>总评</h4><p>{match.overview}</p></section>
    </div>}
  </Dialog>;
}
