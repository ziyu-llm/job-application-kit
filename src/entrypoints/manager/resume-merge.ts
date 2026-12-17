// 把识别出来的简历并进「我的资料」（v0.3 任务单 16）。空着的填上；和现有内容不一样的列出来，由用户逐条选。
import {
  bareUrl, entriesIn, isSameEntry, normalizeProfile, notRecognized, ownEntries, putFields, sameWords, separateEntries, unrecognizedLines, validateProfileField,
  type Entry, type FieldSection, type Lang, type Profile, type ProfileField, type ResumeDoc,
} from '../../contracts';
import { fieldFoundInResume } from '../../honesty';
import { skillGroups } from './skills';

/** 一处不同。new = 资料里没有；changed = 两边写的不一样；missing = 新简历里没有了 */
export interface Difference { id: string; kind: 'new' | 'changed' | 'missing'; section: FieldSection; /** 哪一条 */ title: string; /** 哪一格；整条新增、整条没有时不填 */ key?: string; now: string; next: string; /** 默认选不选新简历的 */ use: boolean }
interface Step extends Difference { /** 不用问，直接做 */ auto: boolean; apply: (fields: ProfileField[]) => ProfileField[] }

const SECTIONS: readonly FieldSection[] = ['basic', 'intro', 'education', 'experience', 'project', 'skill', 'award', 'language', 'link'];
const TITLE_KEY: Record<FieldSection, string> = { basic: '', intro: '', education: 'school', experience: 'company', project: 'name', skill: '', award: 'award', language: 'name', link: 'name' };
const valueOf = (e: Entry, key: string) => e.fields.find((f) => f.key === key)?.value.trim() ?? '';
export const entryTitle = (e: Entry) => valueOf(e, TITLE_KEY[e.section]) || (e.section === 'link' ? valueOf(e, 'url') : '');
const whole = (e: Entry) => e.fields.map((f) => f.value.trim()).filter(Boolean).join('，');
const sameValue = (f: Pick<ProfileField, 'section' | 'key'>, a: string, b: string) => (f.section === 'link' && f.key === 'url' ? bareUrl(a) === bareUrl(b) : sameWords(a, b));

/** 模型给的里面能用的：格式对，而且原文里找得到 */
const usable = (resume: ResumeDoc, found: readonly ProfileField[]) => found
  .filter((f) => (f.lang === resume.lang || f.lang === 'shared') && validateProfileField(f).ok && fieldFoundInResume(f, resume.text)).map(({ userEdited: _, ...f }): ProfileField => f);

/** 资料里的条目和简历里的条目配成对 */
function pairUp(mine: readonly Entry[], found: readonly Entry[], first: boolean): [Entry | undefined, Entry][] {
  const free = [...mine]; const take = (e: Entry | undefined) => { if (e) free.splice(free.indexOf(e), 1); return e; };
  const out = found.map((e): [Entry | undefined, Entry] => [take(free.find((m) => isSameEntry(m, e))), e]);
  if (first) return out;
  // 换了一份：时间、职位改过的也认得出来，只要这个名字两边都只剩一条
  return out.map(([m, e]) => {
    const name = entryTitle(e); if (m || !name) return [m, e];
    const same = free.filter((x) => x.fields.some((f) => f.quote) && sameWords(entryTitle(x), name));
    return [same.length === 1 && out.filter(([x, y]) => !x && sameWords(entryTitle(y), name)).length === 1 ? take(same[0]) : undefined, e];
  });
}

