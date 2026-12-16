// 浮窗几页共用的小件：图标、圆环、状态卡。照原型 app.html 的 ?p=side
import type { ReactNode } from 'react';

export const Line = ({ children, className = 'ic' }: { children: ReactNode; className?: string }) => <svg className={className} viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;
export const ALERT = <><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.2v.1" /></>;
export const DOC = <path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6" />;
export const IMPORT = <path d="M6 3h8l4 4v14H6zM14 3v4h4M12 17v-6M9.5 13.500L12 11l2.500 2.500" />;
export const AGAIN = <path d="M19.500 12a7.500 7.500 0 11-2.300-5.400M19.500 4v4.500H15" />;

export const PEN = <path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3" />;
export const BACK = <path d="M14.500 6l-6 6 6 6" />;
export const COPY = <><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6.500A2.500 2.500 0 0013.500 4h-7A2.500 2.500 0 004 6.500v7A2.500 2.500 0 006.500 16H8" /></>;
export const TRASH = <path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l1 12.500h9l1-12.500M10 11v5M14 11v5" />;

/** 进度圆环；ok 是打勾，spin 是一直转，score 是匹配度（不带 %） */
export function Ring({ percent, kind }: { percent: number; kind?: 'ok' | 'spin' | 'score' }) {
  const around = 2 * Math.PI * 25;
  return <svg className={`rg ${kind === 'score' ? '' : kind ?? ''}`} viewBox="0 0 56 56" aria-hidden="true"><circle className="t" cx="28" cy="28" r="25" /><circle className="v" cx="28" cy="28" r="25" strokeDasharray={`${percent / 100 * around} ${around}`} />
    {kind === 'ok' ? <path d="M18.500 28.500l6.500 6.500 13-13.500" /> : kind !== 'spin' && <text x="28" y="28.5" dominantBaseline="central">{percent}{kind !== 'score' && '%'}</text>}</svg>;
}
export const Status = ({ icon, title, note, children }: { icon: ReactNode; title: string; note: string; children?: ReactNode }) => <div className="stt">{icon}<div><b>{title}</b><small>{note}</small></div>{children}</div>;
export const Heading = ({ title, note }: { title: string; note: string }) => <div className="jh"><b>{title}</b><small>{note}</small></div>;
export const Back = ({ onClick }: { onClick: () => void }) => <button type="button" className="bk" onClick={onClick}><Line>{BACK}</Line>返回</button>;
export const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
export const words = (text: string) => `${text.length.toLocaleString()} 字`;
/** 复制。http 网页里的浮窗用不了 navigator.clipboard，退回老办法 */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 往下用老办法 */ }
  const box = document.createElement('textarea'); box.value = text; box.style.cssText = 'position:fixed;opacity:0'; document.body.append(box); box.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { box.remove(); }
}
