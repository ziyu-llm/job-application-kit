// 点框填：用户在网申页上点中一个框，侧边栏列出可以填的内容。见 docs/product.md 第 5 节「网申填表」。
// 只靠框的标题猜「这个框要什么」，不去猜整张表；猜不出来就什么都不推荐，让用户自己在列表里找。
// 推荐出来的内容也要用户点「填入」才写进去。
import type { Lang } from './common';
import { type Job, type OpenAnswer, changeDecision, changeHasBlank, decidedChangeText, openAnswerBlocked, openAnswerText } from './job';
import type { FocusedField } from './messages';
import { legacyView } from './entries';
import { FIELD_KEYS, FORM_INFO_KEYS, FORM_INFO_LABELS, THOUGHT_TOPICS, thoughtLabel, type FieldSection, type FormInfoKey, type Profile, type ProfileField, type ProfileThought, type ThoughtTopic } from './profile';

/** 可以被推荐的资料：简历拆出来的字段（section.key），或网申常用资料（form.key） */
export type FillTargetKey = `${FieldSection}.${string}` | `form.${FormInfoKey}` | `thought.${ThoughtTopic}`;

/** 各段经历通用的「开始 / 结束」说法；入学、毕业这类只属于教育的另外写 */
const START_WORDS = ['开始时间', '起始时间', '开始日期', 'start date', 'from date', 'start'] as const;
const END_WORDS = ['结束时间', '截止时间', '结束日期', 'end date', 'to date', 'end'] as const;

/**
 * 关键词表：框的标题 / placeholder / name 里出现这些词，就推荐对应的资料。
 * 全部小写比较。英文按整词匹配，中文看包含。
 * 标题带问号的是开放题，不对简历字段。
 * 多个目标都命中时，命中的关键词越长越靠前；一个短词如果整个落在别的目标命中的长词里，就不算命中
 * （「First Name」里的 name 不再推荐全名，「紧急联系人电话」里的「电话」不再推荐本人手机）。
 * 经历类目标（教育 / 实习 / 项目）同一个词可以出现在几个目标里，侧边栏每段经历列一条，用户自己挑。
 */
