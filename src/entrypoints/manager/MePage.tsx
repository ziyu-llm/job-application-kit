// 我的资料：中文、英文两个分页，一类一张卡片，在弹窗里填（v0.3 任务单 16）。旧网址 #form、#thoughts、#deep 打开并滚到对应的卡片
import { useEffect, useState, type ReactNode } from 'react';
import {
  countByUnit, descriptionLines, entryToRemove, FORM_INFO_LABELS, linkKind, normalizeProfile, notRecognized, ownEntries, putBackFields, thoughtLabel, unrecognizedLines,
  type DeepNote, type Entry, type Lang, type ManagerRoute, type Profile, LINK_NAMES,
} from '../../contracts';
import { Icon, type IconName } from '../../ui/Icon';
import { infoKeys } from './FormInfoPanel';
import { basicEntry, OWNERSHIPS, ProfileDialog, RoundButton, SECTIONS, withoutLine, type Editing, type EntrySection, type Save } from './ProfilePanels';
import { ResumeFileCard, ReviewDialog, UnrecognizedCard, type ResumeActions } from './ResumePanel';
import { entryTitle } from './resume-merge';
import { addSkills, removeSkill, skillGroups } from './skills';
import type { ResumeProblem, ResumeReview } from './useResumeImport';
import './me.css';

interface Props {
  route: ManagerRoute;
  lang: Lang;
  profile: Profile;
  save: Save;
  link: (to: ManagerRoute) => { href: string; onClick: (event: React.MouseEvent) => void };
  navigate: (route: ManagerRoute) => void;
  /** 正在读取、识别简历，这时不能改 */
  busy: boolean;
  /** 这一份正在读取或识别，显示进度 */
  progress: string | null;
  problem?: ResumeProblem;
  review?: ResumeReview;
  onReview: (picks: Record<string, boolean>) => Promise<string | null>;
  onReviewCancel: () => void;
  actions: ResumeActions;
  /** 删掉的内容带「撤销」。restore 把删掉的放回当时本机的资料里 */
  onRemoved: (text: string, restore: (latest: Profile) => Profile) => void;
  error: string;
}
type CardId = Exclude<EntrySection, 'intro'> | 'info' | 'thoughts' | 'deep';
const CARDS: readonly { id: CardId; title: string }[] = [
  ...(['education', 'experience', 'project', 'skill', 'award', 'language', 'link'] as const).map(id => ({ id, title: SECTIONS[id].title })),
  { id: 'info', title: '网申常用资料' }, { id: 'thoughts', title: '开放题' }, { id: 'deep', title: '深度履历' },
];
const SPOT: Partial<Record<ManagerRoute['page'], CardId>> = { form: 'info', thoughts: 'thoughts', deep: 'deep' };
const jump = (id: CardId) => document.getElementById(`me-${id}`)?.scrollIntoView?.({ block: 'start' });
const KIND_NAMES = { ...LINK_NAMES, other: '链接' };
/** 放回原来的位置；已经有了就不重复放 */
const putBack = <T extends { id: string }>(list: readonly T[], item: T, index: number) => list.some(other => other.id === item.id) ? [...list] : list.toSpliced(index, 0, item);

