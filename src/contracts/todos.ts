// 今日待办：全部由用户自己添加，不自动列（2026-12-15 产品负责人定）。看进度去「我的投递」。
// 两种：从「我的投递」加进来的岗位，直接写的一句话。岗位的说明和按钮每次按岗位现在的进度算，不存。打勾不改岗位进度。
import { currentJobStep, type Job } from './job';
import { groupOf, jobStatusText, sameCompanyCount } from './progress';

/** 有 jobId 的是岗位，text 是加的时候的公司名；没有的是自己写的一句话 */
export interface TodoItem { id: string; text: string; jobId?: string }
export interface TodoState {
  /** done 是哪天的（本机日期 YYYY-MM-DD） */
  day: string;
  done: string[];
  /** 以前「今日跳过」用的，现在不再写；旧数据里有的当天照样不显示 */
  skipped: string[];
  /** 排列顺序。以前自动列的待办也可能在里面，不用管 */
  order: string[];
  /** 添加的。打了勾，第二天去掉；没打勾的一直在 */
  manual: TodoItem[];
}
export const emptyTodos = (day: string): TodoState => ({ day, done: [], skipped: [], order: [], manual: [] });

/** 换了一天：昨天打过勾的去掉，没做完的留着 */
export function todosOn(state: TodoState | null | undefined, today: string): TodoState {
  if (!state) return emptyTodos(today);
  if (state.day === today) return state;
  const manual = state.manual.filter((item) => !state.done.includes(item.id));
  return { day: today, done: [], skipped: [], order: state.order.filter((id) => manual.some((item) => item.id === id)), manual };
}

/** 按钮去哪：打开投递页、改简历、面试准备、看岗位 */
export interface TodoAction { label: string; to: 'apply' | 'tailor' | 'prep' | 'job'; jobId: string }
/** note 空着的是自己写的一句话 */
export interface Todo { id: string; title: string; note: string; done: boolean; action?: TodoAction }

/** 这个岗位现在该做哪一步 */
function nextAction(job: Job): Omit<TodoAction, 'jobId'> {
  const group = groupOf(job);
  if (group === 'interviewing') return { label: !job.interviewNotes.length ? '添加面经' : job.interviewPack ? '准备面试' : '生成题库', to: 'prep' };
  if (group === 'todo') switch (currentJobStep(job)) {
    case 'tailor': return { label: '改简历', to: 'tailor' };
    case 'go': return { label: '填写网申', to: 'apply' };
    case 'fill': return { label: '继续填写', to: 'apply' };
  }
  // 还没开始的也先看岗位：匹配度低时，那里会先问一句再往下走
  return { label: '查看', to: 'job' };
}

/** 岗位删掉了就不列；撤销删除后又会出来 */
export function todayTodos(jobs: readonly Job[], state: TodoState, now: string = new Date().toISOString()): Todo[] {
  const found = state.manual.flatMap((item): Todo[] => {
    const base = { id: item.id, done: state.done.includes(item.id) };
    if (state.skipped.includes(item.id)) return [];
    if (!item.jobId) return [{ ...base, title: item.text, note: '' }];
    const job = jobs.find((one) => one.id === item.jobId);
    if (!job) return [];
    const company = job.company.trim() || '公司名待填写';
    const title = sameCompanyCount(jobs, job) > 1 && job.role.trim() ? `${company}，${job.role.trim()}` : company;
    return [{ ...base, title, note: jobStatusText(job, now), action: { ...nextAction(job), jobId: job.id } }];
  });
  const at = (id: string) => { const index = state.order.indexOf(id); return index < 0 ? Infinity : index; };
  return found.map((item, i) => ({ item, i }))
    .sort((a, b) => (at(a.item.id) === at(b.item.id) ? a.i - b.i : at(a.item.id) - at(b.item.id)))
    .map(({ item }) => item);
}

const without = (ids: readonly string[], id: string) => ids.filter((one) => one !== id);
export const withTodoDone = (state: TodoState, id: string, done: boolean): TodoState => ({ ...state, done: done ? [...without(state.done, id), id] : without(state.done, id) });
/** 新加的放最上面；已经在里面的不重复加 */
export const withTodoAdded = (state: TodoState, item: TodoItem): TodoState => state.manual.some((one) => one.id === item.id) ? state
  : { ...state, done: without(state.done, item.id), skipped: without(state.skipped, item.id), manual: [item, ...state.manual], order: [item.id, ...without(state.order, item.id)] };
/** 去掉一条。勾和顺序留到第二天再清，撤销时能回到原样 */
export const withTodoRemoved = (state: TodoState, id: string): TodoState => ({ ...state, manual: state.manual.filter((item) => item.id !== id) });
/** 撤销去掉：放回原来的位置 */
export const withTodoRestored = (state: TodoState, item: TodoItem, index: number): TodoState =>
  state.manual.some((one) => one.id === item.id) ? state : { ...state, manual: state.manual.toSpliced(index, 0, item) };
/** 一个岗位最多一条 */
export const jobTodo = (job: Pick<Job, 'id' | 'company'>): TodoItem => ({ id: `job:${job.id}`, text: job.company, jobId: job.id });
/** 把一条挪到另一条的位置。ids 是现在列出来的顺序 */
export function withTodoMoved(state: TodoState, ids: readonly string[], id: string, target: string): TodoState {
  const [from, to] = [ids.indexOf(id), ids.indexOf(target)];
  if (from < 0 || to < 0 || from === to) return state;
  const order = ids.toSpliced(from, 1).toSpliced(to, 0, id);
  return { ...state, order: [...order, ...state.order.filter((one) => !order.includes(one))] };
}
