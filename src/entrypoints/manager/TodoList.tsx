import { useState } from 'react';
import { withTodoAdded, withTodoDone, withTodoMoved, type Todo } from '../../contracts';
import type { Todos } from './useTodos';

/** 不展开时列几条 */
const SHOWN = 5;

interface Props {
  todos: Todo[];
  /** 一条都没有时写什么 */
  empty: string;
  save: Todos['save'];
  remove: Todos['remove'];
  onAction: (todo: Todo) => void;
}

/** 今日待办：打勾、拖动排序、移出、直接写一条。拖动也能用键盘：焦点放在左边的点上，按上下键 */
export function TodoList({ todos, empty, save, remove, onAction }: Props) {
  const [more, setMore] = useState(false);
  const [text, setText] = useState('');
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const ids = todos.map(todo => todo.id);
  const shown = more ? todos : todos.slice(0, SHOWN);
  const move = (id: string, target: string) => save(state => withTodoMoved(state, ids, id, target));
  return <>
    <ul className="td">{shown.map((todo, i) => <li key={todo.id} draggable className={`${todo.done ? 'done ' : ''}${dragging === todo.id ? 'drag ' : ''}${over === todo.id && dragging !== todo.id ? ids.indexOf(dragging!) < i ? 'over-b' : 'over' : ''}`}
      onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', todo.title); setTimeout(() => setDragging(todo.id)); }}
      onDragEnd={() => { setDragging(null); setOver(null); }}
      onDragOver={event => { if (dragging) { event.preventDefault(); setOver(todo.id); } }}
      onDrop={event => { if (!dragging) return; event.preventDefault(); void move(dragging, todo.id); setDragging(null); setOver(null); }}>
      <button type="button" className="grip" title="拖动排序" aria-label={`调整「${todo.title}」的顺序，按上下键移动`} onKeyDown={event => {
        const target = event.key === 'ArrowUp' ? ids[i - 1] : event.key === 'ArrowDown' ? shown[i + 1]?.id : undefined;
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') event.preventDefault();
        if (target) { const grip = event.currentTarget; void move(todo.id, target).then(() => requestAnimationFrame(() => grip.focus())); }
      }}>⋮⋮</button>
      <button type="button" className="ck" role="checkbox" aria-checked={todo.done} aria-label={`完成「${[todo.title, todo.note].filter(Boolean).join('，')}」`} title={todo.done ? '取消完成' : '标记完成'} onClick={() => void save(state => withTodoDone(state, todo.id, !todo.done))}>{todo.done ? '✓' : ''}</button>
      <div className="w" title={[todo.title, todo.note].filter(Boolean).join('\n')}><b>{todo.title}</b>{todo.note && <span>{todo.note}</span>}</div>
      {todo.action && !todo.done && <button type="button" className="btn" aria-label={`${todo.action.label}：${todo.title}`} onClick={() => onAction(todo)}>{todo.action.label}</button>}
      <button type="button" className="rm" title="移出今日待办" aria-label={`移出今日待办：${todo.title}`} onClick={() => void remove(todo.id, todo.title)}>×</button>
    </li>)}
      {!todos.length && <li className="sub">{empty}</li>}</ul>
    <form className="tdf" onSubmit={async event => {
      event.preventDefault(); const value = text.trim();
      if (value && await save(state => withTodoAdded(state, { id: `manual:${crypto.randomUUID()}`, text: value }))) setText('');
    }}><input aria-label="添加待办" placeholder="添加待办，按回车保存" autoComplete="off" maxLength={200} value={text} onChange={event => setText(event.target.value)} />
      {todos.length > SHOWN && <button type="button" className="lnk" aria-expanded={more} onClick={() => setMore(!more)}>{more ? '收起' : `另有 ${todos.length - SHOWN} 项`}</button>}</form>
  </>;
}
