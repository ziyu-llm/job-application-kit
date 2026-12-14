import { describe, expect, it } from 'vitest';
import { acceptsFile, fileSlotOf, makeBackup, parseBackup, planAutofill, showsFile, type Profile, type ScannedField } from '.';
import { pivot } from '../../tests/fixtures/personas/pivot';

const pdf = (id: string) => ({ id, name: `${id}.pdf`, type: 'application/pdf' });
const withFiles = (langs: Partial<Record<'zh' | 'en', string>>): Profile => ({ ...pivot, resumes: Object.fromEntries(Object.entries(pivot.resumes).map(([lang, r]) => [lang, { ...r, ...(langs[lang as 'zh'] ? { file: pdf(langs[lang as 'zh']!) } : {}) }])) });
const slot = (extra: Partial<ScannedField> = {}): ScannedField => ({ fieldToken: 'u', label: '简历', placeholder: '', name: '', tag: 'file', inputType: 'file', maxLength: null, options: null, value: '', section: null, block: 0, ...extra });
const plan = (fields: ScannedField[], profile: Profile, job?: { resumeFile?: ReturnType<typeof pdf> }, lang: 'zh' | 'en' = 'en') => planAutofill({ fields, adders: [] }, { profile, lang, job });

describe('传哪一份简历', () => {
  const both = withFiles({ zh: 'cn', en: 'us' });
  it('按网申的语言选；岗位专用的优先', () => {
    expect(plan([slot()], both).uploads[0]!.file.id).toBe('us');
    expect(plan([slot()], both, undefined, 'zh').uploads[0]!.file.id).toBe('cn');
    expect(plan([slot()], both, { resumeFile: pdf('job') }).uploads[0]!.file.id).toBe('job');
  });
  it('已经传过的不动；同语言的没有，不拿另一种顶', () => {
    expect(plan([slot({ value: 'old.pdf' })], both)).toMatchObject({ uploads: [] });
    expect(plan([slot()], withFiles({ zh: 'cn' }))).toMatchObject({ uploads: [], resumeProblem: 'missing', resumeLang: 'en' });
    expect(plan([slot()], { ...both, resumes: { zh: both.resumes.zh } })).toMatchObject({ uploads: [], resumeProblem: 'none', resumeLang: 'en' });
  });
  it('中、英文分开两个框各传各的；没写明的好几个只传一个', () => {
    expect(plan([slot({ fieldToken: 'a', fileLang: 'zh' }), slot({ fieldToken: 'b', fileLang: 'en' })], both).uploads.map((u) => [u.fieldToken, u.file.id])).toEqual([['a', 'cn'], ['b', 'us']]);
    expect(plan([slot({ fieldToken: 'a', value: 'x.pdf' }), slot({ fieldToken: 'b' })], both).uploads).toEqual([]);
  });
  it('网站不收的格式不传', () => {
    expect(plan([slot({ accept: '.docx' })], both)).toMatchObject({ uploads: [], resumeProblem: 'format' });
    for (const accept of [undefined, '.PDF, .doc', 'application/pdf', 'application/*', '*/*']) expect(acceptsFile(accept, pdf('a'))).toBe(true);
  });
});

it.each([['Resume/CV* Attach', 'resume'], ['Résumé', 'resume'], ['上传简历附件', 'resume'], ['Cover Letter', 'other'], ['Resume and cover letter', 'other'], ['Autofill from resume', 'parser'], ['上传简历 上传附加简历后，会自动解析、填充申请表信息', 'parser'], ['作品集', 'other'], ['Upload File', null]])('%s → %s', (text, about) => expect(fileSlotOf(text)).toBe(about));
it('认得出已经传好的文件，不把「支持 .pdf」当成文件', () => {
  expect(showsFile('Resume ruolan_xu.pdf Remove')).toBe(true); expect(showsFile('个人简历.docx')).toBe(true);
  for (const text of ['Accepted: pdf, doc, docx', '支持 .pdf、.docx（5MB）', 'PDF/.doc']) expect(showsFile(text)).toBe(false);
});

describe('备份带上简历文件', () => {
  const data = { profile: withFiles({ en: 'us' }), packs: [], settings: { apiKey: null } };
  const read = (files: unknown) => parseBackup(JSON.stringify({ ...makeBackup(data), data: { ...data, files } }));
  it('用到的留下，没用到的去掉；文件不在的，记录也去掉', () => {
    const kept = read({ us: 'QUJD', other: 'QUJD' }); if (!kept.ok) throw new Error(kept.error);
    expect(kept.data.files).toEqual({ us: 'QUJD' }); expect(kept.data.profile.resumes.en!.file!.id).toBe('us');
    const lost = read(undefined); if (!lost.ok) throw new Error(lost.error);
    expect(lost.data.profile.resumes.en!.file).toBeUndefined();
  });
  it('读不出来的整份拒绝', () => expect(read({ us: '<x>' }).ok).toBe(false));
});
