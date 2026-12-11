// 「新岗位」页：岗位雷达的清单。照原型的左右分栏：左边分「今天新出现」「更早」两段、20 个一页，右边是选中的岗位。
// 任务单 07 只做骨架：不打分、右边只有公司、岗位名、城市、发布了几天和原帖链接（分数、摘要、收进来、不感兴趣在 09 / 10）。
import { useRef, useState } from 'react';
import { RADAR_WINDOW_DAYS, type RadarData } from '../../contracts';
import { applyCheck, checkRadar, cityText, localDay, pad2, postedText, radarPageView, WORKDAY_SITES, type SiteResult } from '../../radar';
import { readRadar, writeRadar } from '../../storage';

/** 真的去查：每两次请求之间隔几秒，两家查完大约半分钟 */
export type RadarCheck = (onProgress: (text: string) => void) => Promise<SiteResult[]>;
export const realRadarCheck: RadarCheck = onProgress => checkRadar(WORKDAY_SITES, {
  fetch: (input, init) => fetch(input, init),
  wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
  today: localDay(),
  onProgress,
});

const companies = WORKDAY_SITES.map(site => site.company).join('、');

function checkedAt(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const day = localDay(d) === localDay() ? '今天' : `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
  return `${day} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

interface Props {
  /** 还在读本机数据时是 undefined */
  radar?: RadarData;
  onSaved: (radar: RadarData) => void;
  check: RadarCheck;
}

export function RadarPage({ radar, onSaved, check }: Props) {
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
  const failed = radar.lastCheck?.companies.filter(c => c.status !== 'ok') ?? [];

  async function runCheck() {
    setProgress('正在查…'); setError('');
    try {
      const results = await check(text => setProgress(text));
      const next = applyCheck(await readRadar(), results, new Date().toISOString(), localDay());
      await writeRadar(next);
      onSaved(next);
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
      <p className="kicker">{companies} · 只看中国大陆 {RADAR_WINDOW_DAYS} 天内发布的 · 已去掉实习、管理层</p>
      <h1>新岗位</h1>
    </div>
    <div className="radar-meta">
      <span role="status">{progress ?? (radar.lastCheck ? <>今天 <b>{fresh}</b> 个新的 · 上次查 {checkedAt(radar.lastCheck.at)}</> : '还没查过')}</span>
      <button type="button" className="secondary sm" disabled={progress !== null} onClick={() => void runCheck()}>{progress !== null ? '正在查…' : '现在查一下'}</button>
    </div></header>
    {(error || failed.length > 0) && <div role="alert" className="note error radar-alert">
      {error && <p>{error}</p>}
      {failed.map(c => <p key={c.company}>{c.company} 这次没查到：{c.error ?? '原因不明'}。{radar.jobs.some(job => job.company === c.company) ? '下面列的是它上次查到的。' : ''}</p>)}
    </div>}
    {view.total === 0 && !progress && <section className="paper radar-empty">{radar.lastCheck
      ? <><h2>{RADAR_WINDOW_DAYS} 天内没有新发布的岗位</h2><p>过几天再来查一下。</p></>
      : <><h2>还没查过</h2><p>点「现在查一下」，插件会去 {companies} 的招聘网站看一遍中国大陆的岗位。每次请求之间隔几秒，大约要半分钟。</p></>}</section>}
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