export const FILL_HINTS: Partial<Record<FillTargetKey, readonly string[]>> = {
  'form.firstName': ['first name', 'given name', 'firstname', 'first_name', 'preferred first name'],
  'form.lastName': ['last name', 'family name', 'surname', 'lastname', 'last_name'],
  'basic.name': ['姓名', '名字', 'full name', 'your name', 'legal name', 'name'],
  'basic.phone': ['手机', '电话', '手机号码', '联系电话', '联系方式', 'phone', 'phone number', 'mobile', 'telephone', 'tel'],
  'basic.email': ['邮箱', '电子邮件', '电子邮箱', 'e-mail', 'email', 'email address'],
  'basic.city': ['现居', '所在城市', '现居住地', 'current city', 'current location', 'location', 'city'],
  'basic.github': ['github'],
  'basic.website': ['个人网站', '个人主页', 'website', 'portfolio', 'homepage', 'personal website'],
  'education.school': ['学校', '院校', '毕业院校', '学校名称', 'school', 'school name', 'university', 'college', 'institution', 'name of school'],
  'education.degree': ['学历', '学位', 'degree', 'degree type', 'level of education'],
  'education.major': ['专业', '专业名称', 'major', 'field of study', 'area of study', 'discipline', 'concentration'],
  'education.gpa': ['gpa', '绩点', '平均分', 'grade point average'],
  'education.courses': ['主修课程', '课程', 'courses', 'coursework', 'relevant coursework'],
  'experience.company': ['公司', '公司名称', '单位', '工作单位', '实习单位', '实习公司', 'employer', 'employer name', 'company', 'company name', 'organization', 'organisation'],
  'experience.title': ['职位', '职位名称', '岗位', '岗位名称', '职务', '担任职务', 'job title', 'position', 'position title', 'title'],
  'experience.description': ['工作内容', '工作描述', '实习内容', '实习描述', '工作职责', '职责', 'job description', 'responsibilities', 'duties', 'description', 'describe your role'],
  'experience.start': START_WORDS,
  'experience.end': END_WORDS,
  'project.name': ['项目名称', '项目名', 'project name', 'project title'],
  'project.role': ['项目角色', '担任角色', '项目职务', 'your role in the project', 'role in project'],
  'project.description': ['项目描述', '项目内容', '项目介绍', 'project description', 'description'],
  'project.link': ['项目链接', '项目地址', 'project link', 'project url'],
  'project.start': START_WORDS,
  'project.end': END_WORDS,
  'education.start': [...START_WORDS, '入学时间', '入学日期', 'enrollment date'],
  'education.end': [...END_WORDS, '毕业时间', '毕业日期', 'graduation date', 'expected graduation'],
  'skill.skills': ['技能', '专业技能', 'skills'],
  'award.award': ['获奖', '奖项', '荣誉', '获奖情况', 'awards', 'honors', 'honours'],
  'form.gender': ['性别', 'gender'],
  'form.birthDate': ['出生日期', '出生年月', '生日', 'date of birth', 'birth'],
  'form.politicalStatus': ['政治面貌'],
  'form.ethnicity': ['民族'],
  'form.nativePlace': ['籍贯'],
  'form.hukou': ['户口', '户籍', '生源地'],
  'form.country': ['现居国家', '国家/地区', '国家或地区', '所在国家', 'country', 'country/region', 'country of residence'],
  'form.province': ['省份', '所在省', 'state', 'province', 'state/province'],
  'form.address': ['详细地址', '通讯地址', '家庭住址', '现居住址', 'street address', 'address line 1', 'home address', 'mailing address'],
  'form.postalCode': ['邮编', '邮政编码', 'postal code', 'zip code', 'zip', 'postcode'],
  'form.expectedCity': ['期望城市', '意向城市', '意向工作城市', '期望工作城市', '期望工作地', '意向工作地', '工作地点', 'preferred location', 'preferred city', 'desired location'],
  'form.expectedSalary': ['期望薪资', '期望月薪', '薪资要求', 'expected salary', 'salary'],
  'form.availableFrom': ['到岗', '入职时间', '可实习时间', 'available from', 'availability', 'available start date', 'when can you start'],
  'form.internDaysPerWeek': ['每周实习', '每周可实习', '每周出勤', 'days per week'],
  'form.acceptTransfer': ['调剂', '接受调剂', '服从调剂'],
  'form.expectedRole': ['职位方向', '期望职位', '意向职位', '期望岗位', '意向岗位', '期望职能', '应聘方向', '求职方向'],
  'form.language': ['语种', '外语语种', '语言类型', '语言种类'],
  'form.languageScores': ['四级', '六级', 'cet', '英语水平', '外语水平', '语言成绩', '英语等级', '英语成绩', '外语成绩', '外语等级', '语言考试成绩', '语言考试类型', 'ielts', 'toefl', '雅思', '托福'],
  'form.gradeRank': ['排名', '成绩排名', '专业排名', '年级排名', '班级排名', 'rank', 'class rank'],
  'form.emergencyContactName': ['紧急联系人', 'emergency contact'],
  'form.emergencyContactPhone': ['紧急联系人电话', '紧急联系电话', '紧急联系人手机', 'emergency phone', 'emergency contact phone'],
  'form.linkedin': ['linkedin', '领英'],
};

/** 开放题的关键词。「其他」没有固定说法，只靠题目对（matchThoughts） */
const THOUGHT_HINTS: Record<Exclude<ThoughtTopic, 'other'>, readonly string[]> = {
  self_evaluation: ['自我评价', '自我介绍', '自我描述', '个人评价', '个人简介', '介绍一下自己', '介绍你自己', 'self-evaluation', 'self evaluation', 'self-assessment', 'self assessment', 'self-introduction', 'self introduction', 'about yourself', 'introduce yourself', 'about me', 'personal statement'],
  why_ai: ['求职动机', '应聘动机', '申请动机', '申请理由', '申请原因', '应聘理由', '应聘原因', '求职原因', '为什么申请', '为什么应聘', '为什么选择', '为什么投递', '为什么想', '为什么做', 'motivation', 'why do you want', 'why are you interested', 'why are you applying'],
  career_direction: ['职业规划', '职业发展', '职业方向', '职业目标', '发展规划', '未来规划', 'career plan', 'career plans', 'career goal', 'career goals', 'career objective', 'career objectives', 'career aspirations'],
  strength: ['优势', '核心竞争力', '个人特长', 'strength', 'strengths', 'why should we hire you'],
};

