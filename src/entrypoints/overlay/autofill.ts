import { FULL_DATE, autofillLabel, planAutofill, type AutoFill, type AutofillPlan, type FormInfoKey, type FormScan, type Job, type Lang, type Profile, type ResumeFile } from '../../contracts';
import { readResumeFile } from '../../storage';
import type { PanelConnection } from './connection';

export interface AutofillRun {
  connection: Pick<PanelConnection, 'frames' | 'ask'>;
  tabId: number; profile: Profile; lang: Lang; job?: Job; signal: AbortSignal;
  /** 按 id 取简历文件的内容 */
  readFile?: (id: string) => Promise<string | null>;
  /** done 是试过几格，没填进去的也算，进度才走得完 */
  onProgress?: (now: { label: string; done: number; total: number; filled: number }) => void;
}
/** 简历没传上的原因：前几种见 AutofillPlan；failed 传了但网站没收下 */
export type ResumeProblem = NonNullable<AutofillPlan['resumeProblem']> | 'failed';
export interface AutofillResult { filled: number; missing: FormInfoKey[]; /** 起止时间缺月份、所以没填上的几段 */ noMonth: string[]; resumeProblem?: ResumeProblem; /** 没传上的是哪种语言的简历 */ resumeLang?: Lang; /** 传上的几份：中文、英文分开两个框时会有两份 */ uploaded?: ResumeFile[] }
/** 填到一半网页不回话了：刷新、跳走，或者嵌在里面的小框架换掉了。不能当成「已填好」 */
export const PAGE_GONE = '网页已刷新或跳转，请重试。';
const ADDING: Partial<Record<AutofillPlan['adds'][number]['section'], string>> = { website: '添加一个网址', social: '添加一个社交账号', works: '添加作品', language: '添加一门语言', self: '添加自我评价', award: '添加一个奖项' };
/** 一个 frame 最多扫几遍：加一段、填一格都可能让网页冒出新的框；设上限免得和网页互相追着跑 */
const MAX_ROUNDS = 48;
/** 填完一个 frame 后等多久再看一遍。组件测试里设成 0 */
export const timing = { settle: 800 };

/**
 * 把一个标签页里拿得准的框都填上，返回填了几格，以及这一页问到、资料里还没有的几项。
 * 每一轮：扫一遍 → 要加段就先点一次「添加」重新扫 → 填这一轮的。简历放在最后传，传完再扫一遍：有的网站会接着冒出新的框。
 * 例外：网站写明收到简历会自动解析、改写表单的（Moka），先传，等它改完再填，不然填好的会被冲掉。
 */
