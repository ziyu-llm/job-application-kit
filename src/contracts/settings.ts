// 设置和存储位置。数据只存在本机（chrome.storage.local），key 不写进代码。
import type { CompanyPack } from './company';
import type { Profile } from './profile';

export interface Settings {
  /** 用户自己填的 Claude API key；没填是 null */
  apiKey: string | null;
}

/** WXT storage 的 key，ui 负责读写，其他模块只读这个约定 */
export const STORAGE_KEYS = {
  profile: 'local:profile',
  packs: 'local:packs',
  settings: 'local:settings',
} as const;

export interface StoredData {
  profile: Profile;
  packs: CompanyPack[];
  settings: Settings;
}

/** 只做格式上的粗检查，真正能不能用要调一次接口 */
export function isPlausibleApiKey(key: string): boolean {
  return /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key.trim());
}

/** 导出备份时去掉 key：备份文件可能被拷来拷去 */
export function stripSecrets(data: StoredData): StoredData {
  return { ...data, settings: { ...data.settings, apiKey: null } };
}
