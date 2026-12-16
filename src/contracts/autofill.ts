// 整页自动填写：看网页上扫出来的框，决定哪些拿得准、填什么。规则见 docs/product.md 第 5 节「自动填写」，理由见 ADR 0008。
// 宁可少填，不可填错：标题必须整个对得上（不是「包含这个词」），对不上、对得上好几项的都不填。
// 这里只做判断，不碰网页；扫描和写入在 src/page/autofill.ts。
import type { Lang } from './common';
import { FILL_HINTS, matchCandidateOption, parseYearMonth, datePartText, splitEnglishName, withTailoredText, fillTargetLabel, type DatePart, type FillCandidate, type FillTargetKey } from './fill';
import type { Job } from './job';
import type { FocusedField } from './messages';
import type { PageQuestion } from './questions';
import { CHINA_CITIES, countryEnglish, countryOf, hasDial, isChinaMobile, jobSource, languageLevel, optionCountry, provinceOf, sameChinaCity, splitChineseName, splitPhone } from './places';
import { acceptsFile, resumeFileFor, type ResumeUpload } from './resume-file';
import type { FieldSection, FormInfoKey, Profile, ProfileField } from './profile';

/** 一个框在网页的哪一块。website = 可以加好几个网址的一块（Workday），social = 一行选平台、一行写链接的社交账号（飞书），works = 作品，self = 自我评价，person = 紧急联系人、推荐人这类「别人的资料」 */
export type FormSection = 'education' | 'experience' | 'internship' | 'project' | 'award' | 'language' | 'website' | 'social' | 'works' | 'self' | 'person';
/** 有好几段的资料 */
export type EntrySection = Extract<FieldSection, 'education' | 'experience' | 'project' | 'award'>;

/** 扫网页扫出来的一个框。按网页上从上到下的顺序排 */
export interface ScannedField extends Omit<FocusedField, 'tag' | 'url'> {
  /** radio = 一组单选，options 是每一项的文字；checkbox 只有「目前在职」这一种，file 只有交简历的上传框，别的都不扫 */
  tag: 'input' | 'textarea' | 'select' | 'combobox' | 'radio' | 'checkbox' | 'file';
  /** 上传框收哪些文件（accept 属性） */
  accept?: string;
  /** 上传框写明要中文或英文简历 */
  fileLang?: Lang;
  /** 框里现在的内容，空的就是空字符串 */
  value: string;
  /** 网页标了必填 */
  required?: true;
  /** 里面的内容是网站预先选好的，用户打开网页以后没碰过。只有国家和区号会据此改掉，见 planAutofill */
  preset?: boolean;
  /** 传上简历以后网站自己解析出来填的。资料里有、又不一样的，用资料里的换掉 */
  parsed?: true;
  /** 只有上传框有：网站收到简历会自己解析、改写表单 */
  parses?: true;
  /** 电子签名：本人签，不替用户填 */
  signature?: true;
  /** 能选好几项的搜索框（Workday 的技能），一项一项填 */
  many?: true;
  section: FormSection | null;
  /** 是在第几个小标题下面（每遇到一个小标题加一），用来分出不同的段 */
  block: number;
}
/** 「＋ 添加」按钮 */
export interface ScannedAdder { token: string; section: FormSection }
/** page = 网页标题和网址，用来认这是哪家公司的表 */
/** 一段经历的小表单，填完要点「保存」才收进列表、才能加下一段。ours = 是我们点「添加」打开的，只有这种替用户点 */
export interface ScannedDraft { token: string; section: EntrySection; block: number; ours: boolean }
export interface FormScan { fields: ScannedField[]; adders: ScannedAdder[]; drafts?: ScannedDraft[]; /** 「添加」那一块里写着的短句，用来认哪几段已经收进列表 */ listed?: string[]; page?: string; /** 岗位名和它旁边的地点，用来认岗位在不在美国 */ header?: string; /** 开放题。不参与自动填写 */ questions?: PageQuestion[] }

export type AutoValue = Pick<FillCandidate, 'value' | 'datePart' | 'raw'> & { target: FillTargetKey; /** 可以换掉网站预先选好的内容 */ replace?: true; /** 接在已经选好的几项后面 */ append?: true };
export interface AutoFill extends AutoValue { fieldToken: string; title: string; /** 起止时间只有年份的那一段叫什么。没填上，多半就是缺月份 */ yearOnly?: string }
export interface AutofillPlan {
  fills: AutoFill[];
  /** 要先点的「添加」按钮：这一类的空格不够放下所有经历 */
  adds: { token: string; section: EntrySection | 'website' | 'social' | 'works' | 'language' | 'self'; /** 资料里还有几条没地方放。点完「添加」没变少，说明新框认不出来，不能接着点 */ left: number }[];
  /** 填完了、要点「保存」收进列表的那一段 */
  keeps: { token: string; section: EntrySection; fields: string[] }[];
  /** 这一页问到、网申常用资料里还没填的 */
  missing: FormInfoKey[];
  /** 表要月份、资料里的起止时间只有年份：是哪几段（学校、公司、项目的名字） */
  noMonth: string[];
  /** 要上传的简历 */
  uploads: ResumeUpload[];
  /** 有空着的简历上传框但传不了：none 这种语言的简历还没导入；missing 导入过，但没有文件；format 网站不收这种格式 */
  resumeProblem?: 'none' | 'missing' | 'format';
  /** 传不了的那个框要哪种语言的简历 */
  resumeLang?: Lang;
}

const HEADINGS: [FormSection, RegExp][] = [
  ['person', /紧急联系|推荐人|内推人|证明人|介绍人|家庭|父亲|母亲|亲属|emergency|referr|reference|guardian|family member/i],
  ['internship', /实习经[历验]|internships?( experience)?\b/i],
  ['experience', /工作经[历验]|(work|employment|professional|job) (experience|history)|^experience\b|^employment\b/i],
  ['project', /项目经[历验]|^projects?( experience)?\b/i],
  ['website', /^websites?( \d+)?$/i],
  ['social', /^社交(账号|媒体|平台|网络|主页)(信息)?$|^(sns|social (media|accounts?|links|profiles?|networks?))$/i],
  ['works', /^(个人)?作品(集|信息|展示)?$|^(work samples?|portfolio)$/i],
  ['self', /^(自我|个人)(评价|描述|介绍)$|^self[- ](evaluation|introduction|assessment)$/i],
  ['award', /^(获奖|所获奖|奖项|荣誉)(经[历验]|情况|信息|奖项)?$|^(honou?rs?|awards?)( (and|&) (honou?rs?|awards?))?$/i],
  ['language', /^(语言|外语)(能力|水平|技能|信息)?$|^languages?( skills| proficiency)?$/i],
  ['education', /教育(经历|背景|信息)|^education\b|academic (background|history)/i],
];
/** 小标题说的是哪一块。太长的是说明文字，不算 */
export function classifyHeading(text: string): FormSection | null {
  const t = text.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 40) return null;
  return HEADINGS.find(([, re]) => re.test(t))?.[0] ?? null;
}