export function MePage({ route, lang, profile: saved, save: saveNow, link, navigate, busy, progress, problem, review, onReview, onReviewCancel, actions, onRemoved, error }: Props) {
  const profile = normalizeProfile(saved);
  const [editing, setEditing] = useState<Editing>();
  const [flash, setFlash] = useState<{ id: string; at: number }>();
  useEffect(() => { const id = SPOT[route.page]; if (id) jump(id); }, [route]);
  // 以前识别的简历没记过哪些行没认出来：现算一遍，改资料时记下来。不然删掉一条，它的原文又会冒出来
  const resume = profile.resumes[lang];
  const missed = (from: Profile) => { const doc = from.resumes[lang]; return !doc || notRecognized(from, lang) ? [] : doc.unrecognized ?? unrecognizedLines(doc.text, from.fields); };
  const noted = (from: Profile): Profile => { const doc = from.resumes[lang]; return !doc || doc.unrecognized || notRecognized(from, lang) ? from : { ...from, resumes: { ...from.resumes, [lang]: { ...doc, unrecognized: missed(from) } } }; };
  const save: Save = change => saveNow(latest => change(noted(normalizeProfile(latest))));
  const lines = resume ? missed(profile) : [];

  const cards = CARDS.filter(card => card.id !== 'deep' || lang === 'zh');
  const entries = (section: EntrySection) => ownEntries(profile.fields, section, lang);
  const skills = entries('skill').flatMap(entry => entry.fields.filter(field => field.key === 'skills'));
  const thoughts = profile.thoughts.filter(thought => thought.lang === lang);
  const info = infoKeys(lang); const filled = info.filter(key => profile.formInfo?.[key]?.trim());
  const count = (id: CardId): string => {
    if (id === 'info') return `${filled.length} / ${info.length}`;
    const n = id === 'skill' ? skills.flatMap(field => skillGroups(field.value).flatMap(group => group.items)).length : id === 'thoughts' ? thoughts.length : id === 'deep' ? profile.deepNotes.length : entries(id).length;
    return n ? String(n) : '';
  };
  const flashCard = (id: string) => setFlash({ id, at: Date.now() });
  const open = (next: Editing) => setEditing(next);
  const close = () => setEditing(undefined);

  async function removeEntry(entry: Entry, name: string) {
    const gone = entryToRemove(profile, entry, lang); const ids = new Set(gone.map(field => field.id));
    if (await save(latest => ({ ...latest, fields: latest.fields.filter(field => !ids.has(field.id)) }))) onRemoved(`已删除「${name}」`, latest => putBackFields(latest, gone));
  }
  async function editSkills(fieldId: string, after: string, text: string) {
    const before = skills.find(field => field.id === fieldId)!; const at = profile.fields.indexOf(before);
    const put = (value: string) => (latest: Profile): Profile => ({ ...latest, fields: latest.fields.flatMap(field => field.id !== fieldId ? [field] : value ? [{ ...field, value, userEdited: true }] : []) });
    if (!await save(put(after))) return;
    // 这中间又加了别的技能：只把删掉的这个加回去
    onRemoved(`已删除「${text}」`, latest => { const now = latest.fields.find(field => field.id === fieldId); return !now ? { ...latest, fields: latest.fields.toSpliced(at, 0, before) } : put(now.value === after ? before.value : addSkills(now.value, text, lang))(latest); });
  }
  async function removeItem<K extends 'thoughts' | 'deepNotes'>(key: K, item: Profile[K][number], name: string) {
    const list = profile[key] as { id: string }[]; const index = list.findIndex(one => one.id === item.id);
    if (await save(latest => ({ ...latest, [key]: (latest[key] as { id: string }[]).filter(one => one.id !== item.id) }))) onRemoved(`已删除「${name}」`, latest => ({ ...latest, [key]: putBack(latest[key] as { id: string }[], item, index) }));
  }
  async function ignore(gone: readonly string[]) {
    const before = lines; const drop = (latest: Profile) => gone.reduce((now, line) => withoutLine(now, lang, line), latest);
    if (!await save(drop)) return;
    onRemoved(gone.length > 1 ? `已忽略 ${gone.length} 行` : '已忽略 1 行', latest => {
      const doc = latest.resumes[lang]; if (!doc || doc.text !== resume?.text) return latest;
      const now = doc.unrecognized ?? []; return { ...latest, resumes: { ...latest.resumes, [lang]: { ...doc, unrecognized: before.filter(line => now.includes(line) || gone.includes(line)) } } };
    });
  }

  const tab = (label: string, to: Lang) => <a {...link({ page: 'resume', lang: to })} aria-current={lang === to ? 'page' : undefined}>{label}</a>;
  const card = (id: string, title: string, add: Editing | undefined, addLabel: string, body: ReactNode, icon: IconName = 'plus', more?: ReactNode) => <section className={`tile${flash?.id === id ? ' flash' : ''}`} id={`me-${id}`} aria-label={title} key={flash?.id === id ? `${id}.${flash.at}` : id}>
    <div className="sh"><h3>{title}</h3>{body && add && <RoundButton icon={icon} label={addLabel} onClick={() => open(add)} />}{body && more}</div>
    {body || (add && <button type="button" className="addr" onClick={() => open(add)}><Icon name="plus" />{addLabel}</button>)}</section>;
  const entryCard = (section: Exclude<EntrySection, 'intro' | 'skill'>) => {
    const list = entries(section); const spec = SECTIONS[section];
    return card(section, spec.title, { kind: 'entry', section }, spec.add, list.length > 0 && list.map(entry => {
      const name = title(entry); return <Item key={entry.fields[0]!.id} icon={section} name={name} line={['education', 'experience', 'project'].includes(section)} {...look(entry)} onEdit={() => open({ kind: 'entry', section, entry })} onRemove={() => void removeEntry(entry, name)} />; }));
  };
  const basic = Object.fromEntries(basicEntry(profile, lang).fields.map(field => [field.key, field.value])) as Record<string, string | undefined>;
  const contact = (icon: IconName, value: string | undefined, add: string) => <p><Icon name={icon} />{value ? <span>{value}</span> : <button type="button" className="lnk" onClick={() => open({ kind: 'basic' })}>{add}</button>}</p>;
  const intro = entries('intro')[0]; const summary = intro?.fields.find(field => field.key === 'summary')?.value;

  return <section aria-label="我的资料" className="me">
    <header className="top"><h1>我的资料</h1><span className="sub">数据仅存本机，自动保存</span></header>
    <div className="bar"><nav className="seg" aria-label="资料分页">{tab('中文资料', 'zh')}{tab('英文资料', 'en')}</nav>
      {busy && !progress && <span className="sub" role="status">正在识别另一份简历，完成后可继续编辑。</span>}</div>
    {error && <p role="alert" className="fail">{error}</p>}
    <fieldset disabled={busy}><legend className="sr-only">编辑我的资料</legend><div className="pf">
      <aside><section className={`tile who${flash?.id === 'basic' ? ' flash' : ''}`} aria-label="基本信息" key={flash?.id === 'basic' ? flash.at : 'basic'}><b>{basic.name || '姓名'}</b><RoundButton icon="pen" label="修改基本信息" onClick={() => open({ kind: 'basic' })} />
        {contact('pin', basic.city, '添加所在城市')}{contact('phone', basic.phone, '添加电话')}{contact('mail', basic.email, '添加邮箱')}</section>
        <nav className="tile toc2" aria-label="资料目录">{cards.map(({ id, title }) => <button type="button" key={id} onClick={() => jump(id)}>{title}<span>{count(id)}</span></button>)}</nav></aside>
      <div className="cards">
        <ResumeFileCard key={lang} profile={profile} lang={lang} progress={progress} problem={problem} actions={actions} onChange={next => void saveNow(() => next)} navigate={navigate} />
        <UnrecognizedCard profile={profile} lang={lang} lines={lines} onAdd={open} onIgnore={gone => void ignore(gone)} />
        {card('intro', '个人简介', { kind: 'entry', section: 'intro', entry: intro }, summary ? '修改个人简介' : '添加个人简介', summary && <p className="tx">{summary}</p>, 'pen', intro && <RoundButton icon="del" label="删除个人简介" onClick={() => void removeEntry(intro, '个人简介')} />)}
        {entryCard('education')}{entryCard('experience')}{entryCard('project')}
        {card('skill', '技能', skills.length ? { kind: 'entry', section: 'skill', entry: entries('skill')[0] } : undefined, '修改技能', <Skills lang={lang} fields={skills} onRemove={editSkills}
          onAdd={text => save(latest => { const now = latest.fields.find(field => field.id === skills[0]?.id); return now ? { ...latest, fields: latest.fields.map(field => field === now ? { ...field, value: addSkills(field.value, text, lang), userEdited: true } : field) } : addFirstSkill(latest, lang, text); })} />, 'pen')}
        {entryCard('award')}{entryCard('language')}{entryCard('link')}
        {card('info', '网申常用资料', { kind: 'info' }, filled.length ? '修改网申常用资料' : '填写网申常用资料', filled.length > 0 && <><div className="kvs">{filled.map(key => <div key={key}><span>{FORM_INFO_LABELS[key].label}</span>{profile.formInfo![key]}</div>)}</div>
          {filled.length < info.length && <button type="button" className="lnk mis" onClick={() => open({ kind: 'info' })}>补充其余 {info.length - filled.length} 项</button>}</>, 'pen')}
        {card('thoughts', '开放题', { kind: 'thought' }, '添加开放题', thoughts.length > 0 && thoughts.map(thought => { const name = thoughtLabel(thought) || '未命名的开放题';
          return <Item key={thought.id} icon="text" name={name} sub={thought.lang === 'en' ? `${countByUnit(thought.text, 'words')} 词` : `${countByUnit(thought.text, 'chars')} 字`} body={<p className="tx">{thought.text}</p>} onEdit={() => open({ kind: 'thought', thought })} onRemove={() => void removeItem('thoughts', thought, name)} />; }))}
        {lang === 'zh' && card('deep', '深度履历', { kind: 'deep' }, '添加一段深度履历', profile.deepNotes.length > 0 && profile.deepNotes.map(note => { const name = note.title || '未命名的经历';
          return <Item key={note.id} icon="deep" name={name} time={note.period} sub={[note.org, note.techStack.join('、')].filter(Boolean).join('，')} body={<NoteBody note={note} />} onEdit={() => open({ kind: 'deep', note })} onRemove={() => void removeItem('deepNotes', note, name)} />; }))}
      </div></div></fieldset>
    {editing && <ProfileDialog editing={editing} lang={lang} profile={profile} save={save} onClose={close} onSaved={() => flashCard(editing.kind === 'entry' ? editing.section : editing.kind === 'thought' ? 'thoughts' : editing.kind)} />}
    {review && review.lang === lang && <ReviewDialog review={review} onConfirm={onReview} onCancel={onReviewCancel} />}
  </section>;
}

