// 今日待办（v0.3 任务单 04）。规则见 docs/acceptance/v0.3/ui.md「看板的算法」：
// 大部分待办每次从岗位现算，不存；只存顺序、今天打的勾、今天跳过的、手动添加的。打勾和跳过不改岗位进度。
import type { Lang } from './common';
import { decisionCounts, progressOf, type Job } from './job';
import { groupOf, isLate, sameCompanyCount } from './progress';

export interface TodoState {
  /** done、skipped 是哪天的（本机日期 YYYY-MM-DD）。换了一天就不算了 */
  day: string;
  done: string[];
  skipped: string[];
  /** 拖动过的顺序。不在里面的排在后面 */
  order: string[];
  /** 手动添加的。打了勾，第二天去掉；没打勾的一直在 */
  manual: { id: string; text: string }[];
}
export const emptyTodos = (day: string): TodoState => ({ day, done: [], skipped: [], order: [], manual: [] });

/** 换了一天：昨天的勾和跳过都不算了，打过勾的手动待办去掉 */
export function todosOn(state: TodoState | null | undefined, today: string): TodoState {
  if (!state) return emptyTodos(today);
  if (state.day === today) return state;
  const gone = new Set(state.manual.filter((item) => state.done.includes(item.id)).map((item) => item.id));
  return { day: today, done: [], skipped: [], order: state.order.filter((id) => !gone.has(id)), manual: state.manual.filter((item) => !gone.has(item.id)) };
}

/** 按钮去哪：打开投递页、改简历、面试准备、看岗位 */
export type TodoAction = { label: string; to: 'apply' | 'tailor' | 'prep' | 'job'; jobId: string } | { label: string; to: 'submitted' };
export interface Todo { id: string; title: string; note: string; done: boolean; action?: TodoAction }

/** resumes：现在的简历原文。简历换过以后，对不上的改动不算「没决定」 */
export function todayTodos(jobs: readonly Job[], state: TodoState, resumes: Partial<Record<Lang, string>> = {}, now: string = new Date().toISOString()): Todo[] {
  const title = (job: Job) => {
    const company = job.company.trim() || '公司名待填写';
    return sameCompanyCount(jobs, job) > 1 && job.role.trim() ? `${company}，${job.role.trim()}` : company;
  };
  const newest = [...jobs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  /** 一条规则，一个岗位最多一条 */
  const rule = (key: string, hit: (job: Job) => boolean, note: (job: Job) => string, label: string, to: 'apply' | 'tailor' | 'prep') =>
    newest.filter(hit).map((job): Omit<Todo, 'done'> => ({ id: `${key}:${job.id}`, title: title(job), note: note(job), action: { label, to, jobId: job.id } }));
  const todo = (job: Job) => groupOf(job) === 'todo';
  const interviewing = (job: Job) => groupOf(job) === 'interviewing';
  const late = newest.filter((job) => isLate(job, now));
  const found: Omit<Todo, 'done'>[] = [
    ...state.manual.map((item) => ({ id: item.id, title: item.text, note: '手动添加' })),
    ...rule('fill', (job) => todo(job) && !!progressOf(job).applyOpenedAt && !progressOf(job).formDoneAt, () => '网申未完成', '继续填写', 'apply'),
    ...rule('note', (job) => interviewing(job) && !job.interviewNotes.length, () => '已进入面试，尚未添加面经', '添加面经', 'prep'),
    ...rule('tailor', (job) => todo(job) && progressOf(job).resume === 'todo' && !!job.tailoring && decisionCounts(job, resumes[job.tailoring.lang]).undecided > 0, () => '简历修改建议已生成，待确认', '改简历', 'tailor'),
    ...rule('pack', (job) => interviewing(job) && job.interviewNotes.length > 0 && !job.interviewPack, (job) => `已添加 ${job.interviewNotes.length} 篇面经，题库待生成`, '生成题库', 'prep'),
    ...rule('go', (job) => todo(job) && progressOf(job).resume !== 'todo' && !progressOf(job).applyOpenedAt && !progressOf(job).formDoneAt,
      (job) => progressOf(job).resume === 'done' ? '简历已修改，网申待填写' : '网申待填写', '填写网申', 'apply'),
    ...(late.length ? [{ id: 'late', title: late.length > 1 ? `${title(late[0]!)}等 ${late.length} 个岗位` : title(late[0]!), note: '投递满三周未回复',
      action: late.length > 1 ? { label: '查看', to: 'submitted' as const } : { label: '查看', to: 'job' as const, jobId: late[0]!.id } }] : []),
  ];
  const at = (id: string) => { const index = state.order.indexOf(id); return index < 0 ? Infinity : index; };
  return found.filter((item) => !state.skipped.includes(item.id))
    .map((item, i) => ({ item: { ...item, done: state.done.includes(item.id) }, i }))
    .sort((a, b) => (at(a.item.id) === at(b.item.id) ? a.i - b.i : at(a.item.id) - at(b.item.id)))
    .map(({ item }) => item);
}

const toggle = (ids: readonly string[], id: string, on: boolean) => on ? [...new Set([...ids, id])] : ids.filter((one) => one !== id);
export const withTodoDone = (state: TodoState, id: string, done: boolean): TodoState => ({ ...state, done: toggle(state.done, id, done) });
export const withTodoSkipped = (state: TodoState, id: string, skipped: boolean): TodoState => ({ ...state, skipped: toggle(state.skipped, id, skipped) });
/** 新加的放最上面 */
export const withTodoAdded = (state: TodoState, id: string, text: string): TodoState => ({ ...state, manual: [{ id, text }, ...state.manual], order: [id, ...state.order] });
/** 把一条挪到另一条的位置。ids 是现在列出来的顺序；今天跳过的顺序也留着 */
export function withTodoMoved(state: TodoState, ids: readonly string[], id: string, target: string): TodoState {
  const [from, to] = [ids.indexOf(id), ids.indexOf(target)];
  if (from < 0 || to < 0 || from === to) return state;
  const order = ids.toSpliced(from, 1).toSpliced(to, 0, id);
  return { ...state, order: [...order, ...state.order.filter((one) => !order.includes(one))] };
}
