// 技能存成一段文字（简历上怎么写就怎么存）。界面上拆成一个个标签，删、加都只动那一小段。
export interface SkillItem { text: string; start: number; end: number }
export interface SkillGroup { /** 「编程语言：」这种叫法 */ label: string; items: SkillItem[] }

const LABEL = /^\s*(?:[-•·*]\s+)?([^、,，;；|:：()（）]{1,24}[:：])\s*/;
const SEPARATOR = '、,，;；|';
/** 一行一组。括号里的顿号、逗号不拆；拆出来像整句话的，整行当一个 */
export function skillGroups(value: string): SkillGroup[] {
  const groups: SkillGroup[] = [];
  for (const line of value.matchAll(/[^\r\n]+/g)) {
    if (!line[0].trim()) continue;
    const head = LABEL.exec(line[0]); const from = head?.[0].length ?? /^\s*(?:[-•·*]\s+)?/.exec(line[0])![0].length;
    const items: SkillItem[] = []; let depth = 0; let start = from;
    const add = (end: number) => {
      const raw = line[0].slice(start, end); const text = raw.trim();
      if (text) { const at = line.index + start + raw.indexOf(text); items.push({ text, start: at, end: at + text.length }); }
    };
    for (let i = from; i < line[0].length; i++) {
      const c = line[0][i]!;
      if ('(（'.includes(c)) depth++; else if (')）'.includes(c)) depth = Math.max(0, depth - 1);
      else if (!depth && SEPARATOR.includes(c)) { add(i); start = i + 1; }
    }
    add(line[0].length);
    const sentence = items.some((item) => /[。！？]|[一-鿿]{13}/.test(item.text) || item.text.split(/\s+/).length > 6);
    const all = line[0].slice(from).trim(); const at = line.index + from + line[0].slice(from).indexOf(all);
    groups.push({ label: head?.[1] ?? '', items: sentence && all ? [{ text: all, start: at, end: at + all.length }] : items });
  }
  return groups;
}
/** 去掉一个，连同它旁边的分隔符；一组空了就去掉整行 */
export function removeSkill(value: string, item: SkillItem): string {
  const group = skillGroups(value).find((g) => g.items.some((i) => i.start === item.start)); if (!group) return value;
  const at = group.items.findIndex((i) => i.start === item.start); const next = group.items[at + 1]; const before = group.items[at - 1];
  if (!next && !before) {
    const start = value.lastIndexOf('\n', item.start - 1) + 1; const end = value.indexOf('\n', item.end);
    return (value.slice(0, start) + (end < 0 ? '' : value.slice(end + 1))).replace(/\n$/, '');
  }
  return next ? value.slice(0, item.start) + value.slice(next.start) : value.slice(0, before!.end) + value.slice(item.end);
}
/** 加在最后一行后面；最后一行是整句话就另起一行。已经有的不重复加 */
export function addSkills(value: string, typed: string, lang: 'zh' | 'en'): string {
  const groups = skillGroups(value); const there = new Set(groups.flatMap((g) => g.items.map((i) => i.text.toLowerCase())));
  const sep = lang === 'zh' ? '、' : ', '; const last = groups.at(-1);
  const fresh = skillGroups(typed).map((g) => ({ label: g.label, items: g.items.map((i) => i.text).filter((t) => { const k = t.toLowerCase(); if (there.has(k)) return false; there.add(k); return true; }) })).filter((g) => g.items.length);
  // 写了分类的（工具：Git）自己一行
  if (fresh.some((g) => g.label)) return [value.trimEnd(), ...fresh.map((g) => g.label + (/[a-z]:$/i.test(g.label) ? ' ' : '') + g.items.join(sep))].filter(Boolean).join('\n');
  const more = fresh.flatMap((g) => g.items);
  if (!more.length) return value;
  if (!last) return more.join(sep);
  const sentence = last.items.length === 1 && last.items[0]!.text.length > 24;
  return `${value.trimEnd()}${sentence ? '\n' : sep}${more.join(sep)}`;
}
