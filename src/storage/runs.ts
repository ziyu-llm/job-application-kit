// 后台生成的公共部分：谁在跑、出了什么错都记在 session 里，主页面和浮窗都看得到。
// 关掉浮窗、网页跳走不影响后台；后台真被 Chrome 停掉时，锁会自动放开，读的时候就知道是断了（ADR 0009）。
import { browser } from 'wxt/browser';
import { hasResume, LANGS, STORAGE_KEYS, type Lang } from '../contracts';
import { readProfile, readSettings } from './index';
import { tryLock } from './lock';

export interface RunProblem { text: string; /** 去哪补 */ fix?: 'key' | 'resume'; /** 缺的是哪种语言的简历；没有 = 哪种都行 */ lang?: Lang }
export interface Runs { working: string[]; problems: Record<string, RunProblem> }
/** problem 是 null = 正在生成；有值 = 上次没成功。at 是写下的时间：值没变 Chrome 不通知，中断后重试浮窗会看不到 */
type Entry = { problem: RunProblem | null; at: number };
const FIXES = [STORAGE_KEYS.settings, STORAGE_KEYS.profile].map(key => key.slice('local:'.length));

/** name 用在锁和 session 的键上，一种生成一个 */
export function createRuns(name: string) {
  const prefix = `${name}Run:`; const lockOf = (id: string) => `${name}:${id}`;
  const put = (id: string, problem: RunProblem | null) => browser.storage.session.set({ [prefix + id]: { problem, at: Date.now() } satisfies Entry });
  return {
    /** 同一个 id 同时只跑一个。work 返回或抛出问题就记下来；返回 null 是做好了。begin 之前不算开始生成 */
    async run(id: string, busy: string, work: (begin: () => Promise<void>) => Promise<RunProblem | null>, explain: (error: unknown) => RunProblem): Promise<RunProblem | null> {
      const done = await tryLock(lockOf(id), async () => {
        const problem = await work(() => put(id, null)).catch(explain);
        if (problem) await put(id, problem); else await browser.storage.session.remove(prefix + id);
        return problem;
      });
      return done.ran ? done.value : { text: busy };
    },
    async read(): Promise<Runs> {
      const entries = Object.entries(await browser.storage.session.get(null)).filter(([key]) => key.startsWith(prefix)).map(([key, value]) => [key.slice(prefix.length), value as Entry] as const);
      const runs: Runs = { working: [], problems: {} };
      if (!entries.length) return runs;
      const held = entries.some(([, entry]) => !entry.problem) ? (await navigator.locks.query()).held ?? [] : [];
      // 缺的 key、简历补上以后，这条提醒就过时了
      const [{ apiKey }, profile] = await Promise.all([readSettings(), readProfile()]);
      const fixed = ({ fix, lang }: RunProblem) => fix === 'key' ? !!apiKey : fix === 'resume' && (lang ? [lang] : LANGS).some(one => hasResume(profile, one));
      for (const [id, { problem }] of entries) {
        if (problem) { if (!fixed(problem)) runs.problems[id] = problem; }
        // 写着正在生成、锁却没人拿着：后台被停掉了，或者那个页面关了
        else if (held.some(lock => lock.name === lockOf(id))) runs.working.push(id);
        else runs.problems[id] = { text: '生成中断，请重试。' };
      }
      return runs;
    },
    /** 去掉一条看过的提醒。正在生成的不动 */
    async clear(id: string) { const entry = (await browser.storage.session.get(prefix + id))[prefix + id] as Entry | undefined; if (entry?.problem) await browser.storage.session.remove(prefix + id); },
    watch(callback: () => void): () => void {
      const listener = (changes: Record<string, unknown>, area: string) => { if (Object.keys(changes).some(key => area === 'session' ? key.startsWith(prefix) : area === 'local' && FIXES.includes(key))) callback(); };
      browser.storage.onChanged.addListener(listener);
      return () => browser.storage.onChanged.removeListener(listener);
    },
  };
}
/** 生成好的内容没地方存（岗位刚被删掉）：先留着，撤销删除时补回去，不用再花一次钱 */
export const lateSlot = <T>(key: string) => ({
  read: async () => (await browser.storage.session.get(key))[key] as T | undefined,
  write: (value: T) => browser.storage.session.set({ [key]: value }),
  clear: () => browser.storage.session.remove(key),
});
