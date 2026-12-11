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

/** 只订阅岗位的 local key；删除整个 key 时按空列表通知。 */
export function watchJobs(callback: (jobs: Job[]) => void): () => void {
  const key = STORAGE_KEYS.packs.slice('local:'.length);
  const listener = (changes: Record<string, { newValue?: unknown }>, areaName: string) => {
    if (areaName !== 'local' || !Object.prototype.hasOwnProperty.call(changes, key)) return;
    const value = changes[key]?.newValue;
    callback(Array.isArray(value) ? value as Job[] : []);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
