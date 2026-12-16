// 一键收岗位：从这一页取岗位描述（任务单 11）。只在本地看网页，不调模型。
// 宁可取不到，不能取错：一页有几个岗位、内容不像岗位描述、被截断，都不给，界面提示选中文字再收。
// 做法：先把看得见的文字按行摊开，找到「既讲做什么、又讲要求什么」的最小一块，再往外把同一个岗位的其他段落带上。
// 很多招聘网站会写一份给搜索引擎看的岗位数据（JobPosting）。有的话拿它核对取全了没有；它和网页对不上就不用。
import { jobHeadingKind, looksLikeJobPage } from './job-page';

export interface PageJob {
  /** 岗位描述全文；拿不准是 null */
  text: string | null;
  /** 网页自己写明的岗位名、公司名，没写明就是空字符串 */
  role: string;
  company: string;
}

interface Line { text: string; /** 其中多少个字在链接里 */ linked: number }
/** 网页摊开成一行行；每一块占哪几行。只记看得见的 */
interface Flat { lines: Line[]; range: Map<Element, readonly [number, number]>; parent: Map<Element, Element>; order: Element[] }

const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IFRAME', 'NAV', 'FOOTER', 'BUTTON', 'SELECT', 'TEXTAREA', 'INPUT', 'INTOAI-OVERLAY']);
const BLOCK = /^(?:ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|BODY|DD|DETAILS|DIV|DL|DT|FIELDSET|FIGURE|FORM|H[1-6]|HEADER|HR|LI|MAIN|OL|P|PRE|SECTION|TABLE|TR|UL)$/;

function flatten(body: Element): Flat {
  const flat: Flat = { lines: [], range: new Map(), parent: new Map(), order: [] };
  let text = ''; let linked = 0;
  const end = () => { const clean = text.replace(/[\s​﻿]+/gu, ' ').trim(); if (clean) flat.lines.push({ text: clean, linked: Math.min(linked, clean.length) }); text = ''; linked = 0; };
  const win = body.ownerDocument.defaultView!;
  const walk = (el: Element, inLink: boolean, keepLines: boolean) => {
    if (SKIP.has(el.tagName.toUpperCase()) || el.getAttribute('role') === 'navigation') return;
    if (el.tagName === 'BR') { end(); return; }
    const style = win.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return;
    const block = BLOCK.test(el.tagName) || !/^(?:inline|contents|$)/.test(style.display) && style.display !== 'inline-block';
    if (block) end();
    const from = flat.lines.length; const link = inLink || el.tagName === 'A';
    const pre = /^pre/.test(style.whiteSpace) || (keepLines && !style.whiteSpace);
    if (block) flat.order.push(el);
    for (const node of (el.shadowRoot ?? el).childNodes) {
      if (node.nodeType === 3) {
        (node.textContent ?? '').split(pre ? /\r?\n/ : /(?!)/).forEach((part, i) => { if (i) end(); text += part; if (link) linked += part.trim().length; });
      } else if (node.nodeType === 1) { if (block) flat.parent.set(node as Element, el); walk(node as Element, link, pre); if (!block) flat.parent.set(node as Element, el); }
    }
    if (block) { end(); flat.range.set(el, [from, flat.lines.length]); }
  };
  walk(body, false, false);
  return flat;
}

const textOf = (lines: readonly Line[]) => lines.map(line => line.text).join('\n');
const sizeOf = (lines: readonly Line[]) => lines.reduce((sum, line) => sum + line.text.length, 0);
const squash = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

