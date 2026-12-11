// 「新岗位」页：岗位雷达的清单（任务单 07：只做「现在查一下」和一张简单清单，不打分、不做右边详情）。
import { useState } from 'react';
import { RADAR_WINDOW_DAYS, type RadarData } from '../../contracts';
import { applyCheck, checkRadar, cityText, localDay, pad2, postedText, radarList, WORKDAY_SITES, type SiteResult } from '../../radar';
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
  if (!radar) return <section aria-label="新岗位" className="radar"><p role="status">正在读取新岗位…</p></section>;
  const rows = radarList(radar, localDay());
  const failed = radar.lastCheck?.companies.filter(c => c.status !== 'ok') ?? [];

  async function runCheck() {
    setProgress('正在查…'); setError('');
    try {
      const results = await check(text => setProgress(text));
      const next = applyCheck(await readRadar(), results, new Date().toISOString(), localDay());
      await writeRadar(next);
      onSaved(next);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '查的时候出错了，请重试。');
    } finally {
      setProgress(null);
    }
  }

  return <section aria-label="新岗位" className="radar">
    <header className="page-head jobs-head"><div>
      <h1>新岗位 <span className="display-count">{rows.length}</span></h1>
      <p className="mg-lead">{companies} 在中国大陆 {RADAR_WINDOW_DAYS} 天内发布的岗位，已去掉实习、管理层和不在中国大陆的。
        {radar.lastCheck ? ` 上次查：${checkedAt(radar.lastCheck.at)}。` : ''}</p>
    </div>
    <div className="radar-tools">
      <button type="button" disabled={progress !== null} onClick={() => void runCheck()}>{progress !== null ? '正在查…' : '现在查一下'}</button>
      <p className="caption">每次请求之间隔几秒，查完大约要半分钟。</p>
    </div></header>
    {progress && <p role="status" className="note">{progress}</p>}
    {(error || failed.length > 0) && <div role="alert" className="note error">
      {error && <p>{error}</p>}
      {failed.map(c => <p key={c.company}>{c.company} 这次没查到：{c.error ?? '原因不明'}。{radar.jobs.some(job => job.company === c.company) ? '下面列的是它上次查到的。' : ''}</p>)}
    </div>}
    {rows.length === 0 && !progress && <div className="paper empty">{radar.lastCheck
      ? <><h2>{RADAR_WINDOW_DAYS} 天内没有新发布的岗位</h2><p>过几天再来查一下。</p></>
      : <><h2>还没查过</h2><p>点「现在查一下」，插件会去 {companies} 的招聘网站看一遍中国大陆的岗位。</p></>}</div>}
    {rows.length > 0 && <ul className="paper job-rows radar-rows">{rows.map(({ job, daysAgo }) => <li className="radar-row" key={job.id}>
      <a className="radar-title" data-col="title" href={job.url} target="_blank" rel="noreferrer">{job.title}</a>
      <span className="radar-company" data-col="company">{job.company}</span>
      <span className="caption" data-col="city" title={job.location}>{cityText(job.location)}</span>
      <span className="caption radar-days" data-col="days">{postedText(daysAgo)}</span>
    </li>)}</ul>}
  </section>;
}