export interface FillCandidate {
  /** 列表里显示的名字，例如「学校 · 第 1 段」「户口所在地」「开放题：自我评价」 */
  label: string;
  /** 要填进去 / 复制的文字。datePart 不为空时，这里已经是拆出来的年或月 */
  value: string;
  from: 'field' | 'form' | 'answer' | 'thought';
  /**
   * field = ProfileField.id（「全部获奖」合并的那条是 `award.all`）；form = FormInfoKey；answer = OpenAnswer.id；thought = ProfileThought.id
   */
  refId: string;
  /** 只有 answer 会是 true：正文里还有没补的【填：……】，不能填，界面显示原因 */
  blocked: boolean;
  /** 这次投递是英文，但这一项只有中文版（或反过来）时，拿另一种语言顶上，界面标「中文」/「英文」小标签 */
  otherLang?: Lang;
  /** First / Last name 没填时，从英文简历的姓名按空格拆出来的。界面提示「由英文姓名拆分，请核对」 */
  derived?: boolean;
  /** 框只要年或只要月（Month / Year 分开的下拉框）。value 是拆好的那一部分，raw 是原来的整段时间 */
  datePart?: DatePart;
  raw?: string;
  /**
   * 第 3 轮（2026-11-22）：这一项里有一句被这个岗位采用了的改动换掉了（value 已经是换过的）。
   * 界面标「改过的句子」小标签；original 是换之前的原文。
   */
  tailored?: true;
  original?: string;
}

export type DatePart = 'year' | 'month';

/** 框的标题 + placeholder + name 拼起来，小写 */
function haystack(f: Pick<FocusedField, 'label' | 'placeholder' | 'name'>) {
  return `${f.label} ${f.placeholder} ${f.name}`.toLowerCase();
}

