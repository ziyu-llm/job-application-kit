// 「新岗位」页：岗位雷达的清单。照原型的左右分栏：左边分「今天新出现」「更早」两段、20 个一页，右边是选中的岗位。
// 任务单 07 只做骨架：不打分、右边只有公司、岗位名、城市、发布了几天和原帖链接（分数、摘要、收进来、不感兴趣在 09 / 10）。
// 任务单 08：加 Apple、拉岗位描述全文（进度写在上方）、某家没拉到明说「XX 今天没拉到」、只查「新岗位设置」里勾着的公司。
// 任务单 09：打分。只列判断通过的、按总分从高到低；第一次运行先弹窗问；之后查完自动打、每天最多 5 次；「继续打分」写清还要几次、约多少钱。
import { useRef, useState } from 'react';
import { costText, MATCH_DIMENSION_LABELS, MATCH_VERDICT_LABELS, matchVerdict, RADAR_COMPANIES, RADAR_DAILY_CALLS, RADAR_WINDOW_DAYS, radarTotal, type RadarData } from '../../contracts';
import { cityText, localDay, missingDetails, pad2, postedText, radarPageView, runRadar, runScoring, scorePlan, type ScoreBatch } from '../../radar';
import { readRadar, writeRadar } from '../../storage';

/**
 * 跑一次「查一下」：先查各家列表，再一个个拉岗位描述全文。每两次请求之间隔几秒；
 * save 在每次数据有变化时被叫（查完列表、每拉到一个全文），返回最后的数据。
 */
export type RadarCheck = (before: RadarData, hooks: { onProgress: (text: string) => void; save: (data: RadarData) => Promise<void> }) => Promise<RadarData>;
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

interface Props {
  /** 还在读本机数据时是 undefined */
  radar?: RadarData;
  onSaved: (radar: RadarData) => void;
  check: RadarCheck;
  /** 一批岗位打一次分（真的是 engine.scoreRadarBatch，任务单 09） */
  score: ScoreBatch;
  /** 去「新岗位设置」 */
  onSettings?: () => void;
}

