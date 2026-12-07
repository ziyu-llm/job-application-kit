// 「我的投递」：四组、换组、列表要用的计算，侧边栏和管理页共用（2026-11-22 产品负责人定，docs/product.md 第 3、4 节）。
// 两边都只调这里的函数，不自己算组别、计数、排序，免得两边对不上。
import { applyStepsDone, currentPackStep, progressOf, type CompanyPack, type PackStep } from './company';
import { isMatchV2, overallScore } from './match';

/** 待投递（收进来了，还没投出去）/ 已投递（网申填完了，在等消息）/ 面试中 / 已结束 */
export type PackGroup = 'todo' | 'submitted' | 'interviewing' | 'ended';
export const PACK_GROUPS: readonly PackGroup[] = ['todo', 'submitted', 'interviewing', 'ended'];
export const PACK_GROUP_LABELS: Record<PackGroup, string> = {
  todo: '待投递', submitted: '已投递', interviewing: '面试中', ended: '已结束',
};

/** 已结束的原因 */
export type EndReason = 'rejected' | 'offer' | 'withdrawn';
export const END_REASONS: readonly EndReason[] = ['rejected', 'offer', 'withdrawn'];
export const END_REASON_LABELS: Record<EndReason, string> = { rejected: '没通过', offer: '拿到 offer', withdrawn: '不投了' };

const ORDER: Record<PackGroup, number> = { todo: 0, submitted: 1, interviewing: 2, ended: 3 };

type GroupState = Pick<CompanyPack, 'group' | 'stage' | 'progress' | 'interviewNotes'>;

/**
 * 这个岗位在哪一组。存了 group 就用它；旧数据没有，按已有的记录推：
 * 旧的 stage = 'interviewing' 或收过面经 → 面试中；点过「填完了」→ 已投递；其余 → 待投递。旧数据不改。
 */
export function groupOf(pack: GroupState): PackGroup {
  if (pack.group) return pack.group;
  if (pack.stage === 'interviewing' || pack.interviewNotes.length > 0) return 'interviewing';
  if (progressOf(pack).formDoneAt) return 'submitted';
  return 'todo';
}

/**
 * 自动往前走：点「填完了」→ advanceGroup(pack, 'submitted')；收了面经或点「拿到面试了」→ advanceGroup(pack, 'interviewing')。
 * 只往前，不往回；已经在「已结束」的不动。没变化时原样返回同一个对象。
 */
export function advanceGroup<P extends GroupState & Pick<CompanyPack, 'endReason' | 'groupChangedAt'>>(
  pack: P, to: 'submitted' | 'interviewing', now: string = new Date().toISOString(),
): P {
  const current = groupOf(pack);
  if (current === 'ended' || ORDER[current] >= ORDER[to]) return pack;
  return { ...pack, group: to, groupChangedAt: now };
}

/**
 * 手动换组（进度下拉框、管理页多选批量换组）：任何一组都能选，可以往回。
 * 选「已结束」必须带原因；换到别的组时清掉原因。手动换组不动 stage（不会顺带解锁后面几步）。
 */
export function setGroup<P extends GroupState & Pick<CompanyPack, 'endReason' | 'groupChangedAt'>>(
  pack: P, group: PackGroup, endReason?: EndReason, now: string = new Date().toISOString(),
): P {
  if (group === 'ended' && !endReason) throw new Error('选「已结束」要选一个原因：没通过 / 拿到 offer / 不投了');
  const next: P = { ...pack, group, groupChangedAt: now };
  if (group === 'ended') next.endReason = endReason; else delete next.endReason;
  return next;
}

/** 点了「填完了」：记下时间，并自动进「已投递」 */
export function withFormDone<P extends GroupState & Pick<CompanyPack, 'endReason' | 'groupChangedAt'>>(pack: P, now: string = new Date().toISOString()): P {
  const done = { ...pack, progress: { ...progressOf(pack), formDoneAt: now } };
  const before = groupOf(pack);
  return before === 'ended' || ORDER[before] >= ORDER.submitted ? done : { ...done, group: 'submitted', groupChangedAt: now };
}

