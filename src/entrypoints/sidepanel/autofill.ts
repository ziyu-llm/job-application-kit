import { autofillLabel, planAutofill, type AutoFill, type AutofillPlan, type FormInfoKey, type FormScan, type Job, type Lang, type Profile } from '../../contracts';
import { readResumeFile } from '../../storage';
import type { PanelConnection } from './connection';

export interface AutofillRun {
  connection: Pick<PanelConnection, 'frames' | 'ask'>;
  tabId: number; profile: Profile; lang: Lang; job?: Job; signal: AbortSignal;
  /** 按 id 取简历文件的内容 */
  readFile?: (id: string) => Promise<string | null>;
  onProgress?: (now: { label: string; filled: number; total: number }) => void;
}
/** 简历没传上的原因：前几种见 AutofillPlan；failed 传了但网站没收下 */
export type ResumeProblem = NonNullable<AutofillPlan['resumeProblem']> | 'failed';
export interface AutofillResult { filled: number; missing: FormInfoKey[]; resumeProblem?: ResumeProblem; /** 没传上的是哪种语言的简历 */ resumeLang?: Lang }
/** 一个 frame 最多扫几遍：加一段、填一格都可能让网页冒出新的框；设上限免得和网页互相追着跑 */
const MAX_ROUNDS = 24;

/**
 * 把一个标签页里拿得准的框都填上，返回填了几格，以及这一页问到、资料里还没有的几项。
 * 每一轮：扫一遍 → 要加段就先点一次「添加」重新扫 → 填这一轮的。简历放在最后传，传完再扫一遍：有的网站会接着冒出新的框。
 */
export async function runAutofill({ connection, tabId, profile, lang, job, signal, readFile = readResumeFile, onProgress }: AutofillRun): Promise<AutofillResult> {
  let filled = 0; let total = 0; const missing = new Set<FormInfoKey>(); let resumeProblem: ResumeProblem | undefined; let resumeLang: Lang | undefined;
  const result = (): AutofillResult => ({ filled, missing: [...missing], ...(resumeProblem ? { resumeProblem, resumeLang } : {}) });
  for (const frameId of await connection.frames(tabId)) {
    const failed = new Set<string>(); const stuck = new Set<string>();
    const scan = async (): Promise<FormScan | null> => {
      const answer = await connection.ask(tabId, frameId, { type: 'SCAN_FORM' });
      return answer?.type === 'FORM_SCANNED' ? answer.scan : null;
    };
    for (let round = 0; round < MAX_ROUNDS && !signal.aborted; round++) {
      const form = await scan(); if (!form) break;
      const plan = planAutofill(form, { profile, lang, job });
      plan.missing.forEach((key) => missing.add(key));
      const add = plan.adds.find((a) => !stuck.has(a.section));
      if (add) {
        onProgress?.({ label: add.section === 'website' ? '添加一个网址' : '添加一段经历', filled, total: Math.max(total, filled + plan.fills.length) });
        const answer = await connection.ask(tabId, frameId, { type: 'ADD_ENTRY', token: add.token });
        if (answer?.type !== 'FILL_RESULT' || !answer.ok) stuck.add(add.section);
        continue;
      }
      let todo = plan.fills.filter((f) => !failed.has(keyOf(f)));
      const upload = plan.uploads.find((u) => !failed.has(u.fieldToken));
      total = Math.max(total, filled + todo.length + (upload ? 1 : 0));
      // 嵌在网页里的别家小框（订阅邮件、客服）常常只有一个邮箱，不当成网申表
      if ((!todo.length && !upload) || (frameId !== 0 && round === 0 && plan.fills.length + plan.uploads.length < 2)) { if (plan.resumeProblem && !resumeProblem && frameOk(frameId, form)) { resumeProblem = plan.resumeProblem; resumeLang = plan.resumeLang; } break; }
      if (!todo.length && upload) {
        failed.add(upload.fieldToken);
        onProgress?.({ label: `上传简历 · ${upload.file.name}`, filled, total });
        const data = await readFile(upload.file.id);
        if (data === null) { resumeProblem = 'missing'; resumeLang = upload.lang; continue; }
        if (signal.aborted) break;
        const answer = await connection.ask(tabId, frameId, { type: 'UPLOAD_FILE', fieldToken: upload.fieldToken, name: upload.file.name, mime: upload.file.type, data });
        if (answer?.type === 'FILL_RESULT' && answer.ok) filled++; else { resumeProblem = 'failed'; resumeLang = upload.lang; }
        continue;
      }
      // 换了国家，州、地址这些框会整个重画：先填国家，再重新扫
      const country = todo.find((f) => f.target === 'form.country'); if (country) todo = [country];
      for (const item of todo) {
        if (signal.aborted) return result();
        onProgress?.({ label: autofillLabel(item), filled, total });
        const answer = await connection.ask(tabId, frameId, { type: 'AUTOFILL_FIELD', fieldToken: item.fieldToken, value: valueOf(item) });
        if (answer?.type === 'FILL_RESULT' && answer.ok) filled++;
        // 填不进去的不再试；填进去又被网页清掉的也只填一次
        failed.add(keyOf(item));
      }
    }
  }
  return result();
}
/** 嵌在网页里的小框架，至少有两个框才当成网申表 */
const frameOk = (frameId: number, form: FormScan) => frameId === 0 || form.fields.length >= 2;
/** 同一个框可以接着填好几项（技能），所以连内容一起记 */
const keyOf = (f: AutoFill) => (f.append ? `${f.fieldToken} ${f.value}` : f.fieldToken);
const valueOf = ({ target, value, datePart, raw, replace, append }: AutoFill) => ({ target, value, ...(replace ? { replace } : {}), ...(append ? { append } : {}), ...(datePart ? { datePart } : {}), ...(raw ? { raw } : {}) });