export function RadarPage({ radar, onSaved, check, score, onSettings }: Props) {
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState('');
  /** 第一次运行的确认弹窗开着 */
  const [confirming, setConfirming] = useState(false);
  /** 上一次打分里格式不对的次数 */
  const [formatFailed, setFormatFailed] = useState(0);
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  if (!radar) return <section aria-label="新岗位" className="radar"><p role="status">正在读取新岗位…</p></section>;
  const today = localDay();
  const view = radarPageView(radar, today, page);
  const onPage = view.sections.flatMap(section => section.rows);
  // 默认选中这一页的第一个；选中的不在这一页（翻页、重新查过）也回到第一个
  const selected = onPage.find(row => row.job.id === selectedId) ?? onPage[0];
  const chosen = selected ? radar.scores?.[selected.job.id] : undefined;
  const fresh = radar.jobs.filter(job => radar.seen[job.id] === today).length;
  // 后来在「新岗位设置」里取消勾选的公司不再提
  const failed = radar.lastCheck?.companies.filter(c => c.status !== 'ok' && !radar.off?.includes(c.company)) ?? [];
  // 「今天没拉到」只在上次查是今天时这么说；更早查的写日期
  const lastDay = radar.lastCheck ? new Date(radar.lastCheck.at) : null;
  const when = !lastDay || !Number.isFinite(lastDay.getTime()) || localDay(lastDay) === today ? '今天' : `${monthDay(lastDay)}`;
  const missing = Object.entries(missingDetails(radar, today));
  const companies = checkedCompanies(radar);
  const companiesText = companies.join('、');
  const plan = scorePlan(radar, today);
  const waitingDetail = missing.reduce((n, [, count]) => n + count, 0);

  // 存的时候「新岗位设置」以本机现在的为准：拉全文、打分要好几分钟，这中间可能在别的标签页改过
  const save = async (data: RadarData) => {
    const current = await readRadar();
    const { off: _stale, ...rest } = data;
    const next: RadarData = current.off ? { ...rest, off: current.off } : rest;
    await writeRadar(next);
    onSaved(next);
  };

  /** 打分：最多 maxCalls 次；first = 第一次运行（不计次数，打完记下跑过了） */
  async function scoreNow(before: RadarData, maxCalls: number, first: boolean) {
    setFormatFailed(0);
    const outcome = await runScoring(before, {
      today, now: () => new Date().toISOString(), scoreBatch: score, save, maxCalls, count: !first, onProgress: text => setProgress(text),
    });
    if (first && outcome.calls > 0) await save({ ...outcome.data, firstScoreDone: true });
    setFormatFailed(outcome.formatFailed);
  }

  async function busy(label: string, work: () => Promise<void>) {
    setProgress(label); setError('');
    try {
      await work();
      setPage(1); setSelectedId(null);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '出错了，请重试。');
    } finally {
      setProgress(null);
    }
  }

  // 查完：还没跑过第一次就弹窗问；跑过了就在今天的额度里自动打
  const runCheck = () => busy('正在查…', async () => {
    const data = await check(await readRadar(), { onProgress: text => setProgress(text), save });
    const next = scorePlan(data, today);
    if (next.pending === 0) return;
    if (next.firstRun) setConfirming(true);
    else if (next.autoCalls > 0) await scoreNow(data, next.autoCalls, false);
  });
  const runFirst = () => { setConfirming(false); return busy('正在打分…', async () => scoreNow(await readRadar(), Infinity, true)); };
  // 「继续打分」：用户点了，把剩下的全打完（旁边写着要几次、约多少钱），算进今天的次数
  const runRest = () => busy('正在打分…', async () => { const data = await readRadar(); await scoreNow(data, scorePlan(data, today).calls, false); });
  // 翻页按钮在清单底下，翻完回到清单顶上
  const goTo = (next: number) => { setPage(next); setSelectedId(null); listRef.current?.scrollIntoView?.({ block: 'start' }); };

  return <section aria-label="新岗位" className="radar">
    <header className="radar-head"><div>
      <p className="kicker">{companiesText || '没有勾选公司'} · 只看中国大陆 {RADAR_WINDOW_DAYS} 天内发布的 · 已去掉实习、管理层</p>
      <h1>新岗位</h1>
    </div>
    <div className="radar-meta">
      <span role="status">{progress ?? (radar.lastCheck ? <>今天 <b>{fresh}</b> 个新的 · 上次查 {checkedAt(radar.lastCheck.at)}</> : '还没查过')}</span>
      <button type="button" className="secondary sm" disabled={progress !== null || companies.length === 0} onClick={() => void runCheck()}>{progress !== null ? '正在查…' : '现在查一下'}</button>
    </div></header>
    {progress && <p className="caption radar-wait">每次请求之间隔几秒，免得招聘网站嫌请求太多。第一次要拉的岗位描述多（三家一百多个），大约要 10 分钟，这个页面先别关。</p>}
    {(error || failed.length > 0) && <div role="alert" className="note error radar-alert">
      {error && <p>{error}</p>}
      {failed.map(c => <p key={c.company}><b>{c.company} {when}没拉到</b>：{c.error ?? '原因不明'}。{radar.jobs.some(job => job.company === c.company) ? '下面列的是它上次查到的。' : ''}</p>)}
    </div>}
    {!progress && missing.length > 0 && <p className="note radar-alert" role="status">{missing.map(([company, n]) => <span key={company}>
      {company} 还有 {n} 个岗位的描述没拉到，{radar.blocked?.[company] === today ? '今天请求太多，明天接着拉' : '下次查的时候接着拉'}。
    </span>)}</p>}
    {!progress && (plan.pending > 0 || waitingDetail > 0 || formatFailed > 0) && <div className="note radar-score" role="status">
      {formatFailed > 0 && <p>有 {formatFailed} 次回复格式不对，那些岗位这次没打上分，不算没通过，下次重新打。</p>}
      {plan.pending > 0 && (plan.firstRun
        ? <p>{plan.pending} 个岗位等打分。第一次打分前先问你一次。<button type="button" className="sm" onClick={() => setConfirming(true)}>给 {plan.pending} 个岗位打分</button></p>
        : <p>{plan.usedToday >= RADAR_DAILY_CALLS ? `今天的 ${RADAR_DAILY_CALLS} 次打分用完了，` : ''}还有 {plan.pending} 个岗位没打分{plan.usedToday >= RADAR_DAILY_CALLS ? '，明天查的时候接着打' : ''}。
          <button type="button" className="sm" onClick={() => void runRest()}>继续打分</button>
          <span className="caption">还要 {plan.calls} 次调用，{costText(plan.cost)}（估算）</span></p>)}
      {waitingDetail > 0 && <p className="caption">{waitingDetail} 个岗位的描述还没拉到，拉到以后再打分。</p>}
    </div>}
    {confirming && <div className="radar-dialog-back"><div role="dialog" aria-modal="true" aria-labelledby="radar-first-title" className="paper radar-dialog">
      <h2 id="radar-first-title">第一次给新岗位打分</h2>
      <p>有 <b>{plan.pending} 个岗位</b>要打分，每 10 个合成一次，共 <b>{plan.calls} 次模型调用</b>，{costText(plan.cost)}（估算），从你填的 Claude API key 扣。</p>
      <p className="caption">这一次不算进每天 5 次的上限。以后每天查完自动打，最多 {RADAR_DAILY_CALLS} 次；超了的留到第二天，或者你点「继续打分」。</p>
      <div className="btns"><button type="button" onClick={() => void runFirst()}>好，开始打分</button><button type="button" className="secondary" onClick={() => setConfirming(false)}>先不打</button></div>
    </div></div>}
    {view.total === 0 && !progress && <section className="paper radar-empty">{companies.length === 0
      ? <><h2>没有勾选要查的公司</h2><p>到「新岗位设置」里勾上想查的公司。</p>{onSettings && <p><button type="button" className="secondary sm" onClick={onSettings}>去新岗位设置</button></p>}</>
      : failed.length > 0
      ? <><h2>{failed.map(c => c.company).join('、')} {when}没拉到</h2><p>不是没有新岗位，是没查到：原因写在上面。{failed.some(c => c.status === 'rate-limited') ? '被限速的那家明天会再查。' : '过一会儿再点「现在查一下」试试。'}</p></>
      : view.unscored > 0
      ? <><h2>还没打完分</h2><p>打完分、判断通过的岗位才会列在这里。</p></>
      : view.hiddenToday > 0 || radar.jobs.length > 0 && Object.keys(radar.scores ?? {}).length > 0
      ? <><h2>没有通过的岗位</h2><p>判过的岗位都跟 AI 不沾边，或应届不能投。{view.hiddenToday > 0 ? `今天新出现的 ${view.hiddenToday} 个没有显示。` : ''}</p></>
      : radar.lastCheck
      ? <><h2>{RADAR_WINDOW_DAYS} 天内没有新发布的岗位</h2><p>过几天再来查一下。</p></>
      : <><h2>还没查过</h2><p>点「现在查一下」，插件会去 {companiesText} 的招聘网站看一遍中国大陆的岗位，再一个个拉岗位描述。每次请求之间隔几秒，第一次大约要 10 分钟。</p></>}</section>}
    {view.total > 0 && <div className="radar-split">
      <div className="paper radar-list" ref={listRef}>
        {view.sections.map(section => <section key={section.key} aria-label={section.label}>
          <h2 className="radar-group">{section.label} · {section.total} 个</h2>
          <ul>{section.rows.map(({ job, daysAgo, score: total }) => <li key={job.id}>
            <button type="button" className="radar-row" aria-current={job.id === selected?.job.id ? 'true' : undefined} onClick={() => setSelectedId(job.id)}>
              <b className="radar-total" aria-label="总分">{total}</b>
              <strong>{job.title}</strong>
              <span className="radar-meta-line">{job.company}<i>·</i>{cityText(job.location)}<i>·</i>{postedText(daysAgo)}</span>
            </button>
          </li>)}</ul>
        </section>)}
        {view.hiddenToday > 0 && <p className="radar-hidden">另有 {view.hiddenToday} 个今天新出现的岗位没有显示（跟 AI 不沾边，或应届不能投）。</p>}
        {view.pageCount > 1 && <nav className="radar-pager" aria-label="翻页">
          <button type="button" className="secondary sm" disabled={view.page <= 1} onClick={() => goTo(view.page - 1)}>上一页</button>
          <span>第 {view.page} / {view.pageCount} 页</span>
          <button type="button" className="secondary sm" disabled={view.page >= view.pageCount} onClick={() => goTo(view.page + 1)}>下一页</button>
        </nav>}
      </div>
      {selected && <article className="paper radar-detail" aria-label="选中的岗位">
        <p className="radar-co">{selected.job.company}</p>
        <h2>{selected.job.title}</h2>
        <p className="radar-meta-line" title={selected.job.location}>{cityText(selected.job.location)}<i>·</i>{postedText(selected.daysAgo)}</p>
        {chosen && <>
          <p className="match-score radar-score-big"><strong>{radarTotal(chosen)}</strong><span>/100 · {MATCH_VERDICT_LABELS[matchVerdict(radarTotal(chosen))].zh}</span></p>
          <div className="match-bars">{chosen.dimensions.map(d => <div className="match-bar" key={d.dimension}>
            <span>{MATCH_DIMENSION_LABELS[d.dimension].zh}</span><div role="meter" aria-label={MATCH_DIMENSION_LABELS[d.dimension].zh} aria-valuenow={d.score} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${d.score}%` }} /></div><b>{d.score}</b>
          </div>)}</div>
          <p className="radar-reason">{chosen.reason}</p>
          <section className="radar-summary"><h3>岗位描述（摘要，全文在原帖）</h3><p>{chosen.summary}</p></section>
        </>}
        <p className="radar-detail-acts"><a className="link" href={selected.job.url} target="_blank" rel="noreferrer">看原帖 ↗</a></p>
      </article>}
    </div>}
  </section>;
}
