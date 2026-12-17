// 能填进一个框的内容：全部资料、每一条的说明
import { legacyView, profileForFill, FORM_INFO_KEYS, FORM_INFO_LABELS, fillTargetLabel, openAnswerBlocked, openAnswerText, thoughtCandidate, type FillCandidate, type FillTargetKey, type Job, type Lang, type Profile } from '../../contracts';

/** 「在全部资料中查找」的范围：始终是「我的资料」里的，定稿删掉的也找得到 */
export function allFillCandidates(saved: Profile, lang: Lang, job?: Job): FillCandidate[] {
  const view = legacyView(saved, lang);
  const profile = { ...view, fields: view.fields.filter(f => f.section !== 'link' && f.section !== 'language') };
  const candidates: FillCandidate[] = [
    ...profile.fields.filter(f => f.value.trim()).map(f => ({ label: `${fillTargetLabel(`${f.section}.${f.key}` as FillTargetKey)} · 第 ${f.index + 1} 条`, value: f.value, from: 'field' as const, refId: f.id, blocked: false, ...(f.lang !== lang && f.lang !== 'shared' ? { otherLang: f.lang } : {}) })),
    ...FORM_INFO_KEYS.flatMap(key => { const value = profile.formInfo?.[key]?.trim(); return value ? [{ label: FORM_INFO_LABELS[key].label, value, from: 'form' as const, refId: key, blocked: false }] : []; }),
    ...profile.thoughts.filter(t => t.text.trim()).map(t => { const c = thoughtCandidate(t, lang); return { ...c, label: `我写的开放题：${c.label}` }; }),
    ...(job?.openAnswers ?? []).map(a => ({ label: `开放题：${a.question}`, value: openAnswerText(a), from: 'answer' as const, refId: a.id, blocked: openAnswerBlocked(a), ...(a.lang !== lang ? { otherLang: a.lang } : {}) })),
  ];
  return candidates.sort((a, b) => Number(!!a.otherLang) - Number(!!b.otherLang));
}
export const candidateKey = (c: FillCandidate) => `${c.from}:${c.refId}`;
/** 学历、公司这类加一句是哪段经历，好分清 */
export function candidateDetail(c: FillCandidate, saved: Profile | undefined, lang: Lang, job?: Job): string {
  if (c.from !== 'field' || !saved) return '';
  const profile = saved.fields.some(f => f.id === c.refId) ? saved : profileForFill(saved, lang, job);
  const field = profile.fields.find(f => f.id === c.refId);
  if (!field || !['education', 'experience', 'project'].includes(field.section)) return '';
  const detailLang = field.lang === 'shared' ? lang : field.lang;
  const siblings = profile.fields.filter(f => f.section === field.section && f.index === field.index && (f.lang === detailLang || f.lang === 'shared'));
  const value = (key: string) => (siblings.find(f => f.key === key && f.lang === detailLang) ?? siblings.find(f => f.key === key))?.value.trim() ?? '';
  const description = (field.section === 'education' ? [value('major'), value('degree')] : [value(field.section === 'experience' ? 'title' : 'role')]).filter(Boolean).join(' ');
  const period = [value('start'), value('end')].filter(Boolean).join(' – ');
  return [description, period].filter(Boolean).join('，');
}
