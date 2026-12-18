import { manualFields, ownerLang, type Lang, type Profile } from '../../contracts';

const chunks = (text: string) => text.normalize('NFKC').split(/\s+/u).filter(Boolean).sort().join(' ');
/** 两份简历的文字是不是一样。只按空格、换行切成小段，比有哪些段，不比先后：同一份 PDF，读取方法改进后顺序会变。符号不能丢：C++ 和 C# 不是一回事 */
export const sameResumeText = (a: string, b: string) => chunks(a) === chunks(b);
export const maskApiKey = (key: string) => `${key.slice(0, 7)}****`;
export function parseTechStack(text: string): string[] {
  return text.split(/[,，、]/).map(item => item.trim()).filter(Boolean);
}

/** 删掉导入的简历文件和原文。content：从它识别出来的内容也删；手动加的、手动改过的整条留着，中英共用的也留着 */
export function deleteResume(profile: Profile, lang: Lang, content: boolean): Profile {
  const { [lang]: _removed, ...resumes } = profile.resumes;
  const own = profile.fields.filter(field => ownerLang(profile.fields, field) === lang);
  const touched = own.filter(field => field.userEdited || !field.quote);
  const keep = new Set([...manualFields(own), ...own.filter(field => field.section === 'basic' ? touched.includes(field) : touched.some(one => one.section === field.section && one.index === field.index && one.entry === field.entry))].map(field => field.id));
  return { ...profile, resumes, fields: content ? profile.fields.filter(field => !own.includes(field) || keep.has(field.id)) : profile.fields };
}
