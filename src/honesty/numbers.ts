// 从句子里抽出数字（统一成数值），用来判断「新增或改动的数字」。
// 1.2 万 = 12,000 = 12k 视为同一个数；百万用户这种没有阿拉伯数字的量级词也算数字。
// 带时间单位的数字换算成秒再比：420ms = 0.42 秒。
// 频率词（每天 / 每小时 / daily …）单独比：数字不变、频率变了也算改了数字。

const MAGNITUDE: Record<string, number> = {
  万: 1e4,
  十万: 1e5,
  百万: 1e6,
  千万: 1e7,
  亿: 1e8,
  千: 1e3,
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  million: 1e6,
  b: 1e9,
  billion: 1e9,
};

const CN_DIGIT: Record<string, number> = { 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const CN_COUNTER = '个名人篇项次倍周月年天种类条套轮位家款门场组层';

/** 时间单位 → 秒。「m」已经当成 million，所以分钟只认 min / 分钟 */
const TIME_UNIT: [RegExp, number][] = [
  [/^(ms|毫秒|milliseconds?)$/i, 1e-3],
  [/^(s|秒|秒钟|secs?|seconds?)$/i, 1],
  [/^(min|mins|分钟|minutes?)$/i, 60],
  [/^(h|hr|hrs|小时|个小时|hours?)$/i, 3600],
];

export interface Quantity {
  value: number;
  /** 带时间单位时，换算成秒的值 */
  seconds?: number;
}

export function extractNumbers(text: string): number[] {
  return extractQuantities(text).map((q) => q.value);
}

export function extractQuantities(text: string): Quantity[] {
  const out: Quantity[] = [];
  let t = text.normalize('NFKC');

  // 0) 简历上的年月「2026.06」「2023/09」「2024-10」：拆成年和月两个数，不当成小数 2026.06。
  //    否则回答里说「2026 年毕业」，引用的是「2023.09 – 2026.06」，会被当成编了一个数字（2026-11-23 端到端实测）
  t = t.replace(/(?<![\d.])((?:19|20)\d{2})\s?[./-]\s?(0?[1-9]|1[0-2])(?![\d.])/g, (_m, year: string, month: string) => {
    out.push({ value: Number(year) }, { value: Number(month) });
    return ' ';
  });

  // 1) 阿拉伯数字 + 可选量级 + 可选时间单位：2000 万、1.2万、20 million、12k、12,000、420ms、0.42 秒
  //    k / m / b 只在紧跟数字且后面不是字母时才算量级（避免把 7B、420ms 里的字母当量级）
  const numRe =
    /(\d+(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(十万|百万|千万|万|亿|thousand|million|billion|k(?![a-z])|m(?![a-z])|b(?![a-z]))?\s*(ms(?![a-z])|毫秒|milliseconds?(?![a-z])|秒钟|秒|s(?![a-z])|secs?(?![a-z])|seconds?(?![a-z])|分钟|mins?(?![a-z])|minutes?(?![a-z])|个小时|小时|hrs?(?![a-z])|h(?![a-z])|hours?(?![a-z]))?/gi;
  t = t.replace(numRe, (_m, num: string, mag: string | undefined, unit: string | undefined) => {
    let v = Number(num.replace(/,/g, ''));
    if (mag) {
      // 注意「Qwen-7B」也会被算成 7e9；句子和原文用同一套算法，结果一致，不影响比较
      v *= MAGNITUDE[mag.toLowerCase()] ?? 1;
    }
    const factor = unit ? TIME_UNIT.find(([re]) => re.test(unit))?.[1] : undefined;
    out.push(factor === undefined ? { value: v } : { value: v, seconds: v * factor });
    return ' ';
  });

  // 2) 没有阿拉伯数字的量级词：百万用户、数千万、亿级、millions of
  t = t.replace(/[数几上]?(十万|百万|千万|亿)/g, (_m, mag: string) => {
    out.push({ value: MAGNITUDE[mag]! });
    return ' ';
  });
  t = t.replace(/\b(thousands|millions|billions)\b/gi, (_m, w: string) => {
    out.push({ value: MAGNITUDE[w.toLowerCase().replace(/s$/, '')]! });
    return ' ';
  });

  // 3) 中文小数字 + 量词：三组、两个（「一」太常见，不算）
  t.replace(new RegExp(`([两二三四五六七八九十])(?=[${CN_COUNTER}])`, 'g'), (_m, d: string) => {
    out.push({ value: CN_DIGIT[d]! });
    return ' ';
  });

  return out;
}

function same(a: number, b: number) {
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

/** 两边都带时间单位就按秒比（420ms 和 420 秒不一样）；否则比数值本身 */
function sameQuantity(a: Quantity, b: Quantity) {
  if (a.seconds !== undefined && b.seconds !== undefined) return same(a.seconds, b.seconds);
  return same(a.value, b.value);
}

/** 句子里出现、但引用原文里没有的数字 */
export function newNumbers(sentence: string, evidence: string[]): number[] {
  const allowed = evidence.flatMap(extractQuantities);
  return extractQuantities(sentence)
    .filter((q) => !allowed.some((a) => sameQuantity(a, q)))
    .map((q) => q.value);
}

/** 频率：同一个 key 的词视为同一种频率 */
const PERIODS: { key: string; zh: string[]; en: string[] }[] = [
  { key: 'second', zh: ['每秒'], en: ['per second', 'every second', 'each second'] },
  { key: 'minute', zh: ['每分钟'], en: ['per minute', 'every minute', 'each minute'] },
  { key: 'hour', zh: ['每小时', '每个小时'], en: ['hourly', 'per hour', 'every hour', 'each hour'] },
  { key: 'day', zh: ['每天', '每日', '日均', '天天'], en: ['daily', 'per day', 'every day', 'each day'] },
  { key: 'week', zh: ['每周', '每星期', '每个星期', '周均'], en: ['weekly', 'per week', 'every week', 'each week'] },
  { key: 'month', zh: ['每月', '每个月', '月均'], en: ['monthly', 'per month', 'every month', 'each month'] },
  { key: 'year', zh: ['每年', '年均'], en: ['annually', 'yearly', 'per year', 'every year', 'each year'] },
];

function periodsIn(text: string): Map<string, string> {
  const t = text.normalize('NFKC').toLowerCase();
  const found = new Map<string, string>();
  for (const p of PERIODS) {
    const word =
      p.zh.find((w) => t.includes(w)) ??
      p.en.find((w) => new RegExp(`(?<![a-z])${w.replace(/ /g, '\\s+')}(?![a-z])`).test(t));
    if (word) found.set(p.key, word);
  }
  return found;
}

/** 句子里出现、但引用原文里没有的频率词（每天 → 每小时） */
export function newPeriods(sentence: string, evidence: string[]): string[] {
  const allowed = new Set(evidence.flatMap((e) => [...periodsIn(e).keys()]));
  return [...periodsIn(sentence)].filter(([key]) => !allowed.has(key)).map(([, word]) => word);
}
