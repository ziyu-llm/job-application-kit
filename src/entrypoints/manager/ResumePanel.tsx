import { useRef, useState, type ChangeEvent } from 'react';
import { FIELD_SECTION_LABELS, SHARED_FIELD_KEYS, fieldId, type Lang, type Profile, type ProfileField } from '../../contracts';
import { deleteResume, fieldProblems, fieldLabels } from './model';
import { LONG_FIELDS, RESUME_SECTIONS, ResumeEntryContent, ResumeSections, SECTION_FIELD_ROWS, resumeEntries, type ResumeEntry } from './ResumePaper';

const fieldName = (section: ProfileField['section'], key: string) => section === 'project' && key === 'name' ? '项目名称' : fieldLabels[key] ?? key;
const missingKeys = (entry: ResumeEntry) => SECTION_FIELD_ROWS[entry.section].flat().filter(key => !entry.fields.some(field => field.key === key && field.value.trim()));

export function resumeGaps(profile: Profile, lang: Lang) {
  const entries = resumeEntries(profile, lang);
  return entries.reduce((total, entry) => total + missingKeys(entry).length, 0) + RESUME_SECTIONS.filter(section => !entries.some(entry => entry.section === section)).length;
}

interface Props {
  profile: Profile;
  lang: Lang;
  hasApiKey: boolean;
  progress: string | null;
  splitError?: string;
  onLang: (lang: Lang) => void;
  onChange: (profile: Profile) => void;
  onField: (field: ProfileField, patch: Partial<ProfileField>) => void;
  onUpload: (file: File) => void;
  onPaste: (text: string) => void;
  onSplit: () => void;
}

export function ResumePanel({ profile, lang, hasApiKey, progress, splitError, onLang, onChange, onField, onUpload, onPaste, onSplit }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const [paste, setPaste] = useState('');
  const [pasteError, setPasteError] = useState('');
  const [selected, setSelected] = useState<string>();
  const entries = resumeEntries(profile, lang);
  const [extraKey, setExtraKey] = useState<string>();
  const resume = profile.resumes[lang];
  const language = lang === 'zh' ? '中文' : '英文';
  const retry = () => { setSelected(undefined); onSplit(); };
  const tabs = <div className="seg" role="tablist" aria-label="简历语言">
    {(['zh', 'en'] as const).map(item => <button type="button" role="tab" key={item} aria-selected={lang === item} className={lang === item ? 'on' : ''} onClick={() => { onLang(item); setSelected(undefined); setPaste(''); setPasteError(''); }}>{item === 'zh' ? '中文版' : '英文版'}</button>)}
  </div>;

  return <section aria-label="简历与字段" className="resume-panel">
    <header className="page-head"><h1>简历</h1><p className="mg-lead">从你导入的简历里拆出来的。点纸上任意一块就能改。</p></header>
    {!hasApiKey && <p className="note">请先保存 API key，导入后才能自动拆字段。</p>}
    <span className="sr-only" role="status">{progress}</span>
    <input className="file-input" aria-label={`上传${language} Word / PDF`} ref={picker} type="file" accept=".docx,.pdf" onChange={event => {
      const file = event.target.files?.[0];
      if (file) { setSelected(undefined); onUpload(file); }
      event.target.value = '';
    }} />
    {!resume ? <div className="paper drop resume-card">
      {tabs}
      <h3>还没导入{language}简历</h3><p>选择 Word 或 PDF，也可以粘贴文字。导入后会自动拆字段，请逐项核对。</p>
      <button type="button" onClick={() => picker.current?.click()}>{progress ?? '选择简历文件'}</button>
      <details className="paste"><summary>粘贴简历文字</summary><label className="cell"><span>粘贴{language}原文</span><textarea aria-label={`粘贴${language}原文`} value={paste} onChange={event => setPaste(event.target.value)} /></label>
        <button type="button" className="secondary sm" onClick={() => {
          if (!paste.trim()) { setPasteError('请先粘贴简历文字。'); return; }
          onPaste(paste);
          setPaste(''); setPasteError('');
        }}>{progress === '正在拆字段…' ? progress : '使用这份原文'}</button>{pasteError && <p role="alert" className="error">{pasteError}</p>}
      </details><p className="caption">尚未导入原文</p>
    </div> : <div className="paper-layout">
      <aside className="paper-rail resume-rail" aria-label="简历段落和导入管理">
        <div className="resume-rail-actions">{tabs}</div>
        <div className="resume-rail-notes">
          <h2 className="rail-title">这张纸上有</h2>
          <ul className="rail-list">{RESUME_SECTIONS.map(section => {
            const items = entries.filter(item => item.section === section);
            const gaps = [...new Set(items.flatMap(missingKeys))].map(key => fieldName(section, key));
            return <li key={section}><span>{FIELD_SECTION_LABELS[section]}</span><small>{!items.length ? '空着' : gaps.length ? `空着：${gaps.join('、')}` : section === 'award' ? `${items[0]?.fields.length} 条` : section === 'basic' || section === 'skill' ? '齐了' : `${items.length} 段`}</small></li>;
          })}</ul>
          <p className="caption">空着的是简历里没写的，不补也可以。这是你的资料，不是简历最后的排版。</p>
        </div>
        <button type="button" className="secondary resume-reimport" onClick={() => picker.current?.click()}>{progress ?? '重新导入简历'}</button>
        <details className="resume-card resume-record" key={resume.importedAt}>
          <summary>导入记录</summary>
          <div className="import-meta"><b>{resume.fileName ?? '粘贴文字'}</b><span className="caption">导入于 <time dateTime={resume.importedAt}>{new Date(resume.importedAt).toLocaleString('zh-CN', { hour12: false })}</time></span>
            <div className="btns"><button type="button" className="secondary sm" onClick={retry}>{progress ?? '重新拆字段'}</button><button type="button" className="link" onClick={() => {
              if (window.confirm(`删除${language}简历会同时删除从它拆出的${language}字段，确定吗？`)) { setSelected(undefined); onChange(deleteResume(profile, lang)); }
            }}>删除</button></div>
            {resume.warnings.map((warning, index) => <p className="warning" key={index}>{warning}</p>)}
            <details><summary>核对简历原文</summary><pre>{resume.text}</pre></details>
          </div>
        </details>
      </aside>
      <article className="paper resume-sheet" aria-label="简历纸">
        {(!entries.length || splitError) && <div className="note">
          {progress ? <p>{progress}</p> : <>
            <p>{splitError ? '简历原文已保留，拆字段失败。' : '还没有字段。'}</p>
            {splitError && <p role="alert" className="error">{splitError}</p>}
            <div className="btns"><button type="button" className="secondary sm" onClick={retry}>重新拆字段</button></div>
          </>}
        </div>}
        {!entries.length && <div className="revision-text">{resume.text}</div>}
        <ResumeSections entries={entries} renderEntry={item => selected === item.key
          ? <ResumeEditBlock entry={item} profile={profile} lang={lang} extraKey={extraKey} onField={onField} onDone={() => setSelected(undefined)} />
          : <ResumeReadBlock item={item} onEdit={key => { setSelected(item.key); setExtraKey(key); }} />} />
      </article>
    </div>}
  </section>;
}

