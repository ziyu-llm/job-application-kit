import { isExtensionMessage, sourceId, type CompanyPack, type EngineApi, type Lang, type Profile } from '../../contracts';

/** 不把页面标题猜成公司名；等 engine 从 JD 提取，或者由用户填写。 */
export function packFromSelection(message: unknown, lang: Lang, id: string, createdAt: string): CompanyPack {
  if (!isExtensionMessage(message) || message.type !== 'SELECTION_CAPTURED') throw new Error('网页返回的内容无法识别，请重试。');
  if (!message.text.trim()) throw new Error('先在网页上选中岗位描述');
  return {
    id, company: '', role: '', lang,
    jd: { id: sourceId.jd(id), kind: 'jd', lang, text: message.text, url: message.url },
    interviewNotes: [], stage: 'collected', createdAt, findings: [], confirmedFindings: [],
  };
}
export async function matchPack(pack: CompanyPack, profile: Profile, engine: EngineApi): Promise<CompanyPack> {
  const result = await engine.buildMatch({ jd: pack.jd, profile });
  return { ...pack, company: pack.company.trim() ? pack.company : result.company, role: pack.role.trim() ? pack.role : result.role, match: result.summary, findings: result.findings };
}