/** 进度下拉框里显示的文字：已结束的带原因，例如「已结束 · 没通过」 */
export function groupText(pack: GroupState & Pick<CompanyPack, 'endReason'>): string {
  const g = groupOf(pack);
  return g === 'ended' && pack.endReason ? `${PACK_GROUP_LABELS.ended} · ${END_REASON_LABELS[pack.endReason]}` : PACK_GROUP_LABELS[g];
}

// ---------- 列表 ----------

/** 匹配总分；没有分数（没导入简历、旧格式）是 null */
export function packScore(pack: Pick<CompanyPack, 'match'>): number | null {
  return isMatchV2(pack.match) ? overallScore(pack.match) : null;
}

/** 四组各有几个（首页四个数字、管理页左边目录） */
export function groupCounts(packs: readonly CompanyPack[]): Record<PackGroup, number> {
  const out: Record<PackGroup, number> = { todo: 0, submitted: 0, interviewing: 0, ended: 0 };
  for (const p of packs) out[groupOf(p)]++;
  return out;
}

export type PackSort = 'recent' | 'score';
export const PACK_SORTS: readonly PackSort[] = ['recent', 'score'];
export const PACK_SORT_LABELS: Record<PackSort, string> = { recent: '最近收的在前', score: '分数高的在前' };

const newestFirst = (a: Pick<CompanyPack, 'createdAt'>, b: Pick<CompanyPack, 'createdAt'>) => b.createdAt.localeCompare(a.createdAt);

/**
 * 一组的清单：可选只看某一组；搜索看公司名和岗位名（不分大小写、去掉首尾空格，空字符串 = 不搜）；
 * 排序：最近收的在前（createdAt），或分数高的在前（没分数的排最后，同分按最近收的）。
 */
export function filterPacks(
  packs: readonly CompanyPack[],
  opts: { group?: PackGroup; query?: string; sort?: PackSort } = {},
): CompanyPack[] {
  const q = (opts.query ?? '').trim().toLowerCase();
  const hit = packs.filter((p) =>
    (!opts.group || groupOf(p) === opts.group) &&
    (!q || p.company.toLowerCase().includes(q) || p.role.toLowerCase().includes(q)));
  return hit.sort((a, b) => {
    if (opts.sort === 'score') {
      const sa = packScore(a), sb = packScore(b);
      if (sa !== sb) return sa === null ? 1 : sb === null ? -1 : sb - sa;
    }
    return newestFirst(a, b);
  });
}

const companyKey = (name: string) => name.trim().toLowerCase();

/** 同一家公司一共收了几个岗位（公司名去空格、不分大小写比）。大于 1 时那一行标「这家共 N 个」，点了按公司名搜索 */
export function sameCompanyCount(packs: readonly CompanyPack[], pack: Pick<CompanyPack, 'company'>): number {
  const key = companyKey(pack.company);
  return packs.filter((p) => companyKey(p.company) === key).length;
}

/**
 * 「接着做」，最多三条，按这个顺序：
 * 1–2. 离投出去最近的两个：待投递里点过「我要投」的，「投递中 N/3」的 N 大的在前，同样按分数高、再按最近收的；
 * 3. 一场面经收得最少的面试：面试中里面经最少的那个，一样多按最近收的。
 * 一条都没有就是空数组（界面不显示这一块）。
 */
export function nextUp(packs: readonly CompanyPack[]): CompanyPack[] {
  const applying = packs
    .filter((p) => groupOf(p) === 'todo' && p.stage !== 'collected')
    .sort((a, b) => applyStepsDone(b) - applyStepsDone(a) || (packScore(b) ?? -1) - (packScore(a) ?? -1) || newestFirst(a, b))
    .slice(0, 2);
  const interview = packs
    .filter((p) => groupOf(p) === 'interviewing')
    .sort((a, b) => a.interviewNotes.length - b.interviewNotes.length || newestFirst(a, b))[0];
  return interview ? [...applying, interview] : applying;
}

// ---------- 管理页的网址（侧边栏「到管理页对照着改」等用） ----------

