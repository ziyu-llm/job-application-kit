// 我的资料里的弹窗：每一类一份表单，填完点保存才存
import { useState, type ReactNode } from 'react';
import { addEntry, LANGUAGE_LEVEL_OPTIONS, normalizeProfile, saveEntry, THOUGHT_TOPICS, type DeepNote, type Entry, type FieldSection, type FormInfo, type FormInfoKey, type Lang, type Profile, type ProfileThought, type ThoughtTopic, isSharedField } from '../../contracts';
import { FormDialog } from '../../ui/FormDialog';
import { Icon } from '../../ui/Icon';
import { FormInfoFields } from './FormInfoPanel';
import { parseTechStack } from './model';
import { mergeNoteItems } from '../../storage/merge-profile';

export type EntrySection = Exclude<FieldSection, 'basic'>;
interface FieldSpec { key: string; label: string; hint?: string; required?: boolean; /** 多行 */ long?: boolean; wide?: boolean; options?: readonly string[]; month?: boolean }
export const SECTIONS: Record<EntrySection, { title: string; add: string; fields: readonly FieldSpec[] }> = {
  intro: { title: '个人简介', add: '添加个人简介', fields: [{ key: 'summary', label: '个人简介', long: true, hint: '选填，印在简历最前面' }] },
  education: { title: '教育经历', add: '添加教育经历', fields: [{ key: 'school', label: '学校', required: true }, { key: 'major', label: '专业' }, { key: 'degree', label: '学历', hint: '例如 硕士' }, { key: 'gpa', label: '绩点', hint: '例如 3.8/4.0' },
    { key: 'start', label: '开始时间', hint: '例如 2025.09', month: true }, { key: 'end', label: '结束时间', hint: '例如 2027.06', month: true }, { key: 'location', label: '地点', hint: '例如 北京' }, { key: 'courses', label: '主修课程', long: true }, { key: 'note', label: '补充说明', long: true, hint: '每行一句' }] },
  experience: { title: '实习 / 工作经历', add: '添加实习或工作', fields: [{ key: 'company', label: '公司', required: true }, { key: 'title', label: '职位' },
    { key: 'start', label: '开始时间', hint: '例如 2026.06', month: true }, { key: 'end', label: '结束时间', hint: '例如 2026.09，或至今', month: true }, { key: 'location', label: '地点', hint: '例如 上海' }, { key: 'description', label: '工作内容', long: true, hint: '每行一句' }] },
  project: { title: '项目经历', add: '添加项目', fields: [{ key: 'name', label: '项目名称', required: true }, { key: 'role', label: '项目性质', hint: '例如 个人项目' },
    { key: 'start', label: '开始时间', hint: '例如 2026.03', month: true }, { key: 'end', label: '结束时间', hint: '例如 2026.05，或至今', month: true }, { key: 'link', label: '项目链接', wide: true, hint: 'https://' }, { key: 'description', label: '项目内容', long: true, hint: '每行一句' }] },
  skill: { title: '技能', add: '添加技能', fields: [{ key: 'skills', label: '技能', long: true, hint: '一行一类，例如 编程语言：Python、SQL' }] },
  award: { title: '证书和获奖', add: '添加证书或获奖', fields: [{ key: 'award', label: '名称', required: true, wide: true }, { key: 'issuer', label: '颁发单位' }, { key: 'date', label: '获得时间', hint: '例如 2026.06' }] },
  language: { title: '语言', add: '添加语言', fields: [{ key: 'name', label: '语言', hint: '例如 英语', required: true }, { key: 'level', label: '掌握程度', hint: '例如 熟练', options: LANGUAGE_LEVEL_OPTIONS }, { key: 'score', label: '成绩', wide: true, hint: '例如 雅思 7.5' }] },
  link: { title: '链接', add: '添加链接', fields: [{ key: 'name', label: '名称', hint: '例如 GitHub', options: ['GitHub', 'LinkedIn', '个人网站'] }, { key: 'url', label: '网址', hint: 'https://', required: true }] },
};
export const fieldLabel = (section: FieldSection, key: string): string =>
  section === 'basic' ? ({ name: '姓名', city: '所在城市', phone: '电话', email: '邮箱' } as Record<string, string>)[key] ?? key : SECTIONS[section].fields.find(field => field.key === key)?.label ?? key;

