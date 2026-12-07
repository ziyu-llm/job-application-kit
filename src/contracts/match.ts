// 阶段 ① 收岗位：匹配度。见 docs/product.md 第 5 节。
// 2026-11-20 改版（v2）：从「逐条对照命中 / 缺口」改成「4 个维度打分 + 一段总评 + 优势 / 差距 + 一句建议」。
// 打分交给模型（照 MATCH_RUBRIC 的评分尺）；总分和结论档由程序算，不让模型给。
// 匹配度只给用户自己看、不进投递材料，所以文字直接由模型写，不要求出处、不过诚实检查（见 docs/product.md 第 2 节）。
import { type JsonSchema, type Lang, type ValidationResult, result, validateSchema } from './common';

// ---------- 维度和评分尺 ----------

/** 固定 4 个维度，所有公司包都一样，方便横向比较。顺序就是界面上的顺序。 */
export const MATCH_DIMENSIONS = ['skills', 'experience', 'education', 'domain'] as const;
export type MatchDimension = (typeof MATCH_DIMENSIONS)[number];

export const MATCH_DIMENSION_LABELS: Record<MatchDimension, Record<Lang, string>> = {
  skills: { zh: '技能', en: 'Skills' },
  experience: { zh: '相关经历', en: 'Experience' },
  education: { zh: '学历专业', en: 'Education' },
  domain: { zh: '行业领域', en: 'Domain' },
};

/**
 * 评分尺：engine 原样放进提示词。改这里就是改打分标准。
 * 参考 ai-job-search 的 04-job-evaluation.md（技能 / 经历两张表），学历和行业是我们按应届生加的。
 */
export const MATCH_RUBRIC: Record<MatchDimension, string> = {
  skills: [
    '技能：岗位要求的技术和工具，用户资料里有多少。',
    '80-100 核心要求都是用户的主要技能；60-79 大部分对得上，差 1-2 项能补；',
    '40-59 只对上一部分，要补的多；0-39 基本对不上。',
  ].join(''),
  experience: [
    '相关经历：实习、项目、科研做的事和岗位要做的事像不像。按做的事判断，不按头衔。',
    '80-100 做过同一领域、同一类型的事；60-79 相关，能看出哪些本事可以迁移；',
    '40-59 沾边，要自己去说服对方；0-39 不相关。',
  ].join(''),
  education: [
    '学历专业：学历层次、专业方向、届别和岗位要求对不对得上。',
    '80-100 学历和专业都符合或高于要求；60-79 学历符合，专业相近；',
    '40-59 学历或专业有一项明显不符；0-39 硬性要求不满足（例如要求硕士而用户是本科）。',
    '岗位没写学历要求时，按专业和岗位方向的接近程度打分。',
  ].join(''),
  domain: [
    '行业领域：用户的经历和岗位所在行业、业务方向（例如游戏、电商、大模型应用）接不接近。',
    '80-100 在同一行业或业务方向做过事；60-79 相邻行业；40-59 只有课程或兴趣层面的接触；0-39 没有接触。',
  ].join(''),
};

// ---------- 数据格式 ----------

export interface DimensionScore {
  dimension: MatchDimension;
  /** 0-100 的整数，模型照评分尺打的 */
  score: number;
}

export interface MatchSummary {
  version: 2;
  jdSourceId: string;
  /** 输出语言。2026-11-20 起固定为 'zh'（产品负责人定：插件给自己看的内容统一用中文）；更早的 v2 数据可能是 'en' */
  lang: Lang;
  /** 实际拿来对照的简历语言。优先用和 JD 同语言的简历，没有才用另一种 */
  resumeLang: Lang;
  /** 正好 4 个，按 MATCH_DIMENSIONS 的顺序 */
  dimensions: DimensionScore[];
  /** 一段总评，2-4 句，像把简历发给 AI 问「我适不适合」时得到的回答 */
  overview: string;
  /** 能用上的地方，最多 3 条，每条一句 */
  strengths: string[];
  /** 主要差距，最多 3 条，每条一句 */
  gaps: string[];
  /** 一句建议：投、不投，还是投但要注意什么 */
  advice: string;
  /**
   * 岗位描述里明确写出的「申请材料用什么语言」，例如「请投递英文简历」「Please apply with a Chinese resume」。
   * quote 是 JD 原文（engine 会核对，找不到就置 null）。只写了「英语流利」这类能力要求的不算。没有就是 null。
   * 和 pack.lang 不一致时，界面提醒用户，并给「改用 X 简历」按钮；一致或为 null 时什么都不显示。
   */
  langRequirement?: LangRequirement | null;
  createdAt: string; // ISO 时间
}

export interface LangRequirement {
  lang: Lang;
  /** JD 原文 */
  quote: string;
}

/** 第 1 轮早期存下的旧格式（逐条对照）。只用来认出旧数据，界面提示「重新收一次」 */
export interface LegacyMatchSummaryV1 {
  version?: undefined;
  jdSourceId: string;
  lang: Lang;
  items: unknown[];
  createdAt: string;
}

export function isMatchV2(match: MatchSummary | LegacyMatchSummaryV1 | undefined): match is MatchSummary {
  return !!match && match.version === 2;
}

