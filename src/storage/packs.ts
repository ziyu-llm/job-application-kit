import type { CompanyPack } from '../contracts';

export function newestPacksFirst(packs: CompanyPack[]): CompanyPack[] {
  const time = (pack: CompanyPack) => Date.parse(pack.createdAt) || 0;
  return [...packs].sort((a, b) => time(b) - time(a));
}

/** 忽略 JD 排版空白和全半角差异；URL 必须完全相同。空选区不参与查重。 */
export function findDuplicatePack(packs: CompanyPack[], jd: { url?: string; text: string }): CompanyPack | undefined {
  const normalize = (text: string) => text.normalize('NFKC').replace(/\s+/gu, '');
  const text = normalize(jd.text);
  if (!text || !jd.url) return undefined;
  return packs.find(pack => {
    const previous = normalize(pack.jd.text);
    return pack.jd.url === jd.url && !!previous && (previous.includes(text) || text.includes(previous));
  });
}
