// 「我的投递」：四组、换组、列表要用的计算，侧边栏和管理页共用（2026-11-22 产品负责人定，docs/product.md 第 3、4 节）。
// 两边都只调这里的函数，不自己算组别、计数、排序，免得两边对不上。
import type { Lang } from './common';
import { applyStepsDone, currentJobStep, progressOf, type Job, type JobStep } from './job';
import { isMatchV2, overallScore } from './match';

/** 待投递（尚未投递）/ 已投递（等待回复）/ 面试中 / 已结束 */
export type JobGroup = 'todo' | 'submitted' | 'interviewing' | 'ended';
export const JOB_GROUPS: readonly JobGroup[] = ['todo', 'submitted', 'interviewing', 'ended'];
export const JOB_GROUP_LABELS: Record<JobGroup, string> = {
  todo: '待投递', submitted: '已投递', interviewing: '面试中', ended: '已结束',
};

/** 已结束的原因 */
export type EndReason = 'rejected' | 'offer' | 'withdrawn';
export const END_REASONS: readonly EndReason[] = ['rejected', 'offer', 'withdrawn'];
export const END_REASON_LABELS: Record<EndReason, string> = { rejected: '没通过', offer: '拿到 offer', withdrawn: '不投了' };

const ORDER: Record<JobGroup, number> = { todo: 0, submitted: 1, interviewing: 2, ended: 3 };

type GroupState = Pick<Job, 'group' | 'stage' | 'progress' | 'interviewNotes'>;

/**
 * 这个岗位在哪一组。存了 group 就用它；旧数据没有，按已有的记录推：
 * 旧的 stage = 'interviewing' 或收过面经 → 面试中；点过「填完了」→ 已投递；其余 → 待投递。旧数据不改。
 */
export function groupOf(job: GroupState): JobGroup {
  if (job.group) return job.group;
  if (job.stage === 'interviewing' || job.interviewNotes.length > 0) return 'interviewing';
  if (progressOf(job).formDoneAt) return 'submitted';
  return 'todo';
}

/**
 * 自动往前走：点「填完了」→ advanceGroup(job, 'submitted')；收了面经或点「拿到面试了」→ advanceGroup(job, 'interviewing')。
 * 只往前，不往回；已经在「已结束」的不动。没变化时原样返回同一个对象。
 */
export function advanceGroup<P extends GroupState & Pick<Job, 'endReason' | 'groupChangedAt'>>(
  job: P, to: 'submitted' | 'interviewing', now: string = new Date().toISOString(),
): P {
  const current = groupOf(job);
  if (current === 'ended' || ORDER[current] >= ORDER[to]) return job;
  return { ...job, group: to, groupChangedAt: now };
}

/**
 * 手动改投递进度（拖动、「…」菜单、旧侧边栏的下拉框）：任何一组都能选，可以往回。
 * 选「已结束」必须带原因；换到别的组时清掉原因。手动换组不动 stage（不会顺带解锁后面几步）。
 */
export function setGroup<P extends GroupState & Pick<Job, 'endReason' | 'groupChangedAt'>>(
  job: P, group: JobGroup, endReason?: EndReason, now: string = new Date().toISOString(),
): P {
  if (group === 'ended' && !endReason) throw new Error('选「已结束」要选一个原因：没通过 / 拿到 offer / 不投了');
  const next: P = { ...job, group, groupChangedAt: now };
  if (group === 'ended') next.endReason = endReason; else delete next.endReason;
  return next;
}

/** 点了「填完了」：记下时间，并自动进「已投递」 */
export function withFormDone<P extends GroupState & Pick<Job, 'endReason' | 'groupChangedAt'>>(job: P, now: string = new Date().toISOString()): P {
  const done = { ...job, progress: { ...progressOf(job), formDoneAt: now } };
  const before = groupOf(job);
  return before === 'ended' || ORDER[before] >= ORDER.submitted ? done : { ...done, group: 'submitted', groupChangedAt: now };
}

