import { useState } from 'react';
import { THOUGHT_TOPICS, countByUnit, thoughtLabel, type DeepNote, type Profile, type ProfileThought, type ThoughtTopic, type Lang } from '../../contracts';
import { parseTechStack } from './model';

const OWNERSHIPS = { mine: '我做的', participated: '我参与的', team: '团队做的' };
const newId = () => crypto.randomUUID();
interface Props { profile: Profile; onChange: (profile: Profile) => void }

export function ThoughtsPanel({ profile, onChange }: Props) {
  const edit = (id: string, patch: Partial<ProfileThought>) => onChange({ ...profile, thoughts: profile.thoughts.map(thought => thought.id === id ? { ...thought, ...patch } : thought) });
  return <section className="profile-section" aria-label="开放题"><header className="page-head"><h1>开放题</h1><p className="mg-lead">提前写好常见题目的答案，网申时可直接填入，也会作为生成回答的素材。</p></header><div className="profile-list">
    {!profile.thoughts.length && <p className="empty">暂无开放题。建议先写「自我评价」，校招网申中较常见。</p>}
    {profile.thoughts.map(thought => <ThoughtItem key={thought.id} thought={thought} onEdit={patch => edit(thought.id, patch)} onDelete={() => onChange({ ...profile, thoughts: profile.thoughts.filter(item => item.id !== thought.id) })} />)}
    <button type="button" className="secondary" onClick={() => onChange({ ...profile, thoughts: [...profile.thoughts, { id: newId(), lang: 'zh', topic: 'self_evaluation', title: '', text: '' }] })}>＋ 添加开放题</button>
  </div></section>;
}

function ThoughtItem({ thought, onEdit, onDelete }: { thought: ProfileThought; onEdit: (patch: Partial<ProfileThought>) => void; onDelete: () => void }) {
  const [open, setOpen] = useState(!thought.text);
  // 旧数据里别的主题也可能有标题：照样能看能改，清空时输入框不会突然消失
  const [hadTitle] = useState(!!thought.title);
  const showTitle = thought.topic === 'other' || hadTitle || !!thought.title;
  const count = thought.lang === 'en' ? `${countByUnit(thought.text, 'words')} 词` : `${countByUnit(thought.text, 'chars')} 字`;
  return <details className="paper profile-item" open={open} onToggle={event => setOpen(event.currentTarget.open)}><summary><b>{thoughtLabel(thought)}</b><i>{thought.lang === 'zh' ? '中文' : '英文'}</i><span>{thought.text}</span></summary>
    <div className="grid two">
      <label className="cell"><span>主题</span><select aria-label="主题" value={thought.topic} onChange={event => onEdit({ topic: event.target.value as ThoughtTopic })}>{Object.entries(THOUGHT_TOPICS).map(([value, text]) => <option value={value} key={value}>{text}</option>)}</select></label>
      <label className="cell"><span>语言</span><select aria-label="语言" value={thought.lang} onChange={event => onEdit({ lang: event.target.value as Lang })}><option value="zh">中文</option><option value="en">英文</option></select></label>
      {showTitle && <label className="cell wide"><span>题目</span><input aria-label="题目" value={thought.title} onChange={event => onEdit({ title: event.target.value })} /></label>}
      <label className="cell wide"><span>答案</span><textarea aria-label="答案" rows={6} value={thought.text} onChange={event => onEdit({ text: event.target.value })} /><small>{count}</small></label>
    </div><button type="button" className="secondary sm" onClick={onDelete}>删除这道题</button>
  </details>;
}

export function DeepNotesPanel({ profile, onChange }: Props) {
  const edit = (id: string, patch: Partial<DeepNote>) => onChange({ ...profile, deepNotes: profile.deepNotes.map(note => note.id === id ? { ...note, ...patch } : note) });
  return <section className="profile-section" aria-label="深度履历"><header className="page-head"><h1>深度履历</h1><p className="mg-lead">记录每段经历的细节，用于准备面试。请用中文填写。</p></header><div className="profile-list">
    {!profile.deepNotes.length && <p className="empty">暂无深度履历。可补充简历中未展开的细节。</p>}
    {profile.deepNotes.map(note => <DeepNoteItem key={note.id} note={note} onEdit={patch => edit(note.id, patch)} onDelete={() => onChange({ ...profile, deepNotes: profile.deepNotes.filter(item => item.id !== note.id) })} />)}
    <button type="button" className="secondary" onClick={() => onChange({ ...profile, deepNotes: [...profile.deepNotes, { id: newId(), title: '', techStack: [], items: [] }] })}>＋ 添加项目 / 实习</button>
  </div></section>;
}

function DeepNoteItem({ note, onEdit, onDelete }: { note: DeepNote; onEdit: (patch: Partial<DeepNote>) => void; onDelete: () => void }) {
  const [open, setOpen] = useState(!note.title);
  return <details className="paper profile-item" open={open} onToggle={event => setOpen(event.currentTarget.open)}><summary><b>{note.title || '新的一段经历'}</b><i>{note.period || '时间未填'}</i><span>{note.items.length} 件事{note.techStack.length > 0 && `，用到 ${note.techStack.join('、')}`}</span></summary>
    <label className="cell"><span>项目或实习名称</span><input aria-label="项目或实习名称" value={note.title} onChange={event => onEdit({ title: event.target.value })} /></label>
    <div className="grid four">
      <label className="cell"><span>组织 / 公司</span><input aria-label="组织 / 公司" value={note.org ?? ''} onChange={event => onEdit({ org: event.target.value })} /></label>
      <label className="cell"><span>时间</span><input aria-label="时间" value={note.period ?? ''} onChange={event => onEdit({ period: event.target.value })} /></label>
      <label className="cell"><span>技术栈</span><TechStackEditor initial={note.techStack} onChange={techStack => onEdit({ techStack })} /></label>
      <label className="cell"><span>GitHub 链接</span><input aria-label="GitHub 链接" value={note.github ?? ''} onChange={event => onEdit({ github: event.target.value })} /></label>
    </div>
    {note.items.map(item => <div className="deep-item" key={item.id}><label className="cell"><span>这件事是谁做的</span><select aria-label="这件事是谁做的" value={item.ownership} onChange={event => onEdit({ items: note.items.map(current => current.id === item.id ? { ...current, ownership: event.target.value as typeof item.ownership } : current) })}>{Object.entries(OWNERSHIPS).map(([value, text]) => <option value={value} key={value}>{text}</option>)}</select></label>
      <label className="cell"><span>事情经过</span><textarea aria-label="事情经过" rows={2} value={item.text} onChange={event => onEdit({ items: note.items.map(current => current.id === item.id ? { ...current, text: event.target.value } : current) })} /></label>
      <button type="button" className="secondary sm" onClick={() => onEdit({ items: note.items.filter(current => current.id !== item.id) })}>删除这件事</button>
    </div>)}
    <div className="btns"><button type="button" className="secondary sm" onClick={() => onEdit({ items: [...note.items, { id: newId(), text: '', ownership: 'participated' }] })}>＋ 添加一件事</button><button type="button" className="secondary sm" onClick={onDelete}>删除项目 / 实习</button></div>
  </details>;
}

function TechStackEditor({ initial, onChange }: { initial: string[]; onChange: (items: string[]) => void }) {
  const [draft, setDraft] = useState(initial.join(', '));
  return <input aria-label="技术栈（用逗号分隔）" value={draft} onChange={event => { setDraft(event.target.value); onChange(parseTechStack(event.target.value)); }} onBlur={() => setDraft(parseTechStack(draft).join(', '))} />;
}
