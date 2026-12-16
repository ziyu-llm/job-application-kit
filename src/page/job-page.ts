// 侧边栏首页判断「这一页像不像岗位描述」（docs/product.md 第 4 节）：只在本地看页面文字，不调模型。
// 两条路，走通一条就算像：
// 1. 至少 2 个固定写法的小标题（任务单 06）。
// 2. 岗位描述才会凑齐的内容有 3 类以上（2026-12-12 加）。各家公司的小标题写法太杂，在 1000 多份真实岗位描述上，
//    只靠第 1 条认出三成；词表补不完，所以改看「讲了哪几类事」，不看具体怎么写标题。
// 判错了也没关系：「不像」时「收进来」照样能点，这里只决定侧边栏顶块说哪句话。

/** 岗位描述常见的小标题。英文一律小写；同一行有好几个能对上时取最长的那个（「Minimum Qualifications」而不是「Qualifications」） */
const HEADINGS = [
  '岗位职责', '工作职责', '职位职责', '岗位描述', '职位描述', '工作内容', '你将负责',
  '任职要求', '岗位要求', '职位要求', '任职资格', '任职条件', '加分项', '优先条件',
  'responsibilities', 'key responsibilities', 'job responsibilities', 'job description', 'about the role',
  "what you'll do", 'what you will do',
  'qualifications', 'minimum qualifications', 'basic qualifications', 'preferred qualifications',
  'requirements', 'job requirements', "what you'll need", 'what you will need', "what we're looking for", 'nice to have',
].sort((a, b) => b.length - a.length);

