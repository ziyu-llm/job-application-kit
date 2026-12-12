// 岗位雷达：查完怎么存、清单怎么列。不碰网络和界面。
import { RADAR_CATEGORIES, radarPassed, radarTotal, RADAR_WINDOW_DAYS, type Job, type RadarCategory, type RadarData, type RadarJob } from '../contracts';
import type { SiteResult } from './check';
import { hasWords, MULTI_LOCATIONS } from './rules';

/**
 * 把一次检查的结果并进存着的雷达数据：
 * 查成功的公司，岗位换成这次的；没翻完的（partial），上次查到、这次没翻到的也留着；没拉到的公司，留着它上次的岗位（界面另外说明这家没拉到）。
 * 这次列出来的岗位都记进「见过的」，第一次见到的日期不覆盖。
 * 遇到 429 的公司记下今天的日期（今天不再请求它）。
 * 最后删掉过了 14 天的岗位和它们的全文（pruneRadar）。
 */
export function applyCheck(before: RadarData, results: SiteResult[], at: string, today: string): RadarData {
  const refreshed = new Set(results.filter(r => r.status === 'ok').map(r => r.company));
  const partial = new Set(results.filter(r => r.partial).map(r => r.company));
  const found = new Set(results.flatMap(r => r.jobs.map(job => job.id)));
  const jobs = [...before.jobs.filter(job => !refreshed.has(job.company) || (partial.has(job.company) && !found.has(job.id))), ...results.flatMap(r => (r.status === 'ok' ? r.jobs : []))];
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
  // 同一个岗位只留一条：重复的存进去，导出的备份自己都导不回来
  const unique = [...new Map(data.jobs.map(job => [job.id, job])).values()];
  const jobs = unique.filter(job => job.postedOn === null || dayNumber(today) - dayNumber(job.postedOn) <= RADAR_WINDOW_DAYS);
  const ids = new Set(jobs.map(job => job.id));
  const keep = <T>(record: Record<string, T> | undefined) => Object.fromEntries(Object.entries(record ?? {}).filter(([id]) => ids.has(id)));
  const details = keep(data.details);
  return { ...data, jobs, details, ...(data.scores ? { scores: keep(data.scores) } : {}), ...(data.scoreProblems ? { scoreProblems: keep(data.scoreProblems) } : {}) };
}

/** 拉到全文没有。存着空白的、只有符号的当没拉到，下次重新拉 */
export const hasDetail = (data: RadarData, jobId: string): boolean => hasWords(data.details?.[jobId]);

/** 要拉全文的岗位：清单上列着的（通过规则、14 天内、公司勾着）、有全文地址、还没拉过、这家今天没遇到 429 */
export function detailTodo(data: RadarData, today: string): RadarJob[] {
  return radarList(data, today).map(row => row.job)
    .filter(job => job.detailUrl && !hasDetail(data, job.id) && data.blocked?.[job.company] !== today);
}

/** 存一个岗位的全文。以前没有全文却打过分的（早先存过空的去打分），分数是瞎打的，删掉重打 */
export function withDetail(data: RadarData, jobId: string, text: string): RadarData {
  const next = { ...data, details: { ...data.details, [jobId]: text } };
  if (hasDetail(data, jobId) || !data.scores?.[jobId]) return next;
  const { [jobId]: _blind, ...scores } = data.scores;
  return { ...next, scores };
}
/** 记下这家今天遇到 429 */
export const withBlocked = (data: RadarData, company: string, today: string): RadarData => ({ ...data, blocked: { ...data.blocked, [company]: today } });

/** 清单上列着、但全文还没拉到的岗位数，按公司 */
export function missingDetails(data: RadarData, today: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { job } of radarList(data, today)) if (job.detailUrl && !hasDetail(data, job.id)) out[job.company] = (out[job.company] ?? 0) + 1;
  return out;
}

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);

/** daysAgo 是 null：发布时间读不懂。score：总分（打过分的才有，任务单 09） */
export interface RadarRow { job: RadarJob; daysAgo: number | null; score?: number }

/** 清单：只列 14 天内发布的、「新岗位设置」里勾着的公司的、没点过「不感兴趣」的，新发布的在前；发布时间读不懂的也列，放最后 */
export function radarList(data: RadarData, today: string): RadarRow[] {
  const dismissed = new Set(data.dismissed ?? []);
  return listWithDismissed(data, today).filter(row => !dismissed.has(row.job.id));
}

