import { useState } from 'react';
import { THOUGHT_TOPICS, countByUnit, thoughtLabel, type DeepNote, type Profile, type ProfileThought, type ThoughtTopic, type Lang } from '../../contracts';
import { parseTechStack } from './model';

const OWNERSHIPS = { mine: '我做的', participated: '我参与的', team: '团队做的' };
const newId = () => crypto.randomUUID();
interface Props {
  profile: Profile;
  onChange: (profile: Profile) => void;
  /** 删掉以后给「撤销」。restore 把删掉的放回当时本机的资料里 */
  onRemoved: (text: string, restore: (latest: Profile) => Profile) => void;
}
/** 放回原来的位置；已经有了就不重复放 */
const putBack = <T extends { id: string }>(list: readonly T[], item: T, index: number) => list.some(other => other.id === item.id) ? [...list] : list.toSpliced(index, 0, item);

export function ThoughtsPanel({ profile, onChange, onRemoved }: Props) {
  const { thoughts } = profile;
  const edit = (id: string, patch: Partial<ProfileThought>) => onChange({ ...profile, thoughts: thoughts.map(thought => thought.id === id ? { ...thought, ...patch } : thought) });
  function remove(thought: ProfileThought, index: number) {
    onChange({ ...profile, thoughts: thoughts.filter(item => item.id !== thought.id) });
    onRemoved(`已删除「${thoughtLabel(thought)}」`, latest => ({ ...latest, thoughts: putBack(latest.thoughts, thought, index) }));
  }
  return <section aria-label="开放题" id="me-thoughts"><h2>开放题<span className="sub">作为同类题目的底稿</span><span className="rt"><button type="button" className="btn" onClick={() => onChange({ ...profile, thoughts: [...thoughts, { id: newId(), lang: 'zh', topic: 'self_evaluation', title: '', text: '' }] })}>＋ 添加开放题</button></span></h2>
    <div className="sheet">{!thoughts.length && <p className="empty">提前写好常见题目的答案，网申时可直接填入。建议先写「自我评价」。</p>}
      {thoughts.map((thought, index) => <ThoughtItem key={thought.id} thought={thought} onEdit={patch => edit(thought.id, patch)} onDelete={() => remove(thought, index)} />)}</div>
  </section>;
}

function ThoughtItem({ thought, onEdit, onDelete }: { thought: ProfileThought; onEdit: (patch: Partial<ProfileThought>) => void; onDelete: () => void }) {
  const [open, setOpen] = useState(!thought.text);
  // 旧数据里别的主题也可能有标题：照样能看能改，清空时输入框不会突然消失
  const [hadTitle] = useState(!!thought.title);
  const showTitle = thought.topic === 'other' || hadTitle || !!thought.title;
  const count = thought.lang === 'en' ? `${countByUnit(thought.text, 'words')} 词` : `${countByUnit(thought.text, 'chars')} 字`;
  return <details className="qa" open={open} onToggle={event => setOpen(event.currentTarget.open)}><summary><b>{thoughtLabel(thought)}</b><span className="mt2"><span>{thought.lang === 'zh' ? '中文' : '英文'}</span><span>{count}</span><span className="end">{open ? '收起' : '展开'}</span></span></summary>
    <div className="fds two">
      <label className="fd"><span>主题</span><select aria-label="主题" value={thought.topic} onChange={event => onEdit({ topic: event.target.value as ThoughtTopic })}>{Object.entries(THOUGHT_TOPICS).map(([value, text]) => <option value={value} key={value}>{text}</option>)}</select></label>
      <label className="fd"><span>语言</span><select aria-label="语言" value={thought.lang} onChange={event => onEdit({ lang: event.target.value as Lang })}><option value="zh">中文</option><option value="en">英文</option></select></label>
      {showTitle && <label className="fd all"><span>题目</span><input aria-label="题目" value={thought.title} onChange={event => onEdit({ title: event.target.value })} /></label>}
      <label className="fd all"><span>答案</span><textarea aria-label="答案" rows={6} value={thought.text} onChange={event => onEdit({ text: event.target.value })} /></label>
    </div><div className="acts"><button type="button" className="btn" onClick={onDelete}>删除</button></div>
  </details>;
}

