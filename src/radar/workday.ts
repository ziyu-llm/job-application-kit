// 岗位雷达：NVIDIA、Intel 的 Workday 公开招聘接口（不用登录）。见 docs/tech.md 第 8 节。
// 这里只管「请求 + 本地规则 + 14 天」，不碰存储和界面；fetch、等待、今天几号都从外面传进来，测试用存下来的样例。
import { RADAR_WINDOW_DAYS, type RadarCheckStatus, type RadarJob } from '../contracts';

/** 两次请求之间至少隔这么久：Workday 连着请求 10 次左右就 429 */
export const REQUEST_GAP_MS = 4000;
/** 每家最多翻几页（一页 20 条），防止接口排序变了一路翻到底 */
const MAX_PAGES = 6;
const PAGE_SIZE = 20;

interface FacetValue { descriptor: string; id: string; count?: number; facetParameter?: string; values?: FacetValue[] }
interface Facet { facetParameter: string; values: FacetValue[] }
interface Posting { title: string; externalPath: string; locationsText?: string; postedOn?: string; bulletFields?: string[] }
interface JobsReply { total: number; jobPostings: Posting[]; facets?: Facet[] }

export interface WorkdaySite {
  company: string;
  host: string;
  tenant: string;
  site: string;
  /** 从不带筛选的那次回复里的 facet 找出「中国大陆」的筛选条件；找不到返回 null */
  region: (facets: Facet[]) => Record<string, string[]> | null;
}

/** 在 facet 里找某一项（有的公司嵌在 locationMainGroup 下面） */
function findFacet(facets: Facet[], name: string): FacetValue[] | null {
  for (const facet of facets) {
    if (facet.facetParameter === name) return facet.values;
    for (const value of facet.values ?? []) if (value.facetParameter === name && value.values) return value.values;
  }
  return null;
}

export const WORKDAY_SITES: WorkdaySite[] = [
  {
    company: 'NVIDIA', host: 'nvidia.wd5.myworkdayjobs.com', tenant: 'nvidia', site: 'NVIDIAExternalCareerSite',
    // 有国家一级（locationHierarchy1），「China」不含香港、台湾（它们各是一项）
    region: facets => {
      const china = findFacet(facets, 'locationHierarchy1')?.find(v => v.descriptor === 'China');
      return china ? { locationHierarchy1: [china.id] } : null;
    },
  },
  {
    company: 'Intel', host: 'intel.wd1.myworkdayjobs.com', tenant: 'intel', site: 'External',
    // 没有国家这一项，只能挑出所有「PRC, 城市」和「Virtual China」地点
    region: facets => {
      const ids = (findFacet(facets, 'locations') ?? []).filter(v => /^(PRC,|Virtual China)/.test(v.descriptor)).map(v => v.id);
      return ids.length ? { locations: ids } : null;
    },
  },
];

/** 「Posted Today」「Posted 3 Days Ago」「Posted 30+ Days Ago」换成几天前；读不懂返回 null */
export function postedDaysAgo(text: string): number | null {
  const t = text.trim();
  if (/^Posted Today$/i.test(t)) return 0;
  if (/^Posted Yesterday$/i.test(t)) return 1;
  const m = /^Posted (\d+)\+? Days? Ago$/i.exec(t);
  return m ? Number(m[1]) : null;
}

// ---------- 本地规则：只删实习、不在中国大陆、管理层 ----------

/**
 * 员工类型：实习 / 学生不要（NVIDIA 的实习岗也标 Full time，所以要看员工类型，不看全职兼职）。
 * Workday 另有「Management」这一类，这里不按它删，管理层只看标题（docs/tech.md 第 8 节；按类型删不删待产品负责人定）。
 */
const DROP_SUBTYPE = /intern|student/i;
/** 标题兜底：员工类型漏标的实习 */
const INTERN_TITLE = /\bintern(ship)?\b|实习/i;
/** 管理层：总监、负责人这类带团队的。不含 manager（产品经理、项目经理不带人），交给模型判断 */
const MANAGEMENT_TITLE = /\b(director|head of|vice president|vp|chief|general manager)\b|总监|负责人|总经理/i;
/** 中国大陆的地点写法 */
const MAINLAND = /^(China|PRC)\s*,|^Virtual China\b/i;
const NOT_MAINLAND = /hong kong|taiwan|macau|香港|台湾|澳门/i;
/**
 * 「N Locations」是多地，列表里看不到具体是哪几个地方。请求时已按中国大陆筛过，至少有一个在中国大陆，所以留下。
 * 已知漏洞：「台湾 + 上海」这种多地岗位也会留下，要分清得每个岗位多请求一次详情，没做。
 */
export const MULTI_LOCATIONS = /^(\d+) Locations$/i;

export function inMainlandChina(location: string): boolean {
  const text = location.trim();
  if (MULTI_LOCATIONS.test(text)) return true;
  return MAINLAND.test(text) && !NOT_MAINLAND.test(text);
}

// ---------- 请求 ----------

