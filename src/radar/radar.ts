// 岗位雷达：查完怎么存、清单怎么列。不碰网络和界面。
import { RADAR_WINDOW_DAYS, type RadarData, type RadarJob } from '../contracts';
import { MULTI_LOCATIONS, type SiteResult } from './workday';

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

/** daysAgo 是 null：发布时间读不懂 */
export interface RadarRow { job: RadarJob; daysAgo: number | null }

/** 清单：只列 14 天内发布的，新发布的在前；发布时间读不懂的也列，放最后 */
export function radarList(data: RadarData, today: string): RadarRow[] {
  const order = (row: RadarRow) => row.daysAgo ?? Infinity;
  return data.jobs
    .map(job => ({ job, daysAgo: job.postedOn === null ? null : dayNumber(today) - dayNumber(job.postedOn) }))
    .filter(row => row.daysAgo === null || (Number.isFinite(row.daysAgo) && row.daysAgo >= 0 && row.daysAgo <= RADAR_WINDOW_DAYS))
    .sort((a, b) => order(a) - order(b) || a.job.company.localeCompare(b.job.company) || a.job.title.localeCompare(b.job.title));
}

/** 清单上「发布了几天」那一格 */
export function postedText(daysAgo: number | null): string {
  if (daysAgo === null) return '发布时间不明';
  return daysAgo === 0 ? '今天发布' : `${daysAgo} 天前发布`;
}

/** 清单一页放几个 */
export const RADAR_PAGE_SIZE = 20;

export interface RadarSection {
  key: 'today' | 'earlier';
  /** 段落标题，例如「今天新出现」 */
  label: string;
  /** 这一段一共几个（不是这一页的个数） */
  total: number;
  /** 这一页里属于这一段的 */
  rows: RadarRow[];
}

export interface RadarPageView {
  sections: RadarSection[];
  /** 从 1 数；超出范围时收回到最后一页 */
  page: number;
  pageCount: number;
  total: number;
}

/**
 * 清单分两段、分页：「今天新出现」= 今天这次检查第一次见到的岗位（见过的记录里第一次见到的日期是今天），
 * 其余是「更早（14 天内发布的）」。每段里按发布时间从新到旧（radarList 的顺序）。
 * 两段接在一起每 20 个一页，一页里只出现这一页有的段。
 */
export function radarPageView(data: RadarData, today: string, page: number, size: number = RADAR_PAGE_SIZE): RadarPageView {
  const rows = radarList(data, today);
  const fresh = rows.filter(row => data.seen[row.job.id] === today);
  const earlier = rows.filter(row => data.seen[row.job.id] !== today);
  const ordered = [...fresh, ...earlier];
  const pageCount = Math.max(1, Math.ceil(ordered.length / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pageCount);
  const slice = new Set(ordered.slice((current - 1) * size, current * size));
  const sections: RadarSection[] = [
    { key: 'today' as const, label: '今天新出现', total: fresh.length, rows: fresh.filter(row => slice.has(row)) },
    { key: 'earlier' as const, label: `更早（${RADAR_WINDOW_DAYS} 天内发布的）`, total: earlier.length, rows: earlier.filter(row => slice.has(row)) },
  ].filter(section => section.rows.length > 0);
  return { sections, page: current, pageCount, total: ordered.length };
}

const CITIES: Record<string, string> = {
  shanghai: '上海', beijing: '北京', shenzhen: '深圳', chengdu: '成都', hangzhou: '杭州', guangzhou: '广州', nanjing: '南京',
  suzhou: '苏州', wuhan: '武汉', "xi'an": '西安', xian: '西安', dalian: '大连', chongqing: '重庆', tianjin: '天津', hefei: '合肥',
  'hainan sheng': '海南', hainan: '海南', remote: '远程',
};

/** 「China, Shanghai」「PRC, Beijing」「Virtual China」「2 Locations」写成中文；不认识的城市照原文 */
export function cityText(location: string): string {
  const text = location.trim();
  const multi = MULTI_LOCATIONS.exec(text);
  if (multi) return `${multi[1]} 个城市`;
  if (/^Virtual China$/i.test(text)) return '远程';
  const city = text.replace(/^(China|PRC)\s*,\s*/i, '');
  return CITIES[city.toLowerCase()] ?? city;
}

export const pad2 = (n: number) => String(n).padStart(2, '0');

/** 本机今天 YYYY-MM-DD */
export function localDay(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}