/** 只在自动填写里多认的说法。单独看有歧义（From / To），所以只在教育、实习、项目里用 */
const ENTRY_HINTS: Partial<Record<FillTargetKey, readonly string[]>> = Object.fromEntries(
  (['education', 'experience', 'project'] as const).flatMap((s): [string, string[]][] => [
    [`${s}.start`, ['from', '起始', '开始']], [`${s}.end`, ['to', '结束', ...(s === 'education' ? ['graduation', 'to actual or expected'] : [])]],
  ]).concat([
    ['experience.description', ['描述', '工作经历描述', '实习经历描述']], ['project.description', ['描述']], ['project.role', ['职责', '项目中职责', '项目职责', '本人职责', '个人职责']], ['award.award', ['奖项名称', '获奖名称', '荣誉名称', '证书名称', '奖项/荣誉名称', '荣誉/奖项名称']], ['award.date', ['获奖时间', '获奖日期', '获得时间']],
  ]),
);
/** 只在自动填写里认：区号、电话类型是从手机号推出来的，不是一项单独的资料 */
const AUTO_HINTS: Partial<Record<FillTargetKey, readonly string[]>> = {
  'basic.phoneCode': ['country phone code', 'phone country code', 'country code', 'dial code', '区号', '国际区号', '国家代码', '国家码'],
  'basic.phoneType': ['phone device type', 'phone type', '电话类型'],
  'form.firstName': ['chinese given name', 'legal first name'], 'form.lastName': ['chinese family name', 'legal last name'],
  'form.province': ['province or city', 'province city', '省'],
  'form.address': ['address', 'address 1', '地址'],
  'basic.city': ['所在地', '目前所在地', '现所在地', '居住地', '现居地', '常住地'],
  'form.birthDate': ['出生日期 年龄'], 'form.availableFrom': ['到岗时间', '最快到岗时间', '最早到岗时间', '可到岗时间'],
  'form.language': ['语言'], 'form.expectedCity': ['意向地点', '意向工作地点', '投递意向城市'], 'form.nativePlace': ['家乡'],
  'form.languageLevel': ['掌握程度', '熟练程度', '精通程度', '语言水平', '听说', '读写', '听说能力', '读写能力'],
  'thought.self_evaluation': ['自我评价', '自我描述', '自我介绍', '个人评价', '个人简介', 'self evaluation', 'self introduction'],
  'education.school': ['school or university'], 'education.gpa': ['overall result', 'overall result gpa'],
  'experience.description': ['role description'], 'skill.skills': ['type to add skills'],
};
/** 没写在教育那一块里、问的是最高那一段学历的 */
const TOP_EDUCATION: [FillTargetKey, RegExp][] = [['education.degree', /^(最高|最终)(学历|学位)( ?学历)?$|^highest (degree|education|level of education)( obtained| completed)?$/], ['education.major', /^(最高学历|最近毕业|最近|毕业)(的)?专业$/], ['education.school', /^(最高学历|最近)(的)?(毕业)?(院校|学校)$|^(which|what) (university|school|college)( or (university|school|college))? (are|do|did) you (currently |most recently |last )?attend/], ['education.end', /^(预计)?毕业(时间|日期|年月)$/], ['education.gpa', /^(在校|校内)(的)?(学习|学业)?(成绩|绩点)$/]];
const RELATIVES_QUESTION = /^(您|你)?(是否|有无|有没有)?(有|存在)?(直系)?(亲友|亲属|亲戚|家属|亲朋).{0,6}(本|我|贵|该)(公司|集团|单位|司|行).{0,4}(就职|任职|工作|在职)/;
const TRANSFER_QUESTION = /^(您|你)?(是否|能否)(接受|服从|同意|愿意).{0,6}(调剂|调配)/;
/** 以问题的样子出现、但答案固定的题 */
const SOURCE_QUESTION = /^(please )?(tell us|share) how you (first )?(heard|learned|found out) (about|of) (us|this|the|our)\b[^?]{0,40}$|^(how|where) did you (first )?(hear|learn|find out) (about|of) (us|this|the|our)\b[^?]{0,40}\??[\s*]*$|^(您|你)?(是)?(从哪里|从何处|通过什么渠道|如何)(得知|了解到?).{0,12}[?？]?[\s*]*$/i;
// 公司名要大写开头，所以不能忽略大小写：「worked for a government agency」问的是别的事
const WORKED_QUESTION = /^[Hh]ave you (?:(?:ever|previously|before) )*(?:been employed|worked) (?:for|at|by|with) ([A-Z][\w&.-]*|us\b|this company|our company)/;
/** 工作许可和签证担保：答错后果严重，只认整句问法。一句话里两样都问的（不用担保、有没有许可）不填 */
const AUTH_QUESTION = /^are you (currently |presently )?(legally |lawfully )?(authori[sz]ed|eligible|permitted|entitled) to (lawfully |legally )?work\b/i;
const SPONSOR_QUESTION = /^(do|will|would) you (now |currently |ever )?.{0,60}\b(require|need|request)\b.{0,60}\bsponsor(ship)?\b/i;
const RELOCATE_QUESTION = /^(are|would) you (be )?(open|willing|able) to (relocat\w+|moving)\b|^(您|你)?是否(愿意|接受|能够)(搬家|异地|换城市)/i;
const START_QUESTION = /^(when|what) (is|would be) (the|your) earliest\b.{0,40}\b(start|begin|available)|^when (can|could|would) you (be able to )?(start|begin)\b|^(earliest|desired|preferred|available|expected) start date$|^notice period (or|\/) availability$/i;
/** 问人现在在哪。「打算在哪工作」「在不在某地」问的是别的事 */
const LOCATED_QUESTION = /^(where are you|what city are you) (currently |presently )?(located|based)( in)?$|^where do you (currently |presently )?(live|reside)$/i;
const US = /\b(united states|usa)\b|\bU\.S\.|\bUS\b|美国/;
/** 问的是不是美国。写了别的国家的不是；没写国家的，看岗位旁边的地点 */
function asksUS(title: string, scan: FormScan): boolean {
  const where = title.match(/\b(?:work|employment|sponsorship|visa)\b.*?\bin (?:the )?([A-Z][\w.]*(?: [A-Z][\w.]*)*)/)?.[1];
  if (US.test(title) || /united states|\busa\b/i.test(title)) return true;
  if (where) return false;
  // 没写哪国：同一张表里另一道许可题写了美国，问的就是美国
  if (scan.fields.some((f) => { const other = fieldTitle(f); return (AUTH_QUESTION.test(other) || SPONSOR_QUESTION.test(other)) && (US.test(other) || /united states|\busa\b/i.test(other)); })) return true;
  const near = scan.header ?? '';
  return US.test(near) || /\bunited states\b/i.test(near) || near.split(/[,，|·•\-–/()\n]+/).map((s) => s.trim()).some((s) => (/^[A-Z]{2}$/.test(s) && !!US_STATES[s.toLowerCase()]) || Object.values(US_STATES).includes(s.toLowerCase()));
}
/** 标题里只写这些词时太含糊，不自动填：「Location」可能是工作地点 */
const VAGUE = new Set(['location', '联系方式']);
/** 去掉命中的关键词以后，只剩这些词才算「整个标题对得上」 */
const FILLER_EN = new Set(['your', 'my', 'the', 'please', 'enter', 'provide', 'input', 'select', 'number', 'optional', 'required', 'confirm', 'name']);
/** 「LinkedIn Profile URL」里的 profile、url 可以忽略；「Company URL」里的不行，那是要公司网址 */
const FILLER_LINK = new Set(['a', 'to', 'url', 'link', 'profile', 'page', '链接', '地址']);
const LINKS: ReadonlySet<string> = new Set(['basic.github', 'basic.website', 'form.linkedin']);
const FILLER_ZH = /请?(输入|填写|选择|确认)|您的|你的|本人|真实|必填|选填|名称|号码|号/g;

export function normalizeTitle(text: string): string {
  // 框没有标题、只有 name 时是「firstName」这种写法，拆开；「LinkedIn」不拆
  const words = /^[a-z][A-Za-z]*$/.test(text) ? text.replace(/([a-z])([A-Z])/g, '$1 $2') : text;
  return words.normalize('NFKC').toLowerCase().replace(/[’]/g, "'").replace(/[*✱:•_/()[\]【】,.\-]+/g, ' ').replace(/\s+/g, ' ').trim();
}
const DATE_PART: [DatePart, RegExp][] = [['month', /\bmonth\b|月份|^月$|\bmm\b/g], ['year', /\byear\b|年份|^年$|\byyyy\b/g]];

