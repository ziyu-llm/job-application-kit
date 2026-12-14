import { useEffect, useRef, useState } from 'react';
import { resumeFileFor, type Job, type Lang, type Profile } from '../../contracts';
import { readProfile, saveResumeFile, watchProfile } from '../../storage';

/** 这个岗位网申时传哪份简历：默认是管理页里的那份，改过简历的可以换成改好的，只用在这个岗位 */
export function JobResumeFile({ job, lang, disabled, onSave }: { job: Job; lang: Lang; disabled?: boolean; onSave: (update: (job: Job) => Job) => Promise<unknown> }) {
  const picker = useRef<HTMLInputElement>(null);
  const [profile, setProfile] = useState<Profile>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const read = () => void readProfile().then((p) => { if (active) setProfile(p); }).catch(() => {});
    read(); const stop = watchProfile(read);
    return () => { active = false; stop(); };
  }, []);
  async function run(work: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : '保存失败，请重试。'); } finally { setBusy(false); }
  }
  if (!profile) return null;
  const file = resumeFileFor({ profile, lang, job });
  return <section className="resume-file" aria-label="上传的简历">
    <p><span>上传的简历</span><strong>{file?.name ?? '还没有文件'}</strong></p>
    <input ref={picker} className="file-input" type="file" accept=".pdf,.docx,.doc" aria-label="选择这个岗位的简历文件" onChange={(event) => {
      const picked = event.target.files?.[0]; event.target.value = '';
      if (picked) void run(async () => { const resumeFile = await saveResumeFile(picked); await onSave((now) => ({ ...now, resumeFile })); });
    }} />
    <div className="btns"><button className="link" disabled={disabled || busy} onClick={() => picker.current?.click()}>{job.resumeFile ? '换一份' : '换成这个岗位专用的'}</button>
      {job.resumeFile && <button className="link" disabled={disabled || busy} onClick={() => void run(() => onSave(({ resumeFile: _removed, ...now }) => now))}>改回默认简历</button>}</div>
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}
