import { type Profile, type ProfileField, type ResumeDoc, validateProfileField } from '../../contracts';
import { fieldFoundInResume } from '../../honesty';

export function replaceResume(profile: Profile, resume: ResumeDoc): Profile {
  return {
    ...profile,
    resumes: { ...profile.resumes, [resume.lang]: resume },
    // shared 字段也可能来自旧简历，必须重新拆分。
    fields: profile.fields.filter(f => f.lang !== resume.lang && f.lang !== 'shared'),
  };
}
/** keep：手动改过、这次不能冲掉的内容（第一次导入另一种语言时的共用内容）。和识别结果是同一项时留它 */
export function replaceFields(profile: Profile, resume: ResumeDoc, fields: ProfileField[], keep: readonly ProfileField[] = []): Profile {
  const accepted = fields.filter(f =>
    (f.lang === resume.lang || f.lang === 'shared') && validateProfileField(f).ok &&
    fieldFoundInResume(f, resume.text),
  ).map(({ userEdited: _ignored, ...field }) => field).filter(f => !keep.some(one => one.id === f.id)).concat(keep);
  const ids = new Set(accepted.map(f => f.id));
  return { ...profile, fields: [
    ...profile.fields.filter(f => f.lang !== resume.lang && f.lang !== 'shared' && !ids.has(f.id)), ...accepted,
  ] };
}
const letters = (text: string) => [...text.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '')].sort().join('');
/** 两份简历的文字是不是一样。只比用到的字，不比顺序、空格、标点：同一份 PDF，读取方法改进后顺序会变 */
export const sameResumeText = (a: string, b: string) => letters(a) === letters(b);

export function fieldProblems(profile: Profile, field: ProfileField): string[] {
  const resumes = field.lang === 'shared' ? Object.values(profile.resumes) : [profile.resumes[field.lang]];
  const existing = resumes.filter((r): r is ResumeDoc => !!r);
  if (existing.some(r => fieldFoundInResume(field, r.text))) return [];
  return ['内容或出处在简历原文中找不到，请核对。'];
}
export const maskApiKey = (key: string) => `${key.slice(0, 7)}****`;

export const fieldLabels: Record<string, string> = {
  name: '姓名', phone: '电话', email: '邮箱', city: '城市', github: 'GitHub', website: '个人网站',
  school: '学校', degree: '学历', major: '专业', start: '开始时间', end: '结束时间', gpa: '绩点', courses: '课程',
  company: '公司', title: '职位', description: '经历描述', role: '项目角色', link: '项目链接', skills: '技能', award: '奖项',
};
export function parseTechStack(text: string): string[] {
  return text.split(/[,，]/).map(item => item.trim()).filter(Boolean);
}

export function deleteResume(profile: Profile, lang: import('../../contracts').Lang): Profile {
  const { [lang]: _removed, ...resumes } = profile.resumes;
  return { ...profile, resumes, fields: profile.fields.filter(field => field.lang !== lang) };
}
