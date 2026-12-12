// 岗位雷达：查完怎么存、清单怎么列。不碰网络和界面。
import { radarPassed, radarTotal, RADAR_WINDOW_DAYS, type RadarData, type RadarJob } from '../contracts';
import type { SiteResult } from './check';
import { MULTI_LOCATIONS } from './rules';

/**
 * 把一次检查的结果并进存着的雷达数据：
 * 查成功的公司，岗位换成这次的；没拉到的公司，留着它上次的岗位（界面另外说明这家没拉到）。
 * 这次列出来的岗位都记进「见过的」，第一次见到的日期不覆盖。
 * 遇到 429 的公司记下今天的日期（今天不再请求它）。
 * 最后删掉过了 14 天的岗位和它们的全文（pruneRadar）。
 */
export function applyCheck(before: RadarData, results: SiteResult[], at: string, today: string): RadarData {
  const refreshed = new Set(results.filter(r => r.status === 'ok').map(r => r.company));
  const jobs = [...before.jobs.filter(job => !refreshed.has(job.company)), ...results.flatMap(r => (r.status === 'ok' ? r.jobs : []))];
  const seen = { ...before.seen };
  for (const r of results) for (const job of r.jobs) seen[job.id] ??= today;
  // 只留今天的 429 记录：昨天被限速的公司今天照常查
  const blocked = Object.fromEntries(Object.entries(before.blocked ?? {}).filter(([, day]) => day === today));
  for (const r of results) if (r.status === 'rate-limited') blocked[r.company] = today;
  const details = { ...before.details };
  return pruneRadar({
    ...before,
    seen,
    jobs,
    details,
    blocked,
    lastCheck: {
      at,
      companies: results.map(r => ({ company: r.company, status: r.status, found: r.jobs.length, ...(r.error ? { error: r.error } : {}) })),
    },
  }, today);
}

/** 删掉发布超过 14 天的岗位（发布时间不明的留着），全文和分数只留还在的岗位的：别让本机数据越积越多 */
export function pruneRadar(data: RadarData, today: string): RadarData {
  const jobs = data.jobs.filter(job => job.postedOn === null || dayNumber(today) - dayNumber(job.postedOn) <= RADAR_WINDOW_DAYS);
  const ids = new Set(jobs.map(job => job.id));
  const keep = <T>(record: Record<string, T> | undefined) => Object.fromEntries(Object.entries(record ?? {}).filter(([id]) => ids.has(id)));
  const details = keep(data.details);
  return { ...data, jobs, details, ...(data.scores ? { scores: keep(data.scores) } : {}) };
}

/** 要拉全文的岗位：清单上列着的（通过规则、14 天内、公司勾着）、有全文地址、还没拉过、这家今天没遇到 429 */
export function detailTodo(data: RadarData, today: string): RadarJob[] {
  return radarList(data, today).map(row => row.job)
    .filter(job => job.detailUrl && data.details?.[job.id] === undefined && data.blocked?.[job.company] !== today);
}

/** 存一个岗位的全文 */
export const withDetail = (data: RadarData, jobId: string, text: string): RadarData => ({ ...data, details: { ...data.details, [jobId]: text } });
/** 记下这家今天遇到 429 */
export const withBlocked = (data: RadarData, company: string, today: string): RadarData => ({ ...data, blocked: { ...data.blocked, [company]: today } });

/** 清单上列着、但全文还没拉到的岗位数，按公司 */
export function missingDetails(data: RadarData, today: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { job } of radarList(data, today)) if (job.detailUrl && data.details?.[job.id] === undefined) out[job.company] = (out[job.company] ?? 0) + 1;
  return out;
}

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);

/** daysAgo 是 null：发布时间读不懂。score：总分（打过分的才有，任务单 09） */
export interface RadarRow { job: RadarJob; daysAgo: number | null; score?: number }

