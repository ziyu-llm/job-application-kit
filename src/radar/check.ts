// 岗位雷达：怎么请求（限速、429）、一家家查列表、一个个拉岗位描述全文。几家公司共用，不碰存储和界面。
// fetch、等待、今天几号都从外面传进来，测试用存下来的样例。见 docs/tech.md 第 8 节「限速」。
import type { RadarCheckStatus, RadarJob } from '../contracts';

/** 两次请求之间至少隔这么久：Workday 连着请求 10 次左右就 429 */
export const REQUEST_GAP_MS = 4000;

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
  /** 列表里已经带了描述的（Apple）：岗位 id → 描述，不用另外拉 */
  descriptions?: Record<string, string>;
}

/** 招聘网站说请求太多 */
export class RateLimited extends Error {}

/** 发一次请求：和上一次请求至少隔 REQUEST_GAP_MS；429 抛 RateLimited（不重试）；其他不是 200 的抛错 */
export type Send = (url: string, init?: RequestInit) => Promise<Response>;

/** 一次检查里所有请求共用一个 send，保证不管哪家、列表还是全文，两次请求之间都隔开 */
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

/** 一家公司的招聘网站 */
export interface RadarSite {
  company: string;
  /** 查列表：返回过了本地规则、14 天内发布的岗位；删掉的个数记进 dropped */
  list: (send: Send, deps: RadarDeps, dropped: Dropped) => Promise<{ jobs: RadarJob[]; descriptions?: Record<string, string> }>;
  /** 拉一个岗位的描述全文（纯文字）。列表里已经带描述的公司不写这一项 */
  detail?: (send: Send, job: RadarJob) => Promise<string>;
}

export const RATE_LIMITED_TEXT = '招聘网站说请求太多（429），今天先不查这家了，明天再查';
export const BLOCKED_TODAY_TEXT = '今天已经遇到过请求太多（429），明天再查这家';

/**
 * 依次查每家的列表。两次请求之间隔 REQUEST_GAP_MS。
 * 遇到 429：这一家立刻停，不重试；别的公司照常查（各家是不同的网站）。
 * blocked 里记着今天遇到过 429 的公司，这次一个请求也不发。
 */
export async function checkRadar(sites: readonly RadarSite[], deps: RadarDeps, opts: { send?: Send; blocked?: Record<string, string> } = {}): Promise<SiteResult[]> {
  const send = opts.send ?? makeSend(deps);
  const results: SiteResult[] = [];
  for (const site of sites) {
    const dropped = noneDropped();
    if (opts.blocked?.[site.company] === deps.today) {
      results.push({ company: site.company, status: 'rate-limited', jobs: [], dropped, error: BLOCKED_TODAY_TEXT });
      continue;
    }
    try {
      const { jobs, descriptions } = await site.list(send, deps, dropped);
      results.push({ company: site.company, status: 'ok', jobs, dropped, ...(descriptions ? { descriptions } : {}) });
    } catch (problem) {
      if (problem instanceof RateLimited) results.push({ company: site.company, status: 'rate-limited', jobs: [], dropped, error: RATE_LIMITED_TEXT });
      else results.push({ company: site.company, status: 'failed', jobs: [], dropped, error: problem instanceof Error ? problem.message : '请求失败' });
    }
  }
  return results;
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
  hooks: { send?: Send; onDetail: (jobId: string, text: string) => Promise<void> | void; onRateLimited?: (company: string) => Promise<void> | void },
): Promise<Record<string, DetailOutcome>> {
  const send = hooks.send ?? makeSend(deps);
  const outcome: Record<string, DetailOutcome> = {};
  const total = jobs.length;
  let done = 0;
  for (const site of sites) {
    const mine = jobs.filter(job => job.company === site.company);
    if (!site.detail || !mine.length) continue;
    const result: DetailOutcome = { fetched: 0, failed: 0, rateLimited: false };
    outcome[site.company] = result;
    for (const job of mine) {
      done++;
      const left = Math.ceil(((total - done) * REQUEST_GAP_MS) / 60_000);
      deps.onProgress?.(`正在拉岗位描述 ${done} / ${total}（${site.company}）${left > 0 ? `，还要约 ${left} 分钟` : ''}…`);
      try {
        const text = await site.detail(send, job);
        result.fetched++;
        await hooks.onDetail(job.id, text);
      } catch (problem) {
        if (problem instanceof RateLimited) {
          result.rateLimited = true;
          await hooks.onRateLimited?.(site.company);
          done += mine.length - mine.indexOf(job) - 1;
          break;
        }
        result.failed++;
      }
    }
  }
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
