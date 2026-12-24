// 导出 / 导入备份（第 4 轮，产品说明里一直欠着的）。数据只存在本机，换电脑、重装插件前靠它搬家。
// 备份是一个 JSON 文件：全部资料、岗位和岗位雷达的数据，不含 API key。导入 = 整份换掉现在的资料、岗位和雷达数据，API key 留着现在的（旧备份没有雷达数据时，雷达数据也留着现在的）。
// 导入的文件当成不可信的数据：格式不对整份拒绝；岗位里的网址只留 http / https。
import type { Lang } from './common';
import { PREP_MARKS } from './interview';
import { isHttpUrl, type Job } from './job';
import { validateDimensionScores } from './match';
import { legacyView, normalizeProfile } from './entries';
import { RADAR_CATEGORIES } from './radar';
import { FORM_INFO_KEYS, THOUGHT_TOPICS, type Profile } from './profile';
import { resumeFileIds, resumeFileType, type ResumeFileData } from './resume-file';
import type { RadarData, RadarJob } from './radar';
import { stripSecrets, type StoredData } from './settings';
import type { Source } from './source';
import { JOB_EVENT_KINDS } from './history';
import { finalOf } from './paper';
import { JOB_GROUPS } from './progress';
import type { TodoState } from './todos';

export const BACKUP_APP = 'job-application-kit';
export const BACKUP_VERSION = 1;

export interface BackupFile {
  app: typeof BACKUP_APP;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  /** settings.apiKey 一定是 null */
  data: StoredData;
}

/** 导出：去掉 API key（备份文件可能被拷来拷去） */
export function makeBackup(data: StoredData, now: string = new Date().toISOString()): BackupFile {
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now, data: stripSecrets(data) };
}

