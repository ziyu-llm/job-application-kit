// 岗位雷达：Apple 招聘页（中国大陆）。见 docs/tech.md 第 8 节。
// 搜索页的网页里嵌着一段 JSON（window.__staticRouterHydrationData），一页 20 条，带发布日期、团队和一段岗位摘要。
// 按最新发布排（sort=newest，2026-12-10 实测有效），翻到 14 天前就停，不用 33 页全翻。
import { RADAR_WINDOW_DAYS, type RadarJob } from '../contracts';
import type { RadarSite } from './check';
import { INTERN_TITLE, isManagement, NOT_MAINLAND } from './rules';

export const APPLE_SEARCH = 'https://jobs.apple.com/zh-cn/search?location=china-CHNC&sort=newest';
/** 最多翻几页：14 天内大约 3–5 页，排序万一失效也不会一路翻到底 */
const MAX_PAGES = 8;
/** 学生岗（实习）的团队代码 */
const STUDENT_TEAM = 'STDNT';

interface AppleResult {
  positionId: string;
  postingTitle: string;
  transformedPostingTitle?: string;
  postDateInGMT: string;
  jobSummary?: string;
  team?: { teamCode?: string; teamName?: string };
  locations?: { name?: string; city?: string }[];
}
interface AppleSearch { totalRecords: number; searchResults: AppleResult[] }

/** 找到 `window.__staticRouterHydrationData = JSON.parse("…")` 里那个带引号的字符串（逐字扫，整页约 300KB，不用大正则） */
function hydrationLiteral(html: string): string | null {
  const head = /window\.__staticRouterHydrationData\s*=\s*JSON\.parse\(\s*"/.exec(html);
  if (!head) return null;
  const start = head.index + head[0].length - 1;
  for (let i = start + 1; i < html.length; i++) {
    if (html[i] === '\\') i++;
    else if (html[i] === '"') return html.slice(start, i + 1);
  }
  return null;
}

/** 从搜索页 HTML 里拿出那段 JSON；找不到或结构不对抛错（「格式变了」） */
export function parseAppleSearch(html: string): AppleSearch {
  let search: unknown;
  try {
    const literal = hydrationLiteral(html);
    search = literal ? (JSON.parse(JSON.parse(literal) as string) as { loaderData?: { search?: unknown } }).loaderData?.search : undefined;
  } catch { search = undefined; }
  const s = search as Partial<AppleSearch> | undefined;
  if (!s || !Array.isArray(s.searchResults) || typeof s.totalRecords !== 'number') throw new Error('招聘网站返回的格式变了');
  return s as AppleSearch;
}

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
const pad2 = (n: number) => String(n).padStart(2, '0');
/** 发布时间（GMT）换成本机日期：太平洋时间晚上看到的「12 月 11 日 06:57 GMT」是本机的 12 月 10 日 */
function localDate(iso: string): string | null {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export const APPLE_SITE: RadarSite = {
  company: 'Apple',
  list: async (send, deps, dropped) => {
    const jobs: RadarJob[] = [];
    const descriptions: Record<string, string> = {};
    for (let page = 1; page <= MAX_PAGES; page++) {
      deps.onProgress?.(`正在查 Apple，第 ${page} 页…`);
      const search = parseAppleSearch(await (await send(`${APPLE_SEARCH}&page=${page}`)).text());
      let reachedOld = false;
      for (const r of search.searchResults) {
        const postedOn = localDate(r.postDateInGMT);
        const days = postedOn === null ? null : dayNumber(deps.today) - dayNumber(postedOn);
        if (days === null) dropped.unreadable++;
        else if (days > RADAR_WINDOW_DAYS) { dropped.old++; reachedOld = true; continue; }
        const title = r.postingTitle.trim();
        if (r.team?.teamCode === STUDENT_TEAM || INTERN_TITLE.test(title)) { dropped.intern++; continue; }
        const location = (r.locations ?? []).map(l => l.name || l.city || '').filter(Boolean).join(' / ');
        // 请求时已按中国大陆（china-CHNC）筛过，这里只防万一混进港澳台
        if (NOT_MAINLAND.test(location)) { dropped.outside++; continue; }
        if (isManagement(title)) { dropped.management++; continue; }
        const id = `Apple:${r.positionId}`;
        if (jobs.some(job => job.id === id)) continue; // 翻页时新岗位插进来，后一页可能重复出现上一页的
        jobs.push({
          id, company: 'Apple', title, location, postedOn,
          url: `https://jobs.apple.com/zh-cn/details/${encodeURIComponent(r.positionId)}${r.transformedPostingTitle ? `/${encodeURIComponent(r.transformedPostingTitle)}` : ''}`,
        });
        // 列表里带的摘要先当岗位描述用（没有任职要求；够不够用见 docs/tech.md 第 8 节）
        if (r.jobSummary?.trim()) descriptions[id] = r.jobSummary.trim();
      }
      // 按最新发布排，见到超过 14 天的就不用往后翻了
      if (reachedOld || page * 20 >= search.totalRecords || search.searchResults.length === 0) break;
    }
    return { jobs, descriptions };
  },
};
