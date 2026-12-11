import { useState } from 'react';
import {
  applyStepsDone, currentJobStep, filterJobs, groupCounts, groupOf, groupText, nextUp, jobScore, jobStatusText, progressOf, sameCompanyCount,
  JOB_GROUPS, JOB_GROUP_LABELS, JOB_NEXT_ACTION, JOB_SORTS, JOB_SORT_LABELS, END_REASONS, END_REASON_LABELS,
  type Job, type EndReason, type JobGroup, type JobSort,
} from '../../contracts';

const groupHint: Record<JobGroup, string> = {
  todo: '收进来了，还没投出去', submitted: '已投出去，在等消息', interviewing: '正在准备面试', ended: '已经结束的投递',
};
const companyName = (job: Job) => job.company || '公司名待填写';
const roleName = (job: Job) => job.role || '岗位名待填写';

function Pips({ job }: { job: Job }) {
  const progress = progressOf(job);
  return <span className="pips" aria-label={`已完成 ${applyStepsDone(job)} 步`}>{[progress.resume !== 'todo', !!progress.applyOpenedAt, !!progress.formDoneAt].map((done, index) => <i key={index} className={done ? 'on' : ''} />)}</span>;
}

export function JobsHome({ jobs, disabled, onGroup, onOpen }: {
  jobs: Job[]; disabled: boolean; onGroup: (group: JobGroup) => void; onOpen: (job: Job) => void;
}) {
  const next = nextUp(jobs);
  const counts = groupCounts(jobs);
  return <>
    {next.length > 0 && <section aria-labelledby="next-up-title">
      <h2 className="list-h" id="next-up-title">接着做</h2>
      <ul className="paper next-up">{next.map(job => {
        const group = groupOf(job);
        const step = group === 'interviewing' ? 'interview' : currentJobStep(job);
        return <li key={job.id}>
          <div><strong>{companyName(job)}</strong><p>{roleName(job)}</p><p className="cap">{jobStatusText(job)} {group === 'todo' && <Pips job={job} />}</p></div>
          <button className="sm" disabled={disabled} onClick={() => onOpen(job)}>{JOB_NEXT_ACTION[step]}</button>
        </li>;
      })}</ul>
    </section>}
    <section aria-labelledby="my-jobs-title">
      <h2 className="list-h" id="my-jobs-title">我的投递 <span>{jobs.length}</span></h2>
      <div className="paper group-tiles">{JOB_GROUPS.map(group => <button key={group} data-group={group} disabled={disabled} onClick={() => onGroup(group)}>
        <b>{counts[group]}</b><span><i className="group-dot" />{JOB_GROUP_LABELS[group]}</span>
      </button>)}</div>
    </section>
  </>;
}

export function JobsGroup({ jobs, group, query, sort, disabled, onQuery, onSort, onBack, onOpen }: {
  jobs: Job[]; group: JobGroup; query: string; sort: JobSort; disabled: boolean;
  onQuery: (query: string) => void; onSort: (sort: JobSort) => void; onBack: () => void;
  onOpen: (job: Job) => void;
}) {
  const label = JOB_GROUP_LABELS[group];
  const list = filterJobs(jobs, { group, query, sort });
  const counts = groupCounts(jobs);
  return <>
    <header className="group-heading" data-group={group}><button className="link group-back" onClick={onBack}>‹ 返回</button>
      <h1><i className="group-dot" />{label} <span>{counts[group]}</span></h1><p>{groupHint[group]}</p>
    </header>
    <div className="group-tools">
      <label className="job-search">
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></svg>
        <input type="search" aria-label="搜索岗位" placeholder={`在「${label}」里搜`} value={query} onChange={event => onQuery(event.target.value)} />
      </label>
      <select aria-label="岗位排序" value={sort} onChange={event => onSort(event.target.value as JobSort)}>{JOB_SORTS.map(option => <option key={option} value={option}>{JOB_SORT_LABELS[option]}</option>)}</select>
    </div>
    <ul className="paper job-list" aria-label={`${label}的岗位`}>
      {list.map(job => {
        const same = job.company.trim() ? sameCompanyCount(jobs, job) : 0;
        return <li className="job-row" key={job.id}>
          <span className="pack-score">{jobScore(job) ?? '—'}</span>
          <div className="pack-main">
            <button className="home-pack" aria-label={`${companyName(job)}，${roleName(job)}`} disabled={disabled} onClick={() => onOpen(job)}><span>{companyName(job)}</span></button>
            <div className="pack-role-line">
              <span className="pack-role" title={roleName(job)}>{roleName(job)}</span>
              {same > 1 && <button className="link same-company" disabled={disabled} onClick={() => onQuery(job.company)}>这家共 {same} 个</button>}
            </div>
          </div>
          <span className="pack-stage">{jobStatusText(job)}</span>
        </li>;
      })}
      {!list.length && <li className="empty-group">{query.trim() ? `没有搜到「${query.trim()}」。` : `还没有${label}的岗位。`}</li>}
    </ul>
  </>;
}

export function GroupControl({ job, disabled, onChange }: {
  job: Job; disabled: boolean; onChange: (group: JobGroup, reason?: EndReason) => void;
}) {
  const [ending, setEnding] = useState(false);
  return <div className="group-control" data-group={groupOf(job)}>
    <select aria-label="投递进度" value="" disabled={disabled} onChange={event => {
      const group = event.target.value as JobGroup;
      if (group === 'ended') setEnding(true);
      else { setEnding(false); onChange(group); }
    }}>
      <option value="" disabled>{groupText(job)}</option>
      {JOB_GROUPS.map(group => <option key={group} value={group}>{JOB_GROUP_LABELS[group]}</option>)}
    </select>
    {ending && <div className="end-picker paper">
      <label>结束原因<select value="" disabled={disabled} onChange={event => {
        onChange('ended', event.target.value as EndReason); setEnding(false);
      }}><option value="" disabled>选一个原因</option>{END_REASONS.map(reason => <option key={reason} value={reason}>{END_REASON_LABELS[reason]}</option>)}</select></label>
      <button className="link" onClick={() => setEnding(false)}>取消</button>
    </div>}
  </div>;
}
