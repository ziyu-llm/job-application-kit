// 侧边栏首页判断「这一页像不像岗位描述」（任务单 06，docs/product.md 第 4 节，2026-12-09 定）：
// 只在本地看页面文字里有没有至少 2 个岗位描述常见的小标题，不调模型。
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

/** 至少 2 个常见小标题就算「像岗位描述」 */
export function looksLikeJobPage(text: string): boolean {
  return jobPageHeadings(text).length >= 2;
}
