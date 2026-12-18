import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { withLock, tryLock } from './lock';
import { mergeProfile } from './merge-profile';
import { emptyRadar, normalizeProfile, recordProgress, todosOn, type TodoState, resumeFileIds, resumeFileKey, resumeFileProblem, resumeFileType, STORAGE_KEYS, type ResumeFile, type ResumeFileData, type Profile, type Job, type Lang, type RadarData, type Settings, type Theme } from '../contracts';

export const emptyProfile = (): Profile => ({ resumes: {}, fields: [], thoughts: [], deepNotes: [] });
export async function readProfile(): Promise<Profile> {
  const stored = (await storage.getItem<Profile>(STORAGE_KEYS.profile)) ?? emptyProfile();
  // 忽略旧版 UI 元数据，不迁移 token；下次保存自然清除旧键。
  const { _uiFieldEdits: _legacy, ...profile } = stored as Profile & { _uiFieldEdits?: unknown };
  // GitHub、LinkedIn、语言成绩这些旧的几项读成条目，存着的不动；下次保存才按新样子存（ADR 0005、0010）
  return normalizeProfile(profile);
}
export async function writeProfile(profile: Profile): Promise<void> {
  await storage.setItem(STORAGE_KEYS.profile, profile);
}
/** 要存的资料是照旧的那份改的：别处已经换掉了，没存 */
export class StaleProfileError extends Error { constructor() { super('简历已在别处更新，本次导入未使用。'); } }
/**
 * 主页面改资料：读本机现在的 → 只把这一页改过的放上去 → 存，都在一把锁里，两个主页面同时改不会互相覆盖。返回存进去的那份。
 * base 等排到了再取：连着打字时前一次还没存完，取早了会把它当成没存过
 */
