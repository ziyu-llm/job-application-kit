// 「新岗位」页：岗位雷达的清单。照原型的左右分栏：左边分「今天新出现」「更早」两段、20 个一页，右边是选中的岗位。
// 任务单 07 只做骨架：不打分、右边只有公司、岗位名、城市、发布了几天和原帖链接（分数、摘要、收进来、不感兴趣在 09 / 10）。
// 任务单 08：加 Apple、拉岗位描述全文（进度写在上方）、某家没拉到明说「XX 今天没拉到」、只查「新岗位设置」里勾着的公司。
// 任务单 09：打分。只列判断通过的、按总分从高到低。查询全靠用户点按钮。界面上不说钱，也不说调用次数。
// 任务单 10：按类别筛、收进来、不感兴趣、「今天后不再显示」、顶上一句今天有没有新的。
// 任务单 16：边拉边打分，不弹窗问。查询和打分的过程在 useRadarRun。
// v0.3 任务单 05：换成 IntoAI 的样子，规则没动。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MATCH_VERDICT_LABELS, matchVerdict, RADAR_CATEGORY_LABELS, RADAR_COMPANIES, RADAR_WINDOW_DAYS, radarTotal, type Job, type ManagerRoute, type RadarData, type RadarJob } from '../../contracts';
import { cityText, collectedFrom, expiresTomorrow, localDay, missingDetails, pad2, postedText, RADAR_PAGE_SIZE, radarPageView, runRadar, scoreTodo, todayStatus, withDismissed, type RadarFilter } from '../../radar';
import { updateRadar } from '../../storage';
import { CompanyLogo } from '../../ui/CompanyLogo';
import { Dims } from '../../ui/Dims';
import { Problem } from './problem';
import type { RadarCollect } from './useRadarCollect';
import type { RadarCheck, RadarRun } from './useRadarRun';
import './radar.css';

export const realRadarCheck: RadarCheck = (before, { onProgress, save }) => runRadar(before, {
  fetch: (input, init) => fetch(input, init),
  wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
  today: localDay(),
  onProgress,
}, save);

/** 「新岗位设置」里勾着的公司 */
export const checkedCompanies = (radar: RadarData) => RADAR_COMPANIES.filter(company => !radar.off?.includes(company));
const monthDay = (d: Date) => `${d.getMonth() + 1} 月 ${d.getDate()} 日`;

