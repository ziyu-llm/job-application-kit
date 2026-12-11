// 岗位雷达：查完怎么存、清单怎么列。不碰网络和界面。
import { RADAR_WINDOW_DAYS, type RadarData, type RadarJob } from '../contracts';
import type { SiteResult } from './workday';

/**
 * 把一次检查的结果并进存着的雷达数据：
 * 查成功的公司，岗位换成这次的；没拉到的公司，留着它上次的岗位（界面另外说明这家没拉到）。
 * 这次列出来的岗位都记进「见过的」，第一次见到的日期不覆盖。
 */
export function applyCheck(before: RadarData, results: SiteResult[], at: string, today: string): RadarData {
  const refreshed = new Set(results.filter(r => r.status === 'ok').map(r => r.company));
  const jobs = [...before.jobs.filter(job => !refreshed.has(job.company)), ...results.flatMap(r => (r.status === 'ok' ? r.jobs : []))];
  const seen = { ...before.seen };
  for (const r of results) for (const job of r.jobs) seen[job.id] ??= today;
  return {
    ...before,
    seen,
    jobs,
    lastCheck: {
      at,
      companies: results.map(r => ({ company: r.company, status: r.status, found: r.jobs.length, ...(r.error ? { error: r.error } : {}) })),
    },
  };
}

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);

export interface RadarRow { job: RadarJob; daysAgo: number }

/** 清单：只列 14 天内发布的，新发布的在前 */
export function radarList(data: RadarData, today: string): RadarRow[] {
  return data.jobs
    .map(job => ({ job, daysAgo: dayNumber(today) - dayNumber(job.postedOn) }))
    .filter(row => Number.isFinite(row.daysAgo) && row.daysAgo >= 0 && row.daysAgo <= RADAR_WINDOW_DAYS)
    .sort((a, b) => a.daysAgo - b.daysAgo || a.job.company.localeCompare(b.job.company) || a.job.title.localeCompare(b.job.title));
}

const CITIES: Record<string, string> = {
  shanghai: '上海', beijing: '北京', shenzhen: '深圳', chengdu: '成都', hangzhou: '杭州', guangzhou: '广州', nanjing: '南京',
  suzhou: '苏州', wuhan: '武汉', "xi'an": '西安', xian: '西安', dalian: '大连', chongqing: '重庆', tianjin: '天津', hefei: '合肥',
  'hainan sheng': '海南', hainan: '海南', remote: '远程',
};

/** 「China, Shanghai」「PRC, Beijing」「Virtual China」「2 Locations」写成中文；不认识的城市照原文 */
export function cityText(location: string): string {
  const text = location.trim();
  const multi = /^(\d+) Locations$/i.exec(text);
  if (multi) return `${multi[1]} 个城市`;
  if (/^Virtual China$/i.test(text)) return '远程';
  const city = text.replace(/^(China|PRC)\s*,\s*/i, '');
  return CITIES[city.toLowerCase()] ?? city;
}

/** 本机今天 YYYY-MM-DD */
export function localDay(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
