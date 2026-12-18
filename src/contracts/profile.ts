// 用户资料：简历原文、网申字段、开放题、深度履历。见 docs/product.md 第 3 节。
import { type JsonSchema, type Lang, type ValidationResult, result, validateSchema } from './common';
import type { ResumeFile } from './resume-file';
import type { Ownership } from './source';

/** 导入的简历。2026-12-16 起只是条目的来源，留着核对；生成内容以「我的资料」的条目为准（ADR 0010） */
export interface ResumeDoc {
  lang: Lang;
  /** 从 Word / PDF 提取，或用户粘贴的纯文本 */
  text: string;
  origin: 'docx' | 'pdf' | 'paste';
  fileName?: string;
  /** 网申时自动上传的文件（v0.3 加）。默认就是导入的那份，可以单独换；粘贴的、以前导入的没有 */
  file?: ResumeFile;
  /** 提取时的提示，例如「PDF 可能是双栏，顺序请核对」 */
  warnings: string[];
  importedAt: string; // ISO 时间
  /** 原文里没进任何条目的行，按原来的先后（unrecognizedLines）。没有这一项 = 任务单 15 以前识别的，没记过 */
  unrecognized?: string[];
  /**
   * 原文每一行（不算空行）在原件上怎么摆：靠右放的那一截、加粗的几段字（任务单 21，从 Word / PDF 读出来）。
   * 和 text 的非空行按先后一一对应。粘贴的、任务单 21 以前导入的没有，排版时照旧靠认出来的格子推断
   */
  marks?: LineMark[];
  /**
   * 程序从 PDF 读出来、还没对照页面整理过的原文（任务单 22）。有这一项 = text 是整理过的。
   * 再传同一份文件时拿它比，一样就不再调模型
   */
  read?: string;
}
/** 原文一行在原件上怎么摆。right 是这一行末尾靠右对齐的那一截原字；bold 是加粗的几段原字，按先后 */
export interface LineMark { right?: string; bold?: string[] }

/** award 是证书和获奖；link 中英文共用一份 */
export type FieldSection = 'basic' | 'intro' | 'education' | 'experience' | 'project' | 'skill' | 'award' | 'language' | 'link';

/** 每个 section 允许的字段 key。location 是这段经历所在的城市（2026-12-17 加，简历上印在时间那一行，照原文）。basic 的 github、website 是旧数据，读的时候搬进 link（normalizeProfile） */
export const FIELD_KEYS = {
  basic: ['name', 'phone', 'email', 'city', 'github', 'website'],
  intro: ['summary'],
  education: ['school', 'degree', 'major', 'start', 'end', 'location', 'gpa', 'courses', 'note'],
  experience: ['company', 'title', 'start', 'end', 'location', 'description'],
  project: ['name', 'role', 'start', 'end', 'description', 'link'],
  skill: ['skills'],
  award: ['award', 'issuer', 'date'],
  language: ['name', 'level', 'score'],
  link: ['name', 'url'],
} as const satisfies Record<FieldSection, readonly string[]>;
/** 识别简历时能用的 key */
export const RESUME_FIELD_KEYS = { ...FIELD_KEYS, basic: ['name', 'phone', 'email', 'city'] } as const;

/** 这些字段中英文共用一份（lang = 'shared'） */
export const SHARED_FIELD_KEYS: readonly string[] = ['phone', 'email', 'github', 'website', 'link'];
export const isSharedField = (section: FieldSection, key: string): boolean => section === 'link' || SHARED_FIELD_KEYS.includes(key);

export interface ProfileField {
  /** 例如 `zh.education.0.school` */
  id: string;
  section: FieldSection;
  /** 同一 section 的第几条（basic / skill 恒为 0） */
  index: number;
  key: string;
  value: string;
  lang: Lang | 'shared';
  /** 从简历原文逐字复制的片段，value 必须能在它里面找到 */
  quote: string;
  /**
   * 已废弃（第 2 轮反馈，2026-11-21 产品负责人定）：不再需要逐个确认，拆出来的字段直接能用，读的地方一律不看它。
   * 拆字段时已核对过 value 逐字来自简历原文（fieldFoundInResume），用户手改的就是用户本人的话，所以不影响「不准编造」。
   * 旧数据里会有这一项，保留为可选，不用清理。
   */
  confirmed?: boolean;
  /**
   * 用户在主页面上改过 value 才为 true。
   * 改过的 value 可以不在简历原文里：出处就是用户本人；quote 保留拆字段时的原文片段。
   * 重新识别简历时不带这个标记。
   */
  userEdited?: boolean;
  /** 手动加的一条才有：这一条自己的编号，同一条的几个字段一样（见 addEntry） */
  entry?: string;
}

