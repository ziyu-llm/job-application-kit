// @vitest-environment happy-dom
import { beforeEach, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { readProfile, readResumeFile, readResumeFiles, saveProfile, saveResumeFile, updateJobs, writeJobs, writeProfile, writeRestored } from '.';
import type { Job } from '../contracts';
import { eng } from '../../tests/fixtures/personas/eng';

beforeEach(() => fakeBrowser.reset());
const pdf = () => saveResumeFile(new File([new Uint8Array([0, 255, 65])], 'a.pdf'));
const job = (extra: Partial<Job>): Job => ({ id: 'j1', company: '', role: '', lang: 'zh', stage: 'applying', createdAt: '', jd: { id: 'jd', kind: 'jd', lang: 'zh', text: '' }, interviewNotes: [], ...extra });

it('存进去的内容一个字节不差；不是简历格式、太大的不收', async () => {
  const file = await pdf();
  expect([...atob((await readResumeFile(file.id))!)].map((c) => c.charCodeAt(0))).toEqual([0, 255, 65]);
  await expect(saveResumeFile(new File(['x'], 'a.png'))).rejects.toThrow('PDF 或 Word');
  await expect(saveResumeFile(new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'a.pdf'))).rejects.toThrow('10 MB');
});
it('换掉简历文件、删掉岗位，旧文件跟着删', async () => {
  const [old, next, mine] = [await pdf(), await pdf(), await pdf()];
  const at = (file: typeof old) => ({ ...eng, resumes: { ...eng.resumes, zh: { ...eng.resumes.zh!, file } } });
  await writeProfile(at(old)); await saveProfile(() => at(old), at(next));
  expect([await readResumeFile(old.id), !!await readResumeFile(next.id)]).toEqual([null, true]);
  await writeJobs([job({ resumeFile: mine })]); await updateJobs(['j1'], () => null);
  expect(await readResumeFile(mine.id)).toBeNull();
});
it('导入备份：备份里的文件写进来，原来的删掉', async () => {
  const [old, kept] = [await pdf(), await pdf()];
  const profile = { ...eng, resumes: { ...eng.resumes, zh: { ...eng.resumes.zh!, file: kept } } };
  const files = await readResumeFiles(profile, []);
  await writeJobs([job({ resumeFile: old })]); await writeRestored(profile, [], undefined, files);
  expect((await readProfile()).resumes.zh!.file).toEqual(kept);
  expect([await readResumeFile(old.id), !!await readResumeFile(kept.id)]).toEqual([null, true]);
});
