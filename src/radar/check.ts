// 岗位雷达：怎么请求（限速、429）、一家家查列表、一个个拉岗位描述全文。几家公司共用，不碰存储和界面。
// fetch、等待、今天几号都从外面传进来，测试用存下来的样例。见 docs/tech.md 第 8 节「限速」。
import type { RadarCheckStatus, RadarJob } from '../contracts';

/** 两次请求之间至少隔这么久：Workday 连着请求 10 次左右就 429 */
export const REQUEST_GAP_MS = 4000;
/** 拉一个岗位描述大约几秒（间隔加网络，2026-12-11 实测 5 秒左右），只用来估「还要约几分钟」 */
const SECONDS_PER_DETAIL = 5;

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
export const noneDropped = (): Dropped => ({ intern: 0, outside: 0, management: 0, old: 0, unreadable: 0 });

export interface SiteResult {
  company: string;
  status: RadarCheckStatus;
  jobs: RadarJob[];
  dropped: Dropped;
  error?: string;
  /** 翻到页数上限还没翻完 14 天：jobs 只是最新的一部分 */
  partial?: boolean;
}

/** 招聘网站说请求太多 */
export class RateLimited extends Error {}

/** 发一次请求：和上一次请求至少隔 REQUEST_GAP_MS；429 抛 RateLimited（不重试）；其他不是 200 的抛错 */
export type Send = (url: string, init?: RequestInit) => Promise<Response>;

/** 一队请求共用一个 send，保证不管列表还是全文，两次请求之间都隔开 */
export function makeSend(deps: Pick<RadarDeps, 'fetch' | 'wait'>): Send {
  let sentAny = false;
  return async (url, init) => {
    if (sentAny) await deps.wait(REQUEST_GAP_MS);
    sentAny = true;
    const res = await deps.fetch(url, init);
    if (res.status === 429) throw new RateLimited();
    if (!res.ok) throw new Error(`招聘网站返回 ${res.status}`);
    return res;
  };
}

/** partial：翻到页数上限还没翻完 14 天 */
export interface SiteList { jobs: RadarJob[]; partial?: boolean }

/** 拉全文只请求这家招聘网站自己的地址。地址存在本机，也可能来自导入的备份，发请求前都要核对 */
export function detailUrlOf(job: RadarJob, prefix: string): string {
  if (!job.detailUrl) throw new Error('没有全文地址');
  const url = new URL(job.detailUrl).href;
  if (!url.startsWith(prefix)) throw new Error('全文地址不是这家招聘网站的');
  return url;
}

/** 一家公司的招聘网站 */
export interface RadarSite {
  company: string;
  /** 排哪一队。同一队的公司共用请求间隔、一家家来；不同的队同时进行（任务单 16）。NVIDIA 和 Intel 用同一家招聘系统，排一队 */
  queue: string;
  /** 查列表：返回过了本地规则、14 天内发布的岗位；删掉的个数记进 dropped */
  list: (send: Send, deps: RadarDeps, dropped: Dropped) => Promise<SiteList>;
  /** 拉一个岗位的描述全文（纯文字），地址是 job.detailUrl */
  detail?: (send: Send, job: RadarJob) => Promise<string>;
}

export const RATE_LIMITED_TEXT = '招聘网站限制了访问频率，请明天再查询';
export const PARTIAL_TEXT = '近 14 天发布的岗位较多，本次只查到最新的一部分';
export const BLOCKED_TODAY_TEXT = '招聘网站限制了访问频率，请明天再查询';

/**
 * 查每家的列表，结果按 sites 的顺序。同一队的一家家查，两次请求之间隔 REQUEST_GAP_MS；不同的队同时查。
 * 遇到 429：这一家立刻停，不重试；别的公司照常查（各家是不同的网站）。
 * blocked 里记着今天遇到过 429 的公司，这次一个请求也不发。
 * 刚遇到 429 就叫 onRateLimited（调用方马上存）：别家还要查好几分钟，等都查完再存的话，中途关掉页面就忘了。
 */
export async function checkRadar(sites: readonly RadarSite[], deps: RadarDeps, opts: { sends?: Sends; blocked?: Record<string, string>; onRateLimited?: (company: string) => Promise<void> | void } = {}): Promise<SiteResult[]> {
  const sends = opts.sends ?? makeSends(deps);
  const results = new Map<string, SiteResult>();
  await eachQueue(sites, async site => {
    const result = await checkOne(site, sends(site.queue), deps, opts.blocked);
    results.set(site.company, result);
    if (result.status === 'rate-limited') await opts.onRateLimited?.(site.company);
  });
  return sites.map(site => results.get(site.company)!);
}