export type Save = (change: (latest: Profile) => Profile) => Promise<boolean>;
/** 正在填的是哪一张表。line：从「未识别的内容」里加进来的那一行，存好后从那里去掉 */
export type Editing =
  | { kind: 'entry'; section: EntrySection; entry?: Entry; /** 先填好的内容 */ draft?: Record<string, string>; line?: string }
  | { kind: 'basic' } | { kind: 'info' } | { kind: 'thought'; thought?: ProfileThought } | { kind: 'deep'; note?: DeepNote };
interface Props { lang: Lang; profile: Profile; save: Save; onSaved: () => void; onClose: () => void }

const changed = (before: Record<string, string>, now: Record<string, string>) => Object.fromEntries(Object.entries(now).filter(([key, value]) => value.trim() !== (before[key] ?? '').trim()));
const trimmed = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]));

export function ProfileDialog({ editing, ...props }: Props & { editing: Editing }) {
  return editing.kind === 'entry' ? <EntryDialog {...props} {...editing} /> : editing.kind === 'basic' ? <BasicDialog {...props} />
    : editing.kind === 'info' ? <InfoDialog {...props} /> : editing.kind === 'thought' ? <ThoughtDialog {...props} thought={editing.thought} /> : <DeepDialog {...props} note={editing.note} />;
}

function Field({ spec, value, onChange, focus }: { spec: FieldSpec; value: string; onChange: (text: string) => void; focus?: boolean }) {
  const control = { 'aria-label': spec.label, value, placeholder: spec.hint, required: spec.required, autoFocus: focus, onChange: (event: { target: { value: string } }) => onChange(event.target.value) };
  const list = spec.options && `options-${spec.key}`;
  return <label className={`fd${spec.long || spec.wide ? ' w2' : ''}`}><span>{spec.label}</span>
    {spec.long ? <textarea {...control} /> : <input {...control} list={list} autoComplete="off" />}
    {list && <datalist id={list}>{spec.options!.map(option => <option value={option} key={option} />)}</datalist>}
    {spec.month && /^\s*\d{4}\s*年?\s*$/.test(value) && <small className="warn">网申表通常要求填写月份，例如 {value.trim().slice(0, 4)}.09</small>}
  </label>;
}

function EntryDialog({ section, entry, draft, line, lang, save, onSaved, onClose }: Props & Extract<Editing, { kind: 'entry' }>) {
  const spec = SECTIONS[section];
  const [before] = useState(() => Object.fromEntries(spec.fields.map(({ key }) => [key, entry?.fields.find(field => field.key === key)?.value ?? ''])));
  const [values, setValues] = useState<Record<string, string>>(() => ({ ...before, ...draft }));
  const edits = changed(before, values);
  // 「每行一句」的几格留着用户自己的换行，只去掉首尾空白
  const onSave = async () => {
    const ok = !Object.keys(edits).length || await save(latest => {
      const next = entry ? saveEntry(latest, entry, lang, trimmed(edits)) : addEntry(latest, section, lang, trimmed(edits));
      return line === undefined ? next : withoutLine(next, lang, line);
    });
    if (ok) onSaved(); return ok;
  };
  return <FormDialog title={entry ? `修改${spec.title}` : spec.add} dirty={Object.keys(edits).length > 0} onSave={onSave} onClose={onClose}>
    {line !== undefined && <p className="src w2">简历原文：{line}</p>}
    {spec.fields.map((one, index) => <Field key={one.key} spec={one} value={values[one.key]!} focus={index === 0} onChange={text => setValues(now => ({ ...now, [one.key]: text }))} />)}
  </FormDialog>;
}
/** 从「未识别的内容」里去掉一行 */
export function withoutLine(profile: Profile, lang: Lang, line: string): Profile {
  const resume = profile.resumes[lang]; const at = resume?.unrecognized?.indexOf(line) ?? -1;
  return at < 0 ? profile : { ...profile, resumes: { ...profile.resumes, [lang]: { ...resume!, unrecognized: resume!.unrecognized!.toSpliced(at, 1) } } };
}

