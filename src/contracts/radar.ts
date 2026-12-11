// 岗位雷达存在本机的数据（v0.2 任务单 07）。见 docs/product.md 第 6 节、docs/tech.md 第 8 节。
// 任务单 08 加了岗位描述全文、遇到 429 的公司、不查的公司（都是可选字段）。
// 打分结果、「不感兴趣」由后面的任务单加在 RadarData 上（加成可选字段，旧数据照样能读，见 ADR 0005）。

/** 雷达查到的一个岗位（已经过本地规则和 14 天） */
export interface RadarJob {
  /** 「公司:招聘网站上的岗位号」，例如 NVIDIA:JR2031274 */
  id: string;
  company: string;
  title: string;
  /** 招聘网站写的地点原文，例如「China, Shanghai」「PRC, Beijing」「2 Locations」 */
  location: string;
  /** 发布日期（本机日期 YYYY-MM-DD）。网站只给「N Days Ago」，按查的那天往前推算；读不懂时是 null（照样列出，写「发布时间不明」） */
  postedOn: string | null;
  /** 原帖网址 */
  url: string;
  /** 拉岗位描述全文的地址（任务单 08）：Workday 是详情接口，Apple 是详情页（就是原帖网址） */
  detailUrl?: string;
}

export type RadarCheckStatus = 'ok' | 'failed' | 'rate-limited' | 'skipped';

/** 一次检查里一家公司的结果 */
export interface RadarCompanyCheck {
  company: string;
  status: RadarCheckStatus;
  /** 这次查到、列进清单的岗位数；没查到（status 不是 ok）时是 0 */
  found: number;
  /** 给用户看的中文原因（没拉到时） */
  error?: string;
}

export interface RadarData {
  /** 雷达见过的岗位：岗位 id → 第一次见到的本机日期 YYYY-MM-DD。以后判断「新岗位」用 */
  seen: Record<string, string>;
  /** 最近查到的岗位（每家公司以它最近一次查成功的结果为准） */
  jobs: RadarJob[];
  /** 最近一次「查一下」 */
  lastCheck?: { at: string; companies: RadarCompanyCheck[] };
  /** 岗位描述全文（纯文字）：岗位 id → 全文。同一个岗位不重复拉；岗位过了 14 天、不再列出时一起删（任务单 08） */
  details?: Record<string, string>;
  /** 遇到 429 的公司：公司 → 本机日期 YYYY-MM-DD。当天不再请求这家，第二天再说（任务单 08） */
  blocked?: Record<string, string>;
  /** 「新岗位设置」里取消勾选、不查的公司。没有这一项 = 都查（任务单 08） */
  off?: string[];
}

export const emptyRadar = (): RadarData => ({ seen: {}, jobs: [] });

/** 只显示 14 天内发布的 */
export const RADAR_WINDOW_DAYS = 14;

/** 雷达查哪几家（第一批），「新岗位设置」里按这个顺序列 */
export const RADAR_COMPANIES = ['NVIDIA', 'Intel', 'Apple'] as const;
