import { separateEntries, type DeepNote, type Profile, type ProfileField } from '../contracts';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** 一项：这边没动过就用本机现在的，动过就用这边的 */
const pick = <T>(base: T, mine: T, latest: T): T => (same(base, mine) ? latest : mine);

function mergeRecord<T extends object>(base: T, mine: T, latest: T): T {
  const out: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(latest), ...Object.keys(mine)]) as Set<keyof T & string>) {
    const value = pick<unknown>(base[key], mine[key], latest[key]);
    if (value !== undefined) out[key] = value;
  }
  return out as T;
}

/** 按 id 对：这边加的、改的、删的算数，别处加的、改的、删的也留着。顺序跟这边的，别处新加的放最后 */
function mergeList<T extends { id: string }>(base: readonly T[], mine: readonly T[], latest: readonly T[], merge: (base: T | undefined, mine: T, latest: T) => T = (b, m, l) => (b && same(b, m) ? l : m)): T[] {
  const find = (list: readonly T[], id: string) => list.find(item => item.id === id);
  const kept = mine.flatMap(item => {
    const before = find(base, item.id); const now = find(latest, item.id);
    if (now) return [merge(before, item, now)];
    return before && same(before, item) ? [] : [item];
  });
  const added = latest.filter(item => {
    if (find(mine, item.id)) return false;
    return !find(base, item.id);
  });
  return [...kept, ...added];
}

/** 深度履历弹窗里改细节：base = 打开弹窗时的，mine = 弹窗里改完的，latest = 本机现在的。弹窗开着时别处加的、改的都留着 */
export const mergeNoteItems = (base: DeepNote['items'], mine: DeepNote['items'], latest: DeepNote['items']): DeepNote['items'] => mergeList(base, mine, latest);

/** 一段深度履历里每件事各算一项：两边各加一件，两件都留下 */
const mergeNote = (base: DeepNote | undefined, mine: DeepNote, latest: DeepNote): DeepNote =>
  (base ? { ...mergeRecord(base, mine, latest), items: mergeList(base.items, mine.items, latest.items) } : mine);

/** 手动加的一条在本机被挪过位置（separateEntries）、这一页没挪：先跟上新位置，不然同一条会拆成两处 */
function followMoves(base: Profile, mine: Profile, latest: Profile): [ProfileField[], ProfileField[]] {
  const place = (fields: ProfileField[], f: ProfileField) => fields.find(one => one.entry === f.entry && one.section === f.section)?.index;
  const follow = (fields: ProfileField[]) => fields.map(f => {
    if (!f.entry || place(base.fields, f) !== place(mine.fields, f)) return f;
    const index = place(latest.fields, f);
    return index === undefined || index === f.index ? f : { ...f, index };
  });
  return [follow(base.fields), follow(mine.fields)];
}

/**
 * 两个主页面同时改资料：base = 这一页上次和本机一样时的资料，mine = 这一页改完的，latest = 本机现在的。
 * 只把这一页改过的地方放到本机现在的资料上；同一项两边都改了，以后存的为准。一份简历、一项内容都不拆开拼。
 */
export function mergeProfile(base: Profile, mine: Profile, latest: Profile): Profile {
  const { formInfo: _info, ...rest } = mergeRecord(base, mine, latest);
  const formInfo = mine.formInfo || latest.formInfo ? mergeRecord(base.formInfo ?? {}, mine.formInfo ?? {}, latest.formInfo ?? {}) : undefined;
  const [baseFields, mineFields] = followMoves(base, mine, latest);
  return {
    ...rest,
    resumes: mergeRecord(base.resumes, mine.resumes, latest.resumes),
    fields: separateEntries(mergeList(baseFields, mineFields, latest.fields)),
    thoughts: mergeList(base.thoughts, mine.thoughts, latest.thoughts),
    deepNotes: mergeList(base.deepNotes, mine.deepNotes, latest.deepNotes, mergeNote),
    ...(formInfo ? { formInfo } : {}),
  };
}