/** 进度下拉框里显示的文字：已结束的带原因，例如「已结束 · 没通过」 */
export function groupText(job: GroupState & Pick<Job, 'endReason'>): string {
  const g = groupOf(job);
  return g === 'ended' && job.endReason ? `${JOB_GROUP_LABELS.ended} · ${END_REASON_LABELS[job.endReason]}` : JOB_GROUP_LABELS[g];
}

// ---------- 列表 ----------

/** 匹配总分；没有分数（没导入简历、旧格式）是 null */
export function jobScore(job: Pick<Job, 'match'>): number | null {
  return isMatchV2(job.match) ? overallScore(job.match) : null;
}

/** 四种投递进度各有几个 */
export function groupCounts(jobs: readonly Job[]): Record<JobGroup, number> {
  const out: Record<JobGroup, number> = { todo: 0, submitted: 0, interviewing: 0, ended: 0 };
  for (const p of jobs) out[groupOf(p)]++;
  return out;
}

export type JobSort = 'recent' | 'score' | 'waiting';
export const JOB_SORTS: readonly JobSort[] = ['recent', 'score', 'waiting'];
export const JOB_SORT_LABELS: Record<JobSort, string> = { recent: '默认排序', score: '匹配度从高到低', waiting: '等待时间从长到短' };

/** 从什么时候开始等：已投递从投出去那天算，其余从投递进度最近一次变化算，没变过从收进来算 */
const waitingSince = (job: Pick<Job, 'group' | 'stage' | 'progress' | 'interviewNotes' | 'groupChangedAt' | 'createdAt'>) =>
  (groupOf(job) === 'submitted' ? progressOf(job).formDoneAt : undefined) ?? job.groupChangedAt ?? job.createdAt;

/** 隔了几个本机日历天（不是满 24 小时）：昨晚 11 点到今天早上算 1 天。日期读不出来是 null */
export function calendarDays(since: string, now: string = new Date().toISOString()): number | null {
  const day = (iso: string) => { const d = new Date(iso); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5; };
  const days = day(now) - day(since);
  return Number.isFinite(days) ? days : null;
}

/** 哪天投的：点「填完了」的时间，没点过就用移到「已投递」的时间 */
export const submittedAt = (job: Pick<Job, 'progress' | 'groupChangedAt'>) => progressOf(job).formDoneAt ?? job.groupChangedAt;

/** 从哪天开始等回复：投出去以后又换过组（例如从「面试中」移回来），从最近那次算 */
export const waitingFrom = (job: Pick<Job, 'progress' | 'groupChangedAt'>): string | undefined =>
  [progressOf(job).formDoneAt, job.groupChangedAt].filter((at): at is string => !!at).sort().at(-1);

/** 投出去满 21 天还没变化：卡片上标橙色 */
export const LATE_DAYS = 21;
export function isLate(job: Pick<Job, 'group' | 'stage' | 'progress' | 'interviewNotes' | 'groupChangedAt'>, now?: string): boolean {
  const since = waitingFrom(job);
  return groupOf(job) === 'submitted' && !!since && (calendarDays(since, now) ?? 0) >= LATE_DAYS;
}

const newestFirst = (a: Pick<Job, 'createdAt'>, b: Pick<Job, 'createdAt'>) => b.createdAt.localeCompare(a.createdAt);

/**
 * 一组的清单：可选只看某一组；搜索看公司名和岗位名（不分大小写、去掉首尾空格，空字符串 = 不搜）；
 * 排序：最近收的在前（createdAt）；分数高的在前（没分数的排最后，同分按最近收的）；等得久的在前。
 */
