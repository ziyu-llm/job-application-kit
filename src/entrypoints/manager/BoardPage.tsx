// 看板：主页面的首页（v0.3 任务单 04）。数全部从本机的岗位、进度记录、新岗位算出来，算法在 contracts/board.ts、todos.ts
import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { applyUrlOf, dailyActivity, dayNumber, funnelCounts, groupCounts, isHttpUrl, JOB_GROUPS, JOB_GROUP_LABELS, managerHash, todayTodos, todosOn, waitingJobs, weeklyCounts, type Job, type ManagerRoute, type Profile, type RadarData, type Todo, type TodoState } from '../../contracts';
import { cityText, radarPageView, todayStatus } from '../../radar';
import { readTodos, updateTodos, watchTodos } from '../../storage';
import { CompanyLogo } from '../../ui/CompanyLogo';
import { Donut, Funnel, Heat, WaitStrip, WeekBars } from './charts';
import { openApplyPage } from './openApply';
import { TodoList } from './TodoList';
import './board.css';

interface Props {
  jobs?: Job[];
  loadError: string;
  radar?: RadarData;
  profile: Profile;
  /** 本机今天 YYYY-MM-DD，过了半夜会变 */
  today: string;
  navigate: (route: ManagerRoute) => void;
  notify: (text: string, undo?: () => void) => void;
}

/** 真链接：能用新标签页打开；直接点就在这一页换 */
const linkWith = (navigate: Props['navigate']) => (to: ManagerRoute) => ({ href: managerHash(to), onClick: (event: MouseEvent) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
  event.preventDefault(); navigate(to);
} });

function useTodoState() {
  const [state, setState] = useState<TodoState | null>();
  useEffect(() => {
    let active = true; let changed = false;
    const stop = watchTodos(next => { changed = true; if (active) setState(next); });
    readTodos().then(next => { if (active && !changed) setState(next); }).catch(() => { if (active && !changed) setState(null); });
    return () => { active = false; stop(); };
  }, []);
  return [state, setState] as const;
}