export function fieldId(lang: Lang | 'shared', section: FieldSection, index: number, key: string) {
  return `${lang}.${section}.${index}.${key}`;
}

/** 网申常用资料在出处里的字段 id，例如 `form.hukou` */
export function formInfoFieldId(key: string) {
  return `form.${key}`;
}

/**
 * 开放题的主题，顺序就是界面上的顺序（2026-12-11 起界面叫「开放题」，原来叫「我的想法」）。
 * why_ai、career_direction 是旧数据里就有的 key，只改了显示的名字，所以旧内容不用转换。
 */
export const THOUGHT_TOPICS = {
  self_evaluation: '自我评价',
  why_ai: '求职动机',
  career_direction: '职业规划',
  strength: '个人优势',
  other: '其他',
} as const;
export type ThoughtTopic = keyof typeof THOUGHT_TOPICS;

/** 用户自己写的开放题答案：网申时可以直接填入，也是生成回答的素材 */
export interface ProfileThought {
  id: string;
  lang: Lang;
  topic: ThoughtTopic;
  /** 题目。只有「其他」需要填；其余主题里有值的是旧数据留下的标题 */
  title: string;
  text: string;
}

/** 一条开放题显示的名字：「自我评价」「求职动机 · 为什么做 AI」；「其他」直接用题目 */
export function thoughtLabel(thought: Pick<ProfileThought, 'topic' | 'title'>): string {
  const title = thought.title.trim();
  const topic = THOUGHT_TOPICS[thought.topic];
  if (!title || title === topic) return topic;
  return thought.topic === 'other' ? title : `${topic} · ${title}`;
}

/** 深度履历：一个项目或一段实习。只写中文 */
export interface DeepNote {
  id: string;
  title: string;
  org?: string;
  period?: string;
  techStack: string[];
  github?: string;
  /** 每件事单独一条，并标明是谁做的 */
  items: { id: string; text: string; ownership: Ownership }[];
}

// ---------- 网申常用资料表（第 2 轮，2026-11-21 产品负责人定） ----------

/**
 * 简历里通常没有、但网申表常问的字段。全部由用户本人填，AI 不猜、不拆、不改。
 * 不存身份证号；外企部分只要 LinkedIn（工作许可、签证担保不要）。
 * expectedRole、acceptTransfer、language、languageLevel（v0.3，2026-12-13 加）：中文网申常问。
 * 值不分中英文，只存一份；顺序就是主页面上的顺序。
 * country 到 postalCode（v0.3 自动填写加）：Workday 这类表每次都问，填一次以后自动带上。
 * 从哪里得知岗位、以前在不在这家公司、有没有亲友在这家公司：每个岗位答案不同，不存（2026-12-16 产品负责人定）。以前存过的值留在数据里，不再使用。
 * firstName / lastName（第 2 轮反馈加）：英文表单的名和姓。没填时点框填会从英文简历姓名按空格拆一份给用户核对。
 */
export const FORM_INFO_KEYS = [
  'firstName',
  'lastName',
  'gender',
  'birthDate',
  'politicalStatus',
  'ethnicity',
  'nativePlace',
  'hukou',
  'country',
  'province',
  'address',
  'postalCode',
  'expectedRole',
  'expectedCity',
  'expectedSalary',
  'availableFrom',
  'internDaysPerWeek',
  'acceptTransfer',
  'relocate',
  'usWorkAuth',
  'usSponsorship',
  'language',
  'languageLevel',
  'languageScores',
  'gradeRank',
  'emergencyContactName',
  'emergencyContactPhone',
  'linkedin',
] as const;
export type FormInfoKey = (typeof FORM_INFO_KEYS)[number];