export function filterJobs(
  jobs: readonly Job[],
  opts: { group?: JobGroup; query?: string; sort?: JobSort } = {},
): Job[] {
  const q = (opts.query ?? '').trim().toLowerCase();
  const hit = jobs.filter((p) =>
    (!opts.group || groupOf(p) === opts.group) &&
    (!q || p.company.toLowerCase().includes(q) || p.role.toLowerCase().includes(q)));
  return hit.sort((a, b) => {
    if (opts.sort === 'score') {
      const sa = jobScore(a), sb = jobScore(b);
      if (sa !== sb) return sa === null ? 1 : sb === null ? -1 : sb - sa;
    }
    if (opts.sort === 'waiting') return waitingSince(a).localeCompare(waitingSince(b)) || newestFirst(a, b);
    return newestFirst(a, b);
  });
}

const companyKey = (name: string) => name.trim().toLowerCase();

/** 同一家公司一共收了几个岗位（公司名去空格、不分大小写比）。大于 1 时那一行标「同公司 N 个」，点了按公司名搜索 */
export function sameCompanyCount(jobs: readonly Job[], job: Pick<Job, 'company'>): number {
  const key = companyKey(job.company);
  return jobs.filter((p) => companyKey(p.company) === key).length;
}

/**
 * 「待办事项」，最多三条，按这个顺序：
 * 1–2. 离投出去最近的两个：待投递里点过「我要投」的，「投递中 N/3」的 N 大的在前，同样按分数高、再按最近收的；
 * 3. 一场面经收得最少的面试：面试中里面经最少的那个，一样多按最近收的。
 * 一条都没有就是空数组（界面不显示这一块）。
 */
export function nextUp(jobs: readonly Job[]): Job[] {
  const applying = jobs
    .filter((p) => groupOf(p) === 'todo' && p.stage !== 'collected')
    .sort((a, b) => applyStepsDone(b) - applyStepsDone(a) || (jobScore(b) ?? -1) - (jobScore(a) ?? -1) || newestFirst(a, b))
    .slice(0, 2);
  const interview = jobs
    .filter((p) => groupOf(p) === 'interviewing')
    .sort((a, b) => a.interviewNotes.length - b.interviewNotes.length || newestFirst(a, b))[0];
  return interview ? [...applying, interview] : applying;
}

// ---------- 管理页的网址（侧边栏「在管理页对照修改」等用） ----------

/**
 * 管理页里的位置，写在网址 # 后面：
 *   #board  看板（默认首页）
 *   #jobs  我的投递（全部）    #jobs/<group>  某一组    #job/<jobId>  某个岗位的详情
 *   #tailor/<jobId>  某个岗位的改简历整页（进去就算点了「我要投」，见 withApplyStarted）
 *   #prep/<jobId>  某个岗位的面试准备整页（第 4 轮：收面经、生成和查看准备包）    #prep  先选岗位（v0.3）
 *   #resume  #form  #thoughts  #deep  #key  #backup  我的资料和设置里的各页（#backup = 导出 / 导入备份，第 4 轮）
 *   #radar  新岗位（岗位雷达）    #radar/<新岗位 id>  直接打开那一个（v0.3）    #radar-settings  设置里的「新岗位设置」：查哪几家（v0.2 任务单 08）
 * 侧边栏打开：browser.tabs.create({ url: browser.runtime.getURL('/manager.html') + managerHash(route) })。
 * 管理页已经开着时，hashchange 也要跟着切页。
 */
export type ManagerRoute =
  | { page: 'jobs'; group?: JobGroup }
  | { page: 'job'; jobId: string }
  | { page: 'tailor'; jobId: string }
  /** 不带岗位：左边目录「面试准备」进来的 */
  | { page: 'prep'; jobId?: string }
  /** lang：直接打开中文版或英文版 */
  | { page: 'resume'; lang?: Lang }
  /** radarId：直接打开某个新岗位 */
  | { page: 'radar'; radarId?: string }
  | { page: 'board' | 'radar-settings' | 'form' | 'thoughts' | 'deep' | 'key' | 'backup' };

