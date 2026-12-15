// 「新岗位」页：岗位雷达的清单。照原型的左右分栏：左边分「今天新出现」「更早」两段、20 个一页，右边是选中的岗位。
// 任务单 07 只做骨架：不打分、右边只有公司、岗位名、城市、发布了几天和原帖链接（分数、摘要、收进来、不感兴趣在 09 / 10）。
// 任务单 08：加 Apple、拉岗位描述全文（进度写在上方）、某家没拉到明说「XX 今天没拉到」、只查「新岗位设置」里勾着的公司。
// 任务单 09：打分。只列判断通过的、按总分从高到低。查询全靠用户点按钮。界面上不说钱，也不说调用次数。
// 任务单 10：按类别筛、收进来、不感兴趣、「今天后不再显示」、顶上一句今天有没有新的。
// 任务单 16：边拉边打分，不弹窗问。查询和打分的过程在 useRadarRun。
import { useRef, useState } from 'react';
import { MATCH_DIMENSION_LABELS, MATCH_VERDICT_LABELS, matchVerdict, RADAR_CATEGORY_LABELS, RADAR_COMPANIES, RADAR_WINDOW_DAYS, radarTotal, type Job, type RadarData } from '../../contracts';
import { cityText, collectedFrom, expiresTomorrow, localDay, missingDetails, pad2, postedText, radarPageView, runRadar, scoreTodo, todayStatus, withDismissed, type RadarFilter } from '../../radar';
import { updateRadar } from '../../storage';
import type { RadarCollect } from './useRadarCollect';
import type { RadarCheck, RadarRun } from './useRadarRun';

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
  /** 去「我的投递」看这个岗位 */
  onOpenJob: (jobId: string) => void;
  /** 去「新岗位设置」 */
  onSettings?: () => void;
}

