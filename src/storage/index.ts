import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { STORAGE_KEYS, type Profile, type CompanyPack, type Settings } from '../contracts';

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
export async function readPacks(): Promise<CompanyPack[]> {
  return (await storage.getItem<CompanyPack[]>(STORAGE_KEYS.packs)) ?? [];
}
export async function writePacks(packs: CompanyPack[]): Promise<void> {
  await storage.setItem(STORAGE_KEYS.packs, packs);
}
export async function readSettings(): Promise<Settings> {
  return (await storage.getItem<Settings>(STORAGE_KEYS.settings)) ?? { apiKey: null };
}
export async function writeSettings(settings: Settings): Promise<void> {
  await storage.setItem(STORAGE_KEYS.settings, settings);
}

/** 只订阅公司包的 local key；删除整个 key 时按空列表通知。 */
export function watchPacks(callback: (packs: CompanyPack[]) => void): () => void {
  const key = STORAGE_KEYS.packs.slice('local:'.length);
  const listener = (changes: Record<string, { newValue?: unknown }>, areaName: string) => {
    if (areaName !== 'local' || !Object.prototype.hasOwnProperty.call(changes, key)) return;
    const value = changes[key]?.newValue;
    callback(Array.isArray(value) ? value as CompanyPack[] : []);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
