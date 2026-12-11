// 「新岗位」页：岗位雷达的清单。照原型的左右分栏：左边分「今天新出现」「更早」两段、20 个一页，右边是选中的岗位。
// 任务单 07 只做骨架：不打分、右边只有公司、岗位名、城市、发布了几天和原帖链接（分数、摘要、收进来、不感兴趣在 09 / 10）。
// 任务单 08：加 Apple、拉岗位描述全文（进度写在上方）、某家没拉到明说「XX 今天没拉到」、只查「新岗位设置」里勾着的公司。
import { useRef, useState } from 'react';
import { RADAR_COMPANIES, RADAR_WINDOW_DAYS, type RadarData } from '../../contracts';
import { cityText, localDay, missingDetails, pad2, postedText, radarPageView, runRadar } from '../../radar';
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
  /** 去「新岗位设置」 */
  onSettings?: () => void;
}

export function RadarPage({ radar, onSaved, check, onSettings }: Props) {
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  if (!radar) return <section aria-label="新岗位" className="radar"><p role="status">正在读取新岗位…</p></section>;
  const today = localDay();
  const view = radarPageView(radar, today, page);
  const onPage = view.sections.flatMap(section => section.rows);
  // 默认选中这一页的第一个；选中的不在这一页（翻页、重新查过）也回到第一个
  const selected = onPage.find(row => row.job.id === selectedId) ?? onPage[0];
  const fresh = radar.jobs.filter(job => radar.seen[job.id] === today).length;
  // 后来在「新岗位设置」里取消勾选的公司不再提
  const failed = radar.lastCheck?.companies.filter(c => c.status !== 'ok' && !radar.off?.includes(c.company)) ?? [];
  // 「今天没拉到」只在上次查是今天时这么说；更早查的写日期
  const lastDay = radar.lastCheck ? new Date(radar.lastCheck.at) : null;
  const when = !lastDay || !Number.isFinite(lastDay.getTime()) || localDay(lastDay) === today ? '今天' : `${monthDay(lastDay)}`;
  const missing = Object.entries(missingDetails(radar, today));
  const companies = checkedCompanies(radar);
  const companiesText = companies.join('、');

  async function runCheck() {
    setProgress('正在查…'); setError('');
    // 存的时候「新岗位设置」以本机现在的为准：拉全文要好几分钟，这中间可能在别的标签页改过
    const save = async (data: RadarData) => {
      const current = await readRadar();
      const { off: _stale, ...rest } = data;
      const next: RadarData = current.off ? { ...rest, off: current.off } : rest;
      await writeRadar(next);
      onSaved(next);
    };
    try {
      await check(await readRadar(), { onProgress: text => setProgress(text), save });
      setPage(1); setSelectedId(null);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '查的时候出错了，请重试。');
    } finally {
      setProgress(null);
    }
  }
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
    {view.total === 0 && !progress && <section className="paper radar-empty">{companies.length === 0
      ? <><h2>没有勾选要查的公司</h2><p>到「新岗位设置」里勾上想查的公司。</p>{onSettings && <p><button type="button" className="secondary sm" onClick={onSettings}>去新岗位设置</button></p>}</>
      : failed.length > 0
      ? <><h2>{failed.map(c => c.company).join('、')} {when}没拉到</h2><p>不是没有新岗位，是没查到：原因写在上面。{failed.some(c => c.status === 'rate-limited') ? '被限速的那家明天会再查。' : '过一会儿再点「现在查一下」试试。'}</p></>
      : radar.lastCheck
      ? <><h2>{RADAR_WINDOW_DAYS} 天内没有新发布的岗位</h2><p>过几天再来查一下。</p></>
      : <><h2>还没查过</h2><p>点「现在查一下」，插件会去 {companiesText} 的招聘网站看一遍中国大陆的岗位，再一个个拉岗位描述。每次请求之间隔几秒，第一次大约要 10 分钟。</p></>}</section>}
    {view.total > 0 && <div className="radar-split">
      <div className="paper radar-list" ref={listRef}>
        {view.sections.map(section => <section key={section.key} aria-label={section.label}>
          <h2 className="radar-group">{section.label} · {section.total} 个</h2>
          <ul>{section.rows.map(({ job, daysAgo }) => <li key={job.id}>
            <button type="button" className="radar-row" aria-current={job.id === selected?.job.id ? 'true' : undefined} onClick={() => setSelectedId(job.id)}>
              <strong>{job.title}</strong>
              <span className="radar-meta-line">{job.company}<i>·</i>{cityText(job.location)}<i>·</i>{postedText(daysAgo)}</span>
            </button>
          </li>)}</ul>
        </section>)}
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
        <p className="radar-detail-acts"><a className="link" href={selected.job.url} target="_blank" rel="noreferrer">看原帖 ↗</a></p>
      </article>}
    </div>}
  </section>;
}
