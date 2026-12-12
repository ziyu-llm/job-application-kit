// 岗位雷达：NVIDIA、Intel 的 Workday 公开招聘接口（不用登录）。见 docs/tech.md 第 8 节。
// 这里只管「列表 + 本地规则 + 14 天」和「拉一个岗位的全文」；限速、429 在 check.ts。
import { RADAR_WINDOW_DAYS, type RadarJob } from '../contracts';
import { daysBefore, detailUrlOf, htmlToText, type Dropped, type RadarDeps, type RadarSite, type Send, type SiteList } from './check';
import { hasWords, INTERN_TITLE, inMainlandChina, isManagement } from './rules';
/** 每家最多翻几页（一页 20 条），防止接口排序变了一路翻到底 */
const MAX_PAGES = 6;
const PAGE_SIZE = 20;

interface FacetValue { descriptor: string; id: string; count?: number; facetParameter?: string; values?: FacetValue[] }
interface Facet { facetParameter: string; values: FacetValue[] }
interface Posting { title: string; externalPath: string; locationsText?: string; postedOn?: string; bulletFields?: string[] }
interface JobsReply { total: number; jobPostings: Posting[]; facets?: Facet[] }

export interface WorkdaySite extends RadarSite {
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

/** 一家 Workday 公司：host、tenant、site 和怎么找「中国大陆」 */
type WorkdayConfig = Pick<WorkdaySite, 'company' | 'host' | 'tenant' | 'site' | 'region'>;

function workdaySite(config: WorkdayConfig): WorkdaySite {
  return {
    ...config,
    queue: 'workday',
    list: async (send, deps, dropped) => checkSite(config, deps, send, dropped),
    detail: async (send, job) => {
      const url = detailUrlOf(job, `https://${config.host}/wday/cxs/${config.tenant}/${config.site}/`);
      const reply = await (await send(url, { headers: { Accept: 'application/json' } })).json() as { jobPostingInfo?: { jobDescription?: unknown } };
      const html = reply?.jobPostingInfo?.jobDescription;
      // 去掉标签以后没字（「<p><br></p>」，或者只剩空列表的「-」）也算没拉到：存成空的会拿去打分，以后也不再拉
      const text = typeof html === 'string' ? htmlToText(html) : '';
      if (!hasWords(text)) throw new Error('招聘网站返回的格式变了');
      return text;
    },
  };
}

export const WORKDAY_SITES: WorkdaySite[] = [
  workdaySite({
    company: 'NVIDIA', host: 'nvidia.wd5.myworkdayjobs.com', tenant: 'nvidia', site: 'NVIDIAExternalCareerSite',
    // 有国家一级（locationHierarchy1），「China」不含香港、台湾（它们各是一项）
    region: facets => {
      const china = findFacet(facets, 'locationHierarchy1')?.find(v => v.descriptor === 'China');
      return china ? { locationHierarchy1: [china.id] } : null;
    },
  }),
  workdaySite({
    company: 'Intel', host: 'intel.wd1.myworkdayjobs.com', tenant: 'intel', site: 'External',
    // 没有国家这一项，只能挑出所有「PRC, 城市」和「Virtual China」地点
    region: facets => {
      const ids = (findFacet(facets, 'locations') ?? []).filter(v => /^(PRC,|Virtual China)/.test(v.descriptor)).map(v => v.id);
      return ids.length ? { locations: ids } : null;
    },
  }),
];

/** 「Posted Today」「Posted 3 Days Ago」「Posted 30+ Days Ago」换成几天前；读不懂返回 null */
export function postedDaysAgo(text: string): number | null {
  const t = text.trim();
  if (/^Posted Today$/i.test(t)) return 0;
  if (/^Posted Yesterday$/i.test(t)) return 1;
  const m = /^Posted (\d+)\+? Days? Ago$/i.exec(t);
  return m ? Number(m[1]) : null;
}

/**
 * 员工类型：实习 / 学生不要（NVIDIA 的实习岗也标 Full time，所以要看员工类型，不看全职兼职）。
 * Workday 的「Management」这一类整类不要（2026-12-11 产品负责人定）：是招聘方自己标的管理岗，比猜标题准；
 * 只认这个类型名本身，产品经理这类不带人的岗位标的是普通员工，不受影响。标题规则照旧兜底。
 */
const DROP_SUBTYPE = /intern|student|^\s*management\s*$/i;

async function checkSite(site: WorkdayConfig, deps: RadarDeps, send: Send, dropped: Dropped): Promise<SiteList> {
  const post = async (url: string, body: unknown): Promise<JobsReply> => {
    const res = await send(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json() as JobsReply;
    if (!data || !Array.isArray(data.jobPostings) || typeof data.total !== 'number') throw new Error('招聘网站返回的格式变了');
    return data;
  };
  const url = `https://${site.host}/wday/cxs/${site.tenant}/${site.site}/jobs`;
  // 第 1 次：不带筛选，只为拿到「中国大陆」和「员工类型」的筛选 id
  deps.onProgress?.(`正在查询 ${site.company}…`);
  const first = await post(url, { appliedFacets: {}, limit: 1, offset: 0, searchText: '' });
  const facets = first.facets ?? [];
  const region = site.region(facets);
  const subTypes = findFacet(facets, 'workerSubType')?.filter(v => !DROP_SUBTYPE.test(v.descriptor)).map(v => v.id);
  if (!region) throw new Error('无法识别招聘网站的地区筛选，网站可能已改版');
  if (!subTypes?.length) throw new Error('无法识别招聘网站的岗位类型筛选，网站可能已改版');
  const appliedFacets = { ...region, workerSubType: subTypes };

  const jobs: RadarJob[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const offset = page * PAGE_SIZE;
    deps.onProgress?.(`正在查询 ${site.company}，第 ${page + 1} 页…`);
    const reply = await post(url, { appliedFacets, limit: PAGE_SIZE, offset, searchText: '' });
    let reachedOld = false;
    for (const p of reply.jobPostings) {
      // 读不懂的发布时间照样列出（本地规则只删三种），清单上写「发布时间不明」，单独记个数
      const days = postedDaysAgo(p.postedOn ?? '');
      if (days === null) dropped.unreadable++;
      else if (days > RADAR_WINDOW_DAYS) { dropped.old++; reachedOld = true; continue; }
      if (INTERN_TITLE.test(p.title)) { dropped.intern++; continue; }
      if (!inMainlandChina(p.locationsText ?? '')) { dropped.outside++; continue; }
      if (isManagement(p.title)) { dropped.management++; continue; }
      const reqId = p.bulletFields?.[0] ?? p.externalPath;
      const id = `${site.company}:${reqId}`;
      if (jobs.some(job => job.id === id)) continue; // 翻页时新岗位插进来，后一页可能重复出现上一页的
      jobs.push({
        id, company: site.company, title: p.title.trim(), location: (p.locationsText ?? '').trim(),
        postedOn: days === null ? null : daysBefore(deps.today, days), url: `https://${site.host}/en-US/${site.site}${p.externalPath}`,
        detailUrl: `https://${site.host}/wday/cxs/${site.tenant}/${site.site}${p.externalPath}`,
      });
    }
    // 接口按发布时间从新到旧排，见到超过 14 天的就不用往后翻了
    if (reachedOld || offset + PAGE_SIZE >= reply.total || reply.jobPostings.length === 0) return { jobs };
  }
  return { jobs, partial: true };
}