/** 备份文件名，例如 job-application-kit-backup-20261123.json（按本机日期） */
export function backupFileName(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${BACKUP_APP}-backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.json`;
}

export interface BackupSummary {
  jobs: number;
  resumes: Lang[];
  fields: number;
  thoughts: number;
  deepNotes: number;
  /** 网申常用资料填了几项 */
  formInfo: number;
  /** 「新岗位」里的数据；没有这一项 = 这份数据里没有（v0.1 的备份） */
  radar?: { jobs: number; dismissed: number; /** 关掉不查的公司 */ off: number };
}

/** 导入前给用户看的一句话用：这份数据里有多少东西 */
export function backupSummary(data: Pick<StoredData, 'profile' | 'packs' | 'radar'>): BackupSummary {
  const { packs: jobs } = data; const profile = normalizeProfile(data.profile); const formInfo = legacyView(profile).formInfo;
  return {
    jobs: jobs.length,
    resumes: (['zh', 'en'] as const).filter((lang) => !!profile.resumes[lang]),
    fields: profile.fields.length,
    thoughts: profile.thoughts.length,
    deepNotes: profile.deepNotes.length,
    formInfo: FORM_INFO_KEYS.filter((key) => formInfo?.[key]?.trim()).length,
    ...(data.radar ? { radar: { jobs: data.radar.jobs.length, dismissed: data.radar.dismissed?.length ?? 0, off: data.radar.off?.length ?? 0 } } : {}),
  };
}

/** 例如「3 个岗位、中文和英文简历、42 个字段、2 条开放题、1 段深度履历」。什么都没有时是「暂无内容」 */
export function summaryText(summary: BackupSummary): string {
  const parts = [
    summary.jobs ? `${summary.jobs} 个岗位` : '',
    summary.resumes.length ? `${summary.resumes.map((lang) => (lang === 'zh' ? '中文' : '英文')).join('和')}简历` : '',
    summary.fields ? `${summary.fields} 项简历内容` : '',
    summary.formInfo ? `${summary.formInfo} 项网申常用资料` : '',
    summary.thoughts ? `${summary.thoughts} 条开放题` : '',
    summary.deepNotes ? `${summary.deepNotes} 段深度履历` : '',
    summary.radar?.jobs ? `${summary.radar.jobs} 个新岗位` : '',
    summary.radar?.dismissed ? `${summary.radar.dismissed} 个不感兴趣的岗位` : '',
    summary.radar?.off ? `${summary.radar.off} 家公司设为不查询` : '',
  ].filter(Boolean);
  return parts.length ? parts.join('、') : '暂无内容';
}

export type ParsedBackup =
  | { ok: true; exportedAt: string; data: StoredData; summary: BackupSummary; /** 记录在、文件不在的简历，给用户看的叫法。导入后要重新选文件或保存定稿 */ lostFiles: string[] }
  /** error 是给用户看的中文 */
  | { ok: false; error: string };

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isLang = (v: unknown): v is Lang => v === 'zh' || v === 'en';
const isText = (v: unknown): v is string => typeof v === 'string';

function sourceProblem(v: unknown, kind: Source['kind']): string | null {
  if (!isObject(v)) return '不是一条资料';
  if (!isText(v.id) || !v.id) return '缺少 id';
  if (v.kind !== kind) return `kind 应为 ${kind}`;
  if (!isLang(v.lang)) return '语言不对';
  if (!isText(v.text)) return '缺少原文';
  return null;
}

function profileProblem(v: unknown): string | null {
  if (!isObject(v)) return '缺少个人资料';
  if (!isObject(v.resumes)) return '个人资料里缺少简历这一项';
  for (const [lang, resume] of Object.entries(v.resumes)) {
    if (!isLang(lang)) return `简历的语言「${lang}」不认识`;
    if (!isObject(resume) || !isText(resume.text) || resume.lang !== lang || !isText(resume.importedAt) || !Array.isArray(resume.warnings)) {
      return `${lang === 'zh' ? '中文' : '英文'}简历不完整`;
    }
    if (!optional(resume.file, fileOk)) return '简历文件的记录不完整';
    if (!optional(resume.unrecognized, textsOk)) return `${lang === 'zh' ? '中文' : '英文'}简历不完整`;
  }
  for (const key of ['fields', 'thoughts', 'deepNotes'] as const) {
    if (!Array.isArray(v[key])) return `个人资料里的 ${key} 不是列表`;
  }
  const fields = v.fields as unknown[];
  if (!fields.every((f) => isObject(f) && isText(f.id) && isText(f.section) && Number.isInteger(f.index) && isText(f.key) && isText(f.value) && isText(f.quote) && (isLang(f.lang) || f.lang === 'shared') && optional(f.entry, isText))) {
    return '有简历内容不完整';
  }
  if (!(v.thoughts as unknown[]).every((t) => isObject(t) && isText(t.id) && isLang(t.lang) && isText(t.text) && isText(t.title) && isText(t.topic) && Object.hasOwn(THOUGHT_TOPICS, t.topic))) return '有开放题不完整';
  if (!(v.deepNotes as unknown[]).every((n) => isObject(n) && isText(n.id) && isText(n.title) && Array.isArray(n.techStack) && Array.isArray(n.items)
    && n.items.every((item) => isObject(item) && isText(item.id) && isText(item.text) && isText(item.ownership)))) return '有深度履历不完整';
  if (v.formInfo !== undefined && (!isObject(v.formInfo) || !Object.values(v.formInfo).every(isText))) return '网申常用资料不完整';
  return null;
}

const sentenceOk = (s: unknown): boolean => isObject(s) && isText(s.id) && isText(s.text) && isText(s.kind) && Array.isArray(s.citations)
  && s.citations.every((c) => isObject(c) && isText(c.sourceId) && isText(c.quote));
const basisOk = (b: unknown): boolean => isObject(b) && isText(b.quote) && (b.kind === 'gap' ? b.sourceId === null : (b.kind === 'jd' || b.kind === 'interview_note') && isText(b.sourceId));
const drillOk = (d: unknown): boolean => isObject(d) && isText(d.projectId) && isText(d.projectTitle) && isObject(d.basis) && isText(d.basis.sourceId) && isText(d.basis.quote)
  && Array.isArray(d.chain) && d.chain.every(isText);
const sentencesOk = (v: unknown): boolean => Array.isArray(v) && v.every(sentenceOk);

const optional = (v: unknown, ok: (value: unknown) => boolean): boolean => v === undefined || ok(v);
const fileOk = (v: unknown): boolean => isObject(v) && isText(v.id) && /^[\w-]{1,64}$/.test(v.id) && isText(v.name) && v.type === resumeFileType(v.name);
const textsOk = (v: unknown): boolean => Array.isArray(v) && v.every(isText);
/** 改动清单和开放题：打开岗位就会读，坏一处那一页出不来。带 ? 的是后来加的，旧备份没有 */
const tailoringOk = (v: unknown): boolean => isObject(v) && isLang(v.lang) && optional(v.basis, (basis) => basis === 'entries') && Array.isArray(v.changes) && v.changes.every((c) =>
  isObject(c) && isText(c.id) && isText(c.before) && isText(c.reason) && (c.after === null || sentenceOk(c.after)) && optional(c.suggestions, textsOk) && optional(c.userText, isText));
const openAnswerOk = (a: unknown): boolean => isObject(a) && isText(a.id) && isText(a.question) && isLang(a.lang) && sentencesOk(a.sentences)
  && optional(a.ask, isText) && optional(a.userAddition, isText) && optional(a.userText, isText) && optional(a.notes, textsOk);

/** 改简历的草稿和定稿（v0.3 任务单 18 起才有） */
const lineOk = (v: unknown): boolean => isObject(v) && isText(v.id) && textsOk(v.fieldIds) && optional(v.parts, (p) => isObject(p) && Object.values(p).every(isText)) && (v.kind === 'entry' ? isText(v.org) && isText(v.role) && isText(v.date) : (v.kind === 'bullet' || v.kind === 'text') && isText(v.text));
const linesOk = (v: unknown): boolean => Array.isArray(v) && v.every(lineOk);
const paperOk = (v: unknown): boolean => isObject(v) && isLang(v.lang) && isText(v.name) && Array.isArray(v.contact) && v.contact.every((c) => isObject(c) && isText(c.id) && isText(c.text))
  && Array.isArray(v.sections) && v.sections.every((s) => isObject(s) && isText(s.section) && isText(s.title) && linesOk(s.items));
const draftOk = (v: unknown): boolean => isObject(v) && paperOk(v.doc) && isText(v.basis) && isObject(v.marks) && Object.values(v.marks).every((m) => isObject(m) && linesOk(m.lines) && (m.lines as unknown[]).length > 0 && linesOk(m.next) && optional(m.part, (x) => isObject(x) && isText(x.from) && isText(x.to)))
  && isObject(v.done) && Object.values(v.done).every((d) => isObject(d) && typeof d.use === 'boolean' && linesOk(d.was) && (d.after === null || isText(d.after)) && optional(d.n, (n) => typeof n === 'number'));
const finalOk = (v: unknown): boolean => isObject(v) && paperOk(v.doc) && isText(v.basis) && isText(v.fileId) && isText(v.savedAt);

/** 练习标记：v0.3 起才有 */
const marksOk = (v: unknown): boolean => isObject(v) && Object.values(v).every((mark) => (PREP_MARKS as readonly unknown[]).includes(mark));
/** 面试准备包：准备页一打开就会读每道题的思路和回答，坏一处整页都出不来。versions 是任务单 14 加的，旧题没有 */
function packOk(v: unknown): boolean {
  return isObject(v) && isText(v.createdAt) && Array.isArray(v.drillDowns) && v.drillDowns.every(drillOk) && Array.isArray(v.noteIds) && optional(v.marks, marksOk) && Array.isArray(v.questions) && v.questions.every((q) =>
    isObject(q) && isText(q.id) && isText(q.question) && basisOk(q.basis) && Array.isArray(q.outline) && q.outline.every(isText) && sentencesOk(q.answer)
    && (q.versions === undefined || (Array.isArray(q.versions) && q.versions.every((version) =>
      isObject(version) && (version.experience === null || sentenceOk(version.experience)) && sentencesOk(version.outline) && sentencesOk(version.answer)
      && optional(version.suggestions, textsOk)))));
}

const groupOk = (v: unknown): boolean => (JOB_GROUPS as readonly unknown[]).includes(v);
const progressOk = (v: unknown): boolean => isObject(v) && isText(v.resume) && optional(v.applyOpenedAt, isText) && optional(v.formDoneAt, isText);
/** 进度记录：v0.3 起才有 */
const eventOk = (e: unknown): boolean => isObject(e) && (JOB_EVENT_KINDS as readonly unknown[]).includes(e.kind) && isText(e.at) && optional(e.from, groupOk) && (e.kind === 'group' ? groupOk(e.to) : e.to === undefined);
const todosOk = (v: unknown): boolean => isObject(v) && isText(v.day) && textsOk(v.done) && textsOk(v.skipped) && textsOk(v.order)
  && Array.isArray(v.manual) && v.manual.every((item) => isObject(item) && isText(item.id) && isText(item.text) && optional(item.jobId, isText));

function jobProblem(v: unknown): string | null {
  if (!isObject(v)) return '不是一个岗位';
  if (!isText(v.id) || !v.id) return '缺少 id';
  if (!isText(v.company) || !isText(v.role) || !isLang(v.lang) || !isText(v.stage) || !isText(v.createdAt)) return '基本信息不完整';
  const jd = sourceProblem(v.jd, 'jd');
  if (jd) return `岗位描述${jd}`;
  if (!Array.isArray(v.interviewNotes)) return '面经不是列表';
  for (const note of v.interviewNotes) {
    const problem = sourceProblem(note, 'interview_note');
    if (problem) return `有一篇面经${problem}`;
  }
  if (!optional(v.group, groupOk) || !optional(v.groupChangedAt, isText) || !optional(v.endReason, isText) || !optional(v.progress, progressOk)) return '的投递进度不完整';
  if (!optional(v.resumeFile, fileOk)) return '的简历文件记录不完整';
  if (!optional(v.tailoring, tailoringOk)) return '的改动清单不完整';
  if (!optional(v.resumeDraft, draftOk) || !optional(v.resumeKept, (k) => isObject(k) && Object.values(k).every(isText)) || !optional(v.finalResume, finalOk)) return '的改后简历不完整';
  if (!optional(v.openAnswers, (list) => Array.isArray(list) && list.every(openAnswerOk))) return '有开放题回答不完整';
  if (!optional(v.log, (list) => Array.isArray(list) && list.every(eventOk))) return '的进度记录不完整';
  if (v.interviewPack !== undefined && !packOk(v.interviewPack)) return '的模拟面试题库不完整';
  return null;
}

const RADAR_STATUS = ['ok', 'failed', 'rate-limited', 'skipped'];

/** 一个岗位的打分结果：4 个维度齐全、两个判断是真假、类别认识、理由和摘要是文字 */
const radarScoreOk = (s: unknown): boolean => isObject(s) && validateDimensionScores(s.dimensions).ok
  && typeof s.aiRelated === 'boolean' && typeof s.newGradOk === 'boolean' && (RADAR_CATEGORIES as readonly unknown[]).includes(s.category) && isText(s.reason) && isText(s.summary) && isText(s.scoredAt);

function radarProblem(v: unknown): string | null {
  if (!isObject(v) || !isObject(v.seen) || !Array.isArray(v.jobs)) return '新岗位数据不完整';
  if (!Object.values(v.seen).every(isText)) return '新岗位数据不完整';
  if (!v.jobs.every(j => isObject(j) && ['id', 'company', 'title', 'location', 'url'].every(key => isText(j[key])) && (isText(j.postedOn) || j.postedOn === null))) return '有新岗位不完整';
  if (!v.jobs.every(j => (j as { detailUrl?: unknown }).detailUrl === undefined || isText((j as { detailUrl?: unknown }).detailUrl))) return '有新岗位不完整';
  // 任务单 08 加的三项都是可选的：岗位全文、遇到 429 的公司、不查的公司
  if (v.details !== undefined && !(isObject(v.details) && Object.values(v.details).every(isText))) return '新岗位的描述不完整';
  if (v.blocked !== undefined && !(isObject(v.blocked) && Object.values(v.blocked).every(isText))) return '新岗位数据不完整';
  if (v.off !== undefined && !(Array.isArray(v.off) && v.off.every(isText))) return '新岗位设置不完整';
  // 任务单 09 加的打分结果、任务单 16 加的不合格原因也是可选的（09 的 scoreCalls、firstScoreDone 不再用，旧备份里有也不管）
  if (v.scores !== undefined && !(isObject(v.scores) && Object.values(v.scores).every(radarScoreOk))) return '新岗位的评分结果不完整';
  if (v.scoreProblems !== undefined && !(isObject(v.scoreProblems) && Object.values(v.scoreProblems).every(isText))) return '新岗位数据不完整';
  // 任务单 10 加的「不感兴趣」也是可选的
  if (v.dismissed !== undefined && !(Array.isArray(v.dismissed) && v.dismissed.every(isText))) return '新岗位数据不完整';
  const check = v.lastCheck;
  if (check !== undefined && !(isObject(check) && isText(check.at) && Array.isArray(check.companies)
    && check.companies.every(c => isObject(c) && isText(c.company) && RADAR_STATUS.includes(c.status as string) && typeof c.found === 'number' && (c.error === undefined || isText(c.error))))) return '新岗位上次查询的记录不完整';
  return null;
}

/** 同一个岗位只留一条（早先翻页会存进重复的，那样的备份也要能导回来）。雷达岗位的网址会被点开（看原帖），不是 http / https 的那条去掉；全文地址会被请求，不是 http / https 的去掉 */
function cleanRadar(radar: RadarData): RadarData {
  const unique = [...new Map(radar.jobs.map(job => [job.id, job])).values()];
  const jobs = unique.filter((job: RadarJob) => isHttpUrl(job.url)).map((job: RadarJob) => {
    if (job.detailUrl === undefined || isHttpUrl(job.detailUrl)) return job;
    const { detailUrl: _dropped, ...rest } = job;
    return rest;
  });
  return { ...radar, jobs };
}

const safeUrl = (url: unknown): string | undefined => (isText(url) && isHttpUrl(url) ? url : undefined);

/** 网址只留 http / https：这些网址以后会被点开（打开投递页、面经原文） */
function cleanJob(job: Job): Job {
  const cleanSource = (source: Source): Source => {
    const { url, ...rest } = source;
    const safe = safeUrl(url);
    return safe ? { ...rest, url: safe } : rest;
  };
  const { applyUrl, ...rest } = job;
  const next: Job = { ...rest, jd: cleanSource(job.jd), interviewNotes: job.interviewNotes.map(cleanSource) };
  const safeApply = safeUrl(applyUrl);
  if (safeApply) next.applyUrl = safeApply;
  return next;
}

function withoutLostFiles(profile: Profile, files: ResumeFileData): Profile {
  const resumes = Object.fromEntries(Object.entries(profile.resumes).map(([lang, { file, ...resume }]) => [lang, file && files[file.id] !== undefined ? { ...resume, file } : resume]));
  return { ...profile, resumes };
}

function lostFileNames(profile: Profile, jobs: Job[], files: ResumeFileData): string[] {
  const lost = (id: string | undefined) => id !== undefined && files[id] === undefined;
  return [
    ...(['zh', 'en'] as const).filter((lang) => lost(profile.resumes[lang]?.file?.id)).map((lang) => `${lang === 'zh' ? '中文' : '英文'}简历文件`),
    ...jobs.filter((job) => lost(job.resumeFile?.id)).map((job) => `${job.company}（${job.role}）的${finalOf(job) ? '定稿' : '专用简历'}`),
  ];
}

/**
 * 读一份备份文件的文字。格式不对就整份拒绝（不做「能读多少算多少」，免得导进半份资料）。
 * 通过以后：API key 一律清成 null；岗位里不是 http / https 的网址去掉。
 */
export function parseBackup(text: string): ParsedBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: '这不是备份文件：内容读不出来' };
  }
  if (!isObject(raw) || raw.app !== BACKUP_APP) return { ok: false, error: '这不是本插件导出的备份文件' };
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1) return { ok: false, error: '备份文件的版本号不对' };
  if (raw.version > BACKUP_VERSION) return { ok: false, error: '这份备份是更新版本的插件导出的，请先更新插件再导入' };
  const data = raw.data;
  if (!isObject(data)) return { ok: false, error: '备份文件不完整：缺少数据' };
  const profile = profileProblem(data.profile);
  if (profile) return { ok: false, error: `备份文件不完整：${profile}` };
  if (!Array.isArray(data.packs)) return { ok: false, error: '备份文件不完整：缺少岗位列表' };
  const ids = new Set<string>();
  for (const [index, job] of data.packs.entries()) {
    const problem = jobProblem(job);
    if (problem) return { ok: false, error: `备份文件不完整：第 ${index + 1} 个岗位${problem}` };
    const id = (job as Job).id;
    if (ids.has(id)) return { ok: false, error: `备份文件不完整：第 ${index + 1} 个岗位和前面的重复了` };
    ids.add(id);
  }
  if (data.radar !== undefined) {
    const problem = radarProblem(data.radar);
    if (problem) return { ok: false, error: `备份文件不完整：${problem}` };
  }
  if (!optional(data.todos, todosOk)) return { ok: false, error: '备份文件不完整：今日待办不完整' };
  if (data.files !== undefined && !(isObject(data.files) && Object.values(data.files).every((f) => isText(f) && f.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(f)))) return { ok: false, error: '备份文件不完整：简历文件读不出来' };
  // 只留资料和岗位里用到的；记录在、文件不在的，去掉记录
  const stored = (data.files ?? {}) as ResumeFileData;
  const files = Object.fromEntries(resumeFileIds(data.profile as Profile, data.packs as Job[]).filter((id) => Object.hasOwn(stored, id)).map((id) => [id, stored[id]!]));
  const clean: StoredData = {
    profile: withoutLostFiles(data.profile as Profile, files),
    packs: (data.packs as Job[]).map(cleanJob).map(({ resumeFile, ...job }) => (resumeFile && files[resumeFile.id] !== undefined ? { ...job, resumeFile } : job)),
    ...(Object.keys(files).length ? { files } : {}),
    settings: { apiKey: null },
    // v0.1 的备份没有雷达数据，就不带这一项
    ...(data.radar !== undefined ? { radar: cleanRadar(data.radar as RadarData) } : {}),
    ...(data.todos !== undefined ? { todos: data.todos as TodoState } : {}),
  };
  return { ok: true, exportedAt: isText(raw.exportedAt) ? raw.exportedAt : '', data: clean, summary: backupSummary(clean), lostFiles: lostFileNames(data.profile as Profile, data.packs as Job[], files) };
}

/** 导入：资料、岗位、雷达数据整份换成备份里的，API key 留着现在的；旧备份没有雷达数据时留着现在的 */
export function restoreBackup(current: StoredData, backup: StoredData): StoredData {
  const radar = backup.radar ?? current.radar; const todos = backup.todos ?? current.todos;
  return { profile: backup.profile, packs: backup.packs, settings: { ...current.settings }, ...(radar ? { radar } : {}), ...(todos ? { todos } : {}) };
}
