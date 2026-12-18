// 出处和「带出处的句子」：所有生成内容的最小单位。规则见 docs/product.md 第 2 节、docs/tech.md 第 3–4 节。
import { type JsonSchema, type Lang, type ValidationResult, result, validateSchema } from './common';

/** 可以被引用的资料种类 */
export type SourceKind =
  | 'resume' // 条目拼成的简历（中 / 英各一份，见 resume-doc.ts）
  | 'profile_field' // 用户确认过的网申字段
  | 'profile_thought' // 用户自己写的开放题答案（自我评价、求职动机等）
  | 'deep_notes' // 深度履历的一条（只写中文）
  | 'jd' // 岗位描述
  | 'interview_note'; // 面经

/** 属于「用户本人资料」的出处。技术词、数字等事实只认这几类。 */
export const USER_SOURCE_KINDS: readonly SourceKind[] = [
  'resume',
  'profile_field',
  'profile_thought',
  'deep_notes',
];

/** 深度履历里每件事的归属：我做的 / 我参与的 / 团队做的 */
export type Ownership = 'mine' | 'participated' | 'team';

export interface Source {
  /** 约定见下方 sourceId */
  id: string;
  kind: SourceKind;
  lang: Lang;
  text: string;
  /** 面经、岗位描述的原文链接 */
  url?: string;
  /** 只有 deep_notes 有：这件事是谁做的。写回答时靠它分清「我做的」和「团队做的」 */
  ownership?: Ownership;
}

/**
 * Source.id 的统一写法。所有模块都用这几个函数生成 id，不要手拼字符串。
 */
export const sourceId = {
  resume: (lang: Lang) => `resume:${lang}`,
  profileField: (fieldId: string) => `field:${fieldId}`,
  profileThought: (thoughtId: string) => `thought:${thoughtId}`,
  deepNote: (noteId: string, itemId: string) => `deep:${noteId}:${itemId}`,
  jd: (jobId: string) => `jd:${jobId}`,
  interviewNote: (jobId: string, noteId: string) => `interview:${jobId}:${noteId}`,
};

export interface Citation {
  sourceId: string;
  /** 必须逐字出现在 Source.text 里（比较前统一空白和全角 / 半角） */
  quote: string;
}

export type SentenceKind = 'fact' | 'general' | 'company' | 'gap' | 'example' | 'world';

export interface SourcedSentence {
  id: string;
  text: string;
  /**
   * fact = 关于用户的事实，必须有出处；general = 通用技术知识，不需要出处但界面要单独标出；
   * company = 关于这家公司 / 这个岗位的话（第 2 轮加，用于「为什么申请」），只能引用岗位描述，不能说用户自己；
   * gap = 承认自己没有某项经验的话（第 4 轮加，只在面试参考回答里用，例如「我没有用过 Spark」）。
   *   「没有」找不到原文可引，所以不需要出处；但整句只能说缺什么，不能夹带做过的事。
   *   改简历和开放题的模型输出格式里没有这一种。
   * example = 开放题参考答案里关于用户、资料里没有的话，按常见情况写的示例，要用户改成自己的（2026-12-18 加，ADR 0014）；
   * world = 开放题里关于公司 / 行业、岗位描述里没有、模型凭自己知道的写的话，要用户核对（2026-12-18 加，ADR 0014）。
   *   这两种只在开放题里有，不需要出处。
   */
  kind: SentenceKind;
  /** fact 至少 1 条；company 至少 1 条且全部来自岗位描述；general 和 gap 可以是空的 */
  citations: Citation[];
  /** 2026-12-13 前生成的内容：找不到出处时留的空，例如【填：数据来源】。现在不再留空，一律是 null */
  placeholder: string | null;
}

/** 留空的写法：text 里出现【填：……】。现在只有以前生成的、或用户手改留下的内容里会有 */
export const PLACEHOLDER_PATTERN = /【填[:：][^】]*】/g;

/** 整句只有留空时，返回空里写的内容；句子里还有别的话就是 null */
export function wholePlaceholder(text: string): string | null {
  return text.trim().match(/^【填[:：]([^】]*)】[\s。.]*$/)?.[1]?.trim() ?? null;
}

export const citationSchema = {
  type: 'object',
  properties: {
    sourceId: { type: 'string', description: '被引用资料的 id，必须是提供给你的资料列表里的 id' },
    quote: { type: 'string', description: '从该资料原文逐字复制的片段，不得改写' },
  },
  required: ['sourceId', 'quote'],
  additionalProperties: false,
} as const satisfies JsonSchema;

export const sourcedSentenceSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    text: { type: 'string' },
    kind: { type: 'string', enum: ['fact', 'general', 'company', 'gap', 'example', 'world'] },
    citations: { type: 'array', items: citationSchema },
    placeholder: { anyOf: [{ type: 'string' }, { type: 'null' }] },
  },
  required: ['id', 'text', 'kind', 'citations', 'placeholder'],
  additionalProperties: false,
} as const satisfies JsonSchema;

/** 格式校验 + 语义校验（fact 必须有出处，除非整句只是留空）。不检查引用是否真实。 */
export function validateSourcedSentence(value: unknown): ValidationResult {
  const errors = validateSchema(sourcedSentenceSchema, value, '$');
  if (errors.length) return result(errors);
  const s = value as SourcedSentence;
  if (!s.text.trim()) errors.push('$.text: 不能为空');
  if (s.kind === 'fact' && s.citations.length === 0 && s.placeholder === null) {
    errors.push('$.citations: fact 句至少要有 1 条出处，找不到出处就留【填：……】');
  }
  if (s.kind === 'company' && s.citations.length === 0) {
    errors.push('$.citations: company 句至少要引用 1 句岗位描述');
  }
  for (const [i, c] of s.citations.entries()) {
    if (!c.quote.trim()) errors.push(`$.citations[${i}].quote: 不能为空`);
  }
  return result(errors);
}
