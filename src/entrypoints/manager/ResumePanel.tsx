import { useRef, useState, type ChangeEvent } from 'react';
import { entriesIn, notRecognized, manualFields, fieldId, isSharedField, legacyView, linkKind, type Lang, type ManagerRoute, type Profile, type ProfileField } from '../../contracts';
import { Dialog } from '../../ui/Dialog';
import { Problem } from './problem';
import { deleteResume, fieldProblems, fieldLabels } from './model';
import { LONG_FIELDS, ResumeEntryContent, ResumeSections, SECTION_FIELD_ROWS, resumeEntries, type ResumeEntry } from './ResumePaper';

const NAMES: Partial<Record<string, string>> = { 'project.name': '项目名称', 'language.name': '语言', 'link.name': '名称', 'award.date': '获得时间' };
const fieldName = (section: ProfileField['section'], key: string) => NAMES[`${section}.${key}`] ?? fieldLabels[key] ?? key;
/** GitHub、个人网站照旧放在基本信息里；LinkedIn 在「网申常用资料」里改。别的链接单独一段 */
function paperView(saved: Profile): Profile {
  const view = legacyView(saved); const seen = new Set<string>(); const hidden = new Set<number>();
  for (const { index, fields } of entriesIn(view.fields, 'link')) {
    const of = (key: string) => fields.find(field => field.key === key)?.value ?? ''; const kind = linkKind(of('name'), of('url'));
    if (kind !== 'other' && !seen.has(kind)) { seen.add(kind); hidden.add(index); }
  }
  return { ...view, fields: view.fields.filter(field => field.section !== 'link' || !hidden.has(field.index)) };
}
const missingKeys = (entry: ResumeEntry) => SECTION_FIELD_ROWS[entry.section].flat().filter(key => !entry.fields.some(field => field.key === key && field.value.trim()));

interface Props {
  profile: Profile;
  lang: Lang;
  progress: string | null;
  splitError?: string;
  navigate: (route: ManagerRoute) => void;
  onChange: (profile: Profile) => void;
  onField: (field: ProfileField, patch: Partial<ProfileField>) => void;
  onUpload: (file: File) => void;
  /** 换上来的简历文字变了，问要不要重新识别 */
  changed: boolean;
  onReread: () => void;
  onKeep: () => void;
  onPaste: (text: string) => void;
  onSplit: () => void;
}

/** 导入那一天，写成 12-02 */
const shortDay = (at: string) => { const day = new Date(at); return Number.isNaN(day.getTime()) ? '' : `${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')} 导入，`; };

