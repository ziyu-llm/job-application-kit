// 岗位雷达的本地规则（几家公司共用）：只删实习、不在中国大陆、管理层。见 docs/product.md 第 6 节、docs/tech.md 第 8 节。

/** 有没有正经文字：只剩列表的「-」、空白这类符号的不算 */
export const hasWords = (text: string | undefined): boolean => /[\p{L}\p{N}]/u.test(text ?? '');

/** 标题兜底：招聘网站漏标的实习 */
export const INTERN_TITLE = /\bintern(ship)?\b|实习/i;

/** 管理层：总监、负责人这类带团队的。不含一般的 manager（产品经理、项目经理不带人），交给模型判断 */
const MANAGEMENT_TITLE = /\b(director|head of|vice president|vp|chief|general manager|store leader)\b|总监|负责人|总经理/i;
/**
 * Apple 零售店的「CN-高级经理」「CN-经理」：标题里「经理」前面没有别的词（只有地区前缀、高级 / 资深），是管店里人的。
 * 「产品经理」「项目经理」「高级产品经理」这类「经理」前面有职能词的不算。
 */
const BARE_MANAGER = /(^|[\s\-—–/|（(])(高级|资深)?经理\s*$/;

export function isManagement(title: string): boolean {
  const t = title.trim();
  return MANAGEMENT_TITLE.test(t) || BARE_MANAGER.test(t);
}

/** 中国大陆的地点写法 */
const MAINLAND = /^(China|PRC)\s*,|^Virtual China\b/i;
export const NOT_MAINLAND = /hong kong|taiwan|macau|香港|台湾|澳门/i;
/**
 * 「N Locations」是多地，列表里看不到具体是哪几个地方。请求时已按中国大陆筛过，至少有一个在中国大陆，所以留下。
 * 已知漏洞：「台湾 + 上海」这种多地岗位也会留下，要分清得每个岗位多请求一次详情，没做。
 */
export const MULTI_LOCATIONS = /^(\d+) Locations$/i;

/** Workday 的地点写法（「China, Shanghai」「PRC, Beijing」「Virtual China」「2 Locations」）是不是中国大陆 */
export function inMainlandChina(location: string): boolean {
  const text = location.trim();
  if (MULTI_LOCATIONS.test(text)) return true;
  return MAINLAND.test(text) && !NOT_MAINLAND.test(text);
}
