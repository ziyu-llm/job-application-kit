// 设置和存储位置。数据只存在本机（chrome.storage.local），key 不写进代码。
import type { Job } from './job';
import type { Profile } from './profile';
import type { RadarData } from './radar';
import type { ResumeFileData } from './resume-file';
import type { TodoState } from './todos';

export interface Settings {
  /** 用户自己填的 Claude API key；没填是 null */
  apiKey: string | null;
}

/** WXT storage 的 key，ui 负责读写，其他模块只读这个约定 */
export const STORAGE_KEYS = {
  profile: 'local:profile',
  // 存储 key 仍叫 packs（v0.1 的数据要照样能读，见 ADR 0005），代码里叫岗位 / Job
  packs: 'local:packs',
  settings: 'local:settings',
  /** 岗位雷达（v0.2 加） */
  radar: 'local:radar',
  /** 深色 / 浅色（v0.3 加）。不进备份：换电脑后按那台电脑自己选的来 */
  theme: 'local:theme',
  /** 今日待办的顺序、打勾、跳过、手动添加的（v0.3 加） */
  todos: 'local:todos',
  /** 点图标打开浮窗，不开侧边栏（v0.3 加，临时，任务单 13 去掉）。不进备份 */
  overlay: 'local:overlay',
} as const;

/** 界面深浅色，默认深色 */
export type Theme = 'dark' | 'light';

export interface StoredData {
  profile: Profile;
  /** 所有岗位。字段名沿用 v0.1 的 packs，备份文件里也是这个名字，不改（ADR 0005） */
  packs: Job[];
  settings: Settings;
  /** 岗位雷达：见过的岗位、查到的岗位。v0.1 的备份里没有这一项（ADR 0005） */
  radar?: RadarData;
  /** 简历文件的内容。只在备份里带着；本机上按 id 分开存（resume-file.ts） */
  files?: ResumeFileData;
  /** 今日待办。v0.3 以前的备份、没动过待办的都没有这一项 */
  todos?: TodoState;
}

/** 只做格式上的粗检查，真正能不能用要调一次接口 */
export function isPlausibleApiKey(key: string): boolean {
  return /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key.trim());
}

/** 导出备份时去掉 key：备份文件可能被拷来拷去 */
export function stripSecrets(data: StoredData): StoredData {
  return { ...data, settings: { ...data.settings, apiKey: null } };
}