const addFirstSkill = (profile: Profile, lang: Lang, text: string): Profile => {
  const id = `${lang}.skill.0.skills`; const value = addSkills('', text, lang);
  return { ...profile, fields: [...profile.fields.filter(field => field.id !== id), { id, section: 'skill', index: 0, key: 'skills', value, lang, quote: '', userEdited: true }] };
};
const part = (entry: Entry, key: string) => entry.fields.find(field => field.key === key)?.value.trim() ?? '';
const title = (entry: Entry) => (entry.section === 'link' ? part(entry, 'name') || KIND_NAMES[linkKind('', part(entry, 'url'))] : entryTitle(entry)) || '未命名';
/** 多行文字，哪几行画圆点和导出的简历一样 */
const Lines = ({ text }: { text: string }) => { const lines = descriptionLines(text); return lines.length ? <ul>{lines.map(line => <li key={line.start} className={line.bullet ? undefined : 'plain'}>{text.slice(line.start, line.end)}</li>)}</ul> : null; };
function look(entry: Entry): { time?: string; sub?: string; body?: ReactNode } {
  const time = [part(entry, 'start'), part(entry, 'end')].filter(Boolean).join(' – '); const join = (...keys: string[]) => keys.map(key => part(entry, key)).filter(Boolean).join('，');
  switch (entry.section) {
    case 'education': return { time, sub: [join('major', 'degree'), part(entry, 'location'), part(entry, 'gpa') && `绩点 ${part(entry, 'gpa')}`].filter(Boolean).join('，'), body: <>{part(entry, 'courses') && <p className="tx">主修课程：{part(entry, 'courses')}</p>}<Lines text={part(entry, 'note')} /></> };
    case 'experience': return { time, sub: join('title', 'location'), body: <Lines text={part(entry, 'description')} /> };
    case 'project': return { time, sub: part(entry, 'role'), body: <>{part(entry, 'link') && <Url text={part(entry, 'link')} />}<Lines text={part(entry, 'description')} /></> };
    case 'award': return { time: part(entry, 'date'), sub: part(entry, 'issuer') };
    case 'language': return { sub: join('level', 'score') };
    default: return { body: <Url text={part(entry, 'url')} /> };
  }
}
/** 只给真网址做成能点的，别的照原样显示 */
function Url({ text }: { text: string }) {
  const href = /^https?:\/\//i.test(text) ? text : /^[\w-]+(\.[\w-]+)+([/?#]\S*)?$/.test(text) ? `https://${text}` : undefined;
  return <p className="tx">{href ? <a className="u" href={href} target="_blank" rel="noreferrer">{text}</a> : text}</p>;
}
function Item({ icon, name, time, sub, body, line, onEdit, onRemove }: { icon: IconName; name: string; time?: string; sub?: string; body?: ReactNode; /** 经历之间连一条竖线 */ line?: boolean; onEdit: () => void; onRemove: () => void }) {
  return <article className={`it2${line ? ' tl' : ''}`} aria-label={name}><span className="gi"><Icon name={icon} /></span><div>{time && <div className="tm">{time}</div>}<b>{name}</b>{sub && <div className="o">{sub}</div>}{body}</div>
    <div className="op"><RoundButton icon="pen" quiet label={`修改${name}`} onClick={onEdit} /><RoundButton icon="del" quiet label={`删除${name}`} onClick={onRemove} /></div></article>;
}
const NoteBody = ({ note }: { note: DeepNote }) => <>{note.github && <Url text={note.github} />}{note.items.length > 0 && <div className="evd">{note.items.map(item => <div className="evl" key={item.id}><span className="tag">{OWNERSHIPS[item.ownership]}</span><p>{item.text}</p></div>)}</div>}</>;

function Skills({ lang, fields, onAdd, onRemove }: { lang: Lang; fields: readonly { id: string; value: string }[]; onAdd: (text: string) => Promise<boolean>; onRemove: (fieldId: string, after: string, text: string) => void }) {
  const [typed, setTyped] = useState('');
  const groups = fields.flatMap(field => skillGroups(field.value).map(group => ({ field, group })));
  const add = async () => { if (typed.trim() && await onAdd(typed)) setTyped(''); };
  const input = <input aria-label="添加技能" placeholder="输入技能，按回车添加" value={typed} onChange={event => setTyped(event.target.value)} onBlur={() => void add()}
    onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void add(); } }} />;
  return <>{groups.map(({ field, group }, index) => <div className="chips" key={`${field.id}.${index}`}>{group.label && <span className="cl">{group.label}</span>}
    {group.items.map(item => <span className="chip" key={item.start}>{item.text}<button type="button" aria-label={`删除${item.text}`} onClick={() => onRemove(field.id, removeSkill(field.value, item), item.text)}>×</button></span>)}
    {index === groups.length - 1 && input}</div>)}{!groups.length && <div className="chips">{input}</div>}</>;
}