/** 清单：只列 14 天内发布的、「新岗位设置」里勾着的公司的，新发布的在前；发布时间读不懂的也列，放最后 */
export function radarList(data: RadarData, today: string): RadarRow[] {
  const order = (row: RadarRow) => row.daysAgo ?? Infinity;
  const off = new Set(data.off ?? []);
  return data.jobs
    .filter(job => !off.has(job.company))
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
  /** 显示的（判断通过的）一共几个 */
  total: number;
  /** 今天新出现、判过但没通过、所以没显示的个数（任务单 09：「另有 N 个今天新出现的岗位没有显示」） */
  hiddenToday: number;
  /** 清单上还没打分的个数（全文没拉到、等打分、格式不对等重来的都算），不显示 */
  unscored: number;
}

/**
 * 清单只显示判断通过的岗位（跟 AI 沾边、应届能投，任务单 09），分两段、分页：
 * 「今天新出现」= 今天这次检查第一次见到的岗位（见过的记录里第一次见到的日期是今天），其余是「更早（14 天内发布的）」。
 * 每段里按总分从高到低；一样高的按发布时间从新到旧（radarList 的顺序）。
 * 两段接在一起每 20 个一页，一页里只出现这一页有的段。
 */
export function radarPageView(data: RadarData, today: string, page: number, size: number = RADAR_PAGE_SIZE): RadarPageView {
  const all = radarList(data, today);
  const scored = all.filter(row => data.scores?.[row.job.id]);
  const rows: RadarRow[] = scored.filter(row => radarPassed(data.scores![row.job.id]!))
    .map(row => ({ ...row, score: radarTotal(data.scores![row.job.id]!) }));
  const byScore = (list: RadarRow[]) => list.map((row, i) => ({ row, i })).sort((a, b) => b.row.score! - a.row.score! || a.i - b.i).map(x => x.row);
  const fresh = byScore(rows.filter(row => data.seen[row.job.id] === today));
  const earlier = byScore(rows.filter(row => data.seen[row.job.id] !== today));
  const ordered = [...fresh, ...earlier];
  const pageCount = Math.max(1, Math.ceil(ordered.length / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pageCount);
  const slice = new Set(ordered.slice((current - 1) * size, current * size));
  const sections: RadarSection[] = [
    { key: 'today' as const, label: '今天新出现', total: fresh.length, rows: fresh.filter(row => slice.has(row)) },
    { key: 'earlier' as const, label: `更早（${RADAR_WINDOW_DAYS} 天内发布的）`, total: earlier.length, rows: earlier.filter(row => slice.has(row)) },
  ].filter(section => section.rows.length > 0);
  const hiddenToday = scored.filter(row => data.seen[row.job.id] === today && !radarPassed(data.scores![row.job.id]!)).length;
  return { sections, page: current, pageCount, total: ordered.length, hiddenToday, unscored: all.length - scored.length };
}

const CITIES: Record<string, string> = {
  shanghai: '上海', beijing: '北京', shenzhen: '深圳', chengdu: '成都', hangzhou: '杭州', guangzhou: '广州', nanjing: '南京',
  suzhou: '苏州', wuhan: '武汉', "xi'an": '西安', xian: '西安', dalian: '大连', chongqing: '重庆', tianjin: '天津', hefei: '合肥',
  'hainan sheng': '海南', hainan: '海南', remote: '远程', "xi’an-cn": '西安',
};

/** 「China, Shanghai」「PRC, Beijing」「Virtual China」「2 Locations」写成中文；不认识的城市照原文 */
export function cityText(location: string): string {
  const text = location.trim();
  const multi = MULTI_LOCATIONS.exec(text);
  if (multi) return `${multi[1]} 个城市`;
  if (/^Virtual China$/i.test(text)) return '远程';
  // Apple 写中文：「上海」「上海都会区」「中国内地」，多地用「 / 」隔开
  if (text.includes(' / ')) return [...new Set(text.split(' / ').map(cityText))].join('、');
  const city = text.replace(/^(China|PRC)\s*,\s*/i, '').replace(/(都会区|都市区)$/, '');
  return CITIES[city.toLowerCase()] ?? city;
}

export const pad2 = (n: number) => String(n).padStart(2, '0');

/** 本机今天 YYYY-MM-DD */
export function localDay(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}