function ResumeEditBlock({ entry, profile, lang, extraKey, onField, onDone }: {
  entry: ResumeEntry; profile: Profile; lang: Lang; extraKey?: string; onField: Props['onField']; onDone: () => void;
}) {
  const [focusedId, setFocusedId] = useState<string>();
  const extraLang = extraKey && SHARED_FIELD_KEYS.includes(extraKey) ? 'shared' : lang;
  const extraField: ProfileField | undefined = extraKey && !entry.fields.some(field => field.key === extraKey)
    ? { id: fieldId(extraLang, entry.section, entry.index, extraKey), lang: extraLang, section: entry.section, index: entry.index, key: extraKey, value: '', quote: '' } : undefined;
  const fields = extraField ? [...entry.fields, extraField] : entry.fields;
  const isAward = entry.section === 'award';
  const rows = isAward ? fields.map(field => [field])
    : SECTION_FIELD_ROWS[entry.section].map(keys => keys.flatMap(key => fields.filter(field => field.key === key)));
  const focused = fields.find(field => field.id === focusedId);
  const labelFor = (field: ProfileField) => isAward ? `奖项 ${fields.indexOf(field) + 1}` : fieldName(field.section, field.key);
  const sharedLabels = fields.filter(field => field.lang === 'shared').map(labelFor);

  return <div className="detail resume-editor" aria-label="当前段落字段">
    <h3>{entry.title}</h3><div className="grid two">{rows.flatMap(row => row.map(field => {
      const problems = field.userEdited || !field.value ? [] : fieldProblems(profile, field);
      const control = {
        id: `field-${field.id}`, 'aria-label': labelFor(field), value: field.value, autoFocus: extraKey === field.key,
        onFocus: () => setFocusedId(field.id),
        onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onField(field, { value: event.target.value }),
      };
      return <div key={field.id} className={`field-card cell${row.length === 1 ? ' wide' : ''}${problems.length ? ' flagged' : ''}`}>
        {!isAward && <label htmlFor={control.id}><span>{labelFor(field)}</span></label>}
        {LONG_FIELDS.has(field.key) ? <textarea {...control} rows={Math.min(6, field.value.split('\n').length + 1)} /> : <input {...control} />}
        {field.userEdited && <small>你改过，以你为准</small>}
        {problems.map(problem => <p className="error" key={problem}>{problem}</p>)}
      </div>;
    }))}</div>
    {sharedLabels.length > 0 && <p className="caption resume-shared-note">中英共用：{sharedLabels.join('、')}</p>}
    <div className="quote" aria-live="polite">{focused ? focused.quote
      ? <><span>「{labelFor(focused)}」这一格来自简历原文：</span><blockquote>{focused.quote}</blockquote></>
      : '这一格由你自己填写。'
      : '点进任意一格，这里会显示它是从简历原文的哪一句拆出来的。'}</div>
    <button type="button" className="sm" onClick={onDone}>好了</button>
  </div>;
}

function ResumeReadBlock({ item, onEdit }: { item: ResumeEntry; onEdit: (key?: string) => void }) {
  return <div className="resume-entry">
    <button type="button" className="resume-read" aria-label={`编辑${item.title}`} onClick={() => onEdit()}>
      <ResumeEntryContent entry={item} />
      {item.fields.some(field => field.userEdited) && <span className="caption resume-prose">你改过，以你为准</span>}
      <span className="read-edit" aria-hidden="true">改</span>
    </button>
    <div className="resume-blanks">{missingKeys(item).map(key => <button key={key} type="button" className="dashed" onClick={() => onEdit(key)}>＋ {fieldName(item.section, key)}</button>)}</div>
  </div>;
}