const RELATED = /^(?:相似|类似|相关|推荐|其他|其它|更多|热门|猜你喜欢|看过.{0,8}还|(?:该|本)?公司(?:的)?其他)(?:的)?(?:职位|岗位|机会)?$|^(?:similar|related|recommended|other|more|featured|open|suggested)\s+(?:\w+\s+){0,2}(?:jobs?|roles?|positions?|openings?|opportunities)\b|^(?:people also|jobs? (?:you|at|like|for you))/iu;
const NOISE = /cookie|privacy (?:policy|preference|choices)|all rights reserved|©|版权所有|ICP备|公网安备|订阅(?:职位|岗位|提醒|邮件)|subscribe|sign up for|job alert/iu;
/** 页面上的操作和读屏提示，不是岗位描述里的话 */
const ACTION = /^(?:apply(?: now| for this job)?|share|save(?: job)?|submit resume|back to .{0,40}|.* page is loaded|分享(?:岗位|职位)?|收藏(?:岗位|职位)?|(?:立即)?(?:投递|申请)(?:简历|职位|岗位)?|点击复制|复制链接)$/iu;
/** 这一段不是这个岗位的：别的岗位、一串链接、要填的表单、Cookie 和版权说明 */
function isForeign(el: Element, lines: readonly Line[]): boolean {
  if (!lines.length) return true;
  const size = sizeOf(lines);
  if (lines.some(line => RELATED.test(line.text))) return true;
  if (lines.reduce((sum, line) => sum + line.linked, 0) > size * .35) return true;
  if (el.querySelectorAll('input:not([type=hidden]):not([type=search]), textarea, select').length >= 2) return true;
  return NOISE.test(textOf(lines)) && size < 1500;
}
/** 有成句的话，不只是几个菜单、按钮上的词 */
const isProse = (lines: readonly Line[]) => lines.some(line => line.text.length >= (/\p{Script=Han}/u.test(line.text) ? 16 : 45));

/** 一页里有好几个岗位：同一个小标题出现了好几回 */
function hasManyJobs(lines: readonly Line[]): boolean {
  const seen = { duty: new Map<string, number>(), requirement: new Map<string, number>() };
  for (const line of lines) {
    const kind = jobHeadingKind(line.text); if (!kind) continue;
    // 「岗位职责：负责……」只看标题那几个字
    const name = squash(line.text.split(/[:：]/)[0]!).slice(0, 24);
    seen[kind].set(name, (seen[kind].get(name) ?? 0) + 1);
  }
  const most = (kind: keyof typeof seen) => Math.max(0, ...seen[kind].values());
  return most('duty') >= 3 || most('requirement') >= 3 || (most('duty') >= 2 && most('requirement') >= 2);
}

/** 「4,000+ 个在招职位」「120 Machine Learning jobs」：左边列表、右边详情的页面，标题说的是列表，不是正在看的岗位 */
const LIST_TITLE = /\d[\d,]*\+?\s*个[^\d]{0,8}(?:职位|岗位)|\b(?!20\d\d\b)\d[\d,]*\+?\s+(?:[^\d\s]+\s+){0,5}(?:jobs|openings|positions|results)\b/iu;
/** 从最小的一块往外走，每一层把属于同一个岗位的兄弟段落带上 */
function widen(flat: Flat, core: Element): Line[] {
  const [start, stop] = flat.range.get(core)!;
  const keep = new Set<number>(); for (let i = start; i < stop; i++) keep.add(i);
  for (let el = core; ;) {
    if (/^(?:MAIN|ARTICLE|BODY)$/.test(el.tagName) || el.getAttribute('role') === 'main') break;
    let up = flat.parent.get(el); while (up && !flat.range.has(up)) up = flat.parent.get(up);
    if (!up) break;
    const [from, to] = flat.range.get(up)!; const [mineFrom, mineTo] = flat.range.get(el)!;
    // 一块一块看；不在任何小块里的散行跟着走
    let at = from;
    while (at < to) {
      if (at >= mineFrom && at < mineTo) { at = mineTo; continue; }
      const block = flat.order.find(one => { const r = flat.range.get(one); return r && one !== up && r[0] === at && r[1] > at && r[1] <= (at < mineFrom ? mineFrom : to) && directUnder(flat, one, up!); });
      const next = block ? flat.range.get(block)![1] : at + 1;
      const lines = flat.lines.slice(at, next);
      const title = !!block && at < mineFrom && (/^H[1-2]$/.test(block.tagName) || !!block.querySelector('h1'));
      if (title && lines.length === 1 && LIST_TITLE.test(lines[0]!.text)) { at = next; continue; }
      if (block ? !isForeign(block, lines) && (isProse(lines) || title) : isProse(lines) && !lines[0]!.linked) for (let i = at; i < next; i++) keep.add(i);
      at = next;
    }
    el = up;
  }
  return [...keep].sort((a, b) => a - b).map(i => flat.lines[i]!).filter(line => !ACTION.test(line.text));
}
function directUnder(flat: Flat, el: Element, top: Element): boolean {
  let up = flat.parent.get(el); while (up && !flat.range.has(up)) up = flat.parent.get(up);
  return up === top;
}

