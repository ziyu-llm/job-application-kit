import { autofillLabel, planAutofill, type AutoFill, type FormScan, type Job, type Lang, type Profile } from '../../contracts';
import type { PanelConnection } from './connection';

export interface AutofillRun {
  connection: Pick<PanelConnection, 'frames' | 'ask'>;
  tabId: number; profile: Profile; lang: Lang; job?: Job; signal: AbortSignal;
  onProgress?: (now: { label: string; filled: number }) => void;
}
/** 一个 frame 最多扫几遍：加一段、填一格都可能让网页冒出新的框；设上限免得和网页互相追着跑 */
const MAX_ROUNDS = 12;

/**
 * 把一个标签页里拿得准的框都填上，返回填了几格。
 * 每一轮：扫一遍 → 要加段就先点一次「添加」重新扫 → 填这一轮的。没有新的可填就结束。
 */
export async function runAutofill({ connection, tabId, profile, lang, job, signal, onProgress }: AutofillRun): Promise<number> {
  let filled = 0;
  for (const frameId of await connection.frames(tabId)) {
    const failed = new Set<string>(); const stuck = new Set<string>();
    const scan = async (): Promise<FormScan | null> => {
      const answer = await connection.ask(tabId, frameId, { type: 'SCAN_FORM' });
      return answer?.type === 'FORM_SCANNED' ? answer.scan : null;
    };
    for (let round = 0; round < MAX_ROUNDS && !signal.aborted; round++) {
      const form = await scan(); if (!form) break;
      const plan = planAutofill(form, { profile, lang, job });
      const add = plan.adds.find((a) => !stuck.has(a.section));
      if (add) {
        onProgress?.({ label: '添加一段经历', filled });
        const answer = await connection.ask(tabId, frameId, { type: 'ADD_ENTRY', token: add.token });
        if (answer?.type !== 'FILL_RESULT' || !answer.ok) stuck.add(add.section);
        continue;
      }
      const todo = plan.fills.filter((f) => !failed.has(f.fieldToken));
      // 嵌在网页里的别家小框（订阅邮件、客服）常常只有一个邮箱，不当成网申表
      if (!todo.length || (frameId !== 0 && round === 0 && plan.fills.length < 2)) break;
      for (const item of todo) {
        if (signal.aborted) return filled;
        onProgress?.({ label: autofillLabel(item), filled });
        const answer = await connection.ask(tabId, frameId, { type: 'AUTOFILL_FIELD', fieldToken: item.fieldToken, value: valueOf(item) });
        if (answer?.type === 'FILL_RESULT' && answer.ok) filled++;
        // 填不进去的不再试；填进去又被网页清掉的也只填一次
        failed.add(item.fieldToken);
      }
    }
  }
  return filled;
}
const valueOf = ({ target, value, datePart, raw }: AutoFill) => ({ target, value, ...(datePart ? { datePart } : {}), ...(raw ? { raw } : {}) });
