import { useEffect, useState } from 'react';
import type { Theme } from '../contracts';
import { readTheme, watchTheme, writeTheme } from '../storage';

/** 换颜色，并留一份同步读得到的副本：下次打开时 public/theme.js 在画出页面之前就用它 */
function apply(theme: Theme) {
  document.documentElement.dataset.m = theme;
  try { localStorage.setItem('theme', theme); } catch { /* 存不了副本，最多下次打开闪一下 */ }
}

/** 深浅色：默认深色，别的页面换了这边也跟着换 */
export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => document.documentElement.dataset.m === 'light' ? 'light' : 'dark');
  useEffect(() => {
    let active = true; let changed = false;
    const show = (next: Theme) => { if (active) { apply(next); setTheme(next); } };
    const stop = watchTheme(next => { changed = true; show(next); });
    void readTheme().then(next => { if (!changed) show(next); }).catch(() => {});
    return () => { active = false; stop(); };
  }, []);
  return [theme, next => { apply(next); setTheme(next); void writeTheme(next).catch(() => {}); }];
}