const questionText = (text: string) => text.replace(/[\s*＊✱?？]+$/, '');
/** 标题整个对得上的资料，加上框只要年还是只要月 */
export function strictTargets(label: string): { targets: FillTargetKey[]; part: DatePart | null } {
  const asked = label.replace(/\s+/g, ' ').trim();
  if (SOURCE_QUESTION.test(asked)) return { targets: ['form.jobSource'], part: null };
  if (WORKED_QUESTION.test(asked)) return { targets: ['form.workedBefore'], part: null };
  if (RELATIVES_QUESTION.test(asked)) return { targets: ['form.relatives'], part: null };
  if (TRANSFER_QUESTION.test(asked)) return { targets: ['form.acceptTransfer'], part: null };
  if (AUTH_QUESTION.test(asked) && !/sponsor/i.test(asked)) return { targets: ['form.usWorkAuth'], part: null };
  if (SPONSOR_QUESTION.test(asked)) return { targets: ['form.usSponsorship'], part: null };
  if (RELOCATE_QUESTION.test(asked)) return { targets: ['form.relocate'], part: null };
  if (START_QUESTION.test(questionText(asked))) return { targets: ['form.availableFrom'], part: null };
  if (LOCATED_QUESTION.test(questionText(asked))) return { targets: ['basic.city'], part: null };
  if (/[?？]/.test(label)) return { targets: [], part: null };
  let title = normalizeTitle(label);
  if (!title || title.length > 60) return { targets: [], part: null };
  const parts = DATE_PART.filter(([, re]) => title.search(re) >= 0);
  // 「MM/YYYY」两个都写了：要的是整个日期，不是其中一部分
  const part = parts.length === 1 ? parts[0]![0] : null;
  for (const [, re] of parts) title = title.replace(re, ' ');
  title = title.replace(/\s+/g, ' ').trim();
  const targets = new Set<FillTargetKey>();
  for (const table of [FILL_HINTS, ENTRY_HINTS, AUTO_HINTS]) {
    for (const [key, words] of Object.entries(table) as [FillTargetKey, readonly string[]][]) {
      if (words.some((w) => !VAGUE.has(w) && covers(title, normalizeTitle(w), LINKS.has(key)))) targets.add(key);
    }
  }
  if (title === 'location city') targets.add('basic.city');
  const dates = [...targets].filter((t) => /\.(start|end|date|birthDate|availableFrom)$/.test(t));
  return { targets: part ? dates : [...targets], part };
}
function covers(title: string, word: string, link: boolean): boolean {
  if (title === word) return true;
  const zh = /[^\x00-\x7f]/.test(word);
  const at = zh ? title.indexOf(word) : ` ${title} `.indexOf(` ${word} `);
  if (at < 0) return false;
  const rest = `${title.slice(0, at)} ${title.slice(at + word.length)}`.replace(FILLER_ZH, ' ').trim();
  return rest.split(/\s+/).filter(Boolean).every((w) => FILLER_EN.has(w) || (link && FILLER_LINK.has(w)));
}

/** 「目前在职」的勾选框。只认这一种说法，同意条款之类的勾选一律不碰 */
export const CURRENT_BOX = /^(i )?(currently|still|presently) (work|working|employed|attend|enrolled|study|studying)( (here|in this role|at this company))?$|^(至今|目前在职|仍在职|在读)$|^(this is my )?current (role|job|position|employer)$/i;
export const ONGOING = /至今|目前|现在|在职|在读|\b(present|current|currently|now|ongoing)\b/i;
/** 技能那一行拆成一个个名字：「Languages: Python, SQL (basic); Git」→ Python、SQL、Git */
export function skillNames(text: string): string[] {
  const names = text.replace(/[（(][^）)]*[）)]/g, ' ').split(/[,，、;；|\n]+/).map((s) => s.replace(/^[^:：]*[:：]/, '').replace(/^[\s\-•·]+|[\s.。]+$/g, '').replace(/\s+/g, ' '));
  return [...new Map(names.filter((s) => s && s.length <= 40).map((s) => [s.toLowerCase(), s])).values()];
}
const bareLink = (url: string) => url.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');

const DEGREES: [string, RegExp][] = [
  ['phd', /博士|ph\.?\s?d|doctor/i],
  ['master', /硕士|master|\bm\.?\s?s\.?(c\.?)?(?![a-z])|\bm\.\s?[a-z]+|\bmeng\b/i],
  ['bachelor', /本科|学士|bachelor|\bb\.?\s?[sa]\.?(c\.?)?(?![a-z])|\bb\.\s?[a-z]+|\bbeng\b/i],
  ['associate', /大专|专科|associate/i],
];
function degreeLevel(text: string): string | null {
  const hits = DEGREES.filter(([, re]) => re.test(text));
  return hits.length === 1 ? hits[0]![0] : null;
}
const US_STATES: Record<string, string> = Object.fromEntries(('al alabama,ak alaska,az arizona,ar arkansas,ca california,co colorado,ct connecticut,de delaware,fl florida,ga georgia,hi hawaii,id idaho,il illinois,in indiana,ia iowa,ks kansas,ky kentucky,la louisiana,me maine,md maryland,ma massachusetts,mi michigan,mn minnesota,ms mississippi,mo missouri,mt montana,ne nebraska,nv nevada,nh new hampshire,nj new jersey,nm new mexico,ny new york,nc north carolina,nd north dakota,oh ohio,ok oklahoma,or oregon,pa pennsylvania,ri rhode island,sc south carolina,sd south dakota,tn tennessee,tx texas,ut utah,vt vermont,va virginia,wa washington,wv west virginia,wi wisconsin,wy wyoming')
  .split(',').map((s) => [s.slice(0, 2), s.slice(3)]));
