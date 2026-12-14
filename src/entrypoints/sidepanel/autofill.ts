import { autofillLabel, planAutofill, type AutoFill, type FormInfoKey, type FormScan, type Job, type Lang, type Profile } from '../../contracts';
import type { PanelConnection } from './connection';

export interface AutofillRun {
  connection: Pick<PanelConnection, 'frames' | 'ask'>;
  tabId: number; profile: Profile; lang: Lang; job?: Job; signal: AbortSignal;
  onProgress?: (now: { label: string; filled: number; total: number }) => void;
}
/** 一个 frame 最多扫几遍：加一段、填一格都可能让网页冒出新的框；设上限免得和网页互相追着跑 */
const MAX_ROUNDS = 24;

/**
 * 把一个标签页里拿得准的框都填上，返回填了几格，以及这一页问到、资料里还没有的几项。
 * 每一轮：扫一遍 → 要加段就先点一次「添加」重新扫 → 填这一轮的。没有新的可填就结束。
 */
export async function runAutofill({ connection, tabId, profile, lang, job, signal, onProgress }: AutofillRun): Promise<{ filled: number; missing: FormInfoKey[] }> {
  let filled = 0; let total = 0; const missing = new Set<FormInfoKey>();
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
      total = Math.max(total, filled + todo.length);
      // 嵌在网页里的别家小框（订阅邮件、客服）常常只有一个邮箱，不当成网申表
      if (!todo.length || (frameId !== 0 && round === 0 && plan.fills.length < 2)) break;
      // 换了国家，州、地址这些框会整个重画：先填国家，再重新扫
      const country = todo.find((f) => f.target === 'form.country'); if (country) todo = [country];
      for (const item of todo) {
        if (signal.aborted) return { filled, missing: [...missing] };
        onProgress?.({ label: autofillLabel(item), filled, total });
        const answer = await connection.ask(tabId, frameId, { type: 'AUTOFILL_FIELD', fieldToken: item.fieldToken, value: valueOf(item) });
        if (answer?.type === 'FILL_RESULT' && answer.ok) filled++;
        // 填不进去的不再试；填进去又被网页清掉的也只填一次
        failed.add(keyOf(item));
      }
    }
  }
  return { filled, missing: [...missing] };
}
/** 同一个框可以接着填好几项（技能），所以连内容一起记 */
const keyOf = (f: AutoFill) => (f.append ? `${f.fieldToken} ${f.value}` : f.fieldToken);
const valueOf = ({ target, value, datePart, raw, replace, append }: AutoFill) => ({ target, value, ...(replace ? { replace } : {}), ...(append ? { append } : {}), ...(datePart ? { datePart } : {}), ...(raw ? { raw } : {}) });
