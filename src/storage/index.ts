import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { emptyRadar, STORAGE_KEYS, type Profile, type Job, type RadarData, type Settings } from '../contracts';

export const emptyProfile = (): Profile => ({ resumes: {}, fields: [], thoughts: [], deepNotes: [] });
export async function readProfile(): Promise<Profile> {
  const stored = (await storage.getItem<Profile>(STORAGE_KEYS.profile)) ?? emptyProfile();
  // 忽略旧版 UI 元数据，不迁移 token；下次保存自然清除旧键。
  const { _uiFieldEdits: _legacy, ...profile } = stored as Profile & { _uiFieldEdits?: unknown };
  return profile;
}
export async function writeProfile(profile: Profile): Promise<void> {
  await storage.setItem(STORAGE_KEYS.profile, profile);
}
export async function readJobs(): Promise<Job[]> {
  return (await storage.getItem<Job[]>(STORAGE_KEYS.packs)) ?? [];
}
export async function writeJobs(jobs: Job[]): Promise<void> {
  await storage.setItem(STORAGE_KEYS.packs, jobs);
}
export async function readSettings(): Promise<Settings> {
  return (await storage.getItem<Settings>(STORAGE_KEYS.settings)) ?? { apiKey: null };
}
export async function writeSettings(settings: Settings): Promise<void> {
  await storage.setItem(STORAGE_KEYS.settings, settings);
}
export async function readRadar(): Promise<RadarData> {
  return (await storage.getItem<RadarData>(STORAGE_KEYS.radar)) ?? emptyRadar();
}
export async function writeRadar(radar: RadarData): Promise<void> {
  await storage.setItem(STORAGE_KEYS.radar, radar);
}
let radarWrite: Promise<unknown> = Promise.resolve();
/**
 * 改雷达数据：读本机现在的 → 改 → 存，一个做完再做下一个。
 * 查询、打分要跑好几分钟，中间每一步都在存；用户同时点「不感兴趣」或改设置时，不排队会互相盖掉。
 */
export function updateRadar(update: (current: RadarData) => RadarData): Promise<RadarData> {
  const work = radarWrite.then(async () => {
    const next = update(await readRadar());
    await writeRadar(next);
    return next;
  });
  radarWrite = work.catch(() => {});
  return work;
}

/** 只订阅岗位的 local key；删除整个 key 时按空列表通知。 */
export function watchJobs(callback: (jobs: Job[]) => void): () => void {
  return watchLocal(STORAGE_KEYS.packs, value => callback(Array.isArray(value) ? value as Job[] : []));
}
/** 雷达数据有变化时通知（侧边栏首页「今天有 N 个新岗位」）；删除整个 key 时按空的通知 */
export function watchRadar(callback: (radar: RadarData) => void): () => void {
  return watchLocal(STORAGE_KEYS.radar, value => callback((value as RadarData | undefined) ?? emptyRadar()));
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