interface Posting { text: string; role: string; company: string }
/** 网页写给搜索引擎看的岗位数据 */
function postings(doc: Document): Posting[] {
  const found: Posting[] = [];
  const visit = (value: unknown, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 6) return;
    if (Array.isArray(value)) { value.forEach(one => visit(one, depth + 1)); return; }
    const one = value as Record<string, unknown>;
    if ([one['@type']].flat().includes('JobPosting')) {
      const org = one.hiringOrganization as { name?: unknown } | string | undefined;
      found.push({ text: htmlText(doc, [one.description, one.responsibilities, one.qualifications].filter(part => typeof part === 'string').join('\n')), role: plain(doc, one.title), company: companyName(plain(doc, typeof org === 'string' ? org : org?.name)) });
    } else for (const key of ['@graph', 'mainEntity', 'itemListElement', 'item']) visit(one[key], depth + 1);
  };
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    const raw = script.textContent ?? '';
    // 有的网站在字符串里直接换行，不合规矩但很常见
    for (const text of [raw, raw.replace(/[\u0000-\u001f]+/g, ' ')]) { try { visit(JSON.parse(text)); break; } catch { /* 换一种读法 */ } }
  }
  return found;
}
/** Workday 写的是带编号的内部法人名（「CN05 某某 Shanghai WFOE」），不是大家叫的公司名，当没写 */
const companyName = (name: string) => /^[A-Z]{0,4}\d+\s/.test(name) ? '' : name;
/** 用不会运行脚本、不会加载图片的空白文档解析 */
function parse(doc: Document, html: string): HTMLElement { const blank = doc.implementation.createHTMLDocument(''); blank.body.innerHTML = html; return blank.body; }
const plain = (doc: Document, value: unknown) => typeof value === 'string' ? (parse(doc, value).textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
function htmlText(doc: Document, html: string): string {
  let source = html;
  // 有的网站把标签也转义了一遍（&lt;p&gt;）
  if (!/<\w/.test(source) && /&lt;\/?\w/.test(source)) source = parse(doc, source).textContent ?? '';
  const body = parse(doc, source); body.querySelectorAll('script, style').forEach(one => one.remove());
  const lines: string[] = []; let text = '';
  const end = () => { const clean = text.replace(/\s+/g, ' ').trim(); if (clean) lines.push(clean); text = ''; };
  const walk = (node: Node) => {
    if (node.nodeType === 3) { (node.textContent ?? '').split(/\r?\n/).forEach((part, i) => { if (i) /<(?:p|li|div|br)\b/i.test(source) ? text += ' ' : end(); text += part; }); return; }
    const tag = (node as Element).tagName; if (tag === 'BR') { end(); return; }
    const block = !!tag && BLOCK.test(tag); if (block) end(); node.childNodes.forEach(walk); if (block) end();
  };
  walk(body); end();
  return lines.join('\n');
}
/** 岗位数据里的话，有多少也在这段文字里 */
function covered(posting: string, text: string): number {
  const pieces = posting.split(/[\n。；;]|\.\s/).map(squash).filter(piece => piece.length >= 8);
  if (!pieces.length) return 0;
  const whole = squash(text); const size = pieces.reduce((sum, piece) => sum + piece.length, 0);
  return pieces.filter(piece => whole.includes(piece)).reduce((sum, piece) => sum + piece.length, 0) / size;
}

/** 最短要这么长才算一份岗位描述。中文按字，英文按字母 */
const longEnough = (text: string) => (text.match(/\p{Script=Han}/gu)?.length ?? 0) >= 80 || text.length >= 350;
/** 后面还有没露出来的 */
const isCut = (lines: readonly Line[]) => lines.some((line, i) => /^(?:展开|查看更多|查看全部|显示更多|阅读全文|(?:show|read|see|view) more)/iu.test(line.text) && /(?:…|\.{3})$/.test(lines[i - 1]?.text ?? '')) || /(?:…|\.{3})$/.test(lines.at(-1)?.text ?? '');

/** 既讲做什么、又讲要求什么的最小一块。字数一样取里面的 */
function smallest(flat: Flat, fits: (lines: Line[]) => boolean): Element | null {
  let best: Element | null = null; let size = Infinity;
  for (const el of flat.order) {
    const range = flat.range.get(el); if (!range || range[1] === range[0]) continue;
    const lines = flat.lines.slice(...range); const mine = sizeOf(lines);
    if (mine <= size && fits(lines)) { best = el; size = mine; }
  }
  return best;
}

/** 岗位名、公司名常常写在正文外面。正文里没有的话，把网页标题和岗位名补在最前面，生成匹配度时才读得到 */
function headed(doc: Document, flat: Flat, role: string, text: string, core: Element | null): string {
  const title = doc.title.replace(/\s+/g, ' ').trim().slice(0, 200);
  const named = (selector: string) => [...doc.querySelectorAll(selector)].filter(one => flat.range.has(one)).map(one => ({ at: flat.range.get(one)![0], text: textOf(flat.lines.slice(...flat.range.get(one)!)).replace(/\n/g, ' ').slice(0, 200) })).filter(one => one.text);
  const start = core ? flat.range.get(core)![0] : 0;
  const heads = LIST_TITLE.test(title)
    ? [role || (named('h1, h2').findLast(one => one.at <= start && !LIST_TITLE.test(one.text) && !jobHeadingKind(one.text))?.text ?? '')]
    : [title, role || (named('h1')[0]?.text ?? '')];
  const head: string[] = [];
  for (const line of heads) if (line && !squash([...head, text].join('\n')).includes(squash(line))) head.push(line);
  return [...head, text].join('\n');
}

/** 标题里单独写着这个岗位名，不是更长的岗位名的一部分（「高级算法工程师」里的「算法工程师」不算） */
function standsIn(title: string, role: string): boolean {
  const at = title.toLowerCase().indexOf(role.toLowerCase()); if (at < 0) return false;
  const edge = (text: string) => !/[\p{L}\p{N}]/u.test(text);
  return edge(title.slice(0, at).trim().slice(-1)) && edge(title.slice(at + role.length).trim().slice(0, 1));
}
/** 网页上看得见的岗位描述。posting 的正文对得上时，按它找位置 */
function read(flat: Flat, posting: Posting | null): { core: Element | null; text: string; good: boolean } {
  const core = posting
    ? smallest(flat, lines => covered(posting.text, textOf(lines)) >= .8)
    : smallest(flat, lines => {
      const kinds = lines.map(line => jobHeadingKind(line.text));
      return kinds.includes('duty') && kinds.includes('requirement') && longEnough(textOf(lines)) && looksLikeJobPage(textOf(lines));
    }) ?? smallest(flat, lines => longEnough(textOf(lines)) && looksLikeJobPage(textOf(lines)));
  const lines = core ? widen(flat, core) : []; const text = textOf(lines);
  return { core, text, good: !!core && longEnough(text) && looksLikeJobPage(text) && !hasManyJobs(lines) && !isCut(lines) };
}

export function readPageJob(doc: Document): PageJob {
  const none: PageJob = { text: null, role: '', company: '' };
  if (!doc.body) return none;
  const flat = flatten(doc.body); const page = textOf(flat.lines);
  const all = postings(doc).filter(one => one.text || one.role);
  // 页面上正在看的是哪一个：正文对得上，或者只有一个、岗位名就在网页上。网站换了岗位却没更新这份数据时，两样都对不上
  const matching = all.filter(one => covered(one.text, page) >= .8);
  const named = (one: Posting) => squash(one.role).length >= 2 && ([...doc.querySelectorAll('h1, h2')].some(h => squash(h.textContent ?? '') === squash(one.role)) || standsIn(doc.title, one.role));
  const claimed = matching.length === 1 ? matching[0]! : all.length === 1 && named(all[0]!) ? all[0]! : null;
  // 岗位名对得上、正文却是另一回事：数据没跟着换，按没有这份数据算
  const own = claimed && !matching.length ? read(flat, null) : null;
  const posting = claimed && own?.good && covered(own.text, claimed.text) < .5 ? null : claimed;
  const known = { role: posting?.role ?? '', company: posting?.company ?? '' };

  if (!posting && hasManyJobs(flat.lines)) return { ...none, ...known };
  const { core, text, good } = read(flat, matching.length === 1 ? matching[0]! : null);
  if (posting && longEnough(posting.text)) {
    // 网页上折叠着、没显示全的，用岗位数据里那份完整的
    if (good && covered(posting.text, text) >= .95) return { ...known, text: headed(doc, flat, known.role, text, core) };
    if (covered(posting.text, text) < .95 && looksLikeJobPage(posting.text) && !/(?:…|\.{3})$/.test(posting.text)) return { ...known, text: headed(doc, flat, known.role, posting.text, core) };
  }
  return { ...known, text: good ? headed(doc, flat, known.role, text, core) : null };
}
