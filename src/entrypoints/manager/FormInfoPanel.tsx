// 网申常用资料：哪几项、分几组、每项怎么填。外语在「语言」里，领英在「链接」里，不在这儿重复
import { COUNTRY_OPTIONS, FORM_INFO_LABELS, RELOCATE_OPTIONS, SPONSORSHIP_OPTIONS, TRANSFER_OPTIONS, US_WORK_AUTH_OPTIONS, type FormInfo, type FormInfoKey, type Lang } from '../../contracts';

export const FORM_GROUPS: readonly { title: string; keys: readonly FormInfoKey[] }[] = [
  { title: '个人信息', keys: ['firstName', 'lastName', 'gender', 'birthDate', 'politicalStatus', 'ethnicity', 'nativePlace', 'hukou'] },
  { title: '现居地址', keys: ['country', 'province', 'address', 'postalCode'] },
  { title: '求职意向', keys: ['expectedRole', 'expectedCity', 'expectedSalary', 'availableFrom', 'internDaysPerWeek', 'acceptTransfer', 'relocate'] },
  { title: '美国工作许可', keys: ['usWorkAuth', 'usSponsorship'] },
  { title: '其他', keys: ['gradeRank', 'emergencyContactName', 'emergencyContactPhone'] },
];
/** 只有中文网申才问的 */
const ZH_ONLY: ReadonlySet<FormInfoKey> = new Set<FormInfoKey>(['politicalStatus', 'ethnicity', 'nativePlace', 'hukou', 'acceptTransfer']);
export const infoGroups = (lang: Lang) => FORM_GROUPS.map(group => ({ ...group, keys: group.keys.filter(key => lang === 'zh' || !ZH_ONLY.has(key)) }));
export const infoKeys = (lang: Lang) => infoGroups(lang).flatMap(group => group.keys);

export const POLITICAL_OPTIONS = ['中共党员', '中共预备党员', '共青团员', '群众', '其他'] as const;
const OPTIONS: Partial<Record<FormInfoKey, readonly string[]>> = { gender: ['女', '男', '不填'], politicalStatus: POLITICAL_OPTIONS, country: COUNTRY_OPTIONS, acceptTransfer: TRANSFER_OPTIONS, usWorkAuth: US_WORK_AUTH_OPTIONS, usSponsorship: SPONSORSHIP_OPTIONS, relocate: RELOCATE_OPTIONS };
const DATE_KEYS: Partial<Record<FormInfoKey, { type: 'date' | 'month'; format: RegExp; hint: string }>> = {
  birthDate: { type: 'date', format: /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, hint: '请补到哪一天，例如 2003-05-12，有的表要填' },
  availableFrom: { type: 'month', format: /^\d{4}-(0[1-9]|1[0-2])$/, hint: '旧格式，建议重选' },
};

export function FormInfoFields({ lang, value, onChange }: { lang: Lang; value: FormInfo; onChange: (key: FormInfoKey, text: string) => void }) {
  return infoGroups(lang).map(group => <div className="fgr" role="group" aria-label={group.title} key={group.title}><h4>{group.title}</h4>
    {group.keys.map(key => {
      const meta = FORM_INFO_LABELS[key]; const text = value[key] ?? ''; const options = OPTIONS[key]; const date = DATE_KEYS[key];
      // 日期框放不下以前随手写的文字，放进去浏览器会悄悄清空，所以照旧用文字框
      const legacyDate = !!date && text !== '' && !date.format.test(text);
      const control = { 'aria-label': meta.label, 'data-form-key': key, value: text };
      return <label key={key} className="fd"><span>{meta.label}</span>
        {options ? <select {...control} onChange={event => onChange(key, event.target.value)}>
          <option value="">未填写</option>{text && !options.includes(text) && <option value={text}>{text}</option>}{options.map(option => <option value={option} key={option}>{option}</option>)}
        </select> : <input {...control} type={date && !legacyDate ? date.type : 'text'} placeholder={meta.placeholder} onChange={event => onChange(key, event.target.value)} />}
        {legacyDate && <small className="warn">{date.hint}</small>}
      </label>;
    })}</div>);
}