// ---------- 总分和结论档：程序算 ----------

/** 总分 = 4 个维度的平均数（四舍五入）。权重先都是 25%，以后要调只改这里 */
export function overallScore(summary: Pick<MatchSummary, 'dimensions'>): number {
  if (!summary.dimensions.length) return 0;
  const sum = summary.dimensions.reduce((acc, d) => acc + d.score, 0);
  return Math.round(sum / summary.dimensions.length);
}

export type MatchVerdict = 'strong' | 'good' | 'moderate' | 'weak' | 'poor';

/** 分界线：80 / 60 / 40 / 20 */
export function matchVerdict(score: number): MatchVerdict {
  if (score >= 80) return 'strong';
  if (score >= 60) return 'good';
  if (score >= 40) return 'moderate';
  if (score >= 20) return 'weak';
  return 'poor';
}

export const MATCH_VERDICT_LABELS: Record<MatchVerdict, Record<Lang, string>> = {
  strong: { zh: '很合适', en: 'Strong fit' },
  good: { zh: '合适', en: 'Good fit' },
  moderate: { zh: '一般', en: 'Moderate fit' },
  weak: { zh: '偏弱', en: 'Weak fit' },
  poor: { zh: '不合适', en: 'Poor fit' },
};

/** 一个简历都没导入时 buildMatch 抛这个错误；ui 照样保存公司包（不带 match），并显示这句话 */
export const NO_RESUME_MESSAGE = '还没有导入简历：请先在管理页导入简历，再看匹配度。';
export class NoResumeError extends Error {
  constructor() {
    super(NO_RESUME_MESSAGE);
    this.name = 'NoResumeError';
  }
}

// ---------- 模型输出格式 ----------

const dimensionEnum = { type: 'string', enum: MATCH_DIMENSIONS } as const satisfies JsonSchema;

/** 模型输出：公司名、岗位名、4 个维度分、总评、优势、差距、一句建议、JD 里的申请语言要求。文字一律用中文 */
export const matchOutputSchema = {
  type: 'object',
  properties: {
    company: { type: 'string', description: 'JD 里的公司名，找不到就输出空字符串' },
    role: { type: 'string', description: 'JD 里的岗位名，找不到就输出空字符串' },
    dimensions: {
      type: 'array',
      description: '4 个维度各一项，按评分尺打 0-100 的整数',
      items: {
        type: 'object',
        properties: { dimension: dimensionEnum, score: { type: 'integer' } },
        required: ['dimension', 'score'],
        additionalProperties: false,
      },
    },
    overview: { type: 'string', description: '一段总评，2-4 句：整体合不合适、为什么' },
    strengths: { type: 'array', description: '能用上的地方，最多 3 条，每条一句', items: { type: 'string' } },
    gaps: { type: 'array', description: '主要差距，最多 3 条，每条一句', items: { type: 'string' } },
    advice: { type: 'string', description: '一句建议：投、不投，还是投但要注意什么' },
    langRequirement: {
      description: 'JD 明确要求申请材料（简历等）用哪种语言时填写，quote 逐字复制 JD 原句；只写了语言能力要求（如「英语流利」）或没写，就输出 null',
      anyOf: [
        {
          type: 'object',
          properties: {
            lang: { type: 'string', enum: ['zh', 'en'] },
            quote: { type: 'string' },
          },
          required: ['lang', 'quote'],
          additionalProperties: false,
        },
        { type: 'null' },
      ],
    },
  },
  required: ['company', 'role', 'dimensions', 'overview', 'strengths', 'gaps', 'advice', 'langRequirement'],
  additionalProperties: false,
} as const satisfies JsonSchema;

// ---------- 校验 ----------

/** 4 个维度齐全、不重复，分数是 0-100 的整数。不通过 = 整个结果不能用 */
export function validateDimensionScores(value: unknown): ValidationResult {
  const errors = validateSchema(matchOutputSchema.properties.dimensions, value);
  if (errors.length) return result(errors);
  const dims = value as DimensionScore[];
  const seen = new Set<string>();
  dims.forEach((d, i) => {
    if (d.score < 0 || d.score > 100) errors.push(`$[${i}].score: 应在 0-100 之间`);
    if (seen.has(d.dimension)) errors.push(`$[${i}].dimension: 「${d.dimension}」重复`);
    seen.add(d.dimension);
  });
  for (const key of MATCH_DIMENSIONS) if (!seen.has(key)) errors.push(`$: 缺少维度「${key}」`);
  return result(errors);
}

/** 需要提醒用户换简历语言吗：JD 明确要求的语言和公司包当前语言不一样 */
export function langConflict(packLang: Lang, match: Pick<MatchSummary, 'langRequirement'>): LangRequirement | null {
  const req = match.langRequirement;
  return req && req.lang !== packLang ? req : null;
}

/** 按 MATCH_DIMENSIONS 的顺序排好 */
export function sortDimensions(dims: DimensionScore[]): DimensionScore[] {
  return MATCH_DIMENSIONS.map((key) => dims.find((d) => d.dimension === key)).filter((d): d is DimensionScore => !!d);
}
