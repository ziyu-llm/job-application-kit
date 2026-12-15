// 看板上的数（v0.3 任务单 04）。算法见 docs/acceptance/v0.3/ui.md「看板的算法」：日期按本机时区，一周从周一开始。
import { jobHistory, reachedStep } from './history';
import type { Job } from './job';
import { calendarDays, groupOf, LATE_DAYS, waitingFrom } from './progress';

/** 本机日期排成一列整数，隔一天差 1（不受夏令时影响）。读不出来是 null */
export function dayNumber(at: string | Date): number | null {
  const d = new Date(at);
  return Number.isFinite(d.getTime()) ? Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5 : null;
}
/** 例如 12/15 */
export function dayText(day: number): string {
  const d = new Date(day * 864e5);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}
export const monthOf = (day: number): number => new Date(day * 864e5).getUTCMonth() + 1;
/** 这一天所在那一周的周一 */
export const mondayOf = (day: number): number => day - (((day + 3) % 7) + 7) % 7;

export interface Week { /** 周一 */ monday: number; got: number; sent: number }
/** 每周新增与投递：最近几周，最后一个是本周。投递一个岗位只算一次，查不出哪天投的不算 */
export function weeklyCounts(jobs: readonly Job[], now: Date = new Date(), weeks = 8): Week[] {
  const last = mondayOf(dayNumber(now)!);
  const out = Array.from({ length: weeks }, (_, i): Week => ({ monday: last - (weeks - 1 - i) * 7, got: 0, sent: 0 }));
  const add = (at: string | undefined, key: 'got' | 'sent') => {
    const day = at ? dayNumber(at) : null;
    const week = day === null ? undefined : out.find((one) => one.monday === mondayOf(day));
    if (week) week[key]++;
  };
  for (const job of jobs) { add(job.createdAt, 'got'); add(reachedStep(job).sentAt, 'sent'); }
  return out;
}

/** 投递转化：收进来几个、投过几个、进过面试几个 */
export function funnelCounts(jobs: readonly Job[]): { total: number; submitted: number; interviewing: number } {
  const levels = jobs.map((job) => reachedStep(job).level);
  return { total: jobs.length, submitted: levels.filter((level) => level >= 1).length, interviewing: levels.filter((level) => level === 2).length };
}

/** 每日活动：哪天做了几件事。收岗位算一件；同一次操作引起的几笔记录算一件 */
export function dailyActivity(jobs: readonly Job[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const job of jobs) {
    for (const at of new Set([job.createdAt, ...jobHistory(job).map((event) => event.at)])) {
      const day = dayNumber(at);
      if (day !== null) out.set(day, (out.get(day) ?? 0) + 1);
    }
  }
  return out;
}

export interface Waiting {
  /** 已投递、等回复的一共几个 */
  total: number;
  /** 满 21 天的几个 */
  late: number;
  /** 知道哪天投的，等得短的在前 */
  rows: { job: Job; days: number }[];
}
/** 等待回复时长 */
export function waitingJobs(jobs: readonly Job[], now: Date = new Date()): Waiting {
  const waiting = jobs.filter((job) => groupOf(job) === 'submitted');
  const rows = waiting.flatMap((job) => {
    const since = waitingFrom(job); const days = since ? calendarDays(since, now.toISOString()) : null;
    return days === null ? [] : [{ job, days: Math.max(0, days) }];
  }).sort((a, b) => a.days - b.days);
  return { total: waiting.length, late: rows.filter((row) => row.days >= LATE_DAYS).length, rows };
}
