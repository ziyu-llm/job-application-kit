import type { Job } from '../contracts';

export function newestJobsFirst(jobs: Job[]): Job[] {
  const time = (job: Job) => Date.parse(job.createdAt) || 0;
  return [...jobs].sort((a, b) => time(b) - time(a));
}

/** 忽略 JD 排版空白和全半角差异；URL 必须完全相同。空选区不参与查重。 */
export function findDuplicateJob(jobs: Job[], jd: { url?: string; text: string }): Job | undefined {
  const normalize = (text: string) => text.normalize('NFKC').replace(/\s+/gu, '');
  const text = normalize(jd.text);
  if (!text || !jd.url) return undefined;
  return jobs.find(job => {
    const previous = normalize(job.jd.text);
    return job.jd.url === jd.url && !!previous && (previous.includes(text) || text.includes(previous));
  });
}

/** 只用来记来源的参数：同一个岗位从不同地方点进来，网址就差在这些 */
const TRACKING = /^(?:utm_\w+|gh_src|source|src|ref|referrer|refId|trackingId|trk|spm|from|lever-source|share\w*)$/i;
/** 网址去掉来源参数和开头的语言（Workday 的 /en-US/）。# 后面只有像 #/job/123 这样当网址用的才留（Moka 的岗位编号就在那里） */
export function pageKey(url: string): string {
  try {
    const u = new URL(url);
    const query = [...u.searchParams].filter(([name]) => !TRACKING.test(name)).map(one => one.join('=')).sort().join('&');
    const route = /^#!?\//.test(u.hash) ? u.hash.split('?')[0]!.replace(/\/+$/, '') : '';
    return `${u.host.replace(/^www\./, '')}${u.pathname.replace(/^\/[a-z]{2}-[A-Z]{2}(?=\/)/, '').replace(/\/+$/, '')}?${query}${route}`;
  } catch { return url; }
}
/**
 * 是不是同一份岗位描述：一份包含另一份，或者绝大部分的行一样（网站改过几个字、用户改过取回来的内容）。
 * 门槛不能低：同一家公司的几个岗位，公司介绍、福利、通用要求常常一字不差
 */
export function sameJd(a: string, b: string, share = .85): boolean {
  const lines = (text: string) => text.split('\n').map(line => line.normalize('NFKC').replace(/\s+/gu, '')).filter(Boolean);
  const [left, right] = [lines(a), lines(b)];
  const [one, two] = [left.join(''), right.join('')];
  if (!one || !two) return false;
  if (one.includes(two) || two.includes(one)) return true;
  const [few, many] = one.length < two.length ? [left, new Set(right)] : [right, new Set(left)];
  const size = (list: string[]) => list.reduce((sum, line) => sum + line.length, 0);
  return size(few.filter(line => many.has(line))) >= size(few) * share;
}
/** 这段文字说的是不是这个岗位。用户改过描述的，和原先收进来的那份也比一下 */
export const isJdOf = (job: Job, text: string) => sameJd(job.jd.text, text) || (!!job.jdRead && sameJd(job.jdRead, text));
/**
 * 这一页的岗位收过没有。网址一样、描述却是另一份的不算：有的网站点哪个岗位网址都不变。
 * 描述取不准时（jd 是 null）先找选中的那段是哪个，没选中就给最近收的
 */
export function collectedOn(jobs: readonly Job[], page: { url: string; jd: string | null; picked?: string | null }): Job | undefined {
  const key = pageKey(page.url);
  const here = newestJobsFirst(jobs.filter(job => !!job.jd.url && pageKey(job.jd.url) === key));
  if (page.jd !== null) return here.find(job => isJdOf(job, page.jd!));
  return (page.picked ? here.find(job => isJdOf(job, page.picked!)) : undefined) ?? here[0];
}