const SIMPLE_PAGES = ['board', 'radar-settings', 'resume', 'form', 'thoughts', 'deep', 'key', 'backup'] as const;

export function managerHash(route: ManagerRoute): string {
  switch (route.page) {
    case 'jobs': return route.group ? `#jobs/${route.group}` : '#jobs';
    case 'prep': return route.jobId ? `#prep/${encodeURIComponent(route.jobId)}` : '#prep';
    case 'job': case 'tailor': return `#${route.page}/${encodeURIComponent(route.jobId)}`;
    case 'radar': return route.radarId ? `#radar/${encodeURIComponent(route.radarId)}` : '#radar';
    case 'resume': return route.lang ? `#resume/${route.lang}` : '#resume';
    default: return `#${route.page}`;
  }
}

/** 读网址的 #（带不带 # 都行）。认不出来返回 null，管理页按自己的默认页打开 */
export function parseManagerHash(hash: string): ManagerRoute | null {
  const [page, rest, ...extra] = hash.replace(/^#/, '').split('/');
  if (extra.length) return null;
  if (page === 'jobs') {
    if (rest === undefined) return { page: 'jobs' };
    return (JOB_GROUPS as readonly string[]).includes(rest) ? { page: 'jobs', group: rest as JobGroup } : null;
  }
  if (page === 'job' || page === 'tailor' || page === 'prep') {
    if (page === 'prep' && rest === undefined) return { page };
    if (!rest) return null;
    try { return { page, jobId: decodeURIComponent(rest) }; } catch { return null; }
  }
  if (page === 'radar') {
    if (rest === undefined) return { page };
    try { return rest ? { page, radarId: decodeURIComponent(rest) } : null; } catch { return null; }
  }
  if (page === 'resume' && (rest === 'zh' || rest === 'en')) return { page, lang: rest };
  if ((SIMPLE_PAGES as readonly string[]).includes(page ?? '') && rest === undefined) return { page: page as (typeof SIMPLE_PAGES)[number] };
  return null;
}

/** 待投递的岗位停在哪一步时，列表上那句「进度」怎么说（2026-11-22 从管理页挪进来，侧边栏和管理页说法一致） */
export const JOB_STEP_STATUS: Record<JobStep, string> = {
  match: '未开始', tailor: '待改简历', go: '简历已修改', fill: '网申未完成', interview: '准备面试',
};
/** 「待办事项」按钮上写的动作 */
export const JOB_NEXT_ACTION: Record<JobStep, string> = {
  match: '看匹配度', tailor: '改简历', go: '去投递页', fill: '继续填网申', interview: '准备面试',
};

/**
 * 列表行、「待办事项」卡片上的进度那句话。原型的说法：
 * 待投递 → 按停在哪一步（未开始 / 待改简历 / 简历已修改 / 网申未完成）；
 * 已投递 → 「已投第 N 天」（当天算第 1 天），没有日期写「等待回复」；
 * 面试中 → 「已添加 N 篇面经」，一篇没有写「未添加面经」；已结束 → 结束原因。
 */
export function jobStatusText(
  job: Pick<Job, 'group' | 'stage' | 'progress' | 'interviewNotes' | 'endReason' | 'groupChangedAt'>,
  now: string = new Date().toISOString(),
): string {
  const group = groupOf(job);
  if (group === 'ended') return job.endReason ? END_REASON_LABELS[job.endReason] : JOB_GROUP_LABELS.ended;
  if (group === 'interviewing') return job.interviewNotes.length ? `已添加 ${job.interviewNotes.length} 篇面经` : '未添加面经';
  if (group === 'submitted') {
    const since = submittedAt(job);
    if (!since) return '等待回复';
    const days = calendarDays(since, now);
    return days === null ? '等待回复' : `已投第 ${Math.max(days, 0) + 1} 天`;
  }
  return JOB_STEP_STATUS[currentJobStep(job)];
}