const placeParts = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[’]/g, "'").split(/[,，]/).map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
/** 选项是不是资料里的这个城市：城市名一样，资料里写了州、省、国家的也要都对得上 */
function sameCity(option: string, value: string): boolean {
  const [city, ...rest] = placeParts(value); const [name, ...where] = placeParts(option);
  if (!city || (name !== city && name !== `${city}市`)) return false;
  const full = (s: string) => countryOf(s) ?? US_STATES[s] ?? s;
  if (rest.length) return where.length > 0 && rest.every((r) => where.some((w) => full(w) === full(r)));
  return !CHINA_CITIES[city] || !where.length || ['china', 'cn', 'chn', "people's republic of china", '中国'].includes(where.at(-1)!);
}
/** 边打字边查的下拉框里打什么：城市只打城市名，带着州和国家常常查不到 */
export const searchText = (c: AutoValue) => (c.target === 'basic.city' ? cityOnly(c.value) : c.target === 'form.country' ? countryEnglish(countryOf(c.value) ?? '') ?? c.value : c.value);
const cityOnly = (value: string) => value.split(/[,，]/)[0]!.trim();
const EXAMS: RegExp[] = [/六级|cet\W*6/i, /四级|cet\W*4/i, /雅思|ielts/i, /托福|toefl/i, /专八|专业八级|tem\W*8/i, /专四|专业四级|tem\W*4/i, /托业|toeic/i];
/** 外语考试：照你写的顺序，取第一个这张表里有的。选项里写了分数线的，拿不准，不选 */
function pickExam(options: readonly string[], value: string): string | null {
  for (const own of value.split(/[,，;；、\n]+/)) {
    const exam = EXAMS.find((re) => re.test(own)); if (!exam) continue;
    const same = options.filter((o) => exam.test(o) && EXAMS.filter((re) => re.test(o)).length === 1);
    if (same.length === 1 && !/\d{3}|\d\.\d|未/.test(same[0]!)) return same[0]!;
  }
  return null;
}
/** 下拉框里选哪一项：只要唯一对得上的。不像点框填那样「互相包含就算」，那样会把「上海大学」选成别的学校 */
export function pickAutoOption(options: readonly string[], c: AutoValue): string | null {
  const only = (list: string[]) => (list.length === 1 ? list[0]! : null);
  if (c.datePart) return matchCandidateOption(options, c);
  const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, '');
  const exact = options.filter((o) => norm(o) === norm(c.value));
  if (exact.length) return only(exact);
  if (c.target === 'education.degree') {
    const level = degreeLevel(c.value);
    if (!level) return null;
    const same = options.filter((o) => degreeLevel(o) === level);
    // 「PhD」和「Doctorate」都有时选 PhD
    return only(same) ?? (level === 'phd' ? only(same.filter((o) => /ph\.?\s?d/i.test(o))) : null);
  }
  if (c.target === 'skill.skills') {
    // 「Python (Programming Language)」就是 Python
    const same = options.filter((o) => norm(o.replace(/\s*\([^)]*\)\s*$/, '')) === norm(c.value));
    return only(same) ?? only(same.filter((o) => /programming language|software/i.test(o)));
  }
  if (c.target === 'basic.city') {
    // 重名的城市（Suzhou：江苏苏州、安徽宿州；各州都有的 Portland）：raw 是现居的省（州）和国家，一层层排除
    let same = [...new Set(options.filter((o) => sameCity(o, c.value) || sameChinaCity(o, c.value)))];
    for (const where of (c.raw ?? '').split('|').filter(Boolean)) {
      const full = (s: string) => provinceOf(s)?.[1] ?? countryOf(s) ?? US_STATES[s] ?? s;
      const near = same.length > 1 ? same.filter((o) => placeParts(o).slice(1).some((w) => full(w) === full(placeParts(where)[0] ?? ''))) : [];
      if (near.length) same = near;
    }
    return only(same);
  }
  // 填了好几个的，按写的顺序取第一个这张表里有的
  const listed = (same: (option: string, want: string) => boolean) => { for (const want of c.value.split(/[、,，;；/|\s]+/).filter(Boolean)) { const hit = only(options.filter((o) => same(o, want))); if (hit !== null) return hit; } return null; };
  if (c.target === 'form.expectedCity') return listed(sameChinaCity);
  if (c.target === 'form.expectedRole') { const bare = (s: string) => norm(s).replace(/(类|岗|方向|岗位|职位)$/, ''); return listed((o, w) => bare(o) === bare(w)); }
  if (c.target === 'form.gender') return only(options.filter((o) => (/^女/.test(c.value) ? /^(女|female)/i : /^男/.test(c.value) ? /^(男|male)/i : /$^/).test(o.trim())));
  if (c.target === 'form.ethnicity') return only(options.filter((o) => norm(o).replace(/族$/, '') === norm(c.value).replace(/族$/, '')));
  if (c.target === 'form.politicalStatus') { const own = /预备/.test(c.value) ? /预备/ : /党员/.test(c.value) ? /^(中共|中国共产党|共产党)?(正式)?党员/ : /团员/.test(c.value) ? /团员/ : /群众/.test(c.value) ? /群众/ : /$^/; return only(options.filter((o) => own.test(o.trim()))); }
  if (c.target === 'form.languageLevel') return only(languageLevel(c.value, options));
  if (c.target === 'form.languageScores') return pickExam(options, c.value);
  if (c.target === 'form.usWorkAuth' || c.target === 'form.usSponsorship' || c.target === 'form.relocate') return only(options.filter((o) => (/^(no|否)/i.test(c.value) ? /^(no|否|没有|不)(?![a-z])/i : /^(yes|是|有|需要|愿意)(?![a-z])/i).test(o.trim())));
  if (c.target === 'form.relatives' || c.target === 'form.acceptTransfer') return only(options.filter((o) => (/^(否|不)/.test(c.value) ? /^(no|否|没有|无|不)(?![a-z])/i : /^(yes|是|有|接受|服从|同意|愿意)(?![a-z])/i).test(o.trim())));
  if (c.target === 'form.country') return only(options.filter((o) => optionCountry(o) === countryOf(c.value)));
  if (c.target === 'basic.phoneCode') {
    // raw 是现居国家：美国和加拿大都是 +1，靠它分
    const same = options.filter((o) => hasDial(o, c.value.replace('+', '')));
    return only(same) ?? only(same.filter((o) => c.raw && optionCountry(o) === c.raw));
  }
  if (c.target === 'basic.socialPlatform') return only(options.filter((o) => SOCIAL.find((s) => s.name === c.value)?.option.test(o.trim())));
  if (c.target === 'basic.phoneType') return only(options.filter((o) => /mobile|cell|手机/i.test(o)));
  if (c.target === 'form.province') return only(options.filter((o) => (provinceOf(c.value) ? provinceOf(o)?.[0] === provinceOf(c.value)![0] : false) || norm(US_STATES[o.trim().toLowerCase()] ?? o) === norm(US_STATES[c.value.trim().toLowerCase()] ?? c.value)));
  if (c.target === 'form.jobSource') return only(options.filter((o) => jobSource(c.raw ?? '').match.test(o)));
  if (c.target === 'form.workedBefore') return only(options.filter((o) => /^(no|否|没有|不是)(?![a-z])/i.test(o.trim())));
  return null;
}

/** 社交账号那一块：资料里有的几个链接，各对应哪个平台 */
const SOCIAL: { name: string; option: RegExp; from: FillTargetKey }[] = [
  { name: 'GitHub', option: /^github$/i, from: 'basic.github' }, { name: '领英', option: /领英|linkedin/i, from: 'form.linkedin' },
  { name: '个人网站', option: /^个人(网站|主页|博客)|^(personal )?(website|homepage|blog)$/i, from: 'basic.website' },
];
/** 日期写成这个框要的样子。框要具体到哪一天、资料里没有，就返回 null */
function dateText(field: ScannedField, raw: string, part: DatePart | null, lang: Lang): string | null {
  const ym = parseYearMonth(raw);
  if (!ym && !part && field.tag === 'combobox' && ONGOING.test(raw)) return '至今'; // 时间组件里有「至今」这一项才选得上
  if (part) {
    if (!ym) return null;
    // 只知道年份：有的网站选了年就自动把月份设成 1 月（Moka），等于替用户编了一个，所以下拉框整个留空
    if (ym.month === null && (part === 'month' || field.tag === 'combobox')) return null;
    if (part === 'year') return String(ym.year);
    if (ym.month === null) return null;
    // 打字的月份框要数字；下拉框由 pickAutoOption 按数字对选项
    return field.tag === 'input' ? String(ym.month).padStart(2, '0') : datePartText(raw, part, lang);
  }
  const full = raw.match(/((?:19|20)\d{2})\D{1,2}(\d{1,2})\D{1,2}(\d{1,2})(?!\d)/);
  const pad = (n: number | string) => String(n).padStart(2, '0');
  const pattern = field.inputType === 'month' ? 'YYYY-MM' : field.inputType === 'date' ? 'YYYY-MM-DD'
    : `${field.placeholder} ${field.label}`.toUpperCase().match(/(?:YYYY|MM|DD)(?:\s?[./\-年月]\s?(?:YYYY|MM|DD))+/)?.[0];
  if (!pattern) return ym || full ? raw : null; // 「至今」「Present」不写进时间框
  if (!ym || ym.month === null) return null;
  if (pattern.includes('DD') && !full) return null;
  return pattern.replace('YYYY', String(ym.year)).replace('MM', pad(ym.month)).replace('DD', full ? pad(full[3]!) : '');
}