export const saveProfile = (base: () => Profile, mine: Profile, still?: (latest: Profile) => boolean) => withLock('profile', async () => {
  const latest = await readProfile();
  // 存之前要核对的（比如这份简历别处没换过），在锁里核对：核对完、存之前，别处不能插进来
  if (still && !still(latest)) throw new StaleProfileError();
  const next = mergeProfile(base(), mine, latest);
  await writeProfile(next);
  await dropResumeFiles(resumeFileIds(latest, []), resumeFileIds(next, []));
  return next;
});
/** 换网申时上传的那份文件，不重新识别，改过的内容都留着。这种语言的简历还没导入就不换，返回 false */
export async function replaceResumeFile(lang: Lang, picked: File): Promise<boolean> {
  if (!(await readProfile()).resumes[lang]) return false;
  const file = await saveResumeFile(picked);
  return withLock('profile', async () => {
    const latest = await readProfile(); const resume = latest.resumes[lang];
    if (!resume) { await dropResumeFiles([file.id], []); return false; }
    const next = { ...latest, resumes: { ...latest.resumes, [lang]: { ...resume, file } } };
    await writeProfile(next); await dropResumeFiles(resumeFileIds(latest, []), resumeFileIds(next, []));
    return true;
  });
}
export async function readJobs(): Promise<Job[]> {
  return (await storage.getItem<Job[]>(STORAGE_KEYS.packs)) ?? [];
}
export async function writeJobs(jobs: Job[]): Promise<void> {
  await storage.setItem(STORAGE_KEYS.packs, jobs);
}
export type UpdateJobs = (ids: readonly string[], update: (job: Job) => Job | null) => Promise<void>;
/** 「读岗位 → 改 → 存」都在这把锁里做，浮窗和主页面同时存也不会互相覆盖。只有整份导入时直接用 writeJobs */
export const withJobsLock = <T>(work: () => Promise<T>) => withLock('jobs', work);
/** 改这几个岗位，以本机现在的为准；update 返回 null 就是删掉。换组、改完简历这些会自动记进进度记录 */
export const updateJobs: UpdateJobs = (ids, update) => withJobsLock(async () => {
  const before = await readJobs();
  const after = before.flatMap(job => {
    const next = ids.includes(job.id) ? update(job) : job;
    return next ? [recordProgress(job, next)] : [];
  });
  if (before.length !== after.length || before.some((job, index) => job !== after[index])) { await writeJobs(after); await dropResumeFiles(resumeFileIds(null, before), resumeFileIds(null, after)); }
});
export interface RemovedJob { job: Job; index: number; files: ResumeFileData }
/** 删一个岗位，连同它专用的简历文件。返回删掉的全部内容，撤销时用 restoreJob 原样放回去；已经没有了返回 null */
export const removeJob = (id: string): Promise<RemovedJob | null> => withJobsLock(async () => {
  const before = await readJobs();
  const index = before.findIndex(job => job.id === id); const job = before[index];
  if (!job) return null;
  const after = before.filter(item => item.id !== id);
  const ids = resumeFileIds(null, [job]);
  const found = await Promise.all(ids.map(async file => [file, await readResumeFile(file)] as const));
  await writeJobs(after); await dropResumeFiles(ids, resumeFileIds(null, after));
  return { job, index, files: Object.fromEntries(found.filter((f): f is readonly [string, string] => f[1] !== null)) };
});
/** 撤销删除：文件先放回去，再放岗位。这中间新收的岗位都留着 */
export const restoreJob = (removed: RemovedJob): Promise<void> => withJobsLock(async () => {
  const now = await readJobs();
  if (now.some(job => job.id === removed.job.id)) return;
  await storage.setItems([
    ...Object.entries(removed.files).map(([id, value]) => ({ key: resumeFileKey(id), value })),
    { key: STORAGE_KEYS.packs, value: now.toSpliced(removed.index, 0, removed.job) },
  ]);
});
/** 加一个岗位；已经有同一个（find 找到了）就不加，返回那一个。查重和写在同一次排队里，连点两下、两个页面同时收都只加一个 */
export const addJob = (job: Job, find: (existing: Job[]) => Job | undefined) => withJobsLock(async () => {
  const all = await readJobs();
  const existing = find(all);
  if (!existing) await writeJobs([...all, job]);
  return existing;
});
/** 存一份简历文件，返回写进资料或岗位里的那条记录。先存文件再改记录，记录里的 id 一定找得到文件 */
export async function saveResumeFile(file: File): Promise<ResumeFile> {
  const problem = resumeFileProblem(file); if (problem) throw new Error(problem);
  const type = resumeFileType(file.name)!;
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const id = crypto.randomUUID();
  await storage.setItem(resumeFileKey(id), btoa(text));
  return { id, name: file.name, type };
}
/** 存了文件、记录却没写成时，把文件去掉 */
export const discardResumeFile = (id: string): Promise<void> => storage.removeItem(resumeFileKey(id));
export const readResumeFile = (id: string): Promise<string | null> => storage.getItem<string>(resumeFileKey(id));
/** 资料和岗位里提到的所有文件的内容，备份用 */
export async function readResumeFiles(profile: Profile, jobs: Job[]): Promise<ResumeFileData> {
  const found = await Promise.all([...new Set(resumeFileIds(profile, jobs))].map(async id => [id, await readResumeFile(id)] as const));
  return Object.fromEntries(found.filter((f): f is readonly [string, string] => f[1] !== null));
}
/** 换掉、删掉的简历文件不留在本机 */
async function dropResumeFiles(before: string[], after: string[]): Promise<void> {
  const gone = before.filter(id => !after.includes(id));
  if (gone.length) await storage.removeItems(gone.map(resumeFileKey));
}
export async function readSettings(): Promise<Settings> {
  return (await storage.getItem<Settings>(STORAGE_KEYS.settings)) ?? { apiKey: null };
}
export async function writeSettings(settings: Settings): Promise<void> {
  await storage.setItem(STORAGE_KEYS.settings, settings);
}
export async function readTheme(): Promise<Theme> {
  return (await storage.getItem<Theme>(STORAGE_KEYS.theme)) === 'light' ? 'light' : 'dark';
}
export async function writeTheme(theme: Theme): Promise<void> {
  await storage.setItem(STORAGE_KEYS.theme, theme);
}
export async function readRadar(): Promise<RadarData> {
  return (await storage.getItem<RadarData>(STORAGE_KEYS.radar)) ?? emptyRadar();
}
export async function writeRadar(radar: RadarData): Promise<void> {
  await storage.setItem(STORAGE_KEYS.radar, radar);
}
/**
 * 改雷达数据：读本机现在的 → 改 → 存，一个做完再做下一个。
 * 查询、打分要跑好几分钟，中间每一步都在存；用户同时点「不感兴趣」或改设置时，不排队会互相盖掉。
 */
