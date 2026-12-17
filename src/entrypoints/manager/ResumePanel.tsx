// 我的资料里和简历文件有关的几块：上传和更换、未识别的内容、逐条选用哪个
import { useRef, useState } from 'react';
import { notRecognized, ownEntries, type Lang, type ManagerRoute, type Profile } from '../../contracts';
import { Dialog } from '../../ui/Dialog';
import { FormDialog } from '../../ui/FormDialog';
import { Icon } from '../../ui/Icon';
import { Problem } from './problem';
import { deleteResume } from './model';
import { entryTitle, type Difference } from './resume-merge';
import { fieldLabel, SECTIONS, type Editing, type EntrySection } from './ProfilePanels';
import type { ResumeProblem, ResumeReview } from './useResumeImport';

/** 上传那一天，写成 12-02 */
const shortDay = (at: string) => { const day = new Date(at); return Number.isNaN(day.getTime()) ? '' : `${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`; };
const LANGUAGE = { zh: '中文', en: '英文' };

export interface ResumeActions { upload: (file: File) => void; paste: (text: string) => void; reread: () => void; swapOnly: (file: File) => void }

export function ResumeFileCard({ profile, lang, progress, problem, actions, onChange, navigate }: {
  profile: Profile; lang: Lang; progress: string | null; problem?: ResumeProblem; actions: ResumeActions; onChange: (next: Profile) => void; navigate: (route: ManagerRoute) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [dialog, setDialog] = useState<'text' | 'delete' | 'paste'>();
  const [pasted, setPasted] = useState('');
  const resume = profile.resumes[lang]; const language = LANGUAGE[lang];
  const failed = !!resume && notRecognized(profile, lang);
  const pick = () => picker.current?.click();
  const remove = (content: boolean) => { setDialog(undefined); onChange(deleteResume(profile, lang, content)); };
  return <section className="tile" aria-label="简历文件"><div className="sh"><h3>简历文件</h3></div>
    <input hidden aria-label={`上传${language} Word / PDF`} ref={picker} type="file" accept=".docx,.pdf" onChange={event => {
      const file = event.target.files?.[0]; if (file) actions.upload(file); event.target.value = '';
    }} />
    {progress ? <div className="fl"><span className="gi"><Icon name="file" /></span><div role="status"><b>{progress}</b><div className="pbar run" aria-hidden="true"><i /></div></div></div>
      : !resume ? <div className="up"><Icon name="upload" /><div><b>上传{language}简历，自动填写下面的内容</b><p className="sub">支持 PDF、Word，也可以<button type="button" className="lnk" onClick={() => setDialog('paste')}>粘贴文字</button>或直接手动填写。</p></div><button type="button" className="btn pri big2 resume-pick" onClick={pick}>选择文件</button></div>
      : <><div className="fl"><span className="gi"><Icon name="file" /></span><div><b>{resume.file?.name ?? resume.fileName ?? '粘贴的文字'}</b><p className="sub"><time dateTime={resume.importedAt}>{shortDay(resume.importedAt)}</time> 上传{!resume.file && '，未保存文件，网申时无法自动上传'}</p></div>
        <button type="button" className="btn big2 resume-pick" onClick={pick}>{resume.file ? '更换简历' : '选择简历文件'}</button></div>
        {failed && !problem && <p className="state">尚未识别出内容。可以重新识别，也可以直接手动填写。</p>}
        {resume.warnings.map((warning, index) => <p className="warn" key={index}>{warning}</p>)}</>}
    {problem && !progress && <div className="state">{failed && <p>简历原文已保留，内容识别失败。可以重新识别，也可以直接手动填写。</p>}
      <Problem text={problem.text} navigate={navigate} />
      {problem.picked && <div className="acts"><button type="button" className="btn" onClick={() => actions.upload(problem.picked!)}>重试</button><button type="button" className="btn" onClick={() => actions.swapOnly(problem.picked!)}>只更换文件，资料不变</button></div>}</div>}
    {resume && !progress && <div className="more">{failed ? <button type="button" className="btn" onClick={actions.reread}>重新识别</button> : <button type="button" className="lnk" onClick={actions.reread}>重新识别</button>}
      <button type="button" className="lnk" onClick={() => setDialog('text')}>核对简历原文</button><button type="button" className="lnk" onClick={() => setDialog('delete')}>删除简历</button></div>}
    {resume && dialog === 'text' && <Dialog title="核对简历原文" wide outsideCloses onClose={() => setDialog(undefined)}><pre>{resume.text}</pre></Dialog>}
    {dialog === 'paste' && <FormDialog title={`粘贴${language}简历`} submit="开始识别" dirty={!!pasted.trim()} disabled={!pasted.trim()} onClose={() => setDialog(undefined)} onSave={async () => { actions.paste(pasted); setPasted(''); return true; }}>
      <label className="fd w2"><span>简历全文</span><textarea aria-label={`粘贴${language}原文`} autoFocus rows={12} value={pasted} onChange={event => setPasted(event.target.value)} /></label></FormDialog>}
    {resume && dialog === 'delete' && <Dialog title={`删除${language}简历`} onClose={() => setDialog(undefined)}><p className="sub">删除后无法恢复。手动添加或修改过的条目会整条保留，电话、邮箱和链接不受影响。</p>
      <div className="acts"><button type="button" className="btn big2" onClick={() => setDialog(undefined)}>取消</button><button type="button" className="btn big2" onClick={() => remove(true)}>文件和识别出的内容</button><button type="button" className="btn pri big2" onClick={() => remove(false)}>仅删除文件</button></div></Dialog>}
  </section>;
}

/** 一行没认出来的文字加到哪：新的一条，或者接在现有一条后面 */
const LONG_KEY: Partial<Record<EntrySection, string>> = { education: 'note', experience: 'description', project: 'description' };
const NEW_KEY: Record<EntrySection, string> = { intro: 'summary', education: 'school', experience: 'company', project: 'name', skill: 'skills', award: 'award', language: 'name', link: 'url' };
export function UnrecognizedCard({ profile, lang, lines, onAdd, onIgnore }: { profile: Profile; lang: Lang; lines: readonly string[]; onAdd: (editing: Editing) => void; onIgnore: (lines: readonly string[]) => void }) {
  if (!lines.length) return null;
  const there = (Object.keys(SECTIONS) as EntrySection[]).flatMap(section => (LONG_KEY[section] || section === 'skill' || section === 'intro' ? ownEntries(profile.fields, section, lang) : [])
    .map(entry => ({ section, entry, key: LONG_KEY[section] ?? NEW_KEY[section], name: entryTitle(entry) || SECTIONS[section].title })));
  function choose(line: string, value: string) {
    const [kind, at] = value.split(':');
    if (kind === 'new') { const section = at as EntrySection; onAdd({ kind: 'entry', section, draft: { [NEW_KEY[section]]: line }, line }); return; }
    const { section, entry, key } = there[Number(at)]!; const old = entry.fields.find(field => field.key === key)?.value ?? '';
    onAdd({ kind: 'entry', section, entry, draft: { [key]: [old, line].filter(Boolean).join('\n') }, line });
  }
  return <section className="tile" id="me-unrecognized" aria-label="未识别的内容"><div className="sh"><h3>未识别的内容</h3><span className="sub">{lines.length} 行，仍在简历上，但填写网申时用不到</span><button type="button" className="lnk" onClick={() => onIgnore(lines)}>全部忽略</button></div>
    <ul className="missed">{lines.map((line, index) => <li key={`${index}.${line}`}><p>{line}</p>
      <select aria-label={`把「${line}」添加到`} value="" onChange={event => { if (event.target.value) choose(line, event.target.value); }}><option value="">添加到…</option>
        {there.length > 0 && <optgroup label="现有内容">{there.map((one, at) => <option value={`there:${at}`} key={at}>{one.name}</option>)}</optgroup>}
        <optgroup label="新的一条">{(Object.keys(SECTIONS) as EntrySection[]).filter(section => !there.some(one => one.section === section && !LONG_KEY[section])).map(section => <option value={`new:${section}`} key={section}>{SECTIONS[section].title}</option>)}</optgroup></select>
      <button type="button" className="lnk" aria-label={`忽略「${line}」`} onClick={() => onIgnore([line])}>忽略</button></li>)}</ul>
  </section>;
}

const CHOICES: Record<Difference['kind'], [use: string, keep: string]> = { new: ['添加', '不添加'], changed: ['用新的', '保留现有'], missing: ['删除', '保留现有'] };
export function ReviewDialog({ review, onConfirm, onCancel }: { review: ResumeReview; onConfirm: (picks: Record<string, boolean>) => Promise<string | null>; onCancel: () => void }) {
  const { differences } = review;
  const [picks, setPicks] = useState(() => Object.fromEntries(differences.map(one => [one.id, one.use])));
  const [saving, setSaving] = useState(false); const [asking, setAsking] = useState(false); const [error, setError] = useState('');
  async function confirm() { setSaving(true); setError(''); const problem = await onConfirm(picks); setSaving(false); if (problem) setError(problem); }
  return <Dialog title={`新简历与现有资料有 ${differences.length} 处不同`} className="review" onClose={() => setAsking(true)}>
    <div className="dfs">{differences.map(one => { const label = one.key ? fieldLabel(one.section, one.key) : one.section === 'basic' ? '' : SECTIONS[one.section].title; const name = [one.title, label].filter((part, index, all) => part && all.indexOf(part) === index).join('，');
      return <div className="df" key={one.id} role="group" aria-label={name}><div><b>{name}</b>
        {one.kind === 'changed' && <><p><span>现有</span>{one.now || '未填写'}</p><p><span>新简历</span>{one.next}</p></>}
        {one.kind === 'new' && <p><span>新增</span>{one.next}</p>}{one.kind === 'missing' && <p><span>新简历中没有</span>{one.now}</p>}</div>
        <div className="seg">{CHOICES[one.kind].map((text, index) => <button type="button" key={text} aria-pressed={picks[one.id] === (index === 0)} onClick={() => setPicks(now => ({ ...now, [one.id]: index === 0 }))}>{text}</button>)}</div></div>; })}</div>
    {error && <p role="alert" className="fail">{error}</p>}
    <div className="acts">{asking ? <><span className="ask" role="alert">资料尚未更新，放弃后需重新识别</span><button type="button" className="btn big2" onClick={onCancel}>放弃</button><button type="button" className="btn pri big2" autoFocus onClick={() => setAsking(false)}>继续核对</button></>
      : <><button type="button" className="btn big2" onClick={onCancel}>{review.first ? '全部保留现有' : '取消'}</button><button type="button" className="btn pri big2" disabled={saving} onClick={() => void confirm()}>更新资料</button></>}</div>
  </Dialog>;
}
