import { groupOf, type Job } from '../../contracts';
import { companyName, roleName } from './JobDetail';

/** 从目录进「面试准备」时先选岗位。任务单 08 做新页面时换掉 */
export function PrepHome({ jobs, error, onOpen }: { jobs?: Job[]; error: string; onOpen: (jobId: string) => void }) {
  const list = (jobs ?? []).filter(job => job.interviewPack || ['interviewing', 'submitted'].includes(groupOf(job)))
    .sort((a, b) => Number(groupOf(b) === 'interviewing') - Number(groupOf(a) === 'interviewing'));
  return <section aria-label="选择岗位">
    <header className="page-head"><h1>面试准备</h1><p className="mg-lead">{list.length ? '选择要准备的岗位。' : '岗位移到「面试中」后，在这里准备面试。'}</p></header>
    {error && <p role="alert" className="error">{error}</p>}{!jobs && !error && <p role="status">正在读取投递记录…</p>}
    {list.length > 0 && <ul className="paper job-rows">{list.map(job => <li key={job.id}><button type="button" className="link prep-pick" onClick={() => onOpen(job.id)}><strong>{companyName(job)}</strong> {roleName(job)}</button></li>)}</ul>}
  </section>;
}
