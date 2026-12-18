// 改简历的草稿：随改随存、撤销重做、两个页面同时改时合并。改的规则在 contracts/paper.ts。
import { useEffect, useMemo, useRef, useState } from 'react';
import { carryOver, inSectionOrder, mergeDraft, sectionOrder, stableText, startDraft, withDraft, type Job, type Lang, type PaperSpot, type Profile, type ResumeDraft } from '../../contracts';
import { updateJobs } from '../../storage';

export interface Caret { spot: PaperSpot; offset: number }
export interface DraftStep { before: ResumeDraft; after: ResumeDraft; /** 撤销后光标放回哪 */ caret?: Caret }
const SAVE_AFTER = 300; const TYPING = 1000; const MAX_STEPS = 200;

export function useDraft({ job, profile, lang, onError }: { job: Job; profile: Profile; lang: Lang; onError: (text: string) => void }) {
  // 存着的草稿各段按现在的先后排（照原简历），见 inSectionOrder
  const order = useMemo(() => sectionOrder(profile, lang), [profile, lang]);
  const storedDraft = job.resumeDraft?.doc.lang === lang ? job.resumeDraft : undefined;
  const saved = useMemo(() => storedDraft && inSectionOrder(storedDraft, order), [storedDraft, order]);
  const fresh = useMemo(() => startDraft(profile, lang, job), [profile, lang, job.tailoring, job.progress]);
  /** 在这一页改过以后用这一份；没改过就看存着的，再没有就由资料现拼 */
  const [mine, setMine] = useState<ResumeDraft | null>(null);
  const draft = mine ?? saved ?? fresh;
  const cur = useRef(draft); cur.current = draft;
  const base = useRef<ResumeDraft>(draft); const list = useRef<string>(undefined);
  const past = useRef<(DraftStep & { key?: string; at: number })[]>([]); const future = useRef<DraftStep[]>([]);
  const dirty = useRef(false); const timer = useRef<ReturnType<typeof setTimeout>>(undefined); const running = useRef<Promise<boolean>>(undefined);
  const profileNow = useRef(profile); profileNow.current = profile;
  const sentByMe = useRef<string[]>([]); const listNow = useRef(job.tailoring?.createdAt); listNow.current = job.tailoring?.createdAt;

  const show = (next: ResumeDraft | null) => { if (next) cur.current = next; setMine(next); };
  function forget() { dirty.current = false; past.current = []; future.current = []; show(null); }

  /** 没存成返回 false */
  async function save(): Promise<boolean> {
    const sent = cur.current; const from = base.current; const started = list.current;
    let stored: ResumeDraft | undefined; let replaced = false;
    dirty.current = false;
    try {
      await updateJobs([job.id], latest => {
        const there = latest.resumeDraft && inSectionOrder(latest.resumeDraft, sectionOrder(profileNow.current, lang));
        // 换上来的是另一种语言的建议、这种语言的草稿还留着（见 useTailoring）：这份草稿没被换掉，照常存
        const kept = !!latest.tailoring && latest.tailoring.lang !== lang && there?.doc.lang === lang;
        if (kept) list.current = latest.tailoring?.createdAt;
        else if (latest.tailoring?.createdAt !== started) {
          replaced = true;
          if (latest.tailoring && latest.tailoring.lang !== lang) {
            // 这份草稿没用过任何建议（另一种语言的建议正在生成时，换过来改的字）：和新建议无关，照常存，不丢。
            // 用过建议的，是照被换掉的那份建议改的，点生成之前说明过会换掉
            if (Object.keys(sent.done).length || Object.keys(sent.marks).length) return latest;
            stored = sent; list.current = latest.tailoring.createdAt; return withDraft(latest, sent);
          }
          const theirs = there?.doc.lang === lang ? there : startDraft(profileNow.current, lang, latest);
          stored = carryOver(from, sent, theirs) ?? theirs; list.current = latest.tailoring?.createdAt;
          return withDraft(latest, stored);
        }
        stored = there && there.doc.lang === lang && stableText(there) !== stableText(from) ? mergeDraft(from, sent, there) : sent;
        return withDraft(latest, stored);
      });
    } catch { dirty.current = true; onError('草稿保存失败，请勿关闭页面。再次修改时会自动重试。'); return false; }
    if (!stored) { if (replaced) { forget(); onError('修改建议已换成另一种语言，刚才的修改没有保留。'); } return true; }
    if (replaced) { past.current = []; future.current = []; }
    sentByMe.current = [...sentByMe.current.slice(-20), stableText(stored)];
    base.current = stored; show(cur.current === sent ? stored : mergeDraft(sent, cur.current, stored));
    return true;
  }
  /** 马上存，返回时都存好了 */
  async function flush(): Promise<void> {
    clearTimeout(timer.current);
    while (running.current || dirty.current) {
      if (running.current) { await running.current; continue; }
      running.current = save(); const ok = await running.current; running.current = undefined;
      if (!ok) return;
    }
  }
  function put(next: ResumeDraft) {
    if (!mine && !dirty.current) { base.current = cur.current; list.current = listNow.current; }
    dirty.current = true; show(next); clearTimeout(timer.current); timer.current = setTimeout(() => void flush(), SAVE_AFTER);
  }
  /** key 相同、隔得不久的连着打字算一步 */
  function edit(next: ResumeDraft, { key, caret }: { key?: string; caret?: Caret } = {}): DraftStep {
    const before = cur.current; const last = past.current.at(-1); const at = Date.now();
    if (key && last?.key === key && at - last.at < TYPING) { last.after = next; last.at = at; }
    else past.current = [...past.current.slice(-MAX_STEPS), { before, after: next, key, caret, at }];
    future.current = []; put(next);
    return { before, after: next, caret };
  }
  const turn = (from: ResumeDraft, to: ResumeDraft) => put(cur.current === from ? to : mergeDraft(from, to, cur.current));
  useEffect(() => {
    if (dirty.current || running.current || (job.resumeDraft && sentByMe.current.includes(stableText(job.resumeDraft)))) return;
    // 别的页面存了新的，或者重新生成后草稿换掉了
    past.current = []; future.current = []; base.current = saved ?? fresh; setMine(null);
  }, [job.resumeDraft, job.tailoring?.createdAt]);
  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => { if (!dirty.current && !running.current) return; void flush(); event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', leave);
    return () => { window.removeEventListener('beforeunload', leave); if (dirty.current) void flush(); };
  }, []);
  return {
    draft, /** 动过没有 */ touched: !!(mine ?? saved), current: () => cur.current, edit, flush,
    undo(): DraftStep | undefined { const step = past.current.pop(); if (step) { future.current.push(step); turn(step.after, step.before); } return step; },
    redo(): DraftStep | undefined { const step = future.current.pop(); if (step) { past.current.push({ ...step, at: 0 }); turn(step.before, step.after); } return step; },
    /** 提示条上的「撤销」：只退回那一步，后来改的留着 */
    back(step: DraftStep) { edit(cur.current === step.after ? step.before : mergeDraft(step.after, step.before, cur.current)); },
  };
}
export type Draft = ReturnType<typeof useDraft>;
