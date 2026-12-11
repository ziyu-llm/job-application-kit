import { browser } from 'wxt/browser';
import { useState } from 'react';
import { applyStepsDone, applyUrlOf, currentJobStep, END_REASONS, END_REASON_LABELS, filterJobs, groupCounts, groupOf, groupText, isHttpUrl, isMatchV2, langConflict, lowExperienceMessage, lowExperienceScore, MATCH_DIMENSION_LABELS, MATCH_VERDICT_LABELS, matchVerdict, nextUp, JOB_GROUPS, JOB_GROUP_LABELS, JOB_NEXT_ACTION, JOB_SORTS, JOB_SORT_LABELS, JOB_STEPS, JOB_STEP_LABELS, jobScore, jobStatusText, progressOf, sameCompanyCount, setGroup, type Job, type EndReason, type ManagerRoute, type JobGroup, type JobSort, type JobStep } from '../../contracts';
import { updateJobs } from './useManagerJobs';

const groupHints: Record<JobGroup, string> = {
  todo: '收进来了，还没投出去', submitted: '网申填完了，在等消息',
  interviewing: '准备面试', ended: '已经结束的投递',
};
const companyName = (job: Job) => job.company || '公司名待填写';
const roleName = (job: Job) => job.role || '岗位名待填写';

function DateLabel({ date }: { date: string }) {
  const parsed = new Date(date);
  const label = [parsed.getMonth() + 1, parsed.getDate()].map(part => String(part).padStart(2, '0')).join('-');
  return <time dateTime={date}>{Number.isFinite(parsed.getTime()) ? label : '—'}</time>;
}

function Pips({ job }: { job: Job }) {
  const done = applyStepsDone(job);
  return <span className="pips" aria-label={`投递中 ${done}/3`}>{[0, 1, 2].map(index => <i key={index} className={index < done ? 'on' : ''} />)}</span>;
}

interface Props {
  jobs?: Job[];
  loadError: string;
  group?: JobGroup;
  selectedId?: string;
  navigate: (route: ManagerRoute) => void;
}

