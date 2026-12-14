import { useEffect, useRef, useState } from 'react';
import { fieldTitle, planAutofill, strictTargets, type AutofillPlan, type Job, type Lang, type Profile } from '../../contracts';
import { readProfile } from '../../storage';
import type { PanelConnection } from './connection';

/** 看一眼当前网页：有哪些框，其中哪些现在就能填 */
export interface FormLook {
  /** 每个框、每个「添加」按钮一个记号。网站翻页时换框不换网址，靠它认出已经是另一页 */
  keys: string[];
  /** 现在点一下就会填（或会点「添加」）的那些 */
  pending: string[];
  /** 认得出两个以上的资料框或「添加」按钮，像网申表 */
  formLike: boolean;
  /** 一点资料都没有：照样给按钮，点了再提醒去导入 */
  noProfile: boolean;
  /** 会上传的简历文件名 */
  upload?: string;
  /** 有空着的简历上传框但传不了，原因见 AutofillPlan */
  resumeProblem?: AutofillPlan['resumeProblem'];
  resumeLang?: Lang;
}
export const isEmptyProfile = (profile: Profile) => !profile.fields.length && !Object.values(profile.formInfo ?? {}).some(Boolean);

type Watched = Pick<PanelConnection, 'frames' | 'ask'>;
export async function lookAtForm(connection: Watched, tabId: number, frames: number[], ctx: { profile: Profile; lang: Lang; job?: Job }): Promise<FormLook | null> {
  const answers = await Promise.all(frames.map(async (frameId) => ({ frameId, answer: await connection.ask(tabId, frameId, { type: 'SCAN_FORM' }) })));
  const look: FormLook = { keys: [], pending: [], formLike: false, noProfile: isEmptyProfile(ctx.profile) }; let read = false;
  for (const { frameId, answer } of answers) {
    if (answer?.type !== 'FORM_SCANNED') continue;
    read = true;
    const { scan } = answer; const plan = planAutofill(scan, ctx);
    const known = scan.fields.filter((f) => f.tag === 'file' || strictTargets(fieldTitle(f)).targets.length).length + scan.adders.length;
    // 网页里别家的小框（订阅邮件、客服）常常只有一个邮箱，和 runAutofill 一样不算
    if (frameId !== 0 && known < 2) continue;
    if (known >= 2) look.formLike = true;
    // 有的网站翻页时沿用同一个框、只换标题，所以连标题一起记
    const names = new Map([...scan.fields.map((f) => [f.fieldToken, `${frameId} ${f.fieldToken} ${fieldTitle(f)}`] as const), ...scan.adders.map((a) => [a.token, `${frameId} ${a.token}`] as const)]);
    if (plan.resumeProblem && !look.resumeProblem) { look.resumeProblem = plan.resumeProblem; look.resumeLang = plan.resumeLang; }
    if (plan.uploads[0]) look.upload ??= plan.uploads[0].file.name;
    look.keys.push(...names.values());
    look.pending.push(...new Set([...plan.fills.map((f) => names.get(f.fieldToken)!), ...plan.uploads.map((u) => names.get(u.fieldToken)!), ...plan.adds.map((a) => names.get(a.token)!)]));
  }
  return read ? look : null;
}
/** 和填完那一刻比，网页是不是换了一页：冒出了新的、能填的框，或者原来的框走了一大半 */
export function isNewPage(before: FormLook, now: FormLook): boolean {
  const old = new Set(before.keys);
  if (now.pending.some((k) => !old.has(k))) return true;
  return old.size > 0 && now.keys.filter((k) => old.has(k)).length * 2 < old.size;
}

const LOOK_EVERY = 1_000;
/** 网页里的小框架隔一会儿重新数一次，不用每次都数 */
const FRAMES_EVERY = 3_000;
/** 翻页后新的框要等一会儿才出来；这么久都没再变，才说「没有能填的」 */
const SETTLED_AFTER = 2_500;
const place = (url: string) => url.split(/[?#]/)[0]!;
const origin = (url: string) => url.split('/').slice(0, 3).join('/');

export interface FormWatch {
  look: FormLook | null;
  /** 当成网申表，首页把卡片放最上面 */
  onForm: boolean;
  /** 没看到能填的，但网页刚变过，可能还没加载完 */
  settling: boolean;
}
const NOTHING: FormWatch = { look: null, onForm: false, settling: false };
/**
 * 侧边栏开着时一直看当前网页。不能只在网址变了才看：Workday 这类网站翻页时网址不变，
 * 有的表点了按钮才出现。侧边栏关上或被挡住就不看。
 */
export function useFormWatch(connection: Watched, tabId: number | undefined, url: string, lang: Lang, job?: Job): FormWatch {
  const [watch, setWatch] = useState<FormWatch>(NOTHING);
  const ctx = useRef({ lang, job }); ctx.current = { lang, job };
  // 这个标签页里见过网申表：后面几页可能只有一个认得出的框，也算
  const seen = useRef<{ tabId: number; url: string } | null>(null);
  useEffect(() => {
    setWatch(NOTHING);
    if (tabId === undefined) return;
    let active = true; let timer: ReturnType<typeof setTimeout>; let frames: number[] = []; let counted = 0; let shape = ''; let changed = Date.now();
    const tick = async () => {
      if (!document.hidden) {
        try {
          if (!frames.length || Date.now() - counted > FRAMES_EVERY) { frames = await connection.frames(tabId); counted = Date.now(); }
          const look = await lookAtForm(connection, tabId, frames, { profile: await readProfile(), ...ctx.current });
          if (!active) return;
          if (look?.formLike) seen.current = { tabId, url };
          if (look && shape !== look.keys.join()) { shape = look.keys.join(); changed = Date.now(); }
          const settling = !!look && !look.pending.length && Date.now() - changed < SETTLED_AFTER;
          const before = seen.current?.tabId === tabId ? seen.current.url : null;
          const onForm = !!look && (look.formLike || (before !== null && ((look.pending.length > 0 && origin(before) === origin(url)) || ((look.keys.length > 0 || settling) && place(before) === place(url)))));
          const next = { look, onForm, settling };
          setWatch((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
        } catch { frames = []; if (active) setWatch((old) => (old.look ? NOTHING : old)); }
      }
      if (active) timer = setTimeout(() => void tick(), LOOK_EVERY);
    };
    void tick();
    return () => { active = false; clearTimeout(timer); };
  }, [connection, tabId, url]);
  return watch;
}
