import { manualFields, normalizeProfile, ownerLang, separateEntries, unrecognizedLines, withManual, type Profile, type ProfileField, type ResumeDoc, validateProfileField } from '../../contracts';
import { fieldFoundInResume } from '../../honesty';

/** 手动加的整条留着，只换掉从简历来的 */
export function replaceResume(saved: Profile, resume: ResumeDoc): Profile {
  const profile = normalizeProfile(saved);
  const manual = new Set(manualFields(profile.fields).map(f => f.id));
  return {
    ...profile,
    resumes: { ...profile.resumes, [resume.lang]: resume },
    // shared 字段也可能来自旧简历，必须重新拆分。
    fields: profile.fields.filter(f => manual.has(f.id) || ![resume.lang, 'shared'].includes(ownerLang(profile.fields, f))),
  };
}
/** keep：手动改过、这次不能冲掉的内容（第一次导入另一种语言时的共用内容）。和识别结果是同一项时留它 */
export function replaceFields(saved: Profile, resume: ResumeDoc, fields: ProfileField[], keep: readonly ProfileField[] = []): Profile {
  const profile = normalizeProfile(saved);
  const own = (f: ProfileField) => [resume.lang, 'shared'].includes(ownerLang(profile.fields, f));
  const manual = manualFields([...profile.fields, ...keep.filter(one => !profile.fields.some(f => f.id === one.id))].filter(own), keep);
  const single = keep.filter(one => !manual.some(f => f.id === one.id));
  const read = fields.filter(f =>
    (f.lang === resume.lang || f.lang === 'shared') && validateProfileField(f).ok &&
    fieldFoundInResume(f, resume.text),
  ).map(({ userEdited: _ignored, ...field }) => field).filter(f => !single.some(one => one.id === f.id)).concat(single);
  const accepted = withManual(read, manual);
  const ids = new Set(accepted.map(f => f.id));
  const now = profile.resumes[resume.lang];
  return { ...profile, ...(now ? { resumes: { ...profile.resumes, [resume.lang]: { ...now, unrecognized: unrecognizedLines(resume.text, accepted) } } } : {}), fields: separateEntries([
    ...profile.fields.filter(f => !own(f) && !ids.has(f.id)), ...accepted,
  ]) };
}
const letters = (text: string) => [...text.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '')].sort().join('');
/** 两份简历的文字是不是一样。只比用到的字，不比顺序、空格、标点：同一份 PDF，读取方法改进后顺序会变 */
export const sameResumeText = (a: string, b: string) => letters(a) === letters(b);

export function fieldProblems(profile: Profile, field: ProfileField): string[] {
  if (!field.quote) return []; // 不是从简历来的
  const resumes = field.lang === 'shared' ? Object.values(profile.resumes) : [profile.resumes[field.lang]];
  const existing = resumes.filter((r): r is ResumeDoc => !!r);
  if (existing.some(r => fieldFoundInResume(field, r.text))) return [];
  return ['内容或出处在简历原文中找不到，请核对。'];
}
export const maskApiKey = (key: string) => `${key.slice(0, 7)}****`;

export const fieldLabels: Record<string, string> = {
  name: '姓名', phone: '电话', email: '邮箱', city: '城市', github: 'GitHub', website: '个人网站',
  school: '学校', degree: '学历', major: '专业', start: '开始时间', end: '结束时间', gpa: '绩点', courses: '课程',
  company: '公司', title: '职位', description: '经历描述', role: '项目角色', link: '项目链接', skills: '技能', award: '名称', note: '补充说明', issuer: '颁发单位', date: '时间', summary: '个人简介', level: '掌握程度', score: '成绩', url: '网址',
};
export function parseTechStack(text: string): string[] {
  return text.split(/[,，]/).map(item => item.trim()).filter(Boolean);
}

export function deleteResume(profile: Profile, lang: import('../../contracts').Lang): Profile {
  const { [lang]: _removed, ...resumes } = profile.resumes;
  // 语言成绩是在「网申常用资料」里手动填的，不跟着简历删
  const manual = new Set(manualFields(profile.fields.filter(field => field.lang === lang && field.section === 'language')).map(field => field.id));
  return { ...profile, resumes, fields: profile.fields.filter(field => ownerLang(profile.fields, field) !== lang || manual.has(field.id)) };
}
