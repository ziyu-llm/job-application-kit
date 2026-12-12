// 岗位雷达存在本机的数据（v0.2 任务单 07）。见 docs/product.md 第 6 节、docs/tech.md 第 8 节。
// 任务单 08 加了岗位描述全文、遇到 429 的公司、不查的公司（都是可选字段）。
// 任务单 09 加了打分结果；任务单 16 加了不合格的原因，不再用 scoreCalls、firstScoreDone（旧数据里有也照样能读，见 ADR 0005）。
// 任务单 10 加了「不感兴趣」的岗位（可选字段）。收没收进来不另外记，看「我的投递」里有没有同一个网址的岗位（radar.ts 的 collectedFrom）。
import { MATCH_DIMENSIONS, matchOutputSchema, overallScore, validateDimensionScores, type DimensionScore } from './match';
import { validateSchema, type JsonSchema } from './common';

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
  /**
   * 判过的岗位：岗位 id → 打分结果。通过的、没通过的都记，判过的不再花钱重判（任务单 09）。
   * 模型回复里不合格的岗位不记（算没打分，下次重来）。岗位过了 14 天、不再列出时一起删。
   */
  scores?: Record<string, RadarScore>;
  /**
   * 模型回复里不合格过的岗位：岗位 id → 最近一次的原因（中文，程序写的，不含模型原话）。后来打上了也留着，方便查问题；
   * 岗位过了 14 天、不再列出时一起删（任务单 16）。
   */
  scoreProblems?: Record<string, string>;
  /** 点过「不感兴趣」的岗位 id。以后都不显示、不拉全文、不打分；岗位过了 14 天也不删这条记录，重新发布也不再出现（任务单 10） */
  dismissed?: string[];
}

export const emptyRadar = (): RadarData => ({ seen: {}, jobs: [] });

/** 只显示 14 天内发布的 */
export const RADAR_WINDOW_DAYS = 14;

/** 雷达查哪几家（第一批），「新岗位设置」里按这个顺序列 */
export const RADAR_COMPANIES = ['NVIDIA', 'Intel', 'Apple'] as const;

// ---------- 打分（任务单 09，见 docs/product.md 第 6 节「模型怎么判断」「花多少钱」、docs/tech.md 第 8 节「打分」「成本估算」） ----------

/** 一个岗位的打分结果。4 个维度用匹配度同一把评分尺（MATCH_RUBRIC）；总分和结论档由程序算（radarTotal） */
export interface RadarScore {
  /** 正好 4 个，按 MATCH_DIMENSIONS 的顺序 */
  dimensions: DimensionScore[];
  /** 跟 AI 沾不沾边（模型读岗位描述判断；非技术岗只要和 AI 有关也算） */
  aiRelated: boolean;
  /** 应届能不能投（模型判断，包括资深不资深） */
  newGradOk: boolean;
  /** 岗位类别（2026-12-11 产品负责人定）：技术岗 / 产品岗 / 其他。任务单 10 按它做筛选 */
  category: RadarCategory;
  /** 一句理由 */
  reason: string;
  /** 岗位描述摘要：中文两三句，只概括岗位描述，不加岗位描述里没有的 */
  summary: string;
  /** ISO 时间 */
  scoredAt: string;
}

/** 岗位类别：tech = 研发、算法、工程；product = 产品；other = 运营、市场、销售、开发者关系、技术支持等 */
export const RADAR_CATEGORIES = ['tech', 'product', 'other'] as const;
export type RadarCategory = (typeof RADAR_CATEGORIES)[number];
export const RADAR_CATEGORY_LABELS: Record<RadarCategory, string> = { tech: '技术岗', product: '产品岗', other: '其他' };

/** 送去打分的一个岗位 */
export interface RadarScoreInput {
  id: string;
  company: string;
  title: string;
  location: string;
  /** 岗位描述全文（任务单 08 拉到的） */
  text: string;
}

/** 模型给的一个岗位的结果（还没加打分时间） */
export type RadarScoreResult = Omit<RadarScore, 'scoredAt'>;

/** 一次打分调用的结果：合格的在 scores，不合格的在 problems（岗位 id → 原因）。送去的每个岗位恰好在其中一边（任务单 16） */
export interface RadarBatchResult {
  scores: Record<string, RadarScoreResult>;
  problems: Record<string, string>;
}

/** 几个岗位合成一次模型调用 */
export const RADAR_BATCH_SIZE = 10;
/** 判断通过 = 跟 AI 沾边、应届能投。只显示通过的 */
export const radarPassed = (score: Pick<RadarScore, 'aiRelated' | 'newGradOk'>): boolean => score.aiRelated && score.newGradOk;
/** 总分：和匹配度同一套算法（overallScore） */
export const radarTotal = (score: Pick<RadarScore, 'dimensions'>): number => overallScore(score);

