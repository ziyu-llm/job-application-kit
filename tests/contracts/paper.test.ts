import { describe, expect, it } from 'vitest';
import {
  addEntry, addPaperLine, composedText, composeResume, decideOnPaper, finalFileName, isPending, makeBackup, markText, mergeDraft, parseBackup, printable, removePaperLine, reopenOnPaper, samePaper, setPaperText, stableText, startDraft, withTailoring,
  type Job, type Profile, type ResumeDraft, type TailoringChange,
} from '../../src/contracts';
import { algo } from '../fixtures/personas/algo';
import { data } from '../fixtures/personas/data';
import { eng } from '../fixtures/personas/eng';
import { pivot } from '../fixtures/personas/pivot';

const none: Profile = { resumes: {}, fields: [], thoughts: [], deepNotes: [] };
let p = addEntry(none, 'experience', 'zh', { company: '云帆智能', title: '后端实习生', start: '2025.07', end: '2025.10', description: '参与平台开发，用 Go 写接口\n响应从 420ms 降到 180ms\n写周报' });
p = addEntry(p, 'skill', 'zh', { skills: 'Go、Python' }); p = addEntry(p, 'project', 'zh', { name: '抽样工具', description: '写了脚本' });
const change = (id: string, before: string, after: string | null, more: Partial<TailoringChange> = {}): TailoringChange => ({ id, before, after: after === null ? null : { id: `tailor:${id}`, text: after, kind: 'fact', citations: [], placeholder: null } as TailoringChange['after'], reason: '', ...more });
const start = (changes: TailoringChange[], profile = p, perChange: true | undefined = true) => startDraft(profile, 'zh', { tailoring: { lang: 'zh', resumeImportedAt: '', createdAt: '', basis: 'entries', changes, ...(perChange ? { perChange } : {}) } });
const text = (d: ResumeDraft) => composedText(printable(d.doc));
const id = (d: ResumeDraft, part: string) => d.doc.sections.flatMap(s => s.items).find(x => (x.kind === 'entry' ? x.org : x.text).includes(part))!.id;

it.each([['algo', algo], ['data', data], ['eng', eng], ['pivot', pivot]] as const)('%s：没动过时，纸上和「我的资料」拼出来的逐字一样', (_name, profile) => {
  for (const lang of ['zh', 'en'] as const) { const resume = composeResume(profile, lang); const got = printable(startDraft(profile, lang).doc);
    expect(got.sections.map(s => s.items.map(x => x.kind === 'entry' ? [x.org, x.role, x.date] : x.text))).toEqual(resume.sections.map(s => s.items.map(x => x.kind === 'entry' ? [x.org, x.role, x.date] : x.text.replace(/\s+/g, ' ')))); }
});

describe('建议', () => {
  it('采用、不采用、重新查看；整句删除能放回原处', () => {
    let d = start([change('a', '- 响应从 420ms 降到 180ms', '- 响应时间降低 57%'), change('b', '写周报', null), change('c', '后端实习生', '后端开发实习生')]);
    const before = text(d); expect(markText(d.marks.a!)).toBe('响应时间降低 57%');
    d = decideOnPaper(d, 'a', true); expect(text(d)).toContain('响应时间降低 57%'); expect(isPending(d, 'a')).toBe(false);
    d = decideOnPaper(d, 'b', true); expect(text(d)).not.toContain('写周报'); d = decideOnPaper(d, 'c', true); expect(text(d)).toContain('云帆智能 后端开发实习生 2025.07');
    for (const x of ['a', 'b', 'c']) d = reopenOnPaper(d, x); expect(text(d)).toBe(before);
    d = decideOnPaper(d, 'a', false); expect(text(d)).toBe(before); expect(isPending(d, 'a')).toBe(false); expect(isPending(reopenOnPaper(d, 'a'), 'a')).toBe(true);
  });
  it('先手动改过再采用：能回到手动改的那句', () => {
    let d = start([change('a', '写周报', '每周写一份周报')]); d = { ...d, doc: setPaperText(d.doc, { id: id(d, '写周报'), field: 'text' }, '我手改的') };
    d = decideOnPaper(d, 'a', true); expect(text(d)).toContain('每周写一份周报'); expect(text(d)).not.toContain('我手改的'); expect(text(reopenOnPaper(d, 'a'))).toContain('我手改的');
  });
  it('同一句里两条建议，先后采用都在', () => {
    let d = start([change('a', '参与平台开发', '开发平台后端'), change('b', '用 Go 写接口', '用 Go 写了 6 个接口')]); d = decideOnPaper(decideOnPaper(d, 'a', true), 'b', true); expect(text(d)).toContain('开发平台后端，用 Go 写了 6 个接口');
  });
  it('一条建议跨两句：合成一句，也能放回', () => {
    let d = start([change('a', '响应从 420ms 降到 180ms\n写周报', '降低响应时间')]); const before = text(d); d = decideOnPaper(d, 'a', true); expect(text(d)).toMatch(/写接口\n降低响应时间\n/); expect(text(reopenOnPaper(d, 'a'))).toBe(before);
  });
  it('标题行整行改：拆得开就拆，拆不开、原句找不到的不列', () => {
    const d = start([change('a', '云帆智能 后端实习生 2025.07 – 2025.10', '云帆智能 后端实习生（平台组） 2025.07 – 2025.10'), change('b', '云帆智能 后端实习生 2025.07 – 2025.10', '别的公司 2020'), change('c', '没有这句', 'x')]);
    expect(Object.keys(d.marks)).toEqual(['a']); expect(text(decideOnPaper(d, 'a', true))).toContain('云帆智能 后端实习生（平台组） 2025.07');
  });
  it('那句被删掉的建议不再算；以前的决定照样算数，手改过的照手改的', () => {
    const d = start([change('a', '写周报', '每周写周报', { decision: 'accept' }), change('b', '写了脚本', '写了一个脚本', { decision: 'edit', userText: '我改的脚本' }), change('c', 'Go、Python', 'Python、Go', { decision: 'reject' })]);
    expect(text(d)).toContain('每周写周报'); expect(text(d)).toContain('我改的脚本'); expect(text(d)).toContain('Go、Python'); expect(Object.keys(d.done)).toEqual(['a', 'b', 'c']); expect(markText(d.marks.b!)).toBe('写了一个脚本');
    const e = start([change('a', '写周报', 'x')]); expect(isPending({ ...e, doc: removePaperLine(e.doc, id(e, '写周报')) }, 'a')).toBe(false);
  });
  it('建议里有 $& 这类符号，原样放进去', () => expect(text(decideOnPaper(start([change('a', '周报', '$& $1')]), 'a', true))).toContain('写$& $1'));
});