type Ctx = { profile: Profile; lang: Lang; job?: Pick<Job, 'openAnswers' | 'tailoring' | 'progress' | 'resumeFile'> };
const ENTRY_SECTIONS: readonly EntrySection[] = ['education', 'experience', 'project'];
const entryOf = (t: FillTargetKey) => ENTRY_SECTIONS.find((s) => t.startsWith(`${s}.`)) ?? null;
/** 获奖只有在写明是「获奖经历」的那一块里才一条条填；别处的「获奖情况」是一整格 */
const ALL_ENTRIES: readonly EntrySection[] = [...ENTRY_SECTIONS, 'award'];
/** 每一段靠它认出是哪一段 */
const ANCHOR: Record<EntrySection, string> = { education: 'school', experience: 'company', project: 'name', award: 'award' };
/** 反过来：标题是这一项，就知道在哪一类经历里 */
export const ENTRY_ANCHORS: Partial<Record<FillTargetKey, EntrySection>> = { 'education.school': 'education', 'experience.company': 'experience', 'project.name': 'project' };
/** 在哪一块里都不会认错的基本信息 */
const SAFE_ANYWHERE: ReadonlySet<FillTargetKey> = new Set<FillTargetKey>(['basic.email', 'basic.phone', 'basic.phoneCode', 'basic.phoneType', 'basic.github', 'form.linkedin']);
const CJK = /[㐀-鿿]/;

function usable(profile: Profile, lang: Lang, section: FieldSection, key?: string): ProfileField[] {
  return profile.fields.filter((f) => f.section === section && (!key || f.key === key) && (f.lang === lang || f.lang === 'shared') && f.value.trim());
}
/** 资料里这一类有哪几段（这次投递的语言有的才算） */
function entriesOf(ctx: Ctx, section: EntrySection): number[] {
  return [...new Set(usable(ctx.profile, ctx.lang, section).filter((f) => f.lang === ctx.lang).map((f) => f.index))].sort((a, b) => a - b);
}

/** 住在哪：先看网申常用资料，再看简历里的城市写了哪个国家、哪个州 */
function homeOf(ctx: Ctx): { country: string | null; province: string } {
  const city = usable(ctx.profile, ctx.lang, 'basic', 'city')[0]?.value ?? ''; const [name, ...rest] = placeParts(city);
  const state = rest.map((x) => US_STATES[x] ?? (Object.values(US_STATES).includes(x) ? x : '')).find(Boolean) ?? '';
  const country = countryOf(ctx.profile.formInfo?.country ?? '') ?? (rest.length ? countryOf(rest.at(-1)!) : null)
    ?? (state ? '美国' : name && CHINA_CITIES[name] ? '中国大陆' : null);
  const written = ctx.profile.formInfo?.province?.trim() ?? '';
  const china = provinceOf(written) ?? rest.map(provinceOf).find(Boolean) ?? (!written && name && CHINA_CITIES[name] ? provinceOf(CHINA_CITIES[name]) : null);
  return { country, province: china ? china[ctx.lang === 'zh' ? 0 : 1] : written || state.replace(/\b[a-z]/g, (c) => c.toUpperCase()) };
}
/** 从别的资料推出来的几项。undefined = 不归这里管，null = 这里管、但没有答案 */
function derivedValue(target: FillTargetKey, ctx: Ctx, scan: FormScan, field: ScannedField): AutoValue | null | undefined {
  const info = ctx.profile.formInfo ?? {}; const has = (t: FillTargetKey) => scan.fields.some((f) => strictTargets(fieldTitle(f)).targets.includes(t));
  const phone = () => splitPhone(usable(ctx.profile, ctx.lang, 'basic', 'phone')[0]?.value ?? '', homeOf(ctx).country);
  switch (target) {
    case 'form.firstName': case 'form.lastName': {
      const key = target === 'form.firstName' ? 'firstName' : 'lastName';
      // 选了中国以后，Workday 有两组标题一样的姓名框，name 带 Local 的要写汉字
      if (/local$/i.test(field.name)) {
        const zh = splitChineseName(ctx.profile.fields.find((f) => f.section === 'basic' && f.key === 'name' && f.lang !== 'en')?.value ?? '');
        return zh ? { target, value: key === 'firstName' ? zh.given : zh.family } : null;
      }
      const value = info[key]?.trim() || splitEnglishName(ctx.profile)?.[key];
      return value && (ctx.lang === 'zh' || !CJK.test(value)) ? { target, value } : null;
    }
    case 'form.country': {
      const { country } = homeOf(ctx); if (!country) return null;
      return { target, value: ctx.lang === 'zh' ? country : countryEnglish(country)!, replace: true };
    }
    case 'form.province': { const value = homeOf(ctx).province; return value && (ctx.lang === 'zh' || !CJK.test(value)) ? { target, value } : null; }
    case 'basic.phoneCode': { const { code } = phone(); return code ? { target, value: `+${code}`, raw: homeOf(ctx).country ?? undefined, replace: true } : null; }
    case 'basic.phoneType': { const { code, local } = phone(); return code === '86' && local && isChinaMobile(local) ? { target, value: ctx.lang === 'zh' ? '手机' : 'Mobile' } : null; }
    // 区号单独一格时，号码框只要号码本身，带 +86 会报格式错误
    case 'basic.phone': {
      const { code, local } = phone();
      // 国内网站只收 11 位数字，写成 136-0000-0000 会报格式错误
      if (!has('basic.phoneCode')) return ctx.lang === 'zh' && code === '86' && local && isChinaMobile(local) ? { target, value: local } : undefined;
      return local ? { target, value: local } : null;
    }
    case 'form.relatives': { const v = info.relatives; return v ? { target, value: v === '没有' ? '否' : '是' } : null; }
    case 'form.acceptTransfer': { const v = info.acceptTransfer; return v ? { target, value: v === '接受' ? '是' : '否' } : null; }
    case 'form.usWorkAuth': case 'form.usSponsorship': case 'form.relocate': {
      const v = info[target.slice(5) as 'relocate']?.trim(); if (!v || !['select', 'radio', 'combobox'].includes(field.tag)) return null;
      if (target !== 'form.relocate' && !asksUS(fieldTitle(field), scan)) return null;
      const yes = !/^(没|不)/.test(v); return { target, value: ctx.lang === 'zh' ? (yes ? '是' : '否') : yes ? 'Yes' : 'No' };
    }
    case 'form.gender': return info.gender === '不填' ? null : undefined;
    // 考过雅思、托福、四六级，外语就是英语
    case 'form.language': { const v = info.language?.trim() || (/雅思|托福|ielts|toefl|cet|[四六]级|专[四八]/i.test(info.languageScores ?? '') ? '英语' : ''); return v ? { target, value: v } : null; }
    case 'form.languageLevel': { const v = info.languageLevel?.trim(); return v ? { target, value: v.replace(/（.*）$/, '') } : null; }
    case 'thought.self_evaluation': {
      const own = ctx.profile.thoughts.filter((t) => t.topic === 'self_evaluation' && t.lang === ctx.lang && t.text.trim());
      return own.length === 1 && (field.tag === 'textarea' || field.tag === 'input') ? { target, value: own[0]!.text.trim() } : null;
    }
    case 'basic.city': {
      const value = usable(ctx.profile, ctx.lang, 'basic', 'city')[0]?.value ?? '';
      const home = homeOf(ctx); const raw = [home.province, home.country ?? ''].join('|');
      return value ? { target, value: has('form.country') || has('form.province') ? cityOnly(value) : value, raw } : undefined;
    }
    case 'form.jobSource': { const kind = info.jobSource?.trim(); if (!kind) return null; const s = jobSource(kind); return { target, value: ctx.lang === 'zh' ? s.zh : s.text, raw: kind }; }
    case 'form.workedBefore': {
      if (info.workedBefore !== '没有') return null;
      // 题里点名的要是这张表的公司（问的可能是审计方、客户），而且简历里没在那里待过
      const name = fieldTitle(field).replace(/\s+/g, ' ').trim().match(WORKED_QUESTION)?.[1]?.toLowerCase().replace(/[.,]+$/, '');
      if (name && !/^(us|this company|our company)$/.test(name)) {
        if (!(scan.page ?? '').toLowerCase().includes(name)) return null;
        if (ctx.profile.fields.some((f) => f.section === 'experience' && f.key === 'company' && f.value.toLowerCase().includes(name))) return null;
      }
      return { target, value: ctx.lang === 'zh' ? '否' : 'No' };
    }
    default: return undefined;
  }
}