export function JobsPage({ jobs, loadError, group, selectedId, navigate }: Props) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<JobSort>('recent');
  const [picked, setPicked] = useState<string[]>([]);
  const [showEnded, setShowEnded] = useState(false);
  const [bulkEnding, setBulkEnding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const all = jobs ?? [];
  const counts = groupCounts(all);
  const selected = all.find(job => job.id === selectedId);
  const filtered = filterJobs(all, { group, query, sort });
  const chosen = picked.filter(id => filtered.some(job => job.id === id));
  const next = !group && !query.trim() ? nextUp(all) : [];
  const close = () => navigate({ page: 'jobs', group });
  const open = (job: Job) => navigate({ page: 'job', jobId: job.id });
  const tailor = (job: Job) => navigate({ page: 'tailor', jobId: job.id });
  const prep = (job: Job) => navigate({ page: 'prep', jobId: job.id });

  async function followNext(job: Job, step: JobStep) {
    if (step === 'tailor') { tailor(job); return; }
    if (step === 'interview') { prep(job); return; }
    const url = applyUrlOf(job);
    if ((step === 'go' || step === 'fill') && url && isHttpUrl(url)) {
      setError('');
      try {
        await browser.tabs.create({ url: url.trim() });
      } catch {
        setError('打开投递页失败，请重试。');
      }
      return;
    }
    open(job);
  }

  async function move(ids: readonly string[], target: JobGroup, reason?: EndReason) {
    setBusy(true); setError('');
    try {
      await updateJobs(ids, job => setGroup(job, target, reason));
      setPicked(current => current.filter(id => !ids.includes(id)));
      setBulkEnding(false);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '进度保存失败，请重试。');
    } finally { setBusy(false); }
  }

  return <section aria-label="我的投递" className="jobs" data-picking={chosen.length > 0}>
    <header className="page-head jobs-head"><div>
      <h1>{group ? JOB_GROUP_LABELS[group] : '我的投递'} <span className="display-count">{group ? counts[group] : all.length}</span></h1>
      <p className="mg-lead">{group ? groupHints[group] : `${counts.todo} 个等你投，${counts.submitted} 个在等消息，${counts.interviewing} 个在面试。`}</p>
    </div>{all.length > 0 && <div className="jobs-tools">
      <div className="jobs-search">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="6.75" cy="6.75" r="4.25" /><path d="m10 10 3 3" /></svg>
        <input type="search" aria-label="搜索岗位" placeholder="搜公司、岗位" value={query} onChange={event => { setQuery(event.target.value); setPicked([]); setBulkEnding(false); }} />
      </div>
      <select aria-label="岗位排序" value={sort} onChange={event => setSort(event.target.value as JobSort)}>{JOB_SORTS.map(item => <option key={item} value={item}>{JOB_SORT_LABELS[item]}</option>)}</select>
    </div>}</header>
    {(loadError || error) && <p role="alert" className="error">{loadError || error}</p>}
    {!jobs && !loadError && <p role="status">正在读取投递记录…</p>}
    {jobs && !all.length && <div className="paper empty"><h2>还没有收进来的岗位</h2><p>在招聘网页选中岗位描述，再点侧边栏的「收进来」。</p></div>}
    {next.length > 0 && <section aria-label="接着做" className="next-jobs"><p className="eyebrow">接着做</p>
      <ul>{next.map(job => {
        const step = groupOf(job) === 'interviewing' ? 'interview' : currentJobStep(job);
        return <li className="paper" key={job.id}>
          <h2>{companyName(job)}</h2><p>{roleName(job)}</p><p className="caption">{jobStatusText(job)} {step !== 'interview' && <Pips job={job} />}</p>
          <button type="button" onClick={() => void followNext(job, step)}>{JOB_NEXT_ACTION[step]}</button>
        </li>;
      })}</ul>
    </section>}
    {chosen.length > 0 && <div className="bulk-bar" role="toolbar" aria-label="批量改进度"><strong>选了 {chosen.length} 个</strong><span>· 移到：</span>
      {JOB_GROUPS.map(item => <button key={item} type="button" className="sm" data-group={item} disabled={busy} onClick={() => item === 'ended' ? setBulkEnding(true) : void move(chosen, item)}>{JOB_GROUP_LABELS[item]}</button>)}
      {bulkEnding && <EndReasonPicker onChoose={reason => move(chosen, 'ended', reason)} disabled={busy} />}
      <button type="button" className="link" onClick={() => { setPicked([]); setBulkEnding(false); }}>取消</button>
    </div>}
    {all.length > 0 && query.trim() && !filtered.length && <p className="paper empty">没有搜到「{query}」。</p>}
    {jobs && (all.length > 0 || group) && (group ? [group] : JOB_GROUPS).map(item => {
      const rows = filterJobs(filtered, { group: item, sort });
      if (query.trim() && !rows.length && !group) return null;
      const folded = item === 'ended' && !group && !query.trim() && !showEnded;
      return <section className="jobs-group" aria-label={JOB_GROUP_LABELS[item]} key={item}>
        {!group && <header><h2><span className="group-dot" data-group={item} />{JOB_GROUP_LABELS[item]} <span className="display-count">{rows.length}</span></h2><p className="caption">{groupHints[item]}</p>
          {item === 'ended' && !query.trim() && <button className="link" aria-expanded={!folded} onClick={() => setShowEnded(!showEnded)}>{folded ? `展开看这 ${rows.length} 个` : '收起'}</button>}
        </header>}
        {!folded && <ul className="paper job-rows">{rows.length === 0 && <li className="empty">还没有{JOB_GROUP_LABELS[item]}的岗位。</li>}
          {rows.map(job => {
            const same = job.company.trim() ? sameCompanyCount(all, job) : 0;
            const interviewing = item === 'interviewing';
            return <li key={job.id} className="job-row" data-selected={chosen.includes(job.id)} data-open={selectedId === job.id}>
              <input type="checkbox" aria-label={`选中 ${companyName(job)} ${roleName(job)}`} checked={chosen.includes(job.id)} onChange={() => setPicked(current => current.includes(job.id) ? current.filter(id => id !== job.id) : [...current, job.id])} />
              <button type="button" className="job-open" aria-expanded={interviewing ? undefined : selectedId === job.id}
                aria-label={interviewing ? `准备面试：${companyName(job)} ${roleName(job)}` : undefined}
                onClick={() => interviewing ? prep(job) : selectedId === job.id ? close() : open(job)}>
                <span className="pack-score" aria-label="匹配度">{jobScore(job) ?? '—'}</span>
                <span className="job-name"><strong>{companyName(job)}</strong><span>{roleName(job)}</span></span>
                <span className="job-step caption">{jobStatusText(job)} {item === 'todo' && job.stage !== 'collected' && <Pips job={job} />}</span>
                <span className="job-date caption"><DateLabel date={job.createdAt} /></span>
              </button>
              <span className="job-company-slot">{same > 1 && <button type="button" className="company-chip" onClick={() => { setQuery(job.company); setPicked([]); setBulkEnding(false); }}>这家共 {same} 个</button>}</span>
              {interviewing && <button type="button" className="link job-prep-detail" aria-expanded={selectedId === job.id}
                onClick={() => selectedId === job.id ? close() : open(job)}>岗位详情</button>}
            </li>;
          })}
        </ul>}
      </section>;
    })}
    {selected && <JobDetail key={selected.id} job={selected} onClose={close} onTailor={() => tailor(selected)} onPrep={() => prep(selected)} />}
    {selectedId && jobs && !selected && <p role="status" className="paper empty">这个岗位已不存在。 <button className="link" onClick={close}>返回列表</button></p>}
  </section>;
}