export async function runAutofill({ connection, tabId, profile, lang, job, signal, readFile = readResumeFile, onProgress }: AutofillRun): Promise<AutofillResult> {
  let filled = 0; let done = 0; let total = 0; const uploaded: ResumeFile[] = []; const missing = new Set<FormInfoKey>(); const noMonth = new Set<string>(); let resumeProblem: ResumeProblem | undefined; let resumeLang: Lang | undefined;
  const result = (): AutofillResult => ({ filled, missing: [...missing], noMonth: [...noMonth], ...(uploaded.length ? { uploaded } : {}), ...(resumeProblem ? { resumeProblem, resumeLang } : {}) });
  for (const frameId of await connection.frames(tabId)) {
    const failed = new Set<string>(); const stuck = new Set<string>(); const added = new Map<string, number>();
    /** 填好后又被网站改掉、重填过的（只重填一次）；waited：这个 frame 填完后等过一会儿、再看过一遍 */
    const retried = new Set<string>(); let waited = false; const before = filled;
    const ask: typeof connection.ask = async (...message) => {
      const answer = await connection.ask(...message);
      if (!answer && !signal.aborted) throw new Error(PAGE_GONE);
      return answer;
    };
    const scan = async (): Promise<FormScan | null> => {
      const answer = await connection.ask(tabId, frameId, { type: 'SCAN_FORM' });
      return answer?.type === 'FORM_SCANNED' ? answer.scan : null;
    };
    for (let round = 0; round < MAX_ROUNDS && !signal.aborted; round++) {
      const form = await scan(); if (signal.aborted) break;
      if (!form) { if (round) throw new Error(PAGE_GONE); break; }
      const plan = planAutofill(form, { profile, lang, job });
      plan.missing.forEach((key) => missing.add(key)); plan.noMonth.forEach((name) => noMonth.add(name));
      const upload = plan.uploads.find((u) => !failed.has(u.fieldToken));
      // 上次点完「添加」，没地方放的一条也没少：新冒出来的框认不出，再点只会加出一堆空行
      for (const a of plan.adds) if (a.left >= (added.get(a.section) ?? Infinity)) stuck.add(a.section);
      const add = plan.adds.find((a) => !stuck.has(a.section));
      if (add && !upload?.parses) {
        onProgress?.({ label: ADDING[add.section] ?? '添加一段经历', done, filled, total: Math.max(total, done + plan.fills.length) });
        const answer = await ask(tabId, frameId, { type: 'ADD_ENTRY', token: add.token });
        if (answer?.type !== 'FILL_RESULT' || !answer.ok) stuck.add(add.section); else added.set(add.section, add.left);
        continue;
      }
      // 填好的框被网站改掉了（页面那边标成 parsed，这里带着 replace）：重填一次
      let todo = plan.fills.filter((f) => !failed.has(keyOf(f)) || (f.replace && !retried.has(keyOf(f))));
      total = Math.max(total, done + todo.length + (upload ? 1 : 0));
      // 这一段能填的都填过了：必填的没空着才收进列表，空着就留给用户自己补
      const keep = plan.keeps.find((k) => !stuck.has(k.token)); const open = keep && form.fields.filter((f) => keep.fields.includes(f.fieldToken));
      if (keep && open && !todo.some((f) => keep.fields.includes(f.fieldToken))) {
        const answer = open.some((f) => f.required && !f.value.trim()) ? null : await ask(tabId, frameId, { type: 'KEEP_ENTRY', token: keep.token });
        if (answer?.type === 'FILL_RESULT' && answer.ok) { keep.fields.forEach((token) => failed.delete(token)); continue; }
        stuck.add(keep.token);
      }
      // 嵌在网页里的别家小框（订阅邮件、客服）常常只有一个邮箱，不当成网申表
      // 这一页都填过了：等一会儿再看一遍。有的网站选完一格，过一会儿才去改另一格（Moka 选完年份把月份改回 1 月）
      if (!todo.length && !upload && filled > before && !waited && !signal.aborted) { waited = true; await new Promise((r) => setTimeout(r, timing.settle)); continue; }
      if ((!todo.length && !upload) || (frameId !== 0 && round === 0 && plan.fills.length + plan.uploads.length < 2)) { if (plan.resumeProblem && !resumeProblem && frameOk(frameId, form)) { resumeProblem = plan.resumeProblem; resumeLang = plan.resumeLang; } break; }
      if (upload && (!todo.length || upload.parses)) {
        failed.add(upload.fieldToken);
        onProgress?.({ label: `上传简历 · ${upload.file.name}`, done, filled, total });
        const data = await readFile(upload.file.id);
        if (data === null) { resumeProblem = 'missing'; resumeLang = upload.lang; continue; }
        if (signal.aborted) break;
        const answer = await ask(tabId, frameId, { type: 'UPLOAD_FILE', fieldToken: upload.fieldToken, name: upload.file.name, mime: upload.file.type, data });
        if (answer?.type === 'FILL_RESULT' && answer.ok) { filled++; done++; uploaded.push(upload.file); if (upload.parses) await settled(scan, signal); } else { resumeProblem = 'failed'; resumeLang = upload.lang; }
        continue;
      }
      // 换了国家，州、地址这些框会整个重画：先填国家，再重新扫
      const country = todo.find((f) => f.target === 'form.country'); if (country) todo = [country];
      for (const item of todo) {
        if (signal.aborted) return result();
        onProgress?.({ label: autofillLabel(item), done, filled, total });
        const answer = await ask(tabId, frameId, { type: 'AUTOFILL_FIELD', fieldToken: item.fieldToken, value: valueOf(item) });
        done++;
        if (answer?.type === 'FILL_RESULT' && answer.ok) filled++;
        // 日历要点到哪一天，资料里只有年月
        else if (item.target === 'form.birthDate' && !FULL_DATE.test(item.value)) missing.add('birthDate');
        // 飞书这类日历要点到哪个月，资料里只有年份
        else if (item.yearOnly) noMonth.add(item.yearOnly);
        // 填不进去的不再试；填进去又被网页清掉的也只填一次
        if (failed.has(keyOf(item))) retried.add(keyOf(item)); failed.add(keyOf(item));
      }
    }
  }
  return result();
}
/** 等网站解析完简历：表单连着一会儿没再变，就当改完了 */
async function settled(scan: () => Promise<FormScan | null>, signal: AbortSignal) {
  let last = ''; let quiet = 0;
  for (const end = Date.now() + 15_000; Date.now() < end && quiet < 4 && !signal.aborted;) {
    await new Promise((r) => setTimeout(r, 400));
    const now = (await scan())?.fields.map((f) => `${f.fieldToken}=${f.value}`).join('|') ?? '';
    quiet = now === last ? quiet + 1 : 0; last = now;
  }
}
/** 嵌在网页里的小框架，至少有两个框才当成网申表 */
const frameOk = (frameId: number, form: FormScan) => frameId === 0 || form.fields.length >= 2;
/** 同一个框可以接着填好几项（技能），所以连内容一起记 */
const keyOf = (f: AutoFill) => (f.append ? `${f.fieldToken} ${f.value}` : f.fieldToken);
const valueOf = ({ target, value, datePart, raw, replace, append }: AutoFill) => ({ target, value, ...(replace ? { replace } : {}), ...(append ? { append } : {}), ...(datePart ? { datePart } : {}), ...(raw ? { raw } : {}) });