/** 每一队一个 send：列表和全文两步都用同一个，队里不管做哪一步都隔开 */
export type Sends = (queue: string) => Send;
export function makeSends(deps: Pick<RadarDeps, 'fetch' | 'wait'>): Sends {
  const sends = new Map<string, Send>();
  return queue => {
    const send = sends.get(queue) ?? makeSend(deps);
    sends.set(queue, send);
    return send;
  };
}

/** 同一队的公司一家做完再做下一家，不同的队同时做 */
async function eachQueue(sites: readonly RadarSite[], work: (site: RadarSite) => Promise<void>): Promise<void> {
  await Promise.all([...new Set(sites.map(site => site.queue))].map(async queue => {
    for (const site of sites) if (site.queue === queue) await work(site);
  }));
}

async function checkOne(site: RadarSite, send: Send, deps: RadarDeps, blocked?: Record<string, string>): Promise<SiteResult> {
  const { company } = site;
  const dropped = noneDropped();
  if (blocked?.[company] === deps.today) return { company, status: 'rate-limited', jobs: [], dropped, error: BLOCKED_TODAY_TEXT };
  try {
    const { jobs, partial } = await site.list(send, deps, dropped);
    return { company, status: 'ok', jobs, dropped, ...(partial ? { partial, error: PARTIAL_TEXT } : {}) };
  } catch (problem) {
    if (problem instanceof RateLimited) return { company, status: 'rate-limited', jobs: [], dropped, error: RATE_LIMITED_TEXT };
    return { company, status: 'failed', jobs: [], dropped, error: problem instanceof Error ? problem.message : '请求失败' };
  }
}

/** 一家公司这次拉全文的结果 */
export interface DetailOutcome { fetched: number; failed: number; rateLimited: boolean }

/**
 * 一个个拉岗位描述全文（只拉传进来的这些：调用方已经挑好「通过规则、14 天内、还没拉过」的）。
 * 每拉到一个就交给 onDetail（调用方马上存，页面关了也不白拉）。
 * 遇到 429：这一家剩下的不拉了（留到第二天），交给 onRateLimited；别家照常。单个岗位出错（例如岗位刚下线）跳过，接着拉下一个。
 */
export async function fetchDetails(
  sites: readonly RadarSite[], jobs: readonly RadarJob[], deps: RadarDeps,
  hooks: { sends?: Sends; onDetail: (jobId: string, text: string) => Promise<void> | void; onRateLimited?: (company: string) => Promise<void> | void },
): Promise<Record<string, DetailOutcome>> {
  const sends = hooks.sends ?? makeSends(deps);
  const outcome: Record<string, DetailOutcome> = {};
  const total = jobs.length;
  let done = 0;
  /** 每一队还剩几个：队是同时走的，还要多久看最长的那队 */
  const waiting = new Map<string, number>();
  for (const site of sites) waiting.set(site.queue, (waiting.get(site.queue) ?? 0) + (site.detail ? jobs.filter(job => job.company === site.company).length : 0));
  const finished = (site: RadarSite, n: number) => { done += n; waiting.set(site.queue, waiting.get(site.queue)! - n); };
  const progress = () => {
    const left = Math.ceil((Math.max(0, ...waiting.values()) * SECONDS_PER_DETAIL) / 60);
    deps.onProgress?.(`正在获取岗位描述 ${done} / ${total}${left > 0 ? `，约剩 ${left} 分钟` : ''}…`);
  };
  await eachQueue(sites, async site => {
    const mine = jobs.filter(job => job.company === site.company);
    if (!site.detail || !mine.length) return;
    const result: DetailOutcome = { fetched: 0, failed: 0, rateLimited: false };
    outcome[site.company] = result;
    for (const [i, job] of mine.entries()) {
      progress();
      let text: string;
      try {
        text = await site.detail(sends(site.queue), job);
      } catch (problem) {
        if (problem instanceof RateLimited) {
          result.rateLimited = true;
          finished(site, mine.length - i);
          await hooks.onRateLimited?.(site.company);
          break;
        }
        result.failed++;
        finished(site, 1);
        continue;
      }
      result.fetched++;
      finished(site, 1);
      await hooks.onDetail(job.id, text);
    }
  });
  return outcome;
}

/** YYYY-MM-DD 往前推 days 天 */
export function daysBefore(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** 招聘网站给的 HTML 描述转成纯文字：段落、列表、换行保留成换行，其余标签去掉 */
export function htmlToText(html: string): string {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#43': '+' };
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|ul|ol|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (all, name: string) => {
      if (entities[name.toLowerCase()]) return entities[name.toLowerCase()]!;
      const code = name.startsWith('#x') || name.startsWith('#X') ? parseInt(name.slice(2), 16) : name.startsWith('#') ? Number(name.slice(1)) : NaN;
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