export const FORM_INFO_LABELS: Record<FormInfoKey, { label: string; placeholder: string }> = {
  firstName: { label: '英文名（First name）', placeholder: '例如：Ke。不填就按英文简历的姓名拆' },
  lastName: { label: '英文姓（Last name）', placeholder: '例如：Chen。不填就按英文简历的姓名拆' },
  gender: { label: '性别', placeholder: '例如：女' },
  birthDate: { label: '出生日期', placeholder: '例如：2003-05-12' },
  politicalStatus: { label: '政治面貌', placeholder: '例如：共青团员' },
  ethnicity: { label: '民族', placeholder: '例如：汉族' },
  nativePlace: { label: '籍贯', placeholder: '例如：浙江杭州' },
  hukou: { label: '户口所在地', placeholder: '例如：上海市' },
  country: { label: '现居国家或地区', placeholder: '' },
  province: { label: '现居省 / 州', placeholder: '英文表用英文，例如：Zhejiang' },
  address: { label: '现居详细地址', placeholder: '英文表用英文，例如：Room 101, 1 Example Road' },
  postalCode: { label: '邮编', placeholder: '例如：310000' },
  expectedRole: { label: '期望职位方向', placeholder: '例如：产品、技术' },
  expectedCity: { label: '期望城市', placeholder: '例如：北京、上海' },
  expectedSalary: { label: '期望薪资', placeholder: '例如：面议' },
  availableFrom: { label: '最快到岗时间', placeholder: '例如：2027-07' },
  internDaysPerWeek: { label: '每周实习天数', placeholder: '例如：5 天' },
  acceptTransfer: { label: '接受调剂', placeholder: '' },
  usWorkAuth: { label: '有美国工作许可', placeholder: '' },
  usSponsorship: { label: '在美国工作需要公司担保签证', placeholder: '' },
  relocate: { label: '愿意为工作搬家', placeholder: '' },
  language: { label: '外语语种', placeholder: '例如：英语' },
  languageLevel: { label: '外语掌握程度', placeholder: '' },
  languageScores: { label: '语言成绩', placeholder: '例如：CET-6 560，雅思 7.0' },
  gradeRank: { label: '成绩排名', placeholder: '例如：前 10%（5/52）' },
  emergencyContactName: { label: '紧急联系人', placeholder: '姓名和关系，例如：张某（母亲）' },
  emergencyContactPhone: { label: '紧急联系人电话', placeholder: '' },
  linkedin: { label: 'LinkedIn 链接', placeholder: 'https://www.linkedin.com/in/…' },
};

/** 没填的 key 不存（或存空字符串，读的时候当没填） */
export type FormInfo = Partial<Record<FormInfoKey, string>>;

export interface Profile {
  resumes: Partial<Record<Lang, ResumeDoc>>;
  fields: ProfileField[];
  thoughts: ProfileThought[];
  deepNotes: DeepNote[];
  /** 第 2 轮新增。旧数据里没有这一项，读的时候当成 {} */
  formInfo?: FormInfo;
}

// ---------- engine 第 1 轮：拆字段的模型输出格式 ----------

/** 交给 structured outputs 的 schema：模型从一份简历里拆出字段 */
export const fieldExtractionSchema = {
  type: 'object',
  properties: {
    fields: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          section: { type: 'string', enum: ['basic', 'intro', 'education', 'experience', 'project', 'skill', 'award', 'language', 'link'] },
          index: { type: 'integer' },
          key: { type: 'string', description: '必须是该 section 允许的 key' },
          value: { type: 'string', description: '字段值，只能是简历原文里的文字，不改写' },
          quote: { type: 'string', description: '包含 value 的简历原文片段，逐字复制' },
        },
        required: ['section', 'index', 'key', 'value', 'quote'],
        additionalProperties: false,
      },
    },
  },
  required: ['fields'],
  additionalProperties: false,
} as const satisfies JsonSchema;

export function validateProfileField(value: unknown): ValidationResult {
  const schema: JsonSchema = {
    type: 'object',
    properties: {
      id: { type: 'string' },
      section: { type: 'string', enum: Object.keys(FIELD_KEYS) },
      index: { type: 'integer' },
      key: { type: 'string' },
      value: { type: 'string' },
      lang: { type: 'string', enum: ['zh', 'en', 'shared'] },
      quote: { type: 'string' },
      confirmed: { type: 'boolean' },
      userEdited: { type: 'boolean' },
      entry: { type: 'string' },
    },
    required: ['id', 'section', 'index', 'key', 'value', 'lang', 'quote'],
    additionalProperties: false,
  };
  const errors = validateSchema(schema, value);
  if (errors.length) return result(errors);
  const f = value as ProfileField;
  const allowed = FIELD_KEYS[f.section] as readonly string[];
  if (!allowed.includes(f.key)) errors.push(`$.key: ${f.section} 下不允许 "${f.key}"`);
  if (f.index < 0) errors.push('$.index: 不能是负数');
  const shared = isSharedField(f.section, f.key);
  if (shared !== (f.lang === 'shared')) {
    errors.push(`$.lang: "${f.key}" ${shared ? '应为' : '不应为'} shared`);
  }
  if (!f.value.trim()) errors.push('$.value: 不能为空');
  return result(errors);
}