function listWithDismissed(data: RadarData, today: string): RadarRow[] {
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

/** 今天是它能显示的最后一天（第 14 天）：清单上标「明天起不再显示」 */
export const expiresTomorrow = (daysAgo: number | null): boolean => daysAgo === RADAR_WINDOW_DAYS;

/** 网址去掉 ? 和 # 后面的部分、结尾的斜杠 */
const bareUrl = (url: string) => url.replace(/[?#].*$/, '').replace(/\/+$/, '');

/** 这个雷达岗位收进来过没有：「我的投递」里有没有同一个网址的岗位（从雷达收的、在网页上用侧边栏收的都算） */
export function collectedFrom(radarJob: Pick<RadarJob, 'url'>, jobs: readonly Job[]): Job | undefined {
  const url = bareUrl(radarJob.url);
  return jobs.find(job => job.jd.url !== undefined && bareUrl(job.jd.url) === url);
}

/** 点「不感兴趣」 */
export const withDismissed = (data: RadarData, jobId: string): RadarData =>
  (data.dismissed?.includes(jobId) ? data : { ...data, dismissed: [...(data.dismissed ?? []), jobId] });

const isPassed = (data: RadarData) => (row: RadarRow) => !!data.scores?.[row.job.id] && radarPassed(data.scores[row.job.id]!);

/** 侧边栏首页「今天有 N 个新岗位」的 N：今天新出现、判断通过、没点「不感兴趣」的。收进来的也算，和「新岗位」页「今天新出现 · N 个」是同一个数 */
export function newJobCount(data: RadarData, today: string): number {
  return radarList(data, today).filter(isPassed(data)).filter(row => data.seen[row.job.id] === today).length;
}

/**
 * 「新岗位」页顶上那一句：
 * never 还没查过；not-today 今天还没查；new 今天有新的；pending 还有岗位没打分；
 * nothing-to-see 今天有新出现的，但没通过或点了不感兴趣；unknown 有公司没拉到、或者没翻完 14 天，不能说没有；none 今天没有新的。
 */
export type TodayStatus = { kind: 'never' | 'not-today' | 'pending' | 'nothing-to-see' | 'unknown' | 'none' } | { kind: 'new'; count: number };

export function todayStatus(data: RadarData, today: string): TodayStatus {
  if (!data.lastCheck) return { kind: 'never' };
  const fresh = radarList(data, today).filter(row => data.seen[row.job.id] === today);
  const count = fresh.filter(isPassed(data)).length;
  if (count > 0) return { kind: 'new', count };
  if (localDay(new Date(data.lastCheck.at)) !== today) return { kind: 'not-today' };
  if (radarList(data, today).some(row => !data.scores?.[row.job.id])) return { kind: 'pending' };
  if (data.lastCheck.companies.some(c => (c.status !== 'ok' || c.error) && !data.off?.includes(c.company))) return { kind: 'unknown' };
  if (listWithDismissed(data, today).some(row => data.seen[row.job.id] === today)) return { kind: 'nothing-to-see' };
  return { kind: 'none' };
}

/** 清单一页放几个 */
export const RADAR_PAGE_SIZE = 20;

/** 筛选按钮：全部，或者一个岗位类别（任务单 10）。只换着看，不动数据 */
export type RadarFilter = 'all' | RadarCategory;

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
  /** 现在这个筛选下的全部岗位，按显示的顺序，不分页 */
  rows: RadarRow[];
  /** 从 1 数；超出范围时收回到最后一页 */
  page: number;
  pageCount: number;
  /** 现在这个筛选下一共几个（判断通过的、没点过不感兴趣的） */
  total: number;
  /** 筛选按钮上的个数，不跟着筛选变 */
  counts: Record<RadarFilter, number>;
  /** 判断通过、但点了「不感兴趣」所以不显示的个数 */
  dismissed: number;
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
export function radarPageView(data: RadarData, today: string, page: number, { filter = 'all', size = RADAR_PAGE_SIZE }: { filter?: RadarFilter; size?: number } = {}): RadarPageView {
  const all = radarList(data, today);
  const scored = all.filter(row => data.scores?.[row.job.id]);
  const passed = scored.filter(isPassed(data));
  const inCategory = (category: RadarCategory) => passed.filter(row => data.scores![row.job.id]!.category === category);
  const rows: RadarRow[] = (filter === 'all' ? passed : inCategory(filter))
    .map(row => ({ ...row, score: radarTotal(data.scores![row.job.id]!) }));
  const counts = { all: passed.length, ...Object.fromEntries(RADAR_CATEGORIES.map(c => [c, inCategory(c).length])) } as Record<RadarFilter, number>;
  const dismissed = listWithDismissed(data, today).filter(isPassed(data)).length - passed.length;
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
  return { sections, rows: ordered, page: current, pageCount, total: ordered.length, counts, dismissed, hiddenToday, unscored: all.length - scored.length };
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
