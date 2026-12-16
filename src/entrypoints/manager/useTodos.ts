import { useCallback, useEffect, useMemo, useState } from 'react';
import { todosOn, withTodoRemoved, withTodoRestored, type TodoState } from '../../contracts';
import { readTodos, updateTodos, watchTodos } from '../../storage';

export interface Todos {
  /** undefined：还在读 */
  state?: TodoState;
  /** 存改动；返回存成了没有 */
  save: (update: (state: TodoState) => TodoState) => Promise<boolean>;
  /** 去掉一条，给「撤销」 */
  remove: (id: string, title: string) => Promise<void>;
}

/** 今日待办：看板和「我的投递」共用 */
export function useTodos(today: string, notify: (text: string, undo?: () => void) => void): Todos {
  const [stored, setStored] = useState<TodoState | null>();
  useEffect(() => {
    let active = true; let changed = false;
    const stop = watchTodos(next => { changed = true; if (active) setStored(next); });
    readTodos().then(next => { if (active && !changed) setStored(next); }).catch(() => { if (active && !changed) setStored(null); });
    return () => { active = false; stop(); };
  }, []);
  const save = useCallback(async (update: (state: TodoState) => TodoState) => {
    try { setStored(await updateTodos(today, update)); return true; } catch { notify('保存失败，请重试。'); return false; }
  }, [today, notify]);
  const remove = useCallback(async (id: string, title: string) => {
    let undo: ((state: TodoState) => TodoState) | undefined;
    const saved = await save(state => {
      const index = state.manual.findIndex(item => item.id === id); const item = state.manual[index];
      if (item) undo = latest => withTodoRestored(latest, item, index);
      return withTodoRemoved(state, id);
    });
    if (saved && undo) { const back = undo; notify(`「${title}」已移出今日待办`, () => void save(back)); }
  }, [save, notify]);
  const state = useMemo(() => stored === undefined ? undefined : todosOn(stored, today), [stored, today]);
  return { state, save, remove };
}
