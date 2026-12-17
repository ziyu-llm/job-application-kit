// 投递用的简历文件。资料和岗位里只记文件名这些（ResumeFile），文件内容按 id 单独存：资料每秒都要读，不能每次带着几 MB。
import type { Lang } from './common';
import type { Job } from './job';
import { finalOf } from './paper';
import type { Profile } from './profile';

export interface ResumeFile { id: string; name: string; /** MIME 类型 */ type: string }
/** 文件内容，id → base64 */
export type ResumeFileData = Record<string, string>;

export const resumeFileKey = (id: string) => `local:resumeFile:${id}` as const;
/** 招聘网站的上限多在 5 MB 左右，再大也传不上 */
export const MAX_RESUME_FILE = 10 * 1024 * 1024;
const TYPES: Record<string, string> = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword' };
const extension = (name: string) => name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() ?? '';
export const resumeFileType = (name: string): string | null => TYPES[extension(name)] ?? null;

/** 这个文件存不存得下，存不下说明原因 */
export const resumeFileProblem = (file: Pick<File, 'name' | 'size'>): string | null => !resumeFileType(file.name) ? '请选择 PDF 或 Word 文件。'
  : file.size > MAX_RESUME_FILE ? '文件超过 10 MB，招聘网站一般不收，请压缩后再选。' : null;

/** 资料和岗位里提到的所有文件 */
export function resumeFileIds(profile: Profile | null, jobs: readonly Job[]): string[] {
  return [...Object.values(profile?.resumes ?? {}).map((r) => r?.file?.id), ...jobs.map((j) => j.resumeFile?.id)].filter((id): id is string => !!id);
}

/** 这个上传框收不收这种文件，按 accept 属性。没写就当都收 */
export function acceptsFile(accept: string | undefined, file: Pick<ResumeFile, 'name' | 'type'>): boolean {
  const rules = (accept ?? '').toLowerCase().split(',').map((r) => r.trim()).filter(Boolean);
  return !rules.length || rules.some((r) => r === '*' || r === '*/*' || r === file.type || r === `.${extension(file.name)}` || (r.endsWith('/*') && file.type.startsWith(r.slice(0, -1))));
}

const FILE_NAME = /[\p{L}\p{N}_)）\]-]\.(pdf|docx?|rtf|odt|txt|pages)(?![a-z0-9])/iu;
/** 上传框旁边显示着一个文件名，或写着已经传好 */
export const showsFile = (text: string) => FILE_NAME.test(text) || /successfully uploaded|upload(ed)? success|上传成功|已上传|重新上传|replace (the |your )?(file|resume)/i.test(text);

const RESUME = /\bresumes?\b|r[eé]sum[eé]|\bcv\b|curriculum vitae|简历|履历/i;
const OTHER = /cover ?letter|transcript|portfolio|writing sample|certificat|\bphoto|avatar|\breference|diploma|求职信|自荐信|成绩单|作品|照片|头像|证书|证明|推荐信/i;
/** 传上去是为了替你填表的，不是交简历的那个（Ashby 的「Autofill from resume」） */
const PARSER = /auto-?\s?fill|pre-?fill|\bparse|populate|自动填|智能填|快速填|解析/i;
/** 旁边这段文字说的是什么：resume 简历；parser 传简历替你填表的；other 别的文件，或者分不清；null 没提到 */
export function fileSlotOf(text: string): 'resume' | 'parser' | 'other' | null {
  if (OTHER.test(text)) return 'other';
  return RESUME.test(text) ? (PARSER.test(text) ? 'parser' : 'resume') : null;
}
/** 中文、英文简历分开两个框时，这一个要哪份 */
export function fileSlotLang(text: string): Lang | null {
  const zh = /中文|chinese/i.test(text); const en = /英文|english/i.test(text);
  return zh === en ? null : zh ? 'zh' : 'en';
}

export interface ResumeUpload { fieldToken: string; file: ResumeFile; /** 这个框要哪种语言 */ lang: Lang; /** 网站收到后会自己解析、改写表单（Moka），所以要先传，等它改完再填 */ parses?: true }
/** 岗位自己的文件这里用不用得上。定稿知道是什么语言，对得上才用；自己选的专用文件不知道，上传框写明了语言（slot）就不往里放 */
export const jobFileFits = (job: Pick<Job, 'resumeFile' | 'finalResume'>, lang: Lang, slot?: Lang | null): boolean => { const final = finalOf(job); return final ? final.doc.lang === (slot ?? lang) : !slot; };
/** 岗位自己的文件优先，没有就用和网申同语言的那份；同语言的没有就不传，不拿另一种语言顶 */
export const resumeFileFor = ({ profile, lang, job, slot }: { profile: Profile; lang: Lang; job?: Pick<Job, 'resumeFile' | 'finalResume'>; slot?: Lang | null }): ResumeFile | null =>
  (job && jobFileFits(job, lang, slot) ? job.resumeFile : undefined) ?? profile.resumes[slot ?? lang]?.file ?? null;