/** 行首的编号和符号：「1. 」「一、」「（二）」「【」「■ 」「# 」等 */
const LEAD = /^(?:[（(]?[\d一二三四五六七八九十]+[、.．)）]\s*|[【[■●▶•·\-*#]+\s*)*/u;

/**
 * 页面文字里出现的岗位描述小标题，按第一次出现的顺序，同一个只算一次。
 * 算小标题的条件：这一行（去掉行首编号和符号）以它开头，后面要么什么都没有，要么紧跟一个符号（冒号、括号、斜杠等）。
 * 所以「任职要求：本科及以上」算，「岗位职责和任职要求该怎么读」「Requirements for the new API」不算。
 * text 要保留换行（页面上用 innerText）。
 */
export function jobPageHeadings(text: string): string[] {
  const found: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(LEAD, '').replace(/[’‘]/g, "'").toLowerCase();
    const heading = HEADINGS.find((item) => line.startsWith(item) && /^(?:$|\s*[^\p{L}\p{N}\s])/u.test(line.slice(item.length)));
    if (heading && !found.includes(heading)) found.push(heading);
  }
  return found;
}

/** 小标题不会太长；更长的行当正文看 */
const MAX_HEADING = 80;
const heading = (pattern: string) => new RegExp(`^(?:${pattern})`, 'mu');

/** 写在行首、像小标题的：做什么、要求什么、加分项 */
const HEADING_SIGNALS = {
  duty: heading([
    "(?:what|how) you(?:'ll| will) (?:do|be doing|achieve|work on|own|build|contribute)", '(?:key |core |main )?responsibilities', 'job description',
    '(?:about )?(?:the|this) (?:role|job|position|opportunity)\\b', 'in this role', 'your (?:role|impact|mission|responsibilities)',
    'the (?:impact|difference) you', 'a typical day', 'you will\\b', "as an? .{3,60} you(?:'ll| will)",
    '关于(?:这个)?(?:职位|岗位)', '(?:(?:岗位|工作|职位|主要|核心)(?:职责|内容|描述|概述|详情)|职责)(?:描述)?(?![\\p{L}\\p{N}])', '(?:你|您)(?:将|会|要)(?:负责|参与|做)',
  ].join('|')),
  requirement: heading([
    '(?:(?:minimum|basic|preferred|required|key) )?(?:qualifications|requirements)', "what (?:we|you)(?:'re|'ll| are| will)? (?:look|need|require|bring)",
    'who you are', 'about you', 'you have', 'your (?:expertise|background|experience)', 'skills you', "you(?: may| might|'ll) (?:be|thrive)", "we'd love to hear",
    '[^，。,.：:\\n]{0,10}(?:要求|任职资格|任职条件)(?![\\p{L}\\p{N}])', '(?:岗位|职位)需求', '(?:我们)?(?:希望|期望|需要)(?:你|您)', '(?:你|您)(?:需要|具备)',
  ].join('|')),
  plus: heading(['nice.to.haves?', 'bonus', 'ideally', 'ways to stand out', 'preferred', 'exceptional', 'strong candidates', '加分', '优先'].join('|')),
};

/** 这一行是不是「做什么」或「要求什么」的小标题。取岗位描述时用它找位置（jd.ts） */
export function jobHeadingKind(raw: string): 'duty' | 'requirement' | null {
  const line = raw.replace(/[’‘]/g, "'").toLowerCase().trim().replace(LEAD, '').replace(/^[^\p{L}\p{N}]+/u, '');
  // 「任职要求：本科及以上」这种标题和正文写在一行的也算，所以只看开头
  if (!line || (line.length > MAX_HEADING && !/^[^:：]{2,24}[:：]/u.test(line))) return null;
  return HEADING_SIGNALS.duty.test(line) ? 'duty' : HEADING_SIGNALS.requirement.test(line) ? 'requirement' : null;
}

/** 写在哪里都算的：几年经验、学历、薪资、福利和平等雇佣声明、在招人 */
const TEXT_SIGNALS = {
  experience: /\d+\s*(?:\+|-|–|to)?\s*\d*\s*(?:years?|yrs?)\b[^.\n]{0,60}\bexperience|experience[^.\n]{0,40}\d+\+? years|[\d一二两三四五]\s*年(?:以上|及以上|或以上)?[^。\n]{0,20}(?:经验|经历)/u,
  degree: /\b(?:bachelor|master|ph\.?d|bs|ms)\b[^.\n]{0,60}\b(?:degree|in|or|equivalent)\b|(?:本科|硕士|大专|博士)(?:及以上|或以上|以上|学历)/u,
  pay: /(?:salary|pay|compensation)[^.\n]{0,40}(?:range|is|:)[^.\n]{0,80}\d|[$€£]\s?\d[\d,.]*k?\s*(?:-|–|—|to)\s*[$€£]?\s?\d|\d\s*[k万]?\s*[-–—~～]\s*\d+\s*[k万]|\d{2}\s*薪/u,
  employer: /equal (?:employment )?opportunity|without regard to|regardless of race|reasonable accommodation|[五六七]险[一二]金|带薪年假|年终奖/u,
  hiring: /we(?:'re| are) (?:looking for|seeking|hiring)|looking for (?:an?|someone|candidates)|join (?:our|us)\b|诚聘|急招|招聘|招人|加入我们|投递/u,
};

export type JobSignal = keyof typeof HEADING_SIGNALS | keyof typeof TEXT_SIGNALS;

/** 页面文字里有哪几类岗位描述才会凑齐的内容，同一类只算一次 */
export function jobPageSignals(text: string): JobSignal[] {
  const body = text.replace(/[’‘]/g, "'").toLowerCase();
  // 行首的编号、符号、表情都去掉，只留短行
  const headings = body.split(/\r?\n/).map((line) => line.trim().replace(LEAD, '').replace(/^[^\p{L}\p{N}]+/u, ''))
    .filter((line) => line && line.length <= MAX_HEADING).join('\n');
  const hits = (signals: Record<string, RegExp>, from: string) => Object.keys(signals).filter((key) => signals[key]!.test(from));
  return [...hits(HEADING_SIGNALS, headings), ...hits(TEXT_SIGNALS, body)] as JobSignal[];
}

/** 2 个固定写法的小标题；或者 3 类内容，其中要有「做什么」或「要求什么」（简历、招聘新闻常有学历、年限、薪资，但没有这两样） */
export function looksLikeJobPage(text: string): boolean {
  if (jobPageHeadings(text).length >= 2) return true;
  const signals = jobPageSignals(text);
  return signals.length >= 3 && (signals.includes('duty') || signals.includes('requirement'));
}

/** 网址像单个岗位的页面：提到岗位、招聘，路径里还有一长串编号。内容读不到时，靠它知道该提示选中文字 */
export function looksLikeJobUrl(url: string): boolean {
  try { const { host, pathname, hash } = new URL(url); return /job|career|position|recruit|vacanc|zhaopin|hire|hiring/i.test(host + pathname) && /\d{5,}|[\da-f]{8}-[\da-f]{4}-/i.test(pathname + hash); }
  catch { return false; }
}
