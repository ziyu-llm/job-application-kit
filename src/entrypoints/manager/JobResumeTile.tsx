import { useRef, useState } from 'react';
import { finalOf, resumeFileFor, type Job, type Lang, type Profile } from '../../contracts';
import { readResumeFile, saveResumeFile, updateJobs } from '../../storage';

/** 这个岗位网申时上传哪份简历：默认是「我的资料」里的那份，改好的可以换上来，只用在这个岗位 */
export function JobResumeTile({ job, profile, lang }: { job: Job; profile: Profile; lang: Lang }) {
  const picker = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(update: () => Promise<(latest: Job) => Job>) {
    setBusy(true); setError('');
    try { await updateJobs([job.id], await update()); } catch (e) { setError(e instanceof Error ? e.message : '保存失败，请重试。'); } finally { setBusy(false); }
  }
  // 和自动填写同一条规则选文件（resumeFileFor）：显示的、下载的就是填这种语言的网申时会传的那个
  const file = resumeFileFor({ profile, lang, job }); const own = !!file && file.id === job.resumeFile?.id;
  // 下载网申时会传的那个文件，逐字节相同（任务单 20），好看看到底长什么样
  async function download() {
    if (!file) return; setError('');
    const data = await readResumeFile(file.id); if (!data) { setError('找不到这个文件，请重新选择。'); return; }
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: file.type }));
    const link = document.createElement('a'); link.href = url; link.download = file.name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="tile jobfile" aria-label="网申上传的简历"><h3>网申上传的简历</h3>
    <p>{file?.name ?? '尚未选择文件'}</p><p className="sub">{own && finalOf(job) ? '这个岗位的定稿。' : own ? '仅用于这个岗位。' : file ? '默认简历。保存定稿后换成定稿，也可以选一份专用的文件。' : '保存定稿后，填写网申时自动上传。'}</p>
    <input hidden ref={picker} type="file" accept=".pdf,.docx,.doc" aria-label="选择这个岗位的简历文件" onChange={event => {
      const picked = event.target.files?.[0]; event.target.value = '';
      if (picked) void save(async () => { const resumeFile = await saveResumeFile(picked); return latest => ({ ...latest, resumeFile }); });
    }} />
    {error && <p className="fail" role="alert">{error}</p>}
    <div className="acts">{file && <button type="button" className="btn" disabled={busy} onClick={() => void download()} aria-label={`下载网申上传的简历 ${file.name}`}>下载</button>}<button type="button" className="btn" disabled={busy} onClick={() => picker.current?.click()}>{job.resumeFile ? '更换文件' : '选择专用文件'}</button>
      {job.resumeFile && <button type="button" className="lnk" disabled={busy} onClick={() => void save(async () => ({ resumeFile: _removed, ...latest }) => latest)}>恢复默认简历</button>}</div>
  </section>;
}