/** 关键词在文字里出现的所有位置。英文按整词（tel 不能命中 hotel），中文直接看包含 */
function hitSpans(text: string, word: string): [number, number][] {
  const out: [number, number][] = [];
  if (/[^\x00-\x7f]/.test(word)) {
    for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1)) out.push([i, i + word.length]);
    return out;
  }
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?<![a-z])${escaped}(?![a-z])`, 'g');
  for (let m = re.exec(text); m; m = re.exec(text)) out.push([m.index, m.index + word.length]);
  return out;
}

/** 命中的目标，按命中关键词的长度从长到短排；被别的目标的长词整个盖住的短词不算 */
export function matchFillTargets(field: Pick<FocusedField, 'label' | 'placeholder' | 'name'>): FillTargetKey[] {
  // 标题是一句问话（带问号）就是开放题，不拿简历字段去对：「Why do you want to join our company?」不推荐公司名
  if (/[?？]/.test(field.label)) return [];
  const text = haystack(field);
  const hits: { key: FillTargetKey; start: number; end: number }[] = [];
  for (const [key, words] of Object.entries(FILL_HINTS) as [FillTargetKey, readonly string[]][]) {
    for (const w of words) for (const [start, end] of hitSpans(text, w)) hits.push({ key, start, end });
  }
  const covered = (h: (typeof hits)[number]) =>
    hits.some((o) => o.key !== h.key && o.start <= h.start && o.end >= h.end && o.end - o.start > h.end - h.start);
  const best = new Map<FillTargetKey, number>();
  for (const h of hits) {
    if (covered(h)) continue;
    best.set(h.key, Math.max(best.get(h.key) ?? 0, h.end - h.start));
  }
  return [...best.entries()].sort((a, b) => b[1] - a[1]).map(([key]) => key);
}

/**
 * 框只要年或只要月吗？看标题里有没有整词 month / year / 月份 / 年份（Apple、Workday 这类表常见）。
 * 「Start Month」也算 month。都没有返回 null。
 */
export function dateFieldPart(field: Pick<FocusedField, 'label' | 'placeholder' | 'name'>): DatePart | null {
  const text = haystack(field);
  if (hitSpans(text, 'month').length || text.includes('月份')) return 'month';
  if (hitSpans(text, 'year').length || text.includes('年份')) return 'year';
  return null;
}

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * 从一段时间文字里认出年和月：2023.03、2023-3、2023/03、2023年3月、Mar 2023、March 2023、03/2023、2023。
 * 「至今 / Present」之类认不出年份，返回 null。月份认不出时 month 为 null。
 */
export function parseYearMonth(value: string): { year: number; month: number | null } | null {
  const v = value.trim();
  const year = v.match(/(?<!\d)(19|20)\d{2}(?!\d)/);
  if (!year) return null;
  const y = Number(year[0]);
  const valid = (m: number) => (m >= 1 && m <= 12 ? m : null);
  const after = v.match(/(?<!\d)(?:19|20)\d{2}\s*[.\-/年]\s*(\d{1,2})(?!\d)/);
  if (after) return { year: y, month: valid(Number(after[1])) };
  const before = v.match(/(?<!\d)(\d{1,2})\s*[.\-/]\s*(?:19|20)\d{2}(?!\d)/);
  if (before) return { year: y, month: valid(Number(before[1])) };
  const lower = v.toLowerCase();
  const named = MONTHS_EN.findIndex((m) => new RegExp(`(?<![a-z])${m.slice(0, 3).toLowerCase()}(?:${m.slice(3).toLowerCase()})?\\.?(?![a-z])`).test(lower));
  return { year: y, month: named >= 0 ? named + 1 : null };
}

/** 把整段时间拆成要填的那一部分：年 → 「2023」；月 → 英文投递「March」，中文投递「3月」。拆不出返回 null */
export function datePartText(value: string, part: DatePart, lang: Lang): string | null {
  const ym = parseYearMonth(value);
  if (!ym) return null;
  if (part === 'year') return String(ym.year);
  if (ym.month === null) return null;
  return lang === 'en' ? MONTHS_EN[ym.month - 1]! : `${ym.month}月`;
}

/**
 * 原生下拉框：在选项里找和要填的值对得上的那一项。
 * 先找完全一样的（忽略大小写和空白），再找互相包含的；对不上就返回 null（侧边栏提示用户自己选）。
 */
export function matchSelectOption(options: readonly string[], value: string): string | null {
  const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  const v = norm(value);
  if (!v) return null;
  const exact = options.find((o) => norm(o) === v);
  if (exact !== undefined) return exact;
  const partial = options.filter((o) => norm(o) && (norm(o).includes(v) || v.includes(norm(o))));
  return partial.length === 1 ? partial[0]! : null;
}

/**
 * 侧边栏往原生下拉框里填一条候选时用这个，不要直接用 matchSelectOption：
 * 年 / 月候选会按数字对选项（March 能对上「3」「03」「Mar」「三月」「3月」），其余候选走 matchSelectOption。
 */
export function matchCandidateOption(options: readonly string[], c: Pick<FillCandidate, 'value' | 'datePart' | 'raw'>): string | null {
  if (!c.datePart || !c.raw) return matchSelectOption(options, c.value);
  const ym = parseYearMonth(c.raw);
  if (!ym) return null;
  if (c.datePart === 'year') return options.find((o) => o.trim() === String(ym.year)) ?? null;
  if (ym.month === null) return null;
  const m = ym.month;
  const cn = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'][m - 1]!;
  const name = MONTHS_EN[m - 1]!.toLowerCase();
  const ok = (o: string) => {
    const t = o.trim().toLowerCase().replace(/\.$/, '');
    return t === name || t === name.slice(0, 3) || t === name.slice(0, 4) || Number(t) === m
      || t === `${m}月` || t === `0${m}月` || t === `${cn}月`;
  };
  const found = options.filter(ok);
  return found.length === 1 ? found[0]! : null;
}

const SECTION_LABELS: Record<FieldSection, string> = {
  basic: '基本信息', education: '教育经历', experience: '实习经历', project: '项目经历', skill: '技能', award: '证书和获奖', intro: '个人简介', language: '语言', link: '链接',
};

const KEY_LABELS: Record<string, string> = {
  name: '姓名', phone: '电话', phoneCode: '电话区号', phoneType: '电话类型', socialPlatform: '社交平台', email: '邮箱', city: '所在城市', github: 'GitHub', website: '个人网站',
  school: '学校', degree: '学历', major: '专业', start: '开始时间', end: '结束时间', gpa: 'GPA', courses: '课程', note: '补充说明',
  company: '公司', title: '职位', description: '描述', role: '角色', link: '链接', skills: '技能', award: '获奖', issuer: '颁发单位', date: '获奖时间', current: '目前在职',
};

/** 每个目标给用户看的中文名，例如「实习经历 · 职位」「英文名（First name）」 */
export function fillTargetLabel(key: FillTargetKey): string {
  if (key.startsWith('thought.')) return THOUGHT_TOPICS[key.slice(8) as ThoughtTopic];
  if (key.startsWith('form.')) return FORM_INFO_LABELS[key.slice(5) as FormInfoKey].label;
  const [section, k] = key.split('.') as [FieldSection, string];
  if (section === 'project' && k === 'name') return '项目名称';
  if (section === 'basic' || section === 'skill' || section === 'award') return KEY_LABELS[k] ?? k;
  return `${SECTION_LABELS[section]} · ${KEY_LABELS[k] ?? k}`;
}

type Ctx = { profile: Profile; lang: Lang; job?: Pick<Job, 'openAnswers' | 'tailoring' | 'progress'> };

/**
 * 填网申优先用改后句（2026-11-22 产品负责人定）：简历字段的内容里完整出现了这个岗位一条「采用」或「自己改」的原句，
 * 就换成改后的那句（建议删掉的就删掉），标 tailored，这样表格和交出去的简历对得上。
 * 只换来自简历字段（from = 'field'）、语言和改动清单一致（或中英共用）的；未决定、不采用的不换。
 * 改后的文字里还有没补的【填：……】的也不换，免得半成品被填进表里。
 * 局限：原句跨了几个字段（字段内容只是原句的一部分）时换不了，照旧给原文。
 * suggestFill 已经调过；侧边栏「在全部资料里找」那份列表自己拼的，也要过一遍这个函数。
 */
export function withTailoredText(
  candidates: readonly FillCandidate[],
  profile: Pick<Profile, 'fields'>,
  job: Pick<Job, 'tailoring' | 'progress'> | undefined,
): FillCandidate[] {
  const t = job?.tailoring;
  if (!t || !job) return [...candidates];
  const used = t.changes.filter((c) => {
    const d = changeDecision(job, c);
    return c.before.trim() && (d === 'edit' || d === 'accept') && !changeHasBlank(job, c);
  });
  if (!used.length) return [...candidates];
  const langOf = new Map(profile.fields.map((f) => [f.id, f.lang]));
  return candidates.map((cand) => {
    if (cand.from !== 'field' || cand.datePart) return cand;
    const langs = cand.refId === 'award.all'
      ? profile.fields.filter((f) => f.section === 'award' && cand.value.includes(f.value)).map((f) => f.lang)
      : [langOf.get(cand.refId)];
    if (!langs.every((l) => l === t.lang || l === 'shared')) return cand;
    let value = cand.value;
    let hit = false;
    for (const c of used) {
      const at = value.indexOf(c.before);
      if (at < 0) continue;
      value = value.slice(0, at) + decidedChangeText(job, c) + value.slice(at + c.before.length);
      hit = true;
    }
    if (!hit) return cand;
    value = value.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return { ...cand, value, tailored: true as const, original: cand.value };
  });
}

/** 简历字段：同语言（或中英共用）优先；这一项一条都没有，就拿另一种语言的顶上，标 otherLang */
function fieldsFor(profile: Profile, lang: Lang, section: FieldSection, key: string): { fields: ProfileField[]; otherLang?: Lang } {
  const of = (l: Lang) => profile.fields
    .filter((f) => f.section === section && f.key === key && (f.lang === l || f.lang === 'shared') && f.value.trim())
    .sort((a, b) => a.index - b.index);
  const same = of(lang);
  if (same.length) return { fields: same };
  const other: Lang = lang === 'zh' ? 'en' : 'zh';
  const fallback = of(other);
  return fallback.length ? { fields: fallback, otherLang: other } : { fields: [] };
}

/** 英文简历里的姓名按空格拆：第一个词是 First name，最后一个词是 Last name。只有一个词或不是英文就拆不出 */
export function splitEnglishName(profile: Profile): { firstName: string; lastName: string } | null {
  const name = profile.fields.find((f) => f.section === 'basic' && f.key === 'name' && f.lang === 'en')?.value.trim();
  if (!name || !/^[A-Za-z][A-Za-z .'\-]*$/.test(name)) return null;
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length < 2) return null;
  return { firstName: words[0]!, lastName: words[words.length - 1]! };
}

function candidatesFor(target: FillTargetKey, ctx: Ctx, part: DatePart | null): FillCandidate[] {
  if (target.startsWith('form.')) {
    const key = target.slice(5) as FormInfoKey;
    const value = ctx.profile.formInfo?.[key]?.trim();
    if (value) return [{ label: FORM_INFO_LABELS[key].label, value, from: 'form', refId: key, blocked: false }];
    if (key === 'firstName' || key === 'lastName') {
      const split = splitEnglishName(ctx.profile);
      if (split) return [{ label: FORM_INFO_LABELS[key].label, value: split[key], from: 'form', refId: key, blocked: false, derived: true }];
    }
    return [];
  }
  const [section, key] = target.split('.') as [FieldSection, string];
  const { fields, otherLang } = fieldsFor(ctx.profile, ctx.lang, section, key);
  const out: FillCandidate[] = [];
  const isDate = key === 'start' || key === 'end';
  for (const f of fields) {
    const nth = section === 'basic' || section === 'skill' ? '' : `第 ${f.index + 1} 段`;
    const label = section === 'award' ? `获奖 · 第 ${f.index + 1} 条` : nth ? `${SECTION_LABELS[section]} · ${nth} · ${KEY_LABELS[key] ?? key}` : fillTargetLabel(target);
    const base: FillCandidate = { label, value: f.value, from: 'field', refId: f.id, blocked: false, ...(otherLang ? { otherLang } : {}) };
    if (isDate && part) {
      const text = datePartText(f.value, part, ctx.lang);
      if (text) out.push({ ...base, value: text, datePart: part, raw: f.value });
      continue;
    }
    out.push(base);
  }
  if (section === 'award' && fields.length > 1) {
    out.unshift({
      label: `全部获奖（${fields.length} 条）`, value: fields.map((f) => f.value).join('\n'), from: 'field', refId: 'award.all', blocked: false,
      ...(otherLang ? { otherLang } : {}),
    });
  }
  return out;
}

/** 框只写了 Month / Year、没别的线索时，列出所有经历的开始和结束时间 */
const ALL_DATE_TARGETS: FillTargetKey[] = ['experience.start', 'experience.end', 'education.start', 'education.end', 'project.start', 'project.end'];

function targetsFor(field: FocusedField): { targets: FillTargetKey[]; part: DatePart | null } {
  const part = dateFieldPart(field);
  const targets = matchFillTargets(field);
  if (!part) return { targets, part };
  const dates = targets.filter((t) => t.endsWith('.start') || t.endsWith('.end'));
  return { targets: dates.length ? dates : ALL_DATE_TARGETS, part };
}

/** 框问的是哪个开放题主题。下拉框不算；带问号的题目照样认 */
function thoughtTopicsFor(field: FocusedField): Exclude<ThoughtTopic, 'other'>[] {
  if (field.tag === 'select') return [];
  const text = haystack(field);
  return (Object.entries(THOUGHT_HINTS) as [Exclude<ThoughtTopic, 'other'>, readonly string[]][])
    .filter(([, words]) => words.some((w) => hitSpans(text, w).length))
    .map(([topic]) => topic);
}

/** 用户写的题目和框的标题是同一道题：去掉标点空白后一样，或一方完整包含另一方（至少 4 个字，免得「其他」这类短词乱对） */
function sameQuestion(title: string, label: string): boolean {
  const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const [a, b] = [norm(title), norm(label)];
  if (!a || !b) return false;
  return a === b || (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a)));
}

/** 用户自己写的开放题：题目对得上的在前，主题对得上的在后。这次投递的语言没有时，拿另一种语言的顶上 */
function matchThoughts(field: FocusedField, ctx: Ctx): FillCandidate[] {
  if (field.tag === 'select') return [];
  const topics: ThoughtTopic[] = thoughtTopicsFor(field);
  const written = ctx.profile.thoughts.filter((t) => t.text.trim());
  const exact = written.filter((t) => sameQuestion(t.title, field.label) || sameQuestion(t.title, field.placeholder));
  const hits = [...exact, ...written.filter((t) => !exact.includes(t) && topics.includes(t.topic))];
  const same = hits.filter((t) => t.lang === ctx.lang);
  return (same.length ? same : hits).map((t) => thoughtCandidate(t, ctx.lang));
}

/** 一条开放题变成可以填的候选 */
export function thoughtCandidate(thought: ProfileThought, lang: Lang): FillCandidate {
  return {
    label: thoughtLabel(thought), value: thought.text, from: 'thought', refId: thought.id, blocked: false,
    ...(thought.lang !== lang ? { otherLang: thought.lang } : {}),
  };
}

/**
 * 给被点中的框推荐可以填的内容：
 * - 用户自己写的开放题排最前（matchThoughts）
 * - 按 FILL_HINTS 命中的资料。简历字段不再需要「确认」，全部可用（第 2 轮反馈，2026-11-21 产品负责人定）
 * - 语言和这次投递一致（或中英共用）的优先；某一项一条都没有，就拿另一种语言的顶上，标 otherLang
 * - 同一 key 有多段经历时每段一条；获奖不止一条时，最前面多一条「全部获奖」合在一起
 * - First / Last name 没填时从英文姓名拆，标 derived
 * - 框只要年或月时（dateFieldPart），时间类候选拆成那一部分
 * - 这个岗位采用了的改动，原句出现在简历字段里时换成改后句（withTailoredText）
 * - 多行文本框（textarea / contenteditable）另外列出这家公司所有开放题回答，还有没补的【填：……】的标 blocked
 * 没命中任何资料时，返回的列表可能是空的；用 fillMissingMessage 告诉用户缺什么。
 */
export function suggestFill(field: FocusedField, input: Ctx): FillCandidate[] {
  const ctx = { ...input, profile: legacyView(input.profile, input.lang) };
  const { targets, part } = targetsFor(field);
  const out: FillCandidate[] = [
    ...matchThoughts(field, ctx),
    ...withTailoredText(targets.flatMap((t) => candidatesFor(t, ctx, part)), ctx.profile, ctx.job),
  ];
  if ((field.tag === 'textarea' || field.tag === 'contenteditable') && ctx.job?.openAnswers) {
    for (const a of ctx.job.openAnswers as OpenAnswer[]) {
      out.push({
        label: `开放题：${a.question}`,
        value: openAnswerText(a),
        from: 'answer',
        refId: a.id,
        blocked: openAnswerBlocked(a),
      });
    }
  }
  return out;
}

/**
 * 认出了框要什么、但资料里一条都没有（两种语言都没有）时，给用户看的一句话；
 * 认出了且有资料，或根本没认出来，都返回 null（没认出来时侧边栏照旧说「没认出这个框要填什么」）。
 */
export function fillMissingMessage(field: FocusedField, input: Ctx): string | null {
  const ctx = { ...input, profile: legacyView(input.profile, input.lang) };
  const { targets, part } = targetsFor(field);
  if (!targets.length) {
    const topic = thoughtTopicsFor(field)[0];
    if (!topic || matchThoughts(field, ctx).length) return null;
    return `资料中没有「${THOUGHT_TOPICS[topic]}」，可在主页面「开放题」中补充。`;
  }
  if (targets.some((t) => candidatesFor(t, ctx, part).length)) return null;
  const top = targets[0]!;
  const where = top.startsWith('form.') ? '网申常用资料' : '简历';
  const what = part ? (part === 'year' ? '年份' : '月份') : fillTargetLabel(top);
  return `资料中没有「${what}」，可在主页面「${where}」中补充。`;
}

/** 所有资料 key，给「在全部资料里找」用。外语、链接按原来的几项列（legacyView） */
export const ALL_FILL_TARGETS: FillTargetKey[] = [
  ...(Object.entries(FIELD_KEYS) as [FieldSection, readonly string[]][]).filter(([s]) => s !== 'language' && s !== 'link').flatMap(([s, keys]) =>
    keys.map((k) => `${s}.${k}` as FillTargetKey),
  ),
  ...FORM_INFO_KEYS.map((k) => `form.${k}` as FillTargetKey),
];
