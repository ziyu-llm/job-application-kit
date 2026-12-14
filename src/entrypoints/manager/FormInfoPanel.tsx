import { useRef, useState } from 'react';
import { COUNTRY_OPTIONS, FORM_INFO_KEYS, FORM_INFO_LABELS, JOB_SOURCE_OPTIONS, LANGUAGE_LEVEL_OPTIONS, TRANSFER_OPTIONS, WORKED_BEFORE_OPTIONS, type FormInfo, type FormInfoKey } from '../../contracts';

export const FORM_GROUPS: readonly { title: string; keys: readonly FormInfoKey[] }[] = [
  { title: '个人信息', keys: ['firstName', 'lastName', 'gender', 'birthDate', 'politicalStatus', 'ethnicity'] },
  { title: '籍贯户口', keys: ['nativePlace', 'hukou'] },
  { title: '现居地址', keys: ['country', 'province', 'address', 'postalCode'] },
  { title: '求职意向', keys: ['expectedRole', 'expectedCity', 'expectedSalary', 'availableFrom', 'internDaysPerWeek', 'jobSource', 'workedBefore', 'relatives', 'acceptTransfer'] },
  { title: '语言和成绩', keys: ['language', 'languageLevel', 'languageScores', 'gradeRank'] },
  { title: '紧急联系人', keys: ['emergencyContactName', 'emergencyContactPhone'] },
  { title: '链接', keys: ['linkedin'] },
];
export const POLITICAL_OPTIONS = ['中共党员', '中共预备党员', '共青团员', '群众', '其他'] as const;
const OPTIONS: Partial<Record<FormInfoKey, readonly string[]>> = { gender: ['女', '男', '不填'], politicalStatus: POLITICAL_OPTIONS, country: COUNTRY_OPTIONS, jobSource: JOB_SOURCE_OPTIONS, workedBefore: WORKED_BEFORE_OPTIONS, relatives: WORKED_BEFORE_OPTIONS, acceptTransfer: TRANSFER_OPTIONS, languageLevel: LANGUAGE_LEVEL_OPTIONS };
const DATE_KEYS: Partial<Record<FormInfoKey, { type: 'date' | 'month'; format: RegExp; hint: string }>> = {
  birthDate: { type: 'date', format: /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, hint: '请补到哪一天，例如 2003-05-12，有的表要填' },
  availableFrom: { type: 'month', format: /^\d{4}-(0[1-9]|1[0-2])$/, hint: '旧格式，建议重选' },
};

export function FormInfoPanel({ value = {}, onChange }: { value?: FormInfo; onChange: (value: FormInfo) => void }) {
  const [open, setOpen] = useState<string>();
  const sections = useRef(new Map<string, HTMLElement>());
  const missing = FORM_INFO_KEYS.filter(key => !value[key]?.trim());
  const filled = FORM_INFO_KEYS.length - missing.length;
  function edit(key: FormInfoKey, text: string) {
    const next = { ...value };
    if (text.trim()) next[key] = text; else delete next[key];
    onChange(next);
  }
  return <section aria-label="网申常用资料" className="profile-section">
    <header className="page-head"><h1>网申常用资料</h1><p className="mg-lead">网申表常问、简历里通常没有的信息。点击分组即可编辑。</p></header>
    <div className="paper-layout">
    <aside className="paper-rail form-rail" aria-label="填写进度">
      <p className="form-count"><strong>{filled}</strong> / {FORM_INFO_KEYS.length}</p>
      <progress value={filled} max={FORM_INFO_KEYS.length} aria-label="填写进度" />
      <h2 className="rail-title">{missing.length ? '未填写' : '常用资料已填齐'}</h2>
      <ul className="rail-list">{missing.map(key => {
        const group = FORM_GROUPS.find(item => item.keys.includes(key))!;
        return <li key={key}><button type="button" className="rail-jump" onClick={() => { setOpen(group.title); sections.current.get(group.title)?.scrollIntoView?.({ block: 'nearest' }); }}><span>{FORM_INFO_LABELS[key].label}</span><small>{group.title}</small></button></li>;
      })}</ul>
      <p className="caption">请勿填写身份证号。</p>
    </aside>
    <div className="paper form-groups">{FORM_GROUPS.map(group => <section className="form-group" role="group" aria-label={group.title} key={group.title}
      ref={element => { if (element) sections.current.set(group.title, element); else sections.current.delete(group.title); }}>
      <div className="form-group-title"><h2>{group.title}</h2>{open === group.title && <button type="button" className="link" onClick={() => setOpen(undefined)}>好了</button>}</div>
      {open !== group.title ? <button type="button" className="form-read grid three" aria-label={`编辑${group.title}`} onClick={() => setOpen(group.title)}>
        {group.keys.map(key => <span className="form-read-item" key={key}><small>{FORM_INFO_LABELS[key].label}</small>{value[key]?.trim() ? <span>{value[key]}</span> : <span className="dashed">＋ 填上</span>}</span>)}
      </button> : <div className="grid three form-edit">
      {group.keys.map(key => {
        const meta = FORM_INFO_LABELS[key];
        const text = value[key] ?? '';
        const options = OPTIONS[key];
        const date = DATE_KEYS[key];
        // Do not pass historical free text into a date input: browsers silently blank invalid values.
        const legacyDate = !!date && text !== '' && !date.format.test(text);
        return <label key={key} className="cell"><span>{meta.label}</span>
          {options ? <select aria-label={meta.label} data-form-key={key} value={text} onChange={event => edit(key, event.target.value)}>
            <option value="">请选择</option>{text && !options.includes(text) && <option value={text}>{text}</option>}{options.map(option => <option value={option} key={option}>{option}</option>)}
          </select> : <input aria-label={meta.label} data-form-key={key} type={date && !legacyDate ? date.type : 'text'} value={text} placeholder={meta.placeholder} onChange={event => edit(key, event.target.value)} />}
          {(key === 'firstName' || key === 'lastName') && <small>{meta.placeholder}</small>}
          {legacyDate && <small className="legacy-format">{date.hint}</small>}
        </label>;
      })}
    </div>}</section>)}</div>
    </div>
  </section>;
}
