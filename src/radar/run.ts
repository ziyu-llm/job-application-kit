// 岗位雷达：一次完整的「查一下」= 查各家列表 → 存 → 一个个拉还没拉过的岗位描述全文，每拉到一个就存。
import type { RadarData } from '../contracts';
import { APPLE_SITE } from './apple';
import { checkRadar, fetchDetails, makeSends, type RadarDeps, type RadarSite } from './check';
import { applyCheck, detailTodo, withBlocked, withDetail } from './radar';
import { WORKDAY_SITES } from './workday';

/** 雷达查的公司（第一批），顺序和 RADAR_COMPANIES 一致 */
export const RADAR_SITES: RadarSite[] = [...WORKDAY_SITES, APPLE_SITE];

/** 「新岗位设置」里勾着的公司 */
export const enabledSites = (data: RadarData, sites: readonly RadarSite[] = RADAR_SITES) => sites.filter(site => !data.off?.includes(site.company));

/**
 * 跑一次。save 每次数据有变化都会被叫（列表遇到 429 时、查完列表时各一次，之后每拉到一个全文一次），页面中途关掉也不白拉。
 * 同一队的公司共用请求间隔，不同的队同时进行（RadarSite.queue）；遇到 429 的那家今天不再请求（列表和全文都是），别家照常。
 */
export async function runRadar(before: RadarData, deps: RadarDeps, save: (data: RadarData) => Promise<void>,
  opts: { sites?: readonly RadarSite[]; now?: () => string } = {}): Promise<RadarData> {
  const sites = enabledSites(before, opts.sites);
  const sends = makeSends(deps);
  let data = before;
  const onRateLimited = async (company: string) => { data = withBlocked(data, company, deps.today); await save(data); };
  const results = await checkRadar(sites, deps, { sends, blocked: before.blocked, onRateLimited });
  data = applyCheck(data, results, (opts.now ?? (() => new Date().toISOString()))(), deps.today);
  await save(data);
  await fetchDetails(sites, detailTodo(data, deps.today), deps, {
    sends,
    onDetail: async (id, text) => { data = withDetail(data, id, text); await save(data); },
    onRateLimited,
  });
  return data;
}