function checkedAt(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const day = localDay(d) === localDay() ? '今天' : monthDay(d);
  return `${day} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const FILTERS: readonly (readonly [RadarFilter, string])[] = [['all', '全部'], ['tech', '技术'], ['product', '产品'], ['other', '其他']];

interface Props {
  /** 还在读本机数据时是 undefined */
  radar?: RadarData;
  onSaved: (radar: RadarData) => void;
  run: RadarRun;
  /** 「我的投递」里的岗位：看哪些已经收进来了。还在读时是 undefined */
  jobs?: Job[];
  collect: RadarCollect;
  /** 网址里指定要看的那一个 */
  openId?: string;
  navigate: (route: ManagerRoute) => void;
}

export function RadarPage({ radar, onSaved, run, jobs, collect, openId, navigate }: Props) {
  const { progress } = run;
  const [saveError, setSaveError] = useState('');
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<RadarFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const listRef = useRef<HTMLElement>(null); const detailRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!radar || !openId) return;
    const at = radarPageView(radar, localDay(), 1).rows.findIndex(row => row.job.id === openId);
    if (at >= 0) { setFilter('all'); setPage(Math.floor(at / RADAR_PAGE_SIZE) + 1); setSelectedId(openId); }
  }, [openId, !!radar]);
  if (!radar) return <section aria-label="新岗位" className="radar"><header className="top"><h1>新岗位</h1></header><p role="status" className="sub">正在读取新岗位…</p></section>;
  const today = localDay();
  const view = radarPageView(radar, today, page, { filter });
  const onPage = view.sections.flatMap(section => section.rows);
  // 没选过（刚打开、翻页、换筛选）就选这一页第一个，选了就记住：边评分边看时新来的高分岗位会把它挤下去、挤到下一页，
  // 右边还是它，免得「不感兴趣」点到别的岗位上。它真的没了才换成第一个
  const selected = view.rows.find(row => row.job.id === selectedId) ?? onPage[0];
  if (selected && selected.job.id !== selectedId) setSelectedId(selected.job.id);
  const chosen = selected ? radar.scores?.[selected.job.id] : undefined;
  const collected = selected && collectedFrom(selected.job, jobs ?? []);
  const working = !!selected && collect.working.includes(selected.job.id);
  const collectError = selected && collect.errors[selected.job.id];
  const status = todayStatus(radar, today);
  // 后来在「新岗位设置」里取消勾选的公司不再提
  const failed = radar.lastCheck?.companies.filter(c => c.status !== 'ok' && !radar.off?.includes(c.company)) ?? [];
  // 「今天没拉到」只在上次查是今天时这么说；更早查的写日期
  const lastDay = radar.lastCheck ? new Date(radar.lastCheck.at) : null;
  const when = !lastDay || !Number.isFinite(lastDay.getTime()) || localDay(lastDay) === today ? '今天' : `${monthDay(lastDay)}`;
  const missing = Object.entries(missingDetails(radar, today));
  const partial = radar.lastCheck?.companies.filter(c => c.status === 'ok' && c.error && !radar.off?.includes(c.company)) ?? [];
  const companies = checkedCompanies(radar);
  const companiesText = companies.join('、');
  const pending = scoreTodo(radar, today);
  const problems = pending.filter(job => radar.scoreProblems?.[job.id]).length;

  const show = (next: RadarFilter) => { setFilter(next); setPage(1); setSelectedId(null); };
  async function dismiss(jobId: string) {
    // 接着看下一个；它是这一页最后一个就看上一个
    const at = onPage.findIndex(row => row.job.id === jobId);
    const next = onPage[at + 1] ?? onPage[at - 1];
    setSaveError('');
    try {
      onSaved(await updateRadar(current => withDismissed(current, jobId)));
      setSelectedId(next?.job.id ?? null);
    } catch {
      setSaveError('保存失败，请重试。');
    }
  }
  const checkedText = radar.lastCheck ? `更新于${checkedAt(radar.lastCheck.at)}` : '';
  const headline = status.kind === 'never' || companies.length === 0 ? ''
    : status.kind === 'new' ? `今天新增 ${status.count} 个，${checkedText}`
    : status.kind === 'unknown' ? checkedText
    : `${({ 'not-today': '今天尚未查询', pending: '评分未完成', 'nothing-to-see': '今天暂无符合条件的新岗位', none: '今天暂无新岗位' } as const)[status.kind]}，${checkedText}`;
  // 翻页按钮在清单底下，翻完回到清单顶上
  const goTo = (next: number) => { setPage(next); setSelectedId(null); listRef.current?.scrollIntoView?.({ block: 'start' }); };
  /** 窄窗口里详情在清单下面，点了要看得见 */
  const select = (id: string) => { setSelectedId(id); requestAnimationFrame(() => detailRef.current?.scrollIntoView?.({ block: 'nearest' })); };
  const hidden = `今天已筛除 ${view.hiddenToday} 个与 AI 无关或不面向应届生的岗位。`;
  const query = (className: string) => <button type="button" className={className} disabled={progress !== null || companies.length === 0} onClick={run.check}>{progress === null ? '查询新岗位' : progress.startsWith('正在评分') ? '评分中…' : '查询中…'}</button>;
  /** 清单是空的时候写什么、下一步做什么 */
  const empty = (): [title: string, text: string, next?: ReactNode] => companies.length === 0
    ? ['选择要查询的公司', '至少选择一家公司后才能查询。', <button type="button" className="btn pri big2" onClick={() => navigate({ page: 'radar-settings' })}>前往设置</button>]
    : failed.length > 0 ? [`${failed.map(c => c.company).join('、')} ${when}查询失败`, failed.some(c => c.status === 'rate-limited') ? '请明天再查询。' : '请稍后重试。']
    : view.unscored > 0 ? ['评分未完成', '评分完成后，符合条件的岗位会显示在这里。']
    : view.dismissed > 0 ? ['岗位已全部看完', `${view.dismissed} 个符合条件的岗位已标为「不感兴趣」。${view.hiddenToday > 0 ? hidden : ''}`]
    : view.hiddenToday > 0 || radar.jobs.length > 0 && Object.keys(radar.scores ?? {}).length > 0 ? ['暂无符合条件的岗位', view.hiddenToday > 0 ? hidden : '已筛除与 AI 无关或不面向应届生的岗位。']
    : radar.lastCheck ? [`近 ${RADAR_WINDOW_DAYS} 天暂无新发布的岗位`, '可明天再查询。']
    : ['查询新岗位', `近 ${RADAR_WINDOW_DAYS} 天发布的 AI 岗位，中国大陆。首次查询约需 8 分钟。`, query('btn pri big2')];
  const tags = (job: RadarJob, daysAgo: number | null) => <>{collectedFrom(job, jobs ?? []) ? <em className="tag">已收进来</em> : expiresTomorrow(daysAgo) && <em className="tag">今天后不再显示</em>}</>;

  return <section aria-label="新岗位" className="radar">
    <header className="top"><h1>新岗位</h1><span className="sub">{companiesText || '未选择公司'}，中国大陆，近 {RADAR_WINDOW_DAYS} 天发布</span>
      <span className="rt"><span className="sub" role="status">{progress ?? headline}</span>{query('btn pri big2')}</span></header>
    {progress && <p className="sub wait">完成前请勿关闭此页面。</p>}
    {(run.error || saveError || failed.length > 0) && <div className="tile note" role="alert">
      {run.error && <Problem text={run.error} navigate={navigate} />}
      {saveError && <p className="fail">{saveError}</p>}
      {failed.map(c => <p key={c.company} className="fail"><b>{c.company} {when}查询失败</b>：{c.error ?? '原因不明'}。{radar.jobs.some(job => job.company === c.company) ? '当前显示上次的查询结果。' : ''}</p>)}
    </div>}
    {!progress && (partial.length > 0 || missing.length > 0 || pending.length > 0) && <div className="tile note" role="status">
      {partial.map(c => <p key={c.company}>{c.company} {c.error}。</p>)}
      {missing.map(([company, n]) => <p key={company}>{company} 有 {n} 个岗位的描述未获取，{radar.blocked?.[company] === today ? '请明天再查询' : '下次查询时继续'}。</p>)}
      {pending.length > 0 && <div className="score"><p>{pending.length} 个岗位待评分{problems > 0 && `，其中 ${problems} 个上次评分失败`}。</p><button type="button" className="btn" onClick={run.score}>继续评分</button></div>}
    </div>}
    {view.counts.all === 0 && (progress ? <section className="tile sk" aria-hidden="true">{[78, 62, 70, 54].map(width => <div key={width} className="nr"><span className="clg0" /><div><i style={{ width: `${width}%` }} /><i style={{ width: '38%' }} /></div></div>)}</section>
      : (([title, text, next]) => <section className="tile none">{!radar.lastCheck && companies.length > 0 && <div className="lgs">{companies.map(company => <CompanyLogo key={company} company={company} />)}</div>}<h3>{title}</h3><p className="sub">{text}</p>{next && <div className="acts">{next}</div>}</section>)(empty()))}
    {view.counts.all > 0 && <>
      <div className="bar"><div className="seg" role="group" aria-label="按类别看">{FILTERS.map(([key, label]) => <button type="button" key={key} aria-pressed={filter === key} onClick={() => show(key)}>{label}<span className="n">{view.counts[key]}</span></button>)}</div></div>
      <div className="grid"><section className="tile list" ref={listRef} aria-label="岗位清单">
        {view.total === 0 && <div className="empty">该类别暂无岗位</div>}
        {view.sections.map(section => <section key={section.key} aria-label={section.label}><h2 className="ph">{section.label}<span className="n">{section.total} 个</span></h2>
          {section.rows.map(({ job, daysAgo, score }) => <button type="button" key={job.id} className="nr" title={job.title} aria-current={job.id === selected?.job.id ? 'true' : undefined} onClick={() => select(job.id)}>
            <CompanyLogo company={job.company} /><div><b>{job.title}</b><span className="meta">{job.company}，{cityText(job.location)}，{postedText(daysAgo)}</span></div>{tags(job, daysAgo)}<em className="n" aria-label={`匹配度 ${score}`}>{score}</em></button>)}</section>)}
        {view.hiddenToday > 0 && <p className="sub hid">{hidden}</p>}
        {view.pageCount > 1 && <nav className="pager" aria-label="翻页"><button type="button" className="btn" disabled={view.page <= 1} onClick={() => goTo(view.page - 1)}>上一页</button><span className="sub">第 {view.page} / {view.pageCount} 页</span><button type="button" className="btn" disabled={view.page >= view.pageCount} onClick={() => goTo(view.page + 1)}>下一页</button></nav>}
      </section>
      {selected && <article className="tile one" aria-label="选中的岗位" ref={detailRef}><div className="sub">{selected.job.company}</div><h2 className="dh">{selected.job.title}</h2>
        <div className="sub meta" title={selected.job.location}>{cityText(selected.job.location)}，{postedText(selected.daysAgo)}{chosen && `，${RADAR_CATEGORY_LABELS[chosen.category]}`}{expiresTomorrow(selected.daysAgo) && '，今天后不再显示'}</div>
        {chosen && <><div className="big"><b className="n">{radarTotal(chosen)}</b><span>/100</span><em>{MATCH_VERDICT_LABELS[matchVerdict(radarTotal(chosen))].zh}</em></div><Dims dimensions={chosen.dimensions} /><p>{chosen.reason}</p>
          <h4>岗位摘要</h4><p>{chosen.summary}</p></>}
        <div className="acts">{collected ? <button type="button" className="btn big2" onClick={() => navigate({ page: 'job', jobId: collected.id })}>已收进来，查看</button>
          : <><button type="button" className="btn pri big2" disabled={!jobs || working} onClick={() => void collect.collect(selected.job, radar.details?.[selected.job.id])}>收进来</button>
            <button type="button" className="btn big2" disabled={working} onClick={() => void dismiss(selected.job.id)}>不感兴趣</button></>}
          {(working || collected && !collected.match) && <span className="sub" role="status">{working ? '正在生成匹配度…' : '匹配度尚未生成，可在岗位详情中生成。'}</span>}
          <a className="lnk" href={selected.job.url} target="_blank" rel="noreferrer">查看原帖</a></div>
        {collectError && (collectError.saved ? collected && !collected.match : !collected) && <Problem text={`${collectError.saved ? '岗位已收进来，匹配度生成失败：' : ''}${collectError.text}`} navigate={navigate} />}
      </article>}</div>
    </>}
  </section>;
}