/**
 * 成本估算（docs/tech.md 第 8 节「成本估算」）：一次调用 = 固定部分（提示词、评分尺、简历）+ 每个岗位一份（岗位描述、输出、思考）。
 * 两个数来自 2026-12-11 实测（任务单 09 批量和单个对比的 11 次调用，按 Opus 5.5 输入 4 美元 / 百万 token、输出 20 美元 / 百万 token 算）：
 * 10 个一批实际 0.143 美元（估 0.15），单个平均 0.039 美元（估 0.042）。简历长、岗位描述长的人会更贵，只是估算。
 */
export const RADAR_CALL_BASE_USD = 0.03;
export const RADAR_JOB_USD = 0.012;

/** 估算一组调用要多少钱（美元）：每个数是一次调用里有几个岗位 */
export function estimateScoreCost(batchSizes: readonly number[]): number {
  return batchSizes.reduce((sum, n) => sum + RADAR_CALL_BASE_USD + n * RADAR_JOB_USD, 0);
}

/** 界面上写的钱数（美元，两位小数）：「0.45」。不到 1 分写 0.01 */
export function usdText(usd: number): string {
  return usd < 0.01 && usd > 0 ? '0.01' : usd.toFixed(2);
}

const radarJobSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', description: '岗位 id，照输入原样抄' },
    dimensions: matchOutputSchema.properties.dimensions,
    aiRelated: { type: 'boolean', description: '读岗位描述判断这个岗位跟 AI 沾不沾边；AI 产品、运营、解决方案、开发者关系、销售等非技术岗只要和 AI 有关也算' },
    newGradOk: { type: 'boolean', description: '应届毕业生能不能投：要求多年工作经验或资深的算不能投' },
    category: { type: 'string', enum: RADAR_CATEGORIES, description: '岗位类别：tech = 研发、算法、工程；product = 产品；other = 运营、市场、销售、开发者关系、技术支持等' },
    reason: { type: 'string', description: '一句理由，中文' },
    summary: { type: 'string', description: '岗位描述摘要，中文两三句，只概括岗位描述里写了的，不加岗位描述里没有的内容' },
  },
  required: ['id', 'dimensions', 'aiRelated', 'newGradOk', 'category', 'reason', 'summary'],
  additionalProperties: false,
} as const satisfies JsonSchema;

/** 模型输出：每个岗位一项 */
export const radarScoreOutputSchema = {
  type: 'object',
  properties: { jobs: { type: 'array', description: '输入的每个岗位恰好一项', items: radarJobSchema } },
  required: ['jobs'],
  additionalProperties: false,
} as const satisfies JsonSchema;

/** 整批都不合格（回复不完整、不是 JSON 等）：每个岗位记同一个原因 */
export const radarBatchProblem = (ids: readonly string[], reason: string): RadarBatchResult =>
  ({ scores: {}, problems: Object.fromEntries(ids.map(id => [id, reason])) });

/**
 * 读模型回复，一个岗位一个岗位地看（任务单 16；以前有一个不对就整批作废）：
 * 只出现一次、字段齐全、4 个维度齐全、理由和摘要不是空的才合格；不合格的写清原因，算没打分，调用方再打。
 * 多出来的、不认识的 id 不理它。
 */
export function parseRadarScores(output: unknown, ids: readonly string[]): RadarBatchResult {
  const items = (output as { jobs?: unknown } | null)?.jobs;
  if (!Array.isArray(items)) return radarBatchProblem(ids, '回复里没有岗位列表');
  const out: RadarBatchResult = { scores: {}, problems: {} };
  for (const id of ids) {
    const found = items.filter(item => (item as { id?: unknown } | null)?.id === id);
    const problem = found.length === 0 ? '回复里漏了这个岗位' : found.length > 1 ? '同一个岗位出现了两次' : itemProblem(found[0]);
    if (problem) { out.problems[id] = problem; continue; }
    const item = found[0] as RadarScoreResult;
    out.scores[id] = {
      dimensions: MATCH_DIMENSIONS.map(key => item.dimensions.find(d => d.dimension === key)!),
      aiRelated: item.aiRelated,
      newGradOk: item.newGradOk,
      category: item.category,
      reason: item.reason.trim(),
      summary: item.summary.trim(),
    };
  }
  return out;
}

function itemProblem(item: unknown): string | null {
  const dimensions = (item as { dimensions?: unknown }).dimensions;
  if (!validateDimensionScores(dimensions).ok) return '4 个维度的分不齐或超出 0-100';
  if (validateSchema(radarJobSchema, item).length) return '缺字段或字段格式不对';
  const { reason, summary } = item as RadarScoreResult;
  if (!reason.trim()) return '理由是空的';
  return summary.trim() ? null : '岗位描述摘要是空的';
}
