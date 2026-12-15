// 进度记录（v0.3 任务单 04）：每次换组、改完简历、填完网申、加面经、生成题库都记一笔，跟着岗位存、跟着岗位删和撤销。看板的图都从这里算。
// 以前只存最近一次的时间，所以旧岗位的记录会偏少：只用存过的日期补，补不出来的不编（docs/acceptance/v0.3/ui.md「要新存的数据」）。
import { progressOf, type Job } from './job';
import { groupOf, type JobGroup } from './progress';

export const JOB_EVENT_KINDS = ['group', 'resume', 'form', 'note', 'pack'] as const;
/** group 换组；resume 改完简历；form 填完网申；note 加面经；pack 生成题库 */
export type JobEventKind = (typeof JOB_EVENT_KINDS)[number];
export interface JobEvent {
  kind: JobEventKind;
  /** ISO 时间。同一次操作引起的几笔时间相同，例如点「填完了」同时换了组 */
  at: string;
  /** 只有 group 有。from 没有 = 记录之前就发生的，不知道从哪来 */
  from?: JobGroup;
  to?: JobGroup;
}

const keyOf = (event: JobEvent) => `${event.kind} ${event.at}`;
const unique = (events: readonly JobEvent[]) => {
  const out = new Map<string, JobEvent>();
  for (const event of events) if (!out.has(keyOf(event))) out.set(keyOf(event), event);
  return [...out.values()].sort((a, b) => a.at.localeCompare(b.at));
};

/** 一个岗位的全部记录，从早到晚。存过的记录加上能从旧日期看出来的，同一件事只算一次 */
export function jobHistory(job: Job): JobEvent[] {
  const { formDoneAt } = progressOf(job);
  return unique([
    ...(job.log ?? []),
    ...(formDoneAt ? [{ kind: 'form' as const, at: formDoneAt }] : []),
    ...(job.groupChangedAt ? [{ kind: 'group' as const, at: job.groupChangedAt, to: groupOf(job) }] : []),
    ...(job.interviewPack?.createdAt ? [{ kind: 'pack' as const, at: job.interviewPack.createdAt }] : []),
  ]);
}

/**
 * 改岗位时自动记一笔：比较改之前和改之后，有变化才加。存岗位的地方（storage 的 updateJobs）统一调，各页不用自己记。
 * 记录已经被这次改动动过（撤销时会删掉几笔）就不再加。
 */
export function recordProgress(before: Job, after: Job, now: string = new Date().toISOString()): Job {
  if (before === after || before.log !== after.log) return after;
  const events: JobEvent[] = [];
  const moved = groupOf(before) !== groupOf(after) || (!!after.groupChangedAt && before.groupChangedAt !== after.groupChangedAt);
  const at = moved && after.groupChangedAt ? after.groupChangedAt : now;
  if (moved) events.push({ kind: 'group', at, from: groupOf(before), to: groupOf(after) });
  const [old, next] = [progressOf(before), progressOf(after)];
  if (next.formDoneAt && next.formDoneAt !== old.formDoneAt) events.push({ kind: 'form', at: next.formDoneAt });
  if (next.resume === 'done' && old.resume !== 'done') events.push({ kind: 'resume', at });
  if (after.interviewNotes.some((note) => !before.interviewNotes.some((one) => one.id === note.id))) events.push({ kind: 'note', at });
  const pack = after.interviewPack?.createdAt;
  if (pack && pack !== before.interviewPack?.createdAt) events.push({ kind: 'pack', at: pack });
  // 旧日期马上要被新的盖掉，先一起记下来
  return events.length ? { ...after, log: unique([...jobHistory(before), ...events]) } : after;
}

/** 这次改动不记一笔：撤销删除面经时用，放回去的不算新加的 */
export const withoutRecording = (job: Job): Job => ({ ...job, log: [...(job.log ?? [])] });

/** 撤销一次改动：只去掉那一次加的几笔，这中间别的记录留着。before、after 是那次改动前后的岗位 */
export function withoutProgress(latest: Job, before: Job, after: Job): Job {
  const { log, ...rest } = latest;
  if (!before.log && log?.length === after.log?.length) return rest;
  const had = new Set(jobHistory(before).map(keyOf));
  const added = new Set((after.log ?? []).map(keyOf).filter((key) => !had.has(key)));
  return { ...rest, log: (log ?? []).filter((event) => !added.has(keyOf(event))) };
}

/** 到过哪一步：0 没投；1 投过；2 进过面试 */
export interface Reached { level: 0 | 1 | 2; /** 哪天投的，查不出来就没有 */ sentAt?: string }
/**
 * 按到过哪一步算，不按现在在哪一组算：投过又结束的算投过；没投就放弃的不算；移回「待投递」的当作没投。
 * 旧岗位查不出投没投过的不算。拿到 offer 的当作面试过。
 */
export function reachedStep(job: Job): Reached {
  const evidence = job.interviewNotes.length || job.stage === 'interviewing' ? 2 : progressOf(job).formDoneAt ? 1 : 0;
  const levelOf = (group: JobGroup | undefined): 0 | 1 | 2 => group === 'todo' ? 0 : group === 'submitted' ? 1 : group === 'interviewing' ? 2 : evidence;
  const moves = jobHistory(job).filter((event) => event.kind === 'group');
  const first = moves[0];
  let level = !first ? levelOf(groupOf(job)) : first.from ? levelOf(first.from) : first.to === 'ended' ? evidence : 0;
  let moved: string | undefined;
  for (const { to, at } of moves) {
    if (to === 'ended') continue;
    if (to === 'submitted' && level === 0) moved = at;
    level = levelOf(to);
    if (!level) moved = undefined;
  }
  if (job.endReason === 'offer' && groupOf(job) === 'ended') level = 2;
  const sentAt = level ? progressOf(job).formDoneAt ?? moved : undefined;
  return sentAt ? { level, sentAt } : { level };
}