function valueFor(target: FillTargetKey, entry: number | null, field: ScannedField, part: DatePart | null, ctx: Ctx, scan: FormScan): AutoValue | null {
  const [section, key] = target.split('.') as [FieldSection | 'form', string];
  let value: string; let candidate: AutoValue;
  const derived = derivedValue(target, ctx, scan, field);
  if (derived === null) return null;
  if (derived) candidate = derived;
  else if (section === 'form') {
    value = ctx.profile.formInfo?.[key as FormInfoKey]?.trim() ?? '';
    // 网申常用资料不分语言：英文表里不填中文
    if (!value || (ctx.lang === 'en' && CJK.test(value))) return null;
    const raw = value; const date = key === 'birthDate' || key === 'availableFrom';
    if (date) { const text = dateText(field, value, part, ctx.lang); if (!text) return null; value = text; }
    candidate = { target, value, ...(date && part ? { datePart: part, raw } : {}) };
  } else {
    if (key === 'current') {
      return entry !== null && ongoing(ctx, section as EntrySection, entry) ? { target, value: '是' } : null;
    }
    const found = usable(ctx.profile, ctx.lang, section, target === 'award.date' ? 'award' : key).filter((f) => entry === null || f.index === entry);
    if (found.length !== 1) return null;
    const f = found[0]!;
    if (target === 'award.date') {
      // 获奖时间只能从那句话里找：「2026 年优秀助教」只有年，就只填年
      const ym = parseYearMonth(f.value); if (!ym) return null;
      // 只问年份的组件，点开以后只有年份可选
      if (!part && ym.month === null) return field.tag === 'combobox' ? { target, value: String(ym.year) } : null;
      const raw = ym.month === null ? String(ym.year) : `${ym.year}-${String(ym.month).padStart(2, '0')}`; const text = dateText(field, raw, part, ctx.lang);
      return text ? { target, value: text, ...(part ? { datePart: part, raw } : {}) } : null;
    }
    if (key === 'start' || key === 'end') {
      const text = dateText(field, f.value, part, ctx.lang);
      if (!text) return null;
      candidate = { target, value: text, ...(part ? { datePart: part, raw: f.value } : {}) };
    } else {
      const [c] = withTailoredText([{ label: '', value: f.value, from: 'field', refId: f.id, blocked: false }], ctx.profile, ctx.job);
      candidate = { target, value: c!.value.trim() };
    }
  }
  if (!candidate.value || (field.maxLength !== null && candidate.value.length > field.maxLength)) return null;
  if (field.tag === 'input' && candidate.value.includes('\n')) return null;
  if (field.tag === 'select' || field.tag === 'radio') {
    const option = pickAutoOption(field.options ?? [], candidate);
    if (option === null) return null;
    return { ...candidate, value: option };
  }
  // 「有没有在这里工作过」只答选择题
  if (target === 'form.workedBefore' && field.tag !== 'combobox') return null;
  return candidate;
}

const ENTRY_NAME: Partial<Record<string, string>> = { education: 'school', experience: 'company', project: 'name' };
/** 这一段的起止时间只写了年份：返回这一段的名字 */
function yearOnlyEntry(target: FillTargetKey, entry: number | null, ctx: Ctx): string | null {
  const [section, key] = target.split('.') as [FieldSection, string];
  if (!ENTRY_NAME[section] || (key !== 'start' && key !== 'end')) return null;
  const found = usable(ctx.profile, ctx.lang, section, key).filter((f) => entry === null || f.index === entry);
  if (found.length !== 1 || parseYearMonth(found[0]!.value)?.month !== null) return null;
  return usable(ctx.profile, ctx.lang, section, ENTRY_NAME[section]).find((f) => f.index === found[0]!.index)?.value.trim() ?? null;
}

interface Known { field: ScannedField; targets: FillTargetKey[]; part: DatePart | null }
interface Group { section: EntrySection; items: Map<string, Known>; block: number }
const sameText = (a: string, b: string) => {
  const n = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return !!n(a) && n(a) === n(b);
};

/** 每个框的标题：有标题用标题，没有再看框里的提示字，最后看 name */
export const fieldTitle = (f: Pick<ScannedField, 'label' | 'placeholder' | 'name'>) => f.label || f.placeholder || f.name;