export function ResumePanel({ profile: saved, lang, progress, splitError, navigate, onChange, onField, onUpload, changed, onReread, onKeep, onPaste, onSplit }: Props) {
  const profile = paperView(saved);
  const picker = useRef<HTMLInputElement>(null);
  const [paste, setPaste] = useState('');
  const [pasteError, setPasteError] = useState('');
  const [selected, setSelected] = useState<string>();
  const [dialog, setDialog] = useState<'text' | 'delete' | 'retry'>();
  const entries = resumeEntries(profile, lang);
  const [extraKey, setExtraKey] = useState<string>();
  const resume = profile.resumes[lang];
  const recognized = !notRecognized(saved, lang);
  const language = lang === 'zh' ? '中文' : '英文';
  /** 重新识别会换掉的手动修改，有的话先确认 */
  const manual = new Set(manualFields(saved.fields).map(field => field.id));
  const edited = saved.fields.filter(field => field.userEdited && !manual.has(field.id) && (field.lang === lang || field.lang === 'shared')).length;
  const split = () => { setDialog(undefined); setSelected(undefined); onSplit(); };
  const retry = () => edited ? setDialog('retry') : split();
  const bar = progress && <div className="pbar run" aria-hidden="true"><i /></div>;

  return <section aria-label="简历" className="resume-panel">
    <span className="sr-only" role="status">{progress}</span>
    <input hidden aria-label={`上传${language} Word / PDF`} ref={picker} type="file" accept=".docx,.pdf" onChange={event => {
      const file = event.target.files?.[0];
      if (file) { setSelected(undefined); onUpload(file); }
      event.target.value = '';
    }} />
    {!resume ? <div className="sheet drop"><h3>尚未导入{language}简历</h3><p className="sub">支持 Word、PDF 或粘贴文字，导入后自动识别内容</p>
      <button type="button" className="btn pri big2 resume-pick" onClick={() => picker.current?.click()}>{progress ?? '选择简历文件'}</button>{bar}
      <details><summary className="lnk">粘贴文字</summary><label className="fd"><span>{language}简历全文</span><textarea aria-label={`粘贴${language}原文`} rows={10} value={paste} onChange={event => setPaste(event.target.value)} /></label>
        {pasteError && <p role="alert" className="fail">{pasteError}</p>}
        <button type="button" className="btn" onClick={() => {
          if (!paste.trim()) { setPasteError('请先粘贴简历文字。'); return; }
          onPaste(paste);
          setPaste(''); setPasteError('');
        }}>使用这份文字</button>
      </details>
    </div> : <div className="grid">
      <section className="tile filec" aria-label="简历文件"><h3>简历文件</h3><b>{resume.file?.name ?? resume.fileName ?? '粘贴的文字'}</b>
        <p className="sub"><time dateTime={resume.importedAt}>{shortDay(resume.importedAt)}</time>已识别 {entries.reduce((total, entry) => total + entry.fields.length, 0)} 项内容</p>
        {!resume.file && <p className="sub">未保存文件，选择后网申时自动上传。</p>}
        {resume.warnings.map((warning, index) => <p className="warn" key={index}>{warning}</p>)}
        {changed ? <div className="ask" role="group" aria-label="简历内容有变化"><p>文件已更换，简历内容有变化。重新识别将替换手动修改过的内容。</p>
          <div className="acts"><button type="button" className="btn pri" onClick={() => { setSelected(undefined); onReread(); }}>{progress ?? '重新识别'}</button>{!progress && <button type="button" className="btn" onClick={onKeep}>保留现有内容</button>}</div></div>
          : <div className="acts"><button type="button" className="btn resume-pick" onClick={() => picker.current?.click()}>{progress ?? (resume.file ? '更换简历' : '选择简历文件')}</button><button type="button" className="btn" onClick={() => setDialog('text')}>核对简历原文</button></div>}
        {bar}
        {!changed && <div className="acts more"><button type="button" className="lnk" onClick={retry}>重新识别简历</button><button type="button" className="lnk" onClick={() => setDialog('delete')}>删除简历</button></div>}
      </section>
      <article className="cv resume-sheet" aria-label="简历内容">
        {(!recognized || splitError) && <div className="state">
          {progress ? <p>{progress}</p> : <><p>{splitError ? '简历原文已保留，内容识别失败。' : '尚未识别出内容。'}</p>
            {splitError && <Problem text={splitError} navigate={navigate} />}
            <button type="button" className="btn" onClick={retry}>重新识别简历</button></>}
        </div>}
        {!recognized && <div className="raw">{resume.text}</div>}
        <ResumeSections entries={entries} renderEntry={item => selected === item.key
          ? <ResumeEditBlock entry={item} profile={profile} lang={lang} extraKey={extraKey} onField={onField} onDone={() => setSelected(undefined)} />
          : <ResumeReadBlock item={item} onEdit={key => { setSelected(item.key); setExtraKey(key); }} />} />
      </article>
    </div>}
    {resume && dialog === 'text' && <Dialog title="核对简历原文" wide onClose={() => setDialog(undefined)}><pre>{resume.text}</pre></Dialog>}
    {resume && dialog === 'retry' && <Dialog title="重新识别简历" onClose={() => setDialog(undefined)}><p className="sub">识别完成后，{edited} 处手动修改将被替换，无法恢复。</p>
      <div className="acts"><button type="button" className="btn big2" onClick={() => setDialog(undefined)}>取消</button><button type="button" className="btn pri big2" onClick={split}>确认重新识别</button></div></Dialog>}
    {resume && dialog === 'delete' && <Dialog title={`删除${language}简历`} onClose={() => setDialog(undefined)}><p className="sub">将同时删除简历文件和识别出的{language}内容，包括手动修改过的。删除后无法恢复。</p>
      <div className="acts"><button type="button" className="btn big2" onClick={() => setDialog(undefined)}>取消</button><button type="button" className="btn pri big2" onClick={() => { setDialog(undefined); setSelected(undefined); onChange(deleteResume(saved, lang)); }}>确认删除</button></div></Dialog>}
  </section>;
}