const BASIC: readonly FieldSpec[] = [{ key: 'name', label: '姓名', required: true }, { key: 'city', label: '所在城市' }, { key: 'phone', label: '电话' }, { key: 'email', label: '邮箱' }];
export const basicEntry = (profile: Profile, lang: Lang): Entry => ({ section: 'basic', index: 0, fields: normalizeProfile(profile).fields.filter(field => field.section === 'basic' && (field.lang === lang || field.lang === 'shared')) });
function BasicDialog({ lang, profile, save, onSaved, onClose }: Props) {
  const [before] = useState(() => { const { fields } = basicEntry(profile, lang); return Object.fromEntries(BASIC.map(({ key }) => [key, fields.find(field => field.key === key)?.value ?? ''])); });
  const [values, setValues] = useState(before); const edits = changed(before, values);
  // 姓名按语言各一份，电话邮箱共用：一格一格存，免得「没有这一条」时整条重加
  const onSave = async () => { const ok = !Object.keys(edits).length || await save(latest => saveBasic(latest, lang, trimmed(edits))); if (ok) onSaved(); return ok; };
  return <FormDialog title="基本信息" dirty={Object.keys(edits).length > 0} onSave={onSave} onClose={onClose}>
    {BASIC.map((one, index) => <Field key={one.key} spec={isSharedField('basic', one.key) ? { ...one, hint: '中英文资料共用' } : one} value={values[one.key]!} focus={index === 0} onChange={text => setValues(now => ({ ...now, [one.key]: text }))} />)}
  </FormDialog>;
}
function saveBasic(profile: Profile, lang: Lang, values: Record<string, string>): Profile {
  const now = normalizeProfile(profile); let { fields } = now;
  for (const [key, value] of Object.entries(values)) {
    const own = isSharedField('basic', key) ? 'shared' : lang; const id = `${own}.basic.0.${key}`;
    const there = fields.find(field => field.section === 'basic' && field.key === key && field.lang === own);
    fields = !value ? fields.filter(field => field !== there) : there ? fields.map(field => field === there ? { ...field, value, userEdited: true } : field)
      : [...fields, { id, section: 'basic', index: 0, key, value, lang: own, quote: '', userEdited: true }];
  }
  return { ...now, fields };
}

function InfoDialog({ lang, profile, save, onSaved, onClose }: Props) {
  const [before] = useState<FormInfo>(() => normalizeProfile(profile).formInfo ?? {});
  const [values, setValues] = useState<FormInfo>(before);
  const edits = changed(before as Record<string, string>, values as Record<string, string>) as FormInfo;
  const onSave = async () => {
    const ok = !Object.keys(edits).length || await save(latest => {
      const now = normalizeProfile(latest); const formInfo = { ...now.formInfo };
      for (const [key, text] of Object.entries(edits) as [FormInfoKey, string][]) if (text.trim()) formInfo[key] = text.trim(); else delete formInfo[key];
      return { ...now, formInfo };
    });
    if (ok) onSaved(); return ok;
  };
  return <FormDialog title="网申常用资料" dirty={Object.keys(edits).length > 0} onSave={onSave} onClose={onClose}>
    <p className="src w2">中英文网申共用。请勿填写身份证号。</p>
    <FormInfoFields lang={lang} value={values} onChange={(key, text) => setValues(now => ({ ...now, [key]: text }))} />
  </FormDialog>;
}

function ThoughtDialog({ thought, lang, save, onSaved, onClose }: Props & { thought?: ProfileThought }) {
  const [before] = useState(() => ({ topic: thought?.topic ?? 'self_evaluation', title: thought?.title ?? '', text: thought?.text ?? '' }) as Record<string, string>);
  const [values, setValues] = useState(before); const edits = changed(before, values);
  const set = (key: string) => (text: string) => setValues(now => ({ ...now, [key]: text }));
  // 旧数据里别的主题也可能有标题：照样能看能改
  const titled = values.topic === 'other' || !!before.title;
  const onSave = async () => {
    const next = trimmed(values) as Pick<ProfileThought, 'title' | 'text'> & { topic: ThoughtTopic };
    const ok = await save(latest => ({ ...latest, thoughts: thought && latest.thoughts.some(item => item.id === thought.id) ? latest.thoughts.map(item => item.id === thought.id ? { ...item, ...trimmed(edits) } : item)
      : [...latest.thoughts, { id: thought?.id ?? crypto.randomUUID(), lang, ...next }] }));
    if (ok) onSaved(); return ok;
  };
  return <FormDialog title={thought ? '修改开放题' : '添加开放题'} dirty={Object.keys(edits).length > 0} onSave={onSave} onClose={onClose}>
    <label className={`fd${titled ? '' : ' w2'}`}><span>主题</span><select aria-label="主题" autoFocus value={values.topic} onChange={event => set('topic')(event.target.value)}>{Object.entries(THOUGHT_TOPICS).map(([value, text]) => <option value={value} key={value}>{text}</option>)}</select></label>
    {titled && <Field spec={{ key: 'title', label: '题目', required: values.topic === 'other', hint: '例如 为什么想做 AI' }} value={values.title!} onChange={set('title')} />}
    <Field spec={{ key: 'text', label: '答案', long: true, required: true }} value={values.text!} onChange={set('text')} />
  </FormDialog>;
}

