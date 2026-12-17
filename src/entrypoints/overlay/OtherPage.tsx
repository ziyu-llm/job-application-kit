// 在和求职无关的网页上：最近更新的岗位；没查过给「开始查询」；近 14 天没有新岗位给今日待办
import { useEffect, useState, type ReactNode } from 'react';
import { applyUrlOf, isHttpUrl, RADAR_COMPANIES, todayTodos, todosOn, type Job, type ManagerRoute, type OverlayMessage, type RadarData, type Todo, type TodoState } from '../../contracts';
import { cityText, localDay, radarPageView, scoreTodo, todayStatus } from '../../radar';
import { readJobs, readRadar, readTodos, watchJobs, watchRadar, watchTodos } from '../../storage';
import { readRadarProgress, watchRadarProgress } from '../../storage/radar-run';
import { CompanyLogo } from '../../ui/CompanyLogo';
import { openApplyPage } from '../manager/openApply';
import { fixFor } from '../manager/problem';
import { useToday } from '../../ui/useToday';
import type { OpenMain } from './Overlay';
import { safely } from './connection';
import { useStored } from './useStored';

/** 最近更新、待办各列几个 */
const ROWS = 5; const TODOS = 4;

const Skeleton = () => <div aria-hidden="true">{[78, 62, 70, 54].map(width => <div className="pnj sk" key={width}><span className="clg0" /><div><i style={{ width: `${width}%` }} /><i style={{ width: '38%' }} /></div></div>)}</div>;

export const Loading = () => <div className="first"><span className="sr-only" role="status">正在读取…</span><Skeleton /></div>;

function Trouble({ text, openMain }: { text: string; openMain: OpenMain }) {
  const fix = fixFor(text);
  return <p role="alert" className="fail">{text}{fix && <> <a className="lnk" {...openMain(fix.to)}>{fix.label}</a></>}</p>;
}

/** before：选中了一段文字时，最上面多一行「收进我的投递」 */
export const OtherPage = ({ openMain, before }: { openMain: OpenMain; before?: ReactNode }) => <>{before}<Feed openMain={openMain} /></>;

function Feed({ openMain }: { openMain: OpenMain }) {
  const today = useToday();
  const radar = useStored(readRadar, watchRadar);
  const jobs = useStored(readJobs, watchJobs);
  const todos = useStored(readTodos, watchTodos);
  const run = useStored(readRadarProgress, watchRadarProgress);
  const [asked, setAsked] = useState(false);
  const progress = run.value?.text ?? null;
  // 后台万一被停掉，不会有人来说一声，隔一会儿自己看看
  useEffect(() => { if (!progress) return; const timer = setInterval(run.retry, 5000); return () => clearInterval(timer); }, [progress]);
  useEffect(() => { if (asked && run.value) setAsked(false); }, [run.value]);

  const all = [radar, jobs, todos, run];
  if (all.some(one => one.failed)) return <><div className="jh"><b>读取失败</b><small>本机资料暂时无法读取</small></div><button type="button" className="btn pri cta" onClick={() => all.forEach(one => one.failed && one.retry())}>重试</button></>;
  if (!radar.value || !jobs.value || todos.value === undefined || !run.value) return <Loading />;

  const companies = RADAR_COMPANIES.filter(company => !radar.value!.off?.includes(company));
  const check = () => { setAsked(true); safely(() => browser.runtime.sendMessage({ type: 'RADAR_CHECK' } satisfies OverlayMessage)); };
  const rows = latestRows(radar.value, today);
  const error = run.value.error && <Trouble text={run.value.error} openMain={openMain} />;

  if (rows.length) return <Latest rows={rows} radar={radar.value} today={today} openMain={openMain} />;
  if (progress || asked) return <><div className="pht"><div role="status"><b>正在查询</b><small>{progress?.replace(/^正在|…$/g, '') || companies.join('、')}</small></div></div>{error}<Skeleton /></>;
  if (!radar.value.lastCheck) return companies.length
    ? <><div className="lgs">{companies.map(company => <CompanyLogo key={company} company={company} />)}</div><div className="jh"><b>查询新岗位</b><small>近 14 天发布的 AI 岗位，中国大陆</small></div>{error}
      <button type="button" className="btn pri cta" onClick={check}>开始查询</button></>
    : <><div className="jh"><b>选择公司</b><small>选择公司后，可查询近 14 天发布的 AI 岗位</small></div><a className="btn pri cta" {...openMain({ page: 'radar-settings' })}>前往设置</a></>;
  // 查到了、还没评完分：说「暂无新岗位」就不对了
  const pending = scoreTodo(radar.value, today).length;
  if (pending) return <><div className="jh"><b>{pending} 个岗位待评分</b><small>评分后显示符合条件的岗位</small></div>{error}<a className="btn pri cta" {...openMain({ page: 'radar' })}>继续评分</a></>;
  return <Today jobs={jobs.value} stored={todos.value} radar={radar.value} today={today} openMain={openMain} problem={error} onCheck={check} />;
}

