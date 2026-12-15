import { browser } from 'wxt/browser';
import { useState, type Ref } from 'react';
import { applyUrlOf, currentJobStep, groupOf, groupText, isHttpUrl, isMatchV2, JOB_STEPS, JOB_STEP_LABELS, jobScore, langConflict, lowExperienceMessage, lowExperienceScore, MATCH_VERDICT_LABELS, matchVerdict, progressOf, sameCompanyCount, withFormDone, type Job, type JobGroup, type JobStep, type ManagerRoute } from '../../contracts';
import { updateJobs } from '../../storage';
import { rememberApplyTab } from '../../storage/apply-tabs';
import { Dialog } from '../../ui/Dialog';
import { Dims } from '../../ui/Dims';
import type { JobMatch } from './useJobMatch';

export const companyName = (job: Job) => job.company || '公司名待填写';
export const roleName = (job: Job) => job.role || '岗位名待填写';
const monthDay = (iso?: string) => { const d = new Date(iso ?? ''); return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}/${d.getDate()}`; };

/** 五步：做完没有、哪天做的。日期只写存过的，查不出来就空着 */
function steps(job: Job): { step: JobStep; done: boolean; note: string }[] {
  const progress = progressOf(job); const group = groupOf(job);
  // 在「已投递」「面试中」里，说明已经投出去了
  const sent = group === 'submitted' || group === 'interviewing' || !!progress.formDoneAt;
  const of: Record<JobStep, [boolean, string]> = {
    match: [!!job.match, monthDay(job.match?.createdAt)],
    tailor: [progress.resume !== 'todo', progress.resume === 'skipped' ? '已跳过' : ''],
    go: [sent || !!progress.applyOpenedAt, monthDay(progress.applyOpenedAt)],
    fill: [sent, monthDay(progress.formDoneAt)],
    interview: [group === 'interviewing' || !!job.interviewPack, monthDay(job.interviewPack?.createdAt)],
  };
  return JOB_STEPS.map(step => ({ step, done: of[step][0], note: of[step][0] ? of[step][1] : '' }));
}
const PRIMARY: Record<JobGroup, string> = { todo: '继续下一步', submitted: '查看投递内容', interviewing: '查看面试准备', ended: '查看记录' };

interface Props {
  ref?: Ref<HTMLElement>;
  job: Job;
  jobs: Job[];
  match: JobMatch;
  navigate: (route: ManagerRoute) => void;
  notify: (text: string) => void;
  onEdit: () => void;
  onEnd: () => void;
  onSearch: (company: string) => void;
}

export function JobDetail({ ref, job, jobs, match: generator, navigate, notify, onEdit, onEnd, onSearch }: Props) {
  const [dialog, setDialog] = useState<'jd' | 'analysis' | 'gate' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const match = isMatchV2(job.match) ? job.match : null;
  const score = jobScore(job);
  const group = groupOf(job);
  const conflict = match && langConflict(job.lang, match);
  const lowScore = match ? lowExperienceScore(match) : null;
  const same = job.company.trim() ? sameCompanyCount(jobs, job) : 0;
  const url = applyUrlOf(job);
  const urlProblem = !url ? '尚未填写投递链接。' : !isHttpUrl(url) ? '投递链接无效。' : '';
  const generating = generator.working.includes(job.id);
  const problem = generator.problems[job.id];
  const tailor = () => navigate({ page: 'tailor', jobId: job.id });
  const prep = () => navigate({ page: 'prep', jobId: job.id });
  const startTailor = () => lowScore !== null && job.stage === 'collected' ? setDialog('gate') : tailor();

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError('');
    try { await work(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '操作失败，请重试。'); }
    finally { setBusy(false); }
  }
  /** 打开投递页，记下是哪个标签页：回到那一页就知道在填哪个岗位 */
  const openApply = () => run(async () => {
    if (!url || urlProblem) { setError(urlProblem); return; }
    const tab = await browser.tabs.create({ url: url.trim() });
    if (tab?.id !== undefined) await rememberApplyTab(job.id, tab.id);
    if (group === 'todo') await updateJobs([job.id], latest => { const now = progressOf(latest); return now.applyOpenedAt ? latest : { ...latest, progress: { ...now, applyOpenedAt: new Date().toISOString() } }; });
  });
  function next() {
    if (group === 'interviewing' || (group === 'ended' && job.interviewPack)) { prep(); return; }
    if (group !== 'todo') { tailor(); return; }
    const step = currentJobStep(job);
    if (step === 'match' || step === 'tailor') startTailor(); else void openApply();
  }

  return <aside className="det" aria-label="岗位详情" ref={ref}>
    <div className="sub">{groupText(job)}</div><h2>{companyName(job)}</h2><div className="sub">{roleName(job)}</div>
    {match && score !== null ? <>
      <div className="m">{score}</div><div className="sub"><span>匹配度，{MATCH_VERDICT_LABELS[matchVerdict(score)].zh}</span><button type="button" className="lnk" onClick={() => setDialog('analysis')}>查看分析</button></div>
      <Dims dimensions={match.dimensions} />
    </> : <div className="nomatch"><p className="sub">{job.match ? '匹配度版本较旧，需重新生成。' : '匹配度尚未生成。'}</p>
      {problem && <p role="alert" className="fail">{problem.text}</p>}
      {problem?.fix ? <button type="button" className="btn" onClick={() => navigate({ page: problem.fix! })}>{problem.fix === 'key' ? '填写 API key' : '导入简历'}</button>
        : <button type="button" className="btn" disabled={generating} onClick={() => void generator.generate(job)}>{generating ? '正在生成匹配度…' : problem ? '重试' : '生成匹配度'}</button>}
    </div>}
    {conflict && <div className="remind"><p>岗位描述提到需要{conflict.lang === 'zh' ? '中文' : '英文'}简历：「{conflict.quote}」</p>
      <button type="button" className="btn" disabled={busy} onClick={() => run(() => updateJobs([job.id], latest => ({ ...latest, lang: conflict.lang, jd: { ...latest.jd, lang: conflict.lang } })))}>改用{conflict.lang === 'zh' ? '中文' : '英文'}简历</button></div>}
    <ul className="st" aria-label="投递步骤">{steps(job).map(({ step, done, note }) => <li key={step} className={done ? 'ok' : ''}>{JOB_STEP_LABELS[step]}<i className="sr-only">{done ? '，已完成' : '，未完成'}</i>{note && <span>{note}</span>}</li>)}
      {group === 'ended' && <li className="ok">已结束<span>{monthDay(job.groupChangedAt)}</span></li>}</ul>
    {error && <p role="alert" className="fail">{error}</p>}
    <div className="acts"><button type="button" className="btn pri big2" disabled={busy} onClick={next}>{PRIMARY[group]}</button>
      {group === 'todo' && progressOf(job).applyOpenedAt && <button type="button" className="btn big2" disabled={busy} onClick={() => run(async () => { await updateJobs([job.id], latest => withFormDone(latest)); notify(`${companyName(job)} 已移至「已投递」`); })}>标记为已投递</button>}</div>
    <div className="links">
      {urlProblem ? <button type="button" className="lnk" onClick={onEdit}>填写投递链接</button> : <button type="button" className="lnk" disabled={busy} onClick={openApply}>打开投递页</button>}
      <button type="button" className="lnk" onClick={() => setDialog('jd')}>岗位描述</button>
      {group !== 'submitted' && <button type="button" className="lnk" onClick={startTailor}>改简历</button>}
      {group !== 'interviewing' && <button type="button" className="lnk" onClick={prep}>面试准备</button>}
      {group === 'ended' && <button type="button" className="lnk" onClick={onEnd}>更改结束原因</button>}
      {same > 1 && <button type="button" className="lnk" onClick={() => onSearch(job.company.trim())}>同公司 {same} 个岗位</button>}
    </div>
    {dialog === 'jd' && <Dialog wide title="岗位描述" onClose={() => setDialog(null)}><pre className="jd">{job.jd.text}</pre><div className="acts"><button type="button" className="btn big2" onClick={() => setDialog(null)}>关闭</button></div></Dialog>}
    {dialog === 'analysis' && match && <Dialog wide title="匹配分析" onClose={() => setDialog(null)}><div className="analysis"><p>{match.overview}</p>
      {([['优势', match.strengths], ['差距', match.gaps]] as const).map(([label, list]) => list.length > 0 && <section key={label}><h4>{label}</h4><ul>{list.map((item, index) => <li key={index}>{item}</li>)}</ul></section>)}
      <h4>建议</h4><p>{match.advice}</p></div><div className="acts"><button type="button" className="btn big2" onClick={() => setDialog(null)}>关闭</button></div></Dialog>}
    {dialog === 'gate' && lowScore !== null && <Dialog title="确认投递" onClose={() => setDialog(null)}><p>{lowExperienceMessage(lowScore)}</p><div className="acts"><button type="button" className="btn big2" onClick={() => setDialog(null)}>先不投</button><button type="button" className="btn pri big2" onClick={tailor}>继续投递</button></div></Dialog>}
  </aside>;
}