export function BoardPage({ jobs, loadError, radar, profile, today, navigate, notify }: Props) {
  const [stored, setStored] = useTodoState();
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const resumes = useMemo(() => ({ zh: profile.resumes.zh?.text, en: profile.resumes.en?.text }), [profile.resumes]);
  const numbers = useMemo(() => {
    if (!jobs) return null;
    const now = new Date();
    return { groups: groupCounts(jobs), waiting: waitingJobs(jobs, now), weeks: weeklyCounts(jobs, now), funnel: funnelCounts(jobs), days: dailyActivity(jobs), day: dayNumber(now)! };
  }, [jobs, today]);
  const todos = jobs && stored !== undefined ? todayTodos(jobs, todosOn(stored, today), resumes) : null;
  const save = useCallback(async (update: (state: TodoState) => TodoState) => {
    try { setStored(await updateTodos(today, update)); return true; } catch { notify('保存失败，请重试。'); return false; }
  }, [today, notify]);

  async function act({ action }: Todo) {
    if (!action) return;
    if (action.to === 'submitted') { navigate({ page: 'jobs', group: 'submitted' }); return; }
    const job = jobs?.find(one => one.id === action.jobId);
    if (!job) return;
    if (action.to !== 'apply') { navigate({ page: action.to, jobId: job.id }); return; }
    // 链接没填或不能用：去岗位详情，那里能补
    if (!isHttpUrl(applyUrlOf(job) ?? '')) { navigate({ page: 'job', jobId: job.id }); notify('请先填写投递链接。'); return; }
    try { await openApplyPage(job); } catch { notify('投递页未能打开，请重试。'); }
  }
  function showTip(event: MouseEvent) {
    const text = (event.target as Element).closest?.('[data-tip]')?.getAttribute('data-tip');
    setTip(text ? { text, x: event.clientX, y: event.clientY } : null);
  }

  const link = linkWith(navigate);
  const [, month, day] = today.split('-').map(Number);
  const todoTile = <section className="tile t-todo" aria-label="今日待办"><h3>今日待办</h3>
    {todos ? <TodoList todos={todos} empty={jobs!.length ? '暂无待办事项，可手动添加。' : '收进岗位后，这里会列出每天要做的事。'} save={save} notify={notify} onAction={todo => void act(todo)} /> : <p role="status" className="sub">正在读取…</p>}</section>;
  const newsTile = <section className="tile t-news" aria-label="今日新岗位"><h3>今日新岗位</h3><News radar={radar} today={today} navigate={navigate} /></section>;
  return <section aria-label="看板" onMouseMove={showTip} onMouseLeave={() => setTip(null)}>
    <header className="top"><h1>看板</h1><span className="sub">{month} 月 {day} 日</span></header>
    {loadError && <p role="alert" className="fail">{loadError}</p>}
    {!jobs && !loadError && <p role="status" className="sub">正在读取投递记录…</p>}
    {numbers && !jobs!.length && <div className="grid none">{todoTile}
      <section className="tile t-first"><h3>收进第一个岗位</h3><p className="sub">在招聘网页选中岗位描述后收进来，或从「新岗位」里挑选。收进来后，这里会显示投递进度和统计。</p>
        <div className="acts"><button type="button" className="btn pri big2" onClick={() => navigate({ page: 'radar' })}>查看新岗位</button></div></section>{newsTile}</div>}
    {numbers && jobs!.length > 0 && <div className="grid">{todoTile}
      <section className="tile t-donut"><h3>投递进度<a className="lnk" {...link({ page: 'jobs' })}>查看全部</a></h3><div className="dn"><Donut counts={numbers.groups} />
        <div className="lg">{JOB_GROUPS.map(group => <span key={group}><i className="dot" data-g={group} />{JOB_GROUP_LABELS[group]}<b>{numbers.groups[group]}</b></span>)}</div></div></section>
      <section className="tile t-wait"><h3>等待回复时长</h3>{numbers.waiting.total ? <><div className="kpi"><b className="n">{numbers.waiting.late}</b> 个岗位满三周未回复，共 {numbers.waiting.total} 个待回复</div><WaitStrip rows={numbers.waiting.rows} /></>
        : <p className="sub">岗位移至「已投递」后，这里显示等待天数。</p>}</section>
      <section className="tile t-weeks"><h3>每周新增与投递<span className="lg"><span><i className="dot" style={{ background: 'var(--cg)' }} />新增<b>{numbers.weeks.reduce((sum, week) => sum + week.got, 0)}</b></span><span><i className="dot" data-g="submitted" />投递<b>{numbers.weeks.reduce((sum, week) => sum + week.sent, 0)}</b></span></span></h3><WeekBars weeks={numbers.weeks} /></section>
      {newsTile}
      <section className="tile t-funnel"><h3>投递转化</h3><Funnel counts={numbers.funnel} /></section>
      <section className="tile t-heat"><h3>每日活动</h3><Heat days={numbers.days} today={numbers.day} /></section></div>}
    {tip && <div className="tip" aria-hidden="true" ref={el => { if (el) el.style.left = `${Math.min(tip.x + 12, innerWidth - el.offsetWidth - 8)}px`; }} style={{ top: tip.y - 34 }}>{tip.text}</div>}
  </section>;
}

/** 列几个 */
const NEWS = 3;
/** 今天新出现、通过筛选的岗位，匹配度高的在前 */
function News({ radar, today, navigate }: { radar?: RadarData; today: string; navigate: (route: ManagerRoute) => void }) {
  if (!radar) return <p role="status" className="sub">正在读取…</p>;
  const rows = radarPageView(radar, today, 1).sections.find(section => section.key === 'today');
  const link = linkWith(navigate);
  const go = (label: string) => <button type="button" className="btn" onClick={() => navigate({ page: 'radar' })}>{label}</button>;
  if (!rows) {
    const { kind } = todayStatus(radar, today);
    const [text, label] = kind === 'never' ? ['查询近 14 天发布的 AI 岗位，中国大陆。', '查询新岗位']
      : kind === 'not-today' ? ['今天尚未查询。', '查询新岗位']
      : kind === 'pending' ? ['有岗位待评分。', '继续评分']
      : kind === 'unknown' ? ['部分公司今天未查到。', '查看详情'] : ['今天暂无新岗位。', '查看更早的岗位'];
    return <div className="nonews"><p className="sub">{text}</p>{go(label)}</div>;
  }
  return <>{rows.rows.slice(0, NEWS).map(({ job, score }) => <a key={job.id} className="nj" {...link({ page: 'radar', radarId: job.id })} title={job.title}><CompanyLogo company={job.company} />
    <div><b>{job.title}</b><span className="sub">{job.company}，{cityText(job.location)}</span></div><em className="n" aria-label={`匹配度 ${score}`}>{score}</em></a>)}
    {rows.total > NEWS && <a className="lnk more" {...link({ page: 'radar' })}>另有 {rows.total - NEWS} 个</a>}</>;
}