/**
 * 管理页里的位置，写在网址 # 后面：
 *   #jobs  我的投递（全部）    #jobs/<group>  某一组    #job/<packId>  某个岗位的详情
 *   #tailor/<packId>  某个岗位的改简历整页（进去就算点了「我要投」，见 withApplyStarted）
 *   #prep/<packId>  某个岗位的面试准备整页（第 4 轮：收面经、生成和查看准备包）
 *   #resume  #form  #thoughts  #deep  #key  #backup  我的资料和设置里的各页（#backup = 导出 / 导入备份，第 4 轮）
 * 侧边栏打开：browser.tabs.create({ url: browser.runtime.getURL('/manager.html') + managerHash(route) })。
 * 管理页已经开着时，hashchange 也要跟着切页。
 */
export type ManagerRoute =
  | { page: 'jobs'; group?: PackGroup }
  | { page: 'job'; packId: string }
  | { page: 'tailor'; packId: string }
  | { page: 'prep'; packId: string }
  | { page: 'resume' | 'form' | 'thoughts' | 'deep' | 'key' | 'backup' };

const SIMPLE_PAGES = ['resume', 'form', 'thoughts', 'deep', 'key', 'backup'] as const;

export function managerHash(route: ManagerRoute): string {
  switch (route.page) {
    case 'jobs': return route.group ? `#jobs/${route.group}` : '#jobs';
    case 'job': case 'tailor': case 'prep': return `#${route.page}/${encodeURIComponent(route.packId)}`;
    default: return `#${route.page}`;
  }
}

/** 读网址的 #（带不带 # 都行）。认不出来返回 null，管理页按自己的默认页打开 */
export function parseManagerHash(hash: string): ManagerRoute | null {
  const [page, rest, ...extra] = hash.replace(/^#/, '').split('/');
  if (extra.length) return null;
  if (page === 'jobs') {
    if (rest === undefined) return { page: 'jobs' };
    return (PACK_GROUPS as readonly string[]).includes(rest) ? { page: 'jobs', group: rest as PackGroup } : null;
  }
  if (page === 'job' || page === 'tailor' || page === 'prep') {
    if (!rest) return null;
    try { return { page, packId: decodeURIComponent(rest) }; } catch { return null; }
  }
  if ((SIMPLE_PAGES as readonly string[]).includes(page ?? '') && rest === undefined) return { page: page as (typeof SIMPLE_PAGES)[number] };
  return null;
}

/** 待投递的岗位停在哪一步时，列表上那句「进度」怎么说（2026-11-22 从管理页挪进来，侧边栏和管理页说法一致） */
export const PACK_STEP_STATUS: Record<PackStep, string> = {
  match: '还没开始', tailor: '该改简历了', go: '简历改好了', fill: '网申填到一半', interview: '准备面试',
};
/** 「接着做」按钮上写的动作 */
export const PACK_NEXT_ACTION: Record<PackStep, string> = {
  match: '看匹配度', tailor: '改简历', go: '去投递页', fill: '继续填网申', interview: '准备面试',
};

/**
 * 列表行、「接着做」卡片上的进度那句话。原型的说法：
 * 待投递 → 按停在哪一步（还没开始 / 该改简历了 / 简历改好了 / 网申填到一半）；
 * 已投递 → 「投了 N 天，等消息」，当天投的写「今天投的，等消息」，没有日期写「等消息」；
 * 面试中 → 「已收 N 篇面经」，一篇没有写「还没收面经」；已结束 → 结束原因。
 */
export function packStatusText(
  pack: Pick<CompanyPack, 'group' | 'stage' | 'progress' | 'interviewNotes' | 'endReason' | 'groupChangedAt'>,
  now: string = new Date().toISOString(),
): string {
  const group = groupOf(pack);
  if (group === 'ended') return pack.endReason ? END_REASON_LABELS[pack.endReason] : PACK_GROUP_LABELS.ended;
  if (group === 'interviewing') return pack.interviewNotes.length ? `已收 ${pack.interviewNotes.length} 篇面经` : '还没收面经';
  if (group === 'submitted') {
    const since = progressOf(pack).formDoneAt ?? pack.groupChangedAt;
    if (!since) return '等消息';
    // 按本机日历算天数（不是满 24 小时）：昨晚 11 点投的，今天早上算「投了 1 天」
    const day = (iso: string) => { const d = new Date(iso); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5; };
    const days = day(now) - day(since);
    if (!Number.isFinite(days)) return '等消息';
    return days <= 0 ? '今天投的，等消息' : `投了 ${days} 天，等消息`;
  }
  return PACK_STEP_STATUS[currentPackStep(pack)];
}
