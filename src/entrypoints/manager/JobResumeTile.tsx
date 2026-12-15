import { useRef, useState } from 'react';
import { resumeFileFor, type Job, type Lang, type Profile } from '../../contracts';
import { saveResumeFile, updateJobs } from '../../storage';

/** 这个岗位网申时上传哪份简历：默认是「我的资料」里的那份，改好的可以换上来，只用在这个岗位 */
export function JobResumeTile({ job, profile, lang }: { job: Job; profile: Profile; lang: Lang }) {
  const picker = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(update: () => Promise<(latest: Job) => Job>) {
    setBusy(true); setError('');
    try { await updateJobs([job.id], await update()); } catch (e) { setError(e instanceof Error ? e.message : '保存失败，请重试。'); } finally { setBusy(false); }
  }
  const file = resumeFileFor({ profile, lang, job });
  return <section className="tile jobfile" aria-label="网申上传的简历"><h3>网申上传的简历</h3>
    <p>{file?.name ?? '尚未选择文件'}</p><p className="sub">{job.resumeFile ? '仅用于这个岗位。' : file ? '默认简历。修改后可换成这个岗位专用的文件。' : '选择修改后的文件，填写网申时自动上传。'}</p>
    <input hidden ref={picker} type="file" accept=".pdf,.docx,.doc" aria-label="选择这个岗位的简历文件" onChange={event => {
      const picked = event.target.files?.[0]; event.target.value = '';
      if (picked) void save(async () => { const resumeFile = await saveResumeFile(picked); return latest => ({ ...latest, resumeFile }); });
    }} />
    {error && <p className="fail" role="alert">{error}</p>}
    <div className="acts"><button type="button" className="btn" disabled={busy} onClick={() => picker.current?.click()}>{job.resumeFile ? '更换文件' : '选择专用文件'}</button>
      {job.resumeFile && <button type="button" className="lnk" disabled={busy} onClick={() => void save(async () => ({ resumeFile: _removed, ...latest }) => latest)}>恢复默认简历</button>}</div>
  </section>;
}