function plan(profile: Profile, resume: ResumeDoc, read: readonly ProfileField[]): Step[] {
  const { lang } = resume; const first = !profile.resumes[lang] || notRecognized(profile, lang); const steps: Step[] = [];
  for (const section of SECTIONS) {
    const mine = section === 'basic' ? [{ section, index: 0, fields: entriesIn(profile.fields, section, lang).flatMap((e) => e.fields) }] : ownEntries(profile.fields, section, lang);
    const found = entriesIn(read, section); const pairs = section === 'basic' ? found.map((e): [Entry | undefined, Entry] => [mine[0], e]) : pairUp(mine, found, first);
    for (const [now, next] of pairs) {
      const title = entryTitle(now ?? next);
      if (!now) { steps.push({ id: `new/${section}/${whole(next)}`, kind: 'new', section, title, now: '', next: whole(next), use: true, auto: first, apply: (fields) => addFound(fields, next) }); continue; }
      const set = (f: ProfileField) => (fields: ProfileField[]) => {
        const ids = new Set(now.fields.map((x) => x.id));
        return putFields(fields, { ...now, fields: fields.filter((x) => ids.has(x.id)) }, lang, [f], false);
      };
      for (const f of next.fields) {
        const old = now.fields.find((x) => x.key === f.key); const id = `changed/${section}/${now.fields[0]?.id ?? ''}/${f.key}`;
        const step = { id, kind: 'changed' as const, section, title, key: f.key, now: old?.value.trim() ?? '', next: f.value.trim() };
        if (!old?.value.trim()) { if (!(section === 'link' && f.key === 'name')) steps.push({ ...step, use: true, auto: first, apply: set(f) }); continue; }
        // 简历写的还是改之前的样子：用户改过，照用户的
        if (sameValue(f, old.value, f.value) || (old.userEdited && old.quote && includesWords(old.quote, f.value))) continue;
        if (first && section === 'skill') { steps.push({ ...step, use: true, auto: true, apply: set({ ...f, value: withSkills(f.value, old.value, lang) }) }); continue; }
        steps.push({ ...step, use: !first && !old.userEdited, auto: false, apply: set(f) });
      }
      if (!first && section !== 'basic') for (const old of now.fields) {
        if (old.quote && old.lang === lang && old.value.trim() && !next.fields.some((f) => f.key === old.key)) steps.push({ id: `missing/${old.id}`, kind: 'missing', section, title, key: old.key, now: old.value.trim(), next: '', use: false, auto: false, apply: (fields) => fields.filter((x) => x.id !== old.id) });
      }
    }
    if (first || section === 'basic' || section === 'link') continue;
    for (const gone of mine.filter((e) => !pairs.some(([m]) => m === e) && e.fields.some((f) => f.quote))) {
      const ids = new Set(gone.fields.filter((f) => f.lang === lang || f.entry).map((f) => f.id));
      steps.push({ id: `missing/${gone.fields[0]!.id}/all`, kind: 'missing', section, title: entryTitle(gone), now: whole(gone), next: '', use: false, auto: false, apply: (fields) => fields.filter((x) => !ids.has(x.id)) });
    }
  }
  return steps;
}
const includesWords = (text: string, part: string) => { const bare = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ''); return bare(text).includes(bare(part)); };
/** 简历里的技能，加上资料里原来多出来的 */
function withSkills(found: string, mine: string, lang: Lang): string {
  const names = (text: string) => skillGroups(text).flatMap((g) => g.items.map((i) => i.text)); const there = names(found);
  const more = names(mine).filter((name) => !there.some((x) => sameWords(x, name)));
  return more.length ? `${found}\n${more.join(lang === 'zh' ? '、' : ', ')}` : found;
}
/** 加一条识别出来的。资料里这一类已经有内容时给它自己的编号，不和别的条目挤在一个位置 */
function addFound(fields: ProfileField[], entry: Entry): ProfileField[] {
  if (!fields.some((f) => f.section === entry.section)) return [...fields, ...entry.fields];
  const tag = crypto.randomUUID().slice(0, 8);
  const index = Math.max(...fields.filter((f) => f.section === entry.section).map((f) => f.index)) + 1;
  return separateEntries([...fields, ...entry.fields.map((f) => ({ ...f, id: `${f.lang}.${f.section}.${tag}.${f.key}`, index, entry: tag }))]);
}

/** 要问用户的几处不同。不用问的（空着的、第一次导入多出来的）不列 */
export const compareResume = (saved: Profile, resume: ResumeDoc, found: readonly ProfileField[]): Difference[] =>
  plan(normalizeProfile(saved), resume, usable(resume, found)).filter((s) => !s.auto).map(({ auto: _, apply: __, ...d }) => d);

/**
 * 并进资料。picks 是用户在 compareResume 那几处选的（true = 用新简历的）；没问过的，多出来的加上，别的都不动。
 * onlyPicked：第一次导入时别的已经填过了，只做选了的几处，中途删掉的不会又加回来。
 * 识别的这一会儿资料可能在别处改过，所以按现在的资料重新比一遍。
 */
export function mergeResume(saved: Profile, resume: ResumeDoc, found: readonly ProfileField[], picks: Readonly<Record<string, boolean>> = {}, onlyPicked = false): Profile {
  const profile = normalizeProfile(saved); const read = usable(resume, found); const before = profile.resumes[resume.lang];
  let fields = profile.fields;
  for (const step of plan(profile, resume, read)) if (step.auto || (picks[step.id] ?? (!onlyPicked && step.kind === 'new'))) fields = step.apply(fields);
  const missed = unrecognizedLines(resume.text, [...read, ...fields]);
  // 同一份简历重新识别：以前忽略过的不再列出来
  const seen = before?.text === resume.text ? before.unrecognized : undefined;
  return { ...profile, fields, resumes: { ...profile.resumes, [resume.lang]: { ...resume, unrecognized: seen ? missed.filter((line) => seen.includes(line)) : missed } } };
}
/** 比合并前多了、变了几项 */
export const countChanged = (before: Profile, after: Profile) => after.fields.filter((f) => normalizeProfile(before).fields.find((x) => x.id === f.id)?.value !== f.value).length;