function EndReasonPicker({ onChoose, disabled }: { onChoose: (reason: EndReason) => void; disabled: boolean }) {
  return <div className="end-reasons" role="group" aria-label="选择结束原因"><span>结束原因：</span>
    {END_REASONS.map(reason => <button key={reason} className="sm secondary" type="button" disabled={disabled} onClick={() => onChoose(reason)}>{END_REASON_LABELS[reason]}</button>)}
  </div>;
}

function JobDetail({ job, onClose, onTailor, onPrep }: { job: Job; onClose: () => void; onTailor: () => void; onPrep: () => void }) {
  const [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [gate, setGate] = useState(false);
  const match = isMatchV2(job.match) ? job.match : null;
  const score = jobScore(job);
  const conflict = match && langConflict(job.lang, match);
  const lowScore = match ? lowExperienceScore(match) : null;
  const group = groupOf(job);
  const url = applyUrlOf(job);
  const urlProblem = !url ? '还没有投递链接，请先在侧边栏补充。' : !isHttpUrl(url) ? '投递链接不是有效的 http / https 网址，请在侧边栏修改。' : '';

  async function run(work: () => Promise<void>) {
    setBusy(true); setError('');
    try { await work(); }
    catch (problem) { setError(problem instanceof Error ? problem.message : '操作失败，请重试。'); }
    finally { setBusy(false); }
  }
  function move(target: JobGroup, reason?: EndReason) {
    return run(async () => {
      await updateJobs([job.id], latest => setGroup(latest, target, reason));
      setEnding(false);
    });
  }
  return <aside className="paper job-detail" aria-label="岗位详情">
    <button className="detail-close secondary sm" aria-label="关闭岗位详情" onClick={onClose}>×</button>
    <h2>{companyName(job)}</h2><p className="role-line">{roleName(job)}</p>
    <p className="match-score"><strong>{score ?? '—'}</strong>{score !== null && match && <span>/100 · {MATCH_VERDICT_LABELS[matchVerdict(score)][match.lang]}</span>}</p>
    <div className="detail-state">
      <select aria-label="岗位进度" data-group={group} value={ending ? 'ended' : group} disabled={busy} onChange={event => {
        const target = event.target.value as JobGroup;
        if (target === 'ended') setEnding(true); else void move(target);
      }}>{JOB_GROUPS.map(item => <option key={item} value={item}>{item === group ? groupText(job) : JOB_GROUP_LABELS[item]}</option>)}</select>
      {group === 'ended' && !ending && <button className="link" onClick={() => setEnding(true)}>更改结束原因</button>}
    </div>
    {ending && <><EndReasonPicker onChoose={reason => move('ended', reason)} disabled={busy} /><button className="link" onClick={() => setEnding(false)}>取消换组</button></>}
    <JobProgress job={job} />
    <p className="caption">收进来：<DateLabel date={job.createdAt} /></p>
    {error && <p role="alert" className="error">{error}</p>}
    <div className="detail-actions">
      <button type="button" onClick={() => lowScore !== null && job.stage === 'collected' ? setGate(true) : onTailor()}>改简历</button>
      {gate && lowScore !== null && <div className="note"><p>{lowExperienceMessage(lowScore)}</p><div className="btns"><button onClick={onTailor}>继续投</button><button className="secondary" onClick={() => setGate(false)}>先不投</button></div></div>}
      <button type="button" className="secondary job-prep-open" onClick={onPrep}>准备面试</button>
      <button className="secondary" disabled={busy || !!urlProblem} onClick={() => run(async () => { if (url && isHttpUrl(url)) await browser.tabs.create({ url: url.trim() }); })}>打开投递页</button>
      {urlProblem && <p className="caption">{urlProblem}</p>}
      <details className="job-match"><summary>看匹配度和岗位原文</summary>
        {conflict && <div className="match-language-reminder note"><p>岗位描述提到需要{conflict.lang === 'zh' ? '中文' : '英文'}简历：「{conflict.quote}」</p><button className="secondary sm" disabled={busy} onClick={() => run(() => updateJobs([job.id], latest => ({ ...latest, lang: conflict.lang, jd: { ...latest.jd, lang: conflict.lang } })))}>改用{conflict.lang === 'zh' ? '中文' : '英文'}简历</button></div>}
        {match ? <div className="company-match">
          <div className="match-bars">{match.dimensions.map(dimension => <div className="match-bar" key={dimension.dimension}>
            <span>{MATCH_DIMENSION_LABELS[dimension.dimension][match.lang]}</span><div role="meter" aria-label={MATCH_DIMENSION_LABELS[dimension.dimension][match.lang]} aria-valuenow={dimension.score} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${dimension.score}%` }} /></div><b>{dimension.score}</b>
          </div>)}</div>
          <p>{match.overview}</p>
          {([['能用上的', match.strengths], ['差距', match.gaps]] as const).map(([label, list]) => list.length > 0 && <section key={label}><h3>{label}</h3><ul>{list.map((item, index) => <li key={index}>{item}</li>)}</ul></section>)}
          <p>{match.advice}</p>
        </div> : <p>{job.match ? '这是旧版匹配结果，请在侧边栏生成匹配度更新。' : '岗位原文已保存，还没有匹配度。'}</p>}
        <details><summary>收进来的岗位原文</summary><pre>{job.jd.text}</pre></details>
      </details>
      <button className="link" disabled={busy} onClick={() => run(async () => { await updateJobs([job.id], () => null); onClose(); })}>删除这个岗位</button>
    </div>
  </aside>;
}

function JobProgress({ job }: { job: Job }) {
  const progress = progressOf(job);
  const current = currentJobStep(job);
  const completed: Record<JobStep, boolean> = {
    match: !!job.match, tailor: progress.resume !== 'todo', go: !!progress.applyOpenedAt,
    fill: !!progress.formDoneAt, interview: !!job.interviewPack,
  };
  return <ol className="pack-progress" aria-label="五步进度">{JOB_STEPS.map((step, index) => <li key={step} data-complete={completed[step]} aria-current={step === current ? 'step' : undefined}>
    <i aria-hidden="true">{completed[step] ? '✓' : index + 1}</i><span>{JOB_STEP_LABELS[step]}</span>{step === 'tailor' && progress.resume === 'skipped' && <small>已跳过</small>}
  </li>)}</ol>;
}