function ResumeEditBlock({ entry, profile, lang, extraKey, onField, onDone }: {
  entry: ResumeEntry; profile: Profile; lang: Lang; extraKey?: string; onField: Props['onField']; onDone: () => void;
}) {
  const [focusedId, setFocusedId] = useState<string>();
  const extraLang = extraKey && isSharedField(entry.section, extraKey) ? 'shared' : lang;
  /** 手动加的一条：补的空项也算在这一条里 */
  const tag = entry.fields.find(field => field.entry)?.entry;
  const extraField: ProfileField | undefined = extraKey && !entry.fields.some(field => field.key === extraKey)
    ? { ...(tag ? { id: `${extraLang}.${entry.section}.${tag}.${extraKey}`, entry: tag } : { id: fieldId(extraLang, entry.section, entry.index, extraKey) }), lang: extraLang, section: entry.section, index: entry.index, key: extraKey, value: '', quote: '' } : undefined;
  const fields = extraField ? [...entry.fields, extraField] : entry.fields;
  const isAward = entry.section === 'award';
  const rows = isAward ? fields.map(field => [field])
    : SECTION_FIELD_ROWS[entry.section].map(keys => keys.flatMap(key => fields.filter(field => field.key === key)));
  const focused = fields.find(field => field.id === focusedId);
  const awards = fields.filter(field => field.key === 'award');
  const labelFor = (field: ProfileField) => isAward && field.key === 'award' ? `证书或奖项 ${awards.indexOf(field) + 1}` : fieldName(field.section, field.key);
  const sharedLabels = fields.filter(field => field.lang === 'shared').map(labelFor);

  return <div className="detail resume-editor" aria-label="当前段落内容">
    <h3>{entry.title}</h3><div className="fds two">{rows.flatMap(row => row.map(field => {
      const problems = field.userEdited || !field.value ? [] : fieldProblems(profile, field);
      const control = {
        id: `field-${field.id}`, 'aria-label': labelFor(field), value: field.value, autoFocus: extraKey === field.key,
        onFocus: () => setFocusedId(field.id),
        onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onField(field, { value: event.target.value }),
      };
      return <div key={field.id} className={`field-card fd${row.length === 1 ? ' wide' : ''}`}>
        {field.key !== 'award' && <label htmlFor={control.id}>{labelFor(field)}</label>}
        {LONG_FIELDS.has(field.key) ? <textarea {...control} rows={Math.min(6, field.value.split('\n').length + 1)} /> : <input {...control} />}
        {field.userEdited && <small>已手动修改</small>}
        {problems.map(problem => <p className="fail" key={problem}>{problem}</p>)}
      </div>;
    }))}</div>
    {sharedLabels.length > 0 && <p className="sub resume-shared-note">中英共用：{sharedLabels.join('、')}</p>}
    <div className="quote" aria-live="polite">{focused ? focused.quote
      ? <><span>「{labelFor(focused)}」来自简历原文：</span><blockquote>{focused.quote}</blockquote></>
      : '由你手动填写。'
      : '选中任意一项，可查看它在简历原文中的出处。'}</div>
    <button type="button" className="btn pri" onClick={onDone}>完成</button>
  </div>;
}

function ResumeReadBlock({ item, onEdit }: { item: ResumeEntry; onEdit: (key?: string) => void }) {
  return <div className="resume-entry">
    <button type="button" className="resume-read" aria-label={`编辑${item.title}`} onClick={() => onEdit()}>
      <ResumeEntryContent entry={item} />
      {item.fields.some(field => field.userEdited) && <span className="edited">已手动修改</span>}
    </button>
    <div className="resume-blanks">{missingKeys(item).map(key => <button key={key} type="button" onClick={() => onEdit(key)}>＋ {fieldName(item.section, key)}</button>)}</div>
  </div>;
}