export function RadarPage({ radar, onSaved, run, jobs, collect, onOpenJob, onSettings }: Props) {
  const { progress } = run;
  const [saveError, setSaveError] = useState('');
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<RadarFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  if (!radar) return <section aria-label="新岗位" className="radar"><p role="status">正在读取新岗位…</p></section>;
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
  const checkedText = radar.lastCheck ? `更新于 ${checkedAt(radar.lastCheck.at)}` : '';
  const headline = status.kind === 'never' ? ''
    : status.kind === 'new' ? <>今天新增 <b>{status.count}</b> 个 · {checkedText}</>
    : status.kind === 'unknown' ? checkedText
    : `${({ 'not-today': '今天尚未查询', pending: '评分未完成', 'nothing-to-see': '今天没有符合条件的新岗位', none: '今天没有新岗位' } as const)[status.kind]} · ${checkedText}`;
  // 翻页按钮在清单底下，翻完回到清单顶上
  const goTo = (next: number) => { setPage(next); setSelectedId(null); listRef.current?.scrollIntoView?.({ block: 'start' }); };

  return <section aria-label="新岗位" className="radar">
    <header className="radar-head"><div>
      <p className="kicker">{companiesText || '未选择公司'} · 中国大陆 · 近 {RADAR_WINDOW_DAYS} 天发布</p>
      <h1>新岗位</h1>
    </div>
    <div className="radar-meta">
      <span role="status">{progress ?? headline}</span>
      <button type="button" className="secondary sm" disabled={progress !== null || companies.length === 0} onClick={run.check}>{progress !== null ? '查询中…' : '查询近 14 天发布的岗位'}</button>
    </div></header>
    {progress && <p className="caption radar-wait">查询期间请勿关闭此页面。</p>}
    {(run.error || saveError || failed.length > 0) && <div role="alert" className="note error radar-alert">
      {run.error && <p>{run.error}</p>}
      {saveError && <p>{saveError}</p>}
      {failed.map(c => <p key={c.company}><b>{c.company} {when}查询失败</b>：{c.error ?? '原因不明'}。{radar.jobs.some(job => job.company === c.company) ? '当前显示上次的查询结果。' : ''}</p>)}
    </div>}
    {!progress && partial.map(c => <p key={c.company} className="note radar-alert" role="status">{c.company} {c.error}。</p>)}
    {!progress && missing.length > 0 && <p className="note radar-alert" role="status">{missing.map(([company, n]) => <span key={company}>
      {company} 有 {n} 个岗位的描述未获取，{radar.blocked?.[company] === today ? '请明天再查询' : '下次查询时继续'}。
    </span>)}</p>}
    {!progress && pending.length > 0 && <div className="note radar-score" role="status">
      <p>{pending.length} 个岗位待评分{problems > 0 && `，其中 ${problems} 个上次评分失败`}。
        <button type="button" className="sm" onClick={run.score}>继续评分</button></p>
    </div>}
    {view.counts.all === 0 && !progress && <section className="paper radar-empty">{companies.length === 0
      ? <><h2>未选择公司</h2><p>请在「新岗位设置」中选择要查询的公司。</p>{onSettings && <p><button type="button" className="secondary sm" onClick={onSettings}>前往设置</button></p>}</>
      : failed.length > 0
      ? <><h2>{failed.map(c => c.company).join('、')} {when}查询失败</h2><p>{failed.some(c => c.status === 'rate-limited') ? '请明天再查询。' : '请稍后重试。'}</p></>
      : view.unscored > 0
      ? <><h2>评分未完成</h2><p>评分完成后，符合条件的岗位会显示在这里。</p></>
      : view.dismissed > 0
      ? <><h2>没有待查看的岗位</h2><p>{view.dismissed} 个符合条件的岗位已标为「不感兴趣」。</p>{view.hiddenToday > 0 && <p>今天已筛除 {view.hiddenToday} 个与 AI 无关或不面向应届生的岗位。</p>}</>
      : view.hiddenToday > 0 || radar.jobs.length > 0 && Object.keys(radar.scores ?? {}).length > 0
      ? <><h2>没有符合条件的岗位</h2><p>{view.hiddenToday > 0 ? `今天已筛除 ${view.hiddenToday} 个与 AI 无关或不面向应届生的岗位。` : '已筛除与 AI 无关或不面向应届生的岗位。'}</p></>
      : radar.lastCheck
      ? <><h2>{RADAR_WINDOW_DAYS} 天内没有新发布的岗位</h2></>
      : <><h2>尚未查询</h2><p>首次查询约需 8 分钟。</p></>}</section>}
    {view.counts.all > 0 && <div className="radar-filter" role="group" aria-label="按类别看">{FILTERS.map(([key, label]) =>
      <button type="button" key={key} aria-pressed={filter === key} onClick={() => show(key)}>{label}<span>{view.counts[key]}</span></button>)}</div>}
    {view.counts.all > 0 && <div className="radar-split">
      <div className="paper radar-list" ref={listRef}>
        {view.total === 0 && <p className="radar-none">该类别暂无岗位。</p>}
        {view.sections.map(section => <section key={section.key} aria-label={section.label}>
          <h2 className="radar-group">{section.label} · {section.total} 个</h2>
          <ul>{section.rows.map(({ job, daysAgo, score: total }) => <li key={job.id}>
            <button type="button" className="radar-row" aria-current={job.id === selected?.job.id ? 'true' : undefined} onClick={() => setSelectedId(job.id)}>
              <b className="radar-total" aria-label="总分">{total}</b>
              <strong>{job.title}</strong>
              <span className="radar-meta-line">{job.company}<i>·</i>{cityText(job.location)}<i>·</i>{postedText(daysAgo)}{expiresTomorrow(daysAgo) && <>{'\u2003'}<em className="radar-expire">今天后不再显示</em></>}{collectedFrom(job, jobs ?? []) && <>{'\u2003'}<em className="radar-taken">已收进来</em></>}</span>
            </button>
          </li>)}</ul>
        </section>)}
        {view.hiddenToday > 0 && <p className="radar-hidden">今天已筛除 {view.hiddenToday} 个与 AI 无关或不面向应届生的岗位。</p>}
        {view.pageCount > 1 && <nav className="radar-pager" aria-label="翻页">
          <button type="button" className="secondary sm" disabled={view.page <= 1} onClick={() => goTo(view.page - 1)}>上一页</button>
          <span>第 {view.page} / {view.pageCount} 页</span>
          <button type="button" className="secondary sm" disabled={view.page >= view.pageCount} onClick={() => goTo(view.page + 1)}>下一页</button>
        </nav>}
      </div>
      {selected && <article className="paper radar-detail" aria-label="选中的岗位">
        <p className="radar-co">{selected.job.company}</p>
        <h2>{selected.job.title}</h2>
        <p className="radar-meta-line" title={selected.job.location}>{cityText(selected.job.location)}<i>·</i>{postedText(selected.daysAgo)}{expiresTomorrow(selected.daysAgo) && <>{'\u2003'}<em className="radar-expire">今天后不再显示</em></>}{chosen && <><i>·</i><span className="radar-category">{RADAR_CATEGORY_LABELS[chosen.category]}</span></>}</p>
        {chosen && <>
          <p className="match-score radar-score-big"><strong>{radarTotal(chosen)}</strong><span>/100 · {MATCH_VERDICT_LABELS[matchVerdict(radarTotal(chosen))].zh}</span></p>
          <div className="match-bars">{chosen.dimensions.map(d => <div className="match-bar" key={d.dimension}>
            <span>{MATCH_DIMENSION_LABELS[d.dimension].zh}</span><div role="meter" aria-label={MATCH_DIMENSION_LABELS[d.dimension].zh} aria-valuenow={d.score} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${d.score}%` }} /></div><b>{d.score}</b>
          </div>)}</div>
          <p className="radar-reason">{chosen.reason}</p>
          <section className="radar-summary"><h3>岗位摘要</h3><p>{chosen.summary}</p></section>
        </>}
        <div className="radar-detail-acts">
          {collected
            ? <button type="button" className="secondary" onClick={() => onOpenJob(collected.id)}>已收进来，查看</button>
            : <><button type="button" disabled={!jobs || working} onClick={() => void collect.collect(selected.job, radar.details?.[selected.job.id])}>收进来</button>
              <button type="button" className="secondary" disabled={working} onClick={() => void dismiss(selected.job.id)}>不感兴趣</button></>}
          <a className="link" href={selected.job.url} target="_blank" rel="noreferrer">查看原帖 ↗</a></div>
        {collectError && (collectError.saved ? collected && !collected.match : !collected) && <p role="alert" className="error radar-collect-note">{collectError.saved ? '岗位已收进来，匹配度生成失败：' : ''}{collectError.text}</p>}
        {(working || collected && !collected.match) && <p className="caption radar-collect-note" role="status">{working ? '正在生成匹配度…'
          : '匹配度尚未生成，可在「我的投递」中生成。'}</p>}
      </article>}
    </div>}
  </section>;
}