/** 发布得最近的几个；同一天的匹配度高的在前，发布时间不明的排最后 */
const latestRows = (radar: RadarData, today: string) => radarPageView(radar, today, 1).rows.toSorted((a, b) => (a.daysAgo ?? Infinity) - (b.daysAgo ?? Infinity) || (b.score ?? 0) - (a.score ?? 0)).slice(0, ROWS);

function Latest({ rows, radar, today, openMain }: { rows: ReturnType<typeof radarPageView>['rows']; radar: RadarData; today: string; openMain: OpenMain }) {
  const status = todayStatus(radar, today);
  return <><div className="pht"><div><b>最近更新</b><small>{status.kind === 'new' ? `今天新增 ${status.count} 个` : checkedText(radar, today)}</small></div><small>匹配度</small></div>
    {rows.map(({ job, score, daysAgo }) => <a className="pnj" key={job.id} {...openMain({ page: 'radar', radarId: job.id })} title={job.title}><CompanyLogo company={job.company} />
      <div><b>{job.title}</b><small>{job.company}，{cityText(job.location)}，{daysAgo === null ? '发布时间不明' : daysAgo ? `${daysAgo} 天前` : '今天'}</small></div><em className="n" aria-label={`匹配度 ${score}`}>{score}</em></a>)}
    <a className="btn pri cta" {...openMain({ page: 'radar' })}>查看全部新岗位</a></>;
}
function checkedText(radar: RadarData, today: string): string {
  const at = new Date(radar.lastCheck?.at ?? '');
  return Number.isNaN(at.getTime()) ? '' : `更新于${localDay(at) === today ? '今天' : ` ${at.getMonth() + 1} 月 ${at.getDate()} 日`}`;
}

/** 查了但没查全，不能说成「暂无新岗位」 */
const PARTIAL: Partial<Record<string, string>> = { unknown: '部分公司今天未查到', pending: '部分岗位描述未获取' };
function Today({ jobs, stored, radar, today, openMain, problem, onCheck }: { jobs: Job[]; stored: TodoState | null; radar: RadarData; today: string; openMain: OpenMain; problem: ReactNode; onCheck: () => void }) {
  const [error, setError] = useState('');
  const todos = todayTodos(jobs, todosOn(stored, today)).filter(todo => !todo.done).slice(0, TODOS);
  const { kind } = todayStatus(radar, today); const partial = PARTIAL[kind];
  return <><div className="pht"><div><b>今日待办</b><small>{partial ?? (kind === 'not-today' ? `新岗位${checkedText(radar, today)}` : '近 14 天暂无新岗位')}</small></div></div>
    {problem}{error && <p role="alert" className="fail">{error}</p>}
    <div className="ztd">{todos.map(todo => <TodoRow key={todo.id} todo={todo} jobs={jobs} openMain={openMain} onError={setError} />)}
      {!todos.length && <p className="sub">暂无待办事项</p>}</div>
    {partial && <button type="button" className="btn cta" onClick={onCheck}>重新查询</button>}
    {kind === 'not-today' && <a className="btn cta" {...openMain({ page: 'radar' })}>查询新岗位</a>}</>;
}

function TodoRow({ todo, jobs, openMain, onError }: { todo: Todo; jobs: Job[]; openMain: OpenMain; onError: (text: string) => void }) {
  const { action } = todo;
  if (!action) return <div className="pgr"><div title={todo.title}><b>{todo.title}</b></div></div>;
  const job = jobs.find(one => one.id === action.jobId);
  const apply = action.to === 'apply' && job && isHttpUrl(applyUrlOf(job) ?? '');
  // 投递链接没填或不能用：去岗位详情，那里能补
  const route: ManagerRoute = { page: action.to === 'apply' ? 'job' : action.to, jobId: action.jobId };
  return <div className="pgr"><div title={`${todo.title}\n${todo.note}`}><b>{todo.title}</b><small>{todo.note}</small></div>
    {apply ? <button type="button" className="r" aria-label={`${action.label}：${todo.title}`} onClick={() => { onError(''); openApplyPage(job).catch(() => onError('投递页未能打开，请重试。')); }}>{action.label}</button>
      : <a className="r" aria-label={`${action.label}：${todo.title}`} {...openMain(route)}>{action.label}</a>}</div>;
}