/** 网页标了必填、现在还空着的框，按网页上的顺序。整段都空着的经历不算：那一段可以不写 */
export function blankRequired(scan: FormScan): string[] {
  const used = new Set(scan.fields.filter((f) => f.value.trim()).map((f) => f.block));
  const names = scan.fields.filter((f) => f.required && !f.value.trim() && (!f.section || f.section === 'person' || used.has(f.block)))
    .map((f) => (f.signature ? '电子签名' : f.tag === 'file' ? f.label : fieldTitle(f)).replace(/[*＊✱]/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  return [...new Set(names)];
}

export function planAutofill(scan: FormScan, ctx: Ctx): AutofillPlan {
  // 工作和实习分两块的表：资料里的是实习，只填实习那块
  const all = [...scan.fields.map((f) => f.section), ...scan.adders.map((a) => a.section)];
  const split = all.includes('internship') && all.includes('experience');
  const toEntry = (s: FormSection | null): EntrySection | null =>
    s === 'internship' ? 'experience' : s === 'experience' ? (split ? null : s) : s === 'education' || s === 'project' || s === 'award' ? s : null;

  const plan: AutofillPlan = { fills: [], adds: [], keeps: [], missing: [], noMonth: [], uploads: [] };
  const put = (k: Known, target: FillTargetKey, entry: number | null) => {
    const now = k.field.value.trim();
    if (now && !k.field.preset && !k.field.parsed) return;
    const v = valueFor(target, entry, k.field, k.part, ctx, scan);
    const own = target.startsWith('form.') ? (target.slice(5) as FormInfoKey) : null; const has = own ? ctx.profile.formInfo?.[own]?.trim() : '';
    // 生日只存了年月、这张表要写到哪一天，也算缺
    if (!v && !now && own && (!has || (own === 'birthDate' && !FULL_DATE.test(has)))) plan.missing.push(own);
    const yearOnly = now ? null : yearOnlyEntry(target, entry, ctx);
    if (!v && yearOnly && !plan.noMonth.includes(yearOnly)) plan.noMonth.push(yearOnly);
    // 网站从简历里解析出来的：资料里有、又不一样的，换成资料里的
    if (now && k.field.parsed) {
      if (!v || sameText(now, v.value) || pickAutoOption([now], v) !== null) return;
      plan.fills.push({ fieldToken: k.field.fieldToken, title: fieldTitle(k.field), ...v, replace: true }); return;
    }
    // 国家和区号，网站常常预先选好美国：用户没碰过、又和资料对不上时才换
    if (now && (!v?.replace || pickAutoOption([now], v) !== null)) return;
    if (!v) return;
    const base = { fieldToken: k.field.fieldToken, title: fieldTitle(k.field), ...(yearOnly ? { yearOnly } : {}) };
    if (target === 'skill.skills' && k.field.many) plan.fills.push(...skillNames(v.value).map((value) => ({ ...base, target: target as FillTargetKey, value, append: true as const })));
    else plan.fills.push({ ...base, ...v });
  };

  // ---------- 先按「属于哪一段经历」分组 ----------
  const groups: Group[] = [];
  let run: Known[] = []; // 没有小标题、连在一起的经历类框
  const add = (section: EntrySection, known: Known, fresh: boolean) => {
    const target = known.targets.find((t) => t.startsWith(`${section}.`));
    if (!target) return;
    let key = `${target}:${known.part ?? ''}`;
    let group = groups.at(-1);
    // 同一段里用两种说法问同一件事（「职责」「项目中职责」）：都填；标题一样才是下一段
    const twin = group?.section === section && group.block === known.field.block ? group.items.get(key) : undefined;
    if (!fresh && twin && target !== `${section}.${ANCHOR[section]}` && normalizeTitle(fieldTitle(twin.field)) !== normalizeTitle(fieldTitle(known.field))) key += normalizeTitle(fieldTitle(known.field));
    if (fresh || !group || group.section !== section || group.block !== known.field.block || group.items.has(key)) {
      group = { section, items: new Map(), block: known.field.block }; groups.push(group);
    }
    group.items.set(key, known);
  };
  const loose = new Set<Group>();
  const webs: ScannedField[] = []; const socials: ScannedField[] = [];
  const closeRun = () => {
    // 没有小标题时，要靠「公司 / 学校 / 项目名称」认出是哪一类，认出两类以上就不填
    const found = ENTRY_SECTIONS.filter((s) => run.some((k) => k.targets.length === 1 && k.targets[0] === `${s}.${ANCHOR[s]}`));
    if (found.length === 1) { const before = groups.length; run.forEach((k, i) => add(found[0]!, k, i === 0)); groups.slice(before).forEach((g) => loose.add(g)); }
    run = [];
  };
  const soloEducation = scan.fields.filter((f) => f.section === null && strictTargets(fieldTitle(f)).targets.includes('education.school')).length <= 1;
  const asked = new Set<string>(); // 语言只填第一条
  for (const [i, scanned] of scan.fields.entries()) {
    if (scanned.tag === 'file' || scanned.signature) continue;
    // 「Websites」那一块里只写着 URL 的框；写明是 GitHub、LinkedIn 的照普通框处理
    if (scanned.section === 'website' && /^(website )?(url|link|网址|链接)$/.test(normalizeTitle(fieldTitle(scanned)))) { webs.push(scanned); continue; }
    if (scanned.section === 'social' && !strictTargets(fieldTitle(scanned)).targets.length) { socials.push(scanned); continue; }
    if (scanned.section === 'works' && /^(作品)?(链接|网址|地址|url|link)$/.test(normalizeTitle(fieldTitle(scanned)))) { put({ field: scanned, targets: ['basic.website'], part: null }, 'basic.website', null); continue; }
    const field = scanned.section === 'website' || scanned.section === 'social' || scanned.section === 'self' ? { ...scanned, section: null } : scanned;
    const found = strictTargets(fieldTitle(field)); const { part } = found; let { targets } = found;
    if (field.tag === 'checkbox') targets = ENTRY_SECTIONS.map((s) => `${s}.current` as const);
    // 紧挨在电话前面的「Country」是电话的区号，不是住在哪（Greenhouse）
    const next = scan.fields[i + 1];
    if (targets[0] === 'form.country' && targets.length === 1 && next && next.section === field.section && strictTargets(fieldTitle(next)).targets.includes('basic.phone')) targets = ['basic.phoneCode'];
    const known = { field, targets, part };
    const top = field.section === null && soloEducation ? TOP_EDUCATION.find(([, re]) => re.test(normalizeTitle(fieldTitle(field)).replace(/ (年份|月份)$/, '')))?.[0] : undefined;
    if (top) { const entry = topEducation(ctx); if (entry !== null) put({ ...known, targets: [top] }, top, entry); continue; }
    const isEntry = (t: FillTargetKey) => !!entryOf(t) || (field.section === 'award' && t.startsWith('award.'));
    const inEntry = targets.filter(isEntry);
    const others = targets.filter((t) => !isEntry(t));
    const section = toEntry(field.section);
    if (inEntry.length && field.section === null) { run.push(known); continue; }
    closeRun();
    if (section && inEntry.some((t) => t.startsWith(`${section}.`))) { add(section, known, false); continue; }
    if (inEntry.length || others.length !== 1) continue;
    const target = others[0]!;
    if (field.section === 'language' && LANGUAGE.has(target)) { if (!asked.has(normalizeTitle(fieldTitle(field)))) { asked.add(normalizeTitle(fieldTitle(field))); put(known, target, null); } continue; }
    // 「掌握程度」单独看可能问的是技能，「语言」可能是网页显示哪种语言
    if (target === 'form.languageLevel' || normalizeTitle(fieldTitle(field)) === '语言') continue;
    if (field.section === 'person' || (field.section && !SAFE_ANYWHERE.has(target))) continue;
    put(known, target, null);
  }
  closeRun();

  // ---------- 再把每一组对到资料里的某一段 ----------
  for (const section of ALL_ENTRIES) {
    const anchorKey = `${section}.${ANCHOR[section]}:`;
    // 没有学校 / 公司 / 项目名称的一组，看不出是不是真的一段经历（可能是「最早能开始的日期」这种题），不填
    const mine = groups.filter((g) => g.section === section && g.items.has(anchorKey));
    const adder = scan.adders.find((a) => toEntry(a.section) === section);
    const entries = entriesOf(ctx, section);
    const left = new Set(entries);
    const draft = scan.drafts?.find((d) => d.section === section);
    // 收进列表的只剩几行字，没有框：按学校、公司的名字认，时间短的只显示职位。同一个名字写着几次，就当收了几段
    if (scan.listed && mine.every((g) => g.block === draft?.block)) {
      const listed = [...scan.listed];
      for (const i of entries) {
        for (const key of [ANCHOR[section], ...(section === 'experience' ? ['title'] : [])]) {
          const at = listed.findIndex((text) => usable(ctx.profile, ctx.lang, section, key).some((f) => f.index === i && sameText(f.value, text)));
          if (at >= 0) { listed.splice(at, 1); left.delete(i); }
        }
      }
    }
    const used = new Map<Group, number>();
    const empty: Group[] = [];
    for (const g of mine) {
      if (![...g.items.values()].some((k) => k.field.value.trim())) { empty.push(g); continue; }
      // 里面已经有内容：能认出是哪一段才接着补，认不出就不动
      const now = g.items.get(anchorKey)?.field.value ?? '';
      const same = entries.filter((i) => left.has(i) && usable(ctx.profile, ctx.lang, section, ANCHOR[section]).some((f) => f.index === i && sameText(f.value, now)));
      // 同一家公司有两段时，再看别的框能不能区分；分不出就不动
      const fits = same.length > 1 ? same.filter((i) => [...g.items.values()].every((k) => !k.field.value.trim() || k.part || k.field.tag === 'checkbox'
        || k.targets.filter((t) => t.startsWith(`${section}.`)).some((t) => usable(ctx.profile, ctx.lang, section, t.split('.')[1]).some((f) => f.index === i && sameText(f.value, k.field.value))))) : same;
      if (fits.length === 1) { used.set(g, fits[0]!); left.delete(fits[0]!); }
      // 里面全是网站刚解析出来的：不是你写的，按顺序对上，再用资料里的改正
      else if ([...g.items.values()].every((k) => !k.field.value.trim() || k.field.parsed)) empty.push(g);
    }
    // 有没认出来的旧内容时，不知道它占了哪一段，就不再往空的里填，免得重复
    const unknown = mine.length - empty.length - used.size > 0;
    // 只有一组、又看不出能填多段（没小标题也没添加按钮）：资料里只有一段时才知道填哪段
    const unclear = mine.length === 1 && loose.has(mine[0]!) && !adder && entries.length > 1;
    if (!unknown && !unclear) {
      const queue = [...left];
      for (const g of empty) { const i = queue.shift(); if (i !== undefined) used.set(g, i); }
      if (queue.length && adder && !scan.drafts) plan.adds.push({ token: adder.token, section, left: queue.length });
    }
    for (const g of mine) {
      const entry = used.get(g);
      if (entry === undefined) continue;
      // 有「至今」勾选框的，勾它就行，不用再去日历里找
      const box = [...g.items.values()].some((k) => k.field.tag === 'checkbox');
      for (const k of g.items.values()) { const target = k.targets.find((t) => t.startsWith(`${section}.`))!; if (!(box && target.endsWith('.end') && ongoing(ctx, section, entry))) put(k, target, entry); }
      if (draft?.ours && g.block === draft.block) plan.keeps.push({ token: draft.token, section, fields: scan.fields.filter((f) => f.block === g.block).map((f) => f.fieldToken) });
    }
  }
  // ---------- 网址：有几个填几个，别处已经有的不重复 ----------
  const webAdder = scan.adders.find((a) => a.section === 'website');
  if (webs.length || webAdder) {
    const asked = new Set(scan.fields.filter((f) => !webs.includes(f)).flatMap((f) => strictTargets(fieldTitle(f)).targets));
    const there = new Set(scan.fields.map((f) => bareLink(f.value)).filter(Boolean));
    const links = ([
      ['basic.github', usable(ctx.profile, ctx.lang, 'basic', 'github')[0]?.value], ['basic.website', usable(ctx.profile, ctx.lang, 'basic', 'website')[0]?.value], ['form.linkedin', ctx.profile.formInfo?.linkedin],
    ] as [FillTargetKey, string | undefined][]).flatMap(([target, v]) => {
      const url = v?.trim() ?? '';
      if (!/^\S+\.\S+$/.test(url) || asked.has(target) || there.has(bareLink(url))) return [];
      there.add(bareLink(url));
      return [{ target, value: /^https?:\/\//i.test(url) ? url : `https://${url}` }];
    });
    for (const f of webs) {
      if (f.value.trim()) continue;
      const link = links.shift(); if (link) plan.fills.push({ fieldToken: f.fieldToken, title: fieldTitle(f), ...link });
    }
    if (links.length && webAdder) plan.adds.push({ token: webAdder.token, section: 'website', left: links.length });
  }
  // ---------- 社交账号：先选平台，选上了再写链接 ----------
  const adderOf = (section: FormSection) => scan.adders.find((a) => a.section === section);
  const own = SOCIAL.flatMap((s) => { const url = (s.from === 'form.linkedin' ? ctx.profile.formInfo?.linkedin : usable(ctx.profile, ctx.lang, 'basic', s.from.slice(6))[0]?.value)?.trim() ?? ''; return /^\S+\.\S+$/.test(url) ? [{ ...s, url: /^https?:\/\//i.test(url) ? url : `https://${url}` }] : []; });
  const rows: { platform: ScannedField; link: ScannedField }[] = [];
  socials.forEach((f, i) => { const link = socials[i + 1]; if (/平台|类型|platform|type|network/i.test(fieldTitle(f)) && link && /url|id|链接|账号|主页|link|account/i.test(fieldTitle(link))) rows.push({ platform: f, link }); });
  const waiting = own.filter((s) => !rows.some((r) => s.option.test(r.platform.value.trim())));
  for (const { platform, link } of rows) {
    const there = own.find((s) => s.option.test(platform.value.trim()));
    if (there && !link.value.trim()) plan.fills.push({ fieldToken: link.fieldToken, title: fieldTitle(link), target: there.from, value: there.url });
    if (platform.value.trim() || link.value.trim()) continue;
    const next = waiting.shift(); if (next) plan.fills.push({ fieldToken: platform.fieldToken, title: fieldTitle(platform), target: 'basic.socialPlatform', value: next.name });
  }
  // 前面几行都填好了才加下一行：平台选不上时，不留一堆空行
  const social = adderOf('social'); if (social && waiting.length && rows.every((r) => r.platform.value.trim() && r.link.value.trim())) plan.adds.push({ token: social.token, section: 'social', left: waiting.length });
  // ---------- 点了「添加」才出现框的几块：资料里有才点 ----------
  const bare = (section: FormSection) => !scan.fields.some((f) => f.section === section);
  const works = adderOf('works'); if (works && bare('works') && usable(ctx.profile, ctx.lang, 'basic', 'website').length) plan.adds.push({ token: works.token, section: 'works', left: 1 });
  const self = adderOf('self'); if (self && bare('self') && ctx.profile.thoughts.filter((t) => t.topic === 'self_evaluation' && t.lang === ctx.lang && t.text.trim()).length === 1) plan.adds.push({ token: self.token, section: 'self', left: 1 });
  // 只在中文表里加语言：英文表的那一行常常还要答读、写、听各多少级，资料里没有，加了反而多出空的必填项
  const language = adderOf('language');
  if (ctx.lang === 'zh' && language && bare('language')) { if (derivedValue('form.language', ctx, scan, scan.fields[0] ?? NO_FIELD)) plan.adds.push({ token: language.token, section: 'language', left: 1 }); else plan.missing.push('language'); }
  // ---------- 简历文件：已经传过的不动；没写明语言的框有好几个时只传第一个 ----------
  let general = false;
  // 有专门交简历的框时，不用那个「传了会替你填表」的
  for (const f of scan.fields.filter((x) => x.tag === 'file').sort((a, b) => Number(!!a.parses) - Number(!!b.parses))) {
    if (!f.fileLang && general) continue;
    if (!f.fileLang) general = true;
    if (f.value) continue;
    const lang = f.fileLang ?? ctx.lang;
    const file = f.fileLang ? resumeFileFor({ profile: ctx.profile, lang }) : resumeFileFor(ctx);
    if (file && acceptsFile(f.accept, file)) { plan.uploads.push({ fieldToken: f.fieldToken, file, lang, ...(f.parses ? { parses: true as const } : {}) }); continue; }
    plan.resumeProblem = file ? 'format' : ctx.profile.resumes[lang] ? 'missing' : 'none'; plan.resumeLang = lang;
  }
  const order = new Map(scan.fields.map((f, i) => [f.fieldToken, i]));
  // 技能要一个个联网搜，放到最后，先把别的填完
  plan.fills.sort((a, b) => Number(!!a.append) - Number(!!b.append) || order.get(a.fieldToken)! - order.get(b.fieldToken)!);
  return plan;
}

const NO_FIELD: ScannedField = { fieldToken: '', label: '', placeholder: '', name: '', tag: 'input', inputType: 'text', maxLength: null, options: null, value: '', section: null, block: 0 };
/** 这一段还没结束 */
function ongoing(ctx: Ctx, section: EntrySection, entry: number): boolean {
  const end = usable(ctx.profile, ctx.lang, section, 'end').find((f) => f.index === entry)?.value ?? '';
  return ONGOING.test(end) && !parseYearMonth(end);
}
/** 写到了哪一天的日期 */
export const FULL_DATE = /(19|20)\d{2}\D{1,2}\d{1,2}\D{1,2}\d{1,2}/;
const LANGUAGE: ReadonlySet<FillTargetKey> = new Set<FillTargetKey>(['form.language', 'form.languageLevel', 'form.languageScores']);
const LEVEL_ORDER = ['associate', 'bachelor', 'master', 'phd'];
/** 最高的那段学历：先比学历，再比毕业时间；分不出就返回 null */
function topEducation(ctx: Ctx): number | null {
  const of = (key: string, i: number) => usable(ctx.profile, ctx.lang, 'education', key).find((f) => f.index === i)?.value ?? '';
  const ranked = entriesOf(ctx, 'education').map((i) => { const end = parseYearMonth(of('end', i)); return { i, rank: LEVEL_ORDER.indexOf(degreeLevel(of('degree', i)) ?? '') * 1e6 + (end ? end.year * 12 + (end.month ?? 0) : 0) }; }).sort((a, b) => b.rank - a.rank);
  return !ranked.length || (ranked[1] && ranked[1].rank === ranked[0]!.rank) ? null : ranked[0]!.i;
}

/** 侧边栏显示「正在填哪一格」 */
export const autofillLabel = (f: AutoFill) => (f.append ? `${fillTargetLabel(f.target)} · ${f.value}` : fillTargetLabel(f.target));