export interface RadarDeps {
  fetch: typeof fetch;
  wait: (ms: number) => Promise<void>;
  /** 本机今天 YYYY-MM-DD */
  today: string;
  /** 每发一次请求前告诉界面查到哪了 */
  onProgress?: (text: string) => void;
}

/** 各种原因删掉的个数；unreadable 是发布时间读不懂的个数（没删，照样列出） */
export interface Dropped { intern: number; outside: number; management: number; old: number; unreadable: number }
export interface SiteResult { company: string; status: RadarCheckStatus; jobs: RadarJob[]; dropped: Dropped; error?: string }

class RateLimited extends Error {}

/** YYYY-MM-DD 往前推 days 天 */
export function daysBefore(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** 依次查每家。每两次请求之间隔 REQUEST_GAP_MS；遇到 429 立刻停，后面的公司也不查（不重试） */
export async function checkRadar(sites: readonly WorkdaySite[], deps: RadarDeps): Promise<SiteResult[]> {
  let sentAny = false;
  const post = async (url: string, body: unknown): Promise<JobsReply> => {
    if (sentAny) await deps.wait(REQUEST_GAP_MS);
    sentAny = true;
    const res = await deps.fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body),
    });
    if (res.status === 429) throw new RateLimited();
    if (!res.ok) throw new Error(`招聘网站返回 ${res.status}`);
    const data = await res.json() as JobsReply;
    if (!data || !Array.isArray(data.jobPostings) || typeof data.total !== 'number') throw new Error('招聘网站返回的格式变了');
    return data;
  };
  const results: SiteResult[] = [];
  let stopped = false;
  for (const site of sites) {
    const dropped: Dropped = { intern: 0, outside: 0, management: 0, old: 0, unreadable: 0 };
    if (stopped) { results.push({ company: site.company, status: 'skipped', jobs: [], dropped, error: '前面遇到请求太多，这次先不查' }); continue; }
    try {
      results.push({ company: site.company, status: 'ok', jobs: await checkSite(site, deps, post, dropped), dropped });
    } catch (problem) {
      if (problem instanceof RateLimited) {
        stopped = true;
        results.push({ company: site.company, status: 'rate-limited', jobs: [], dropped, error: '招聘网站说请求太多（429），今天先不查了' });
      } else {
        results.push({ company: site.company, status: 'failed', jobs: [], dropped, error: problem instanceof Error ? problem.message : '请求失败' });
      }
    }
  }
  return results;
}

async function checkSite(site: WorkdaySite, deps: RadarDeps, post: (url: string, body: unknown) => Promise<JobsReply>, dropped: Dropped): Promise<RadarJob[]> {
  const url = `https://${site.host}/wday/cxs/${site.tenant}/${site.site}/jobs`;
  // 第 1 次：不带筛选，只为拿到「中国大陆」和「员工类型」的筛选 id
  deps.onProgress?.(`正在查 ${site.company}…`);
  const first = await post(url, { appliedFacets: {}, limit: 1, offset: 0, searchText: '' });
  const facets = first.facets ?? [];
  const region = site.region(facets);
  const subTypes = findFacet(facets, 'workerSubType')?.filter(v => !DROP_SUBTYPE.test(v.descriptor)).map(v => v.id);
  if (!region) throw new Error('招聘网站上找不到中国大陆这一项，可能改版了');
  if (!subTypes?.length) throw new Error('招聘网站上找不到员工类型这一项，可能改版了');
  const appliedFacets = { ...region, workerSubType: subTypes };

  const jobs: RadarJob[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const offset = page * PAGE_SIZE;
    deps.onProgress?.(`正在查 ${site.company}，第 ${page + 1} 页…`);
    const reply = await post(url, { appliedFacets, limit: PAGE_SIZE, offset, searchText: '' });
    let reachedOld = false;
    for (const p of reply.jobPostings) {
      // 读不懂的发布时间照样列出（本地规则只删三种），清单上写「发布时间不明」，单独记个数
      const days = postedDaysAgo(p.postedOn ?? '');
      if (days === null) dropped.unreadable++;
      else if (days > RADAR_WINDOW_DAYS) { dropped.old++; reachedOld = true; continue; }
      if (INTERN_TITLE.test(p.title)) { dropped.intern++; continue; }
      if (!inMainlandChina(p.locationsText ?? '')) { dropped.outside++; continue; }
      if (MANAGEMENT_TITLE.test(p.title)) { dropped.management++; continue; }
      const reqId = p.bulletFields?.[0] ?? p.externalPath;
      jobs.push({
        id: `${site.company}:${reqId}`, company: site.company, title: p.title.trim(), location: (p.locationsText ?? '').trim(),
        postedOn: days === null ? null : daysBefore(deps.today, days), url: `https://${site.host}/en-US/${site.site}${p.externalPath}`,
      });
    }
    // 接口按发布时间从新到旧排，见到超过 14 天的就不用往后翻了
    if (reachedOld || offset + PAGE_SIZE >= reply.total || reply.jobPostings.length === 0) break;
  }
  return jobs;
}