export const OWNERSHIPS = { mine: '我做的', participated: '我参与的', team: '团队做的' };
type NoteItem = DeepNote['items'][number];
const DEEP: readonly FieldSpec[] = [{ key: 'title', label: '项目或实习', required: true }, { key: 'org', label: '单位' }, { key: 'period', label: '时间' }, { key: 'tech', label: '技术栈', hint: '用逗号分隔' }, { key: 'github', label: 'GitHub 链接', wide: true }];
function DeepDialog({ note, save, onSaved, onClose }: Props & { note?: DeepNote }) {
  const blank = (): NoteItem => ({ id: crypto.randomUUID(), text: '', ownership: 'mine' });
  const [before] = useState(() => ({ title: note?.title ?? '', org: note?.org ?? '', period: note?.period ?? '', tech: note?.techStack.join('，') ?? '', github: note?.github ?? '' }) as Record<string, string>);
  const [values, setValues] = useState(before); const edits = changed(before, values);
  const [items, setItems] = useState<NoteItem[]>(() => note?.items.length ? note.items : [blank()]);
  const kept = items.filter(item => item.text.trim()).map(item => ({ ...item, text: item.text.trim() }));
  const itemsChanged = JSON.stringify(kept) !== JSON.stringify(note?.items ?? []);
  const set = (id: string, patch: Partial<NoteItem>) => setItems(now => now.map(item => item.id === id ? { ...item, ...patch } : item));
  const onSave = async () => {
    const own = (from: Record<string, string>): Partial<DeepNote> => Object.fromEntries(Object.entries(from).map(([key, text]) => key === 'tech' ? ['techStack', parseTechStack(text)] : [key, text.trim()]));
    const ok = await save(latest => ({ ...latest, deepNotes: note && latest.deepNotes.some(item => item.id === note.id) ? latest.deepNotes.map(item => item.id === note.id ? { ...item, ...own(edits), ...(itemsChanged ? { items: mergeNoteItems(note.items, kept, item.items) } : {}) } : item)
      : [...latest.deepNotes, { id: note?.id ?? crypto.randomUUID(), title: '', techStack: [], ...own(values), items: kept }] }));
    if (ok) onSaved(); return ok;
  };
  return <FormDialog title={note ? '修改深度履历' : '添加一段深度履历'} dirty={Object.keys(edits).length > 0 || itemsChanged} onSave={onSave} onClose={onClose}>
    {DEEP.map((one, index) => <Field key={one.key} spec={one} value={values[one.key]!} focus={index === 0} onChange={text => setValues(now => ({ ...now, [one.key]: text }))} />)}
    <div className="w2 fd"><span>细节</span>{items.map((item, index) => <div className="evr" key={item.id}>
      <select aria-label="贡献" value={item.ownership} onChange={event => set(item.id, { ownership: event.target.value as NoteItem['ownership'] })}>{Object.entries(OWNERSHIPS).map(([value, text]) => <option value={value} key={value}>{text}</option>)}</select>
      <textarea aria-label="细节" placeholder="做了什么、为什么这样做、结果如何" value={item.text} onChange={event => set(item.id, { text: event.target.value })} />
      <RoundButton icon="del" quiet label={`删除第 ${index + 1} 条`} onClick={() => setItems(now => now.length > 1 ? now.filter(one => one.id !== item.id) : [blank()])} /></div>)}
      <button type="button" className="lnk" onClick={() => setItems(now => [...now, blank()])}>＋ 添加一条</button></div>
  </FormDialog>;
}

export const RoundButton = ({ icon, label, quiet, onClick }: { icon: Parameters<typeof Icon>[0]['name']; label: string; quiet?: boolean; onClick: () => void }): ReactNode =>
  <button type="button" className={`cb${quiet ? ' q' : ''}`} aria-label={label} title={label} onClick={onClick}><Icon name={icon} /></button>;
