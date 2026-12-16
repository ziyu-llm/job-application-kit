import { COUNTRY_OPTIONS, FORM_INFO_LABELS, JOB_SOURCE_OPTIONS, LANGUAGE_LEVEL_OPTIONS, RELOCATE_OPTIONS, SPONSORSHIP_OPTIONS, TRANSFER_OPTIONS, US_WORK_AUTH_OPTIONS, WORKED_BEFORE_OPTIONS, type FormInfo, type FormInfoKey } from '../../contracts';

export const FORM_GROUPS: readonly { title: string; keys: readonly FormInfoKey[] }[] = [
  { title: '个人信息', keys: ['firstName', 'lastName', 'gender', 'birthDate', 'politicalStatus', 'ethnicity'] },
  { title: '籍贯户口', keys: ['nativePlace', 'hukou'] },
  { title: '现居地址', keys: ['country', 'province', 'address', 'postalCode'] },
  { title: '求职意向', keys: ['expectedRole', 'expectedCity', 'expectedSalary', 'availableFrom', 'internDaysPerWeek', 'jobSource', 'workedBefore', 'relatives', 'acceptTransfer', 'relocate'] },
  { title: '美国工作许可', keys: ['usWorkAuth', 'usSponsorship'] },
  { title: '语言和成绩', keys: ['language', 'languageLevel', 'languageScores', 'gradeRank'] },
  { title: '紧急联系人', keys: ['emergencyContactName', 'emergencyContactPhone'] },
  { title: '链接', keys: ['linkedin'] },
];
export const POLITICAL_OPTIONS = ['中共党员', '中共预备党员', '共青团员', '群众', '其他'] as const;
const OPTIONS: Partial<Record<FormInfoKey, readonly string[]>> = { gender: ['女', '男', '不填'], politicalStatus: POLITICAL_OPTIONS, country: COUNTRY_OPTIONS, jobSource: JOB_SOURCE_OPTIONS, workedBefore: WORKED_BEFORE_OPTIONS, relatives: WORKED_BEFORE_OPTIONS, acceptTransfer: TRANSFER_OPTIONS, usWorkAuth: US_WORK_AUTH_OPTIONS, usSponsorship: SPONSORSHIP_OPTIONS, relocate: RELOCATE_OPTIONS, languageLevel: LANGUAGE_LEVEL_OPTIONS };
const DATE_KEYS: Partial<Record<FormInfoKey, { type: 'date' | 'month'; format: RegExp; hint: string }>> = {
  birthDate: { type: 'date', format: /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, hint: '请补到哪一天，例如 2003-05-12，有的表要填' },
  availableFrom: { type: 'month', format: /^\d{4}-(0[1-9]|1[0-2])$/, hint: '旧格式，建议重选' },
};

export function FormInfoPanel({ value = {}, onChange }: { value?: FormInfo; onChange: (value: FormInfo) => void }) {
  function edit(key: FormInfoKey, text: string) {
    const next = { ...value };
    if (text.trim()) next[key] = text; else delete next[key];
    onChange(next);
  }
  return <section aria-label="网申常用资料" id="me-form"><h2>网申常用资料<span className="sub">中英文网申共用，请勿填写身份证号</span></h2>
    <div className="sheet">{FORM_GROUPS.map(group => <div className="fg" role="group" aria-label={group.title} key={group.title}><h3>{group.title}</h3><div className="fds">
      {group.keys.map(key => {
        const meta = FORM_INFO_LABELS[key];
        const text = value[key] ?? '';
        const options = OPTIONS[key];
        const date = DATE_KEYS[key];
        // Do not pass historical free text into a date input: browsers silently blank invalid values.
        const legacyDate = !!date && text !== '' && !date.format.test(text);
        const control = { 'aria-label': meta.label, 'data-form-key': key, className: text ? undefined : 'nil', value: text };
        return <label key={key} className="fd"><span>{meta.label}</span>
          {options ? <select {...control} onChange={event => edit(key, event.target.value)}>
            <option value="">未填写</option>{text && !options.includes(text) && <option value={text}>{text}</option>}{options.map(option => <option value={option} key={option}>{option}</option>)}
          </select> : <input {...control} type={date && !legacyDate ? date.type : 'text'} placeholder={meta.placeholder || '未填写'} onChange={event => edit(key, event.target.value)} />}
          {!text && (key === 'firstName' || key === 'lastName') && <small>{meta.placeholder}</small>}
          {legacyDate && <small className="warn">{date.hint}</small>}
        </label>;
      })}</div></div>)}</div>
  </section>;
}