export function updateRadar(update: (current: RadarData) => RadarData): Promise<RadarData> {
  return withLock('radar', async () => {
    const next = update(await readRadar());
    await writeRadar(next);
    return next;
  });
}
/** 今日待办存着的部分。没动过就是 null */
export const readTodos = (): Promise<TodoState | null> => storage.getItem<TodoState>(STORAGE_KEYS.todos);
/** 改今日待办，以本机现在的为准；昨天的勾和跳过先清掉 */
export const updateTodos = (today: string, update: (current: TodoState) => TodoState): Promise<TodoState> => withLock('todos', async () => {
  const next = update(todosOn(await readTodos(), today));
  await storage.setItem(STORAGE_KEYS.todos, next);
  return next;
});
/**
 * 导入备份：资料、岗位、雷达一次写进去，要么全换要么都不动。分几次写的话，写到一半关掉页面会剩下两份备份各一半。
 * 没有雷达数据（v0.1 的备份）、没有今日待办（v0.3 以前的备份）就不碰本机的。调用的人要先拿到 withJobsLock
 */
export function writeRestored(profile: Profile, jobs: Job[], radar?: RadarData, files: ResumeFileData = {}, todos?: TodoState): Promise<void> {
  return withLock('profile', () => withLock('radar', () => withLock('todos', async () => {
    const old = resumeFileIds(await readProfile(), await readJobs());
    await storage.setItems([
    ...Object.entries(files).map(([id, value]) => ({ key: resumeFileKey(id), value })),
    { key: STORAGE_KEYS.profile, value: profile }, { key: STORAGE_KEYS.packs, value: jobs },
    ...(radar ? [{ key: STORAGE_KEYS.radar, value: radar }] : []),
    ...(todos ? [{ key: STORAGE_KEYS.todos, value: todos }] : []),
    ]);
    await dropResumeFiles(old, Object.keys(files));
  })));
}
/**
 * 查询、打分从头到尾占着这把锁，导入新岗位数据时也要先拿到它：
 * 两个主页面不会同时查（重复花钱），查到一半也不会把刚导入的数据盖掉。
 */
export const tryRadarRun = <T>(work: () => Promise<T>) => tryLock('radar-run', work);

/** 只订阅岗位的 local key；删除整个 key 时按空列表通知。 */
export function watchJobs(callback: (jobs: Job[]) => void): () => void {
  return watchLocal(STORAGE_KEYS.packs, value => callback(Array.isArray(value) ? value as Job[] : []));
}
/** 个人资料有变化时通知（另一个主页面改了）；整个删掉时不通知 */
export function watchProfile(callback: () => void): () => void {
  return watchLocal(STORAGE_KEYS.profile, value => { if (value) callback(); });
}
/** 雷达数据有变化时通知（浮窗和「新岗位」页的今天新出现个数）；删除整个 key 时按空的通知 */
export function watchRadar(callback: (radar: RadarData) => void): () => void {
  return watchLocal(STORAGE_KEYS.radar, value => callback((value as RadarData | undefined) ?? emptyRadar()));
}
/** 今日待办有变化时通知 */
export function watchTodos(callback: (todos: TodoState | null) => void): () => void {
  return watchLocal(STORAGE_KEYS.todos, value => callback((value as TodoState | undefined) ?? null));
}
/** API key 存了、换了、删了（这个页面或别的页面做的）；整个删掉时按没有 key 通知 */
export function watchSettings(callback: (settings: Settings) => void): () => void {
  return watchLocal(STORAGE_KEYS.settings, value => callback((value as Settings | undefined) ?? { apiKey: null }));
}
/** 深浅色换了（这个页面或别的页面换的） */
export function watchTheme(callback: (theme: Theme) => void): () => void {
  return watchLocal(STORAGE_KEYS.theme, value => callback(value === 'light' ? 'light' : 'dark'));
}

function watchLocal(storageKey: string, callback: (value: unknown) => void): () => void {
  const key = storageKey.slice('local:'.length);
  const listener = (changes: Record<string, { newValue?: unknown }>, areaName: string) => {
    if (areaName !== 'local' || !Object.prototype.hasOwnProperty.call(changes, key)) return;
    callback(changes[key]?.newValue);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