export function DeepNotesPanel({ profile, onChange, onRemoved }: Props) {
  const { deepNotes } = profile;
  const edit = (id: string, patch: Partial<DeepNote>) => onChange({ ...profile, deepNotes: deepNotes.map(note => note.id === id ? { ...note, ...patch } : note) });
  function remove(note: DeepNote, index: number) {
    onChange({ ...profile, deepNotes: deepNotes.filter(item => item.id !== note.id) });
    onRemoved(`已删除「${note.title || '未命名的经历'}」`, latest => ({ ...latest, deepNotes: putBack(latest.deepNotes, note, index) }));
  }
  function removeItem(note: DeepNote, index: number) {
    const item = note.items[index]!;
    edit(note.id, { items: note.items.filter(current => current.id !== item.id) });
    onRemoved('已删除一条细节', latest => ({ ...latest, deepNotes: latest.deepNotes.map(current => current.id === note.id ? { ...current, items: putBack(current.items, item, index) } : current) }));
  }
  return <section aria-label="深度履历" id="me-deep"><h2>深度履历<span className="sub">简历之外的项目细节，逐条标注本人贡献，用中文填写</span><span className="rt"><button type="button" className="btn" onClick={() => onChange({ ...profile, deepNotes: [...deepNotes, { id: newId(), title: '', techStack: [], items: [] }] })}>＋ 添加项目 / 实习</button></span></h2>
    {!deepNotes.length && <div className="sheet"><p className="empty">补充简历中未展开的细节，用于准备面试。</p></div>}
    {deepNotes.map((note, index) => <DeepNoteItem key={note.id} note={note} onEdit={patch => edit(note.id, patch)} onDelete={() => remove(note, index)} onDeleteItem={at => removeItem(note, at)} />)}
  </section>;
}

function DeepNoteItem({ note, onEdit, onDelete, onDeleteItem }: { note: DeepNote; onEdit: (patch: Partial<DeepNote>) => void; onDelete: () => void; onDeleteItem: (index: number) => void }) {
  const [editing, setEditing] = useState(!note.title);
  const add = () => { setEditing(true); onEdit({ items: [...note.items, { id: newId(), text: '', ownership: 'participated' }] }); };
  return <article className="sheet dp" aria-label={note.title || '新的一段经历'}><h3>{note.title || '新的一段经历'}<span className="sub">{[note.org, note.period].filter(Boolean).join('，')}</span><button type="button" className="btn" aria-expanded={editing} onClick={() => setEditing(!editing)}>{editing ? '完成' : '编辑'}</button></h3>
    {editing ? <div className="fds">
      <label className="fd"><span>项目或实习名称</span><input aria-label="项目或实习名称" value={note.title} placeholder="未填写" onChange={event => onEdit({ title: event.target.value })} /></label>
      <label className="fd"><span>组织 / 公司</span><input aria-label="组织 / 公司" value={note.org ?? ''} placeholder="未填写" onChange={event => onEdit({ org: event.target.value })} /></label>
      <label className="fd"><span>时间</span><input aria-label="时间" value={note.period ?? ''} placeholder="未填写" onChange={event => onEdit({ period: event.target.value })} /></label>
      <label className="fd"><span>技术栈，用逗号分隔</span><TechStackEditor initial={note.techStack} onChange={techStack => onEdit({ techStack })} /></label>
      <label className="fd two"><span>GitHub 链接</span><input aria-label="GitHub 链接" value={note.github ?? ''} placeholder="未填写" onChange={event => onEdit({ github: event.target.value })} /></label>
    </div> : (note.techStack.length > 0 || note.github) && <p className="sub">{note.techStack.join('、')}{note.techStack.length > 0 && note.github && '，'}{note.github}</p>}
    {note.items.map((item, index) => editing ? <div className="ev edit" key={item.id}>
      <label className="fd"><span>贡献</span><select aria-label="贡献" value={item.ownership} onChange={event => onEdit({ items: note.items.map(current => current.id === item.id ? { ...current, ownership: event.target.value as typeof item.ownership } : current) })}>{Object.entries(OWNERSHIPS).map(([value, text]) => <option value={value} key={value}>{text}</option>)}</select></label>
      <label className="fd"><span>细节</span><textarea aria-label="细节" rows={3} value={item.text} onChange={event => onEdit({ items: note.items.map(current => current.id === item.id ? { ...current, text: event.target.value } : current) })} /></label>
      <button type="button" className="btn" aria-label={`删除第 ${index + 1} 条`} onClick={() => onDeleteItem(index)}>删除</button>
    </div> : <div className="ev" key={item.id}><span className="tag">{OWNERSHIPS[item.ownership]}</span><p>{item.text}</p></div>)}
    <div className="acts"><button type="button" className="lnk" onClick={add}>＋ 添加一条</button>{editing && <button type="button" className="btn end" onClick={onDelete}>删除这段经历</button>}</div>
  </article>;
}

function TechStackEditor({ initial, onChange }: { initial: string[]; onChange: (items: string[]) => void }) {
  const [draft, setDraft] = useState(initial.join(', '));
  return <input aria-label="技术栈（用逗号分隔）" value={draft} placeholder="未填写" onChange={event => { setDraft(event.target.value); onChange(parseTechStack(event.target.value)); }} onBlur={() => setDraft(parseTechStack(draft).join(', '))} />;
}