describe('在纸上改', () => {
  it('加句、删句、整段删；空行不印', () => {
    const d = startDraft(p, 'zh'); let [doc, added] = addPaperLine(d.doc, id(d, '写周报')); expect(samePaper(doc, d.doc)).toBe(true);
    doc = setPaperText(doc, { id: added, field: 'text' }, '新的一句'); expect(composedText(printable(doc))).toMatch(/写周报\n新的一句/);
    doc = removePaperLine(doc, id(d, '云帆智能')); expect(composedText(printable(doc))).not.toMatch(/云帆|周报|新的一句|实习经历/); expect(composedText(printable(doc))).toContain('抽样工具');
  });
  it('文件名去掉不能用的符号', () => { expect(finalFileName('许若澜', 'A/B: 科技*?')).toBe('许若澜_A B 科技.pdf'); expect(finalFileName('', '..')).toBe('简历.pdf'); });
});

describe('两个页面同时改', () => {
  const base = start([change('a', '写周报', '每周写周报'), change('b', '写了脚本', '写了一个脚本')]);
  it('各改一句、一边加一边删、各处理一条建议，都留着', () => {
    let mine = decideOnPaper({ ...base, doc: setPaperText(base.doc, { id: id(base, '云帆'), field: 'role' }, '我改的职位') }, 'a', true); const [doc, added] = addPaperLine(mine.doc, id(mine, '420ms'), '我加的一句'); mine = { ...mine, doc };
    let theirs = decideOnPaper({ ...base, doc: setPaperText(base.doc, { id: id(base, '云帆'), field: 'org' }, '云帆科技') }, 'b', true); theirs = { ...theirs, doc: removePaperLine(theirs.doc, id(theirs, '参与平台')) };
    const got = mergeDraft(base, mine, theirs); expect(text(got)).toContain('云帆科技 我改的职位 2025.07'); expect(text(got)).toMatch(/180ms\n我加的一句\n每周写周报/); expect(text(got)).toContain('写了一个脚本'); expect(text(got)).not.toContain('参与平台'); expect(Object.keys(got.done).sort()).toEqual(['a', 'b']); expect(added).toBeTruthy();
  });
  it('存取一次以后各格的先后变了，不算别处改过', () => {
    const turn = (v: unknown): unknown => Array.isArray(v) ? v.map(turn) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, turn(x)])) : v;
    const at = { id: id(base, '写周报'), field: 'text' as const }; const theirs = { ...base, doc: setPaperText(base.doc, at, '别处的') };
    expect(stableText(turn(base))).toBe(stableText(base)); expect(text(mergeDraft(base, turn(base) as ResumeDraft, theirs))).toContain('别处的');
  });
  it('同一句：用我的；别处删了、我没动的：跟着删', () => {
    const at = { id: id(base, '写周报'), field: 'text' as const }; const mine = { ...base, doc: setPaperText(base.doc, at, '我的') };
    expect(text(mergeDraft(base, mine, { ...base, doc: setPaperText(base.doc, at, '别处的') }))).toContain('我的'); expect(text(mergeDraft(base, mine, { ...base, doc: removePaperLine(base.doc, id(base, '420ms')) }))).not.toContain('420ms');
  });
});

it('草稿和定稿进备份；坏的整份拒绝；重新生成只换掉草稿', () => {
  const draft = start([change('a', '写周报', null)]); const final = { doc: draft.doc, basis: draft.basis, fileId: 'f1', savedAt: '2026-12-16' };
  const job = { id: 'j', company: '虚构公司', role: '实习生', lang: 'zh', jd: { id: 'jd:j', kind: 'jd', lang: 'zh', text: 'x' }, interviewNotes: [], stage: 'applying', createdAt: '2026-12-16', resumeDraft: draft, finalResume: final } as unknown as Job;
  const read = (j: unknown) => parseBackup(JSON.stringify(makeBackup({ profile: p, packs: [j as Job], settings: { apiKey: null } })));
  const ok = read(job); expect(ok.ok && ok.data.packs[0]).toEqual(job); expect(read({ ...job, resumeDraft: { ...draft, doc: { ...draft.doc, sections: [{}] } } }).ok).toBe(false);
  const next = withTailoring(job, { tailoring: { lang: 'zh', resumeImportedAt: '', createdAt: '', changes: [] } }); expect(next.resumeDraft).toBeUndefined(); expect(next.finalResume).toEqual(final);
});
