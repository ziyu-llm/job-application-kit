import { manualFields, ownerLang, type Lang, type Profile } from '../../contracts';

const letters = (text: string) => [...text.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '')].sort().join('');
/** 两份简历的文字是不是一样。只比用到的字，不比顺序、空格、标点：同一份 PDF，读取方法改进后顺序会变 */
export const sameResumeText = (a: string, b: string) => letters(a) === letters(b);
export const maskApiKey = (key: string) => `${key.slice(0, 7)}****`;
export function parseTechStack(text: string): string[] {
  return text.split(/[,，、]/).map(item => item.trim()).filter(Boolean);
}

/** 删掉导入的简历文件和原文。content：从它识别出来的内容也删，手动加的和中英共用的留着 */
export function deleteResume(profile: Profile, lang: Lang, content: boolean): Profile {
  const { [lang]: _removed, ...resumes } = profile.resumes;
  const own = profile.fields.filter(field => ownerLang(profile.fields, field) === lang);
  const keep = new Set([...manualFields(own), ...own.filter(field => !field.quote && field.section === 'basic')].map(field => field.id));
  return { ...profile, resumes, fields: content ? profile.fields.filter(field => !own.includes(field) || keep.has(field.id)) : profile.fields };
}
