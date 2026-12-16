import { useEffect, useRef, useState } from 'react';
import { blankRequired, fieldTitle, planAutofill, strictTargets, type AutofillPlan, type Job, type Lang, type PageQuestion, type Profile } from '../../contracts';
import { readProfile } from '../../storage';
import type { PanelConnection } from './connection';

export interface FormQuestion extends PageQuestion { frameId: number }
/** 看一眼当前网页：有哪些框，其中哪些现在就能填 */
export interface FormLook {
  /** 每个框、每个「添加」按钮一个记号。网站翻页时换框不换网址，靠它认出已经是另一页 */
  keys: string[];
  /** 现在点一下就会填（或会点「添加」）的那些 */
  pending: string[];
  /** 认得出两个以上的资料框或「添加」按钮，像网申表 */
  formLike: boolean;
  /** 这一页的开放题，和在哪个框架里 */
  questions: FormQuestion[];
  /** 标了必填、还空着的框叫什么 */
  blank: string[];
  /** 一点资料都没有：照样给按钮，点了再提醒去导入 */
  noProfile: boolean;
  /** 会上传的简历文件名 */
  upload?: string;
  /** 有空着的简历上传框但传不了，原因见 AutofillPlan */
  resumeProblem?: AutofillPlan['resumeProblem'];
  /** 上传框写明了要中文还是英文简历：只传资料里那种语言的，不用岗位专用的 */
  langSlot?: boolean;
  /** 上传框要的是哪种语言的简历 */
  resumeLang?: Lang;
}
export const isEmptyProfile = (profile: Profile) => !profile.fields.length && !Object.values(profile.formInfo ?? {}).some(Boolean);

type Watched = Pick<PanelConnection, 'frames' | 'ask'>;
export async function lookAtForm(connection: Watched, tabId: number, frames: number[], ctx: { profile: Profile; lang: Lang; job?: Job }): Promise<FormLook | null> {
  const answers = await Promise.all(frames.map(async (frameId) => ({ frameId, answer: await connection.ask(tabId, frameId, { type: 'SCAN_FORM' }) })));
  const look: FormLook = { keys: [], pending: [], questions: [], blank: [], formLike: false, noProfile: isEmptyProfile(ctx.profile) }; let read = false;
  for (const { frameId, answer } of answers) {
    if (answer?.type !== 'FORM_SCANNED') continue;
    read = true;
    const { scan } = answer; const plan = planAutofill(scan, ctx);
    const known = scan.fields.filter((f) => f.tag === 'file' || strictTargets(fieldTitle(f)).targets.length).length + scan.adders.length;
    // 网页里别家的小框（订阅邮件、客服）常常只有一个邮箱，和 runAutofill 一样不算
    // 一页全是开放题、没几个资料框的也算
    const asks = scan.questions?.length ?? 0; const formLike = known >= 2 || (known === 1 && asks > 0) || asks >= 2;
    if (frameId !== 0 && !formLike) continue;
    if (formLike) look.formLike = true;
    // 有的网站翻页时沿用同一个框、只换标题，所以连标题一起记
    const names = new Map([...scan.fields.map((f) => [f.fieldToken, `${frameId} ${f.fieldToken} ${fieldTitle(f)}`] as const), ...scan.adders.map((a) => [a.token, `${frameId} ${a.token}`] as const)]);
    if (plan.resumeProblem && !look.resumeProblem) { look.resumeProblem = plan.resumeProblem; look.resumeLang = plan.resumeLang; }
    if (scan.fields.some((f) => f.fileLang)) look.langSlot = true;
    if (plan.uploads[0]) { look.upload ??= plan.uploads[0].file.name; look.resumeLang ??= plan.uploads[0].lang; }
    look.keys.push(...names.values());
    look.blank.push(...blankRequired(scan).filter((name) => !look.blank.includes(name)));
    look.questions.push(...(scan.questions ?? []).map((q) => ({ ...q, frameId })));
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
  /** 看过一遍了；还没看过时不能说「不是网申表」 */
  checked: boolean;
  /** 这个标签页在同一个网站上见过网申表。交完表跳到的「提交成功」那一页就是这样 */
  seen: boolean;
}
/** 记下这个标签页在哪一页见过网申表。浮窗用：网页一跳转浮窗就重新加载，自己记不住 */
export interface SeenMemory { read(): Promise<string | null>; write(url: string): Promise<void> }
const NOTHING: FormWatch = { look: null, onForm: false, settling: false, checked: false, seen: false };
/**
 * 侧边栏开着时一直看当前网页。不能只在网址变了才看：Workday 这类网站翻页时网址不变，
 * 有的表点了按钮才出现。侧边栏关上或被挡住就不看。
 */
export function useFormWatch(connection: Watched, tabId: number | undefined, url: string, lang: Lang, job?: Job, memory?: SeenMemory): FormWatch {
  const [watch, setWatch] = useState<FormWatch>(NOTHING);
  const ctx = useRef({ lang, job }); ctx.current = { lang, job };
  // 这个标签页里见过网申表：后面几页可能只有一个认得出的框，也算
  const seen = useRef<{ tabId: number; url: string } | null>(null);
  useEffect(() => {
    setWatch(NOTHING);
    if (tabId === undefined) return;
    let active = true; let timer: ReturnType<typeof setTimeout>; let frames: number[] = []; let counted = 0; let shape = ''; let changed = Date.now();
    const tick = async () => {
      if (memory && !seen.current) { const known = await memory.read().catch(() => null); if (known) seen.current ??= { tabId, url: known }; }
      if (!document.hidden) {
        try {
          if (!frames.length || Date.now() - counted > FRAMES_EVERY) { frames = await connection.frames(tabId); counted = Date.now(); }
          const look = await lookAtForm(connection, tabId, frames, { profile: await readProfile(), ...ctx.current });
          if (!active) return;
          if (look?.formLike && !(seen.current?.tabId === tabId && seen.current.url === url)) { seen.current = { tabId, url }; void memory?.write(url).catch(() => {}); }
          if (look && shape !== look.keys.join()) { shape = look.keys.join(); changed = Date.now(); }
          const settling = !!look && !look.pending.length && Date.now() - changed < SETTLED_AFTER;
          const before = seen.current?.tabId === tabId ? seen.current.url : null;
          const onForm = !!look && (look.formLike || (before !== null && (((look.pending.length > 0 || look.questions.length > 0) && origin(before) === origin(url)) || ((look.keys.length > 0 || settling) && place(before) === place(url)))));
          const next = { look, onForm, settling, checked: true, seen: before !== null && origin(before) === origin(url) };
          setWatch((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
        } catch { frames = []; if (active) setWatch((old) => (old.look || !old.checked ? { ...NOTHING, checked: true } : old)); }
      }
      if (active) timer = setTimeout(() => void tick(), LOOK_EVERY);
    };
    void tick();
    return () => { active = false; clearTimeout(timer); };
  }, [connection, tabId, url]);
  return watch;
}
