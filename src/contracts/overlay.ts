// 浮窗（代码里叫 overlay）：后台、网页里的外壳、浮窗页面三方之间的消息。都走插件自己的通道，网页听不到（ADR 0009）

import type { Lang } from './common';
import type { AnswerLimit } from './job';

/** 浮窗左上角在网页窗口里的位置；null 是没拖过，靠右上角 */
export type OverlayPos = { x: number; y: number } | null;

/** 要生成回答的一道开放题 */
export interface AnswerAsk {
  jobId: string; lang: Lang; question: string; limit: AnswerLimit | null;
  /** 重新生成，换掉现有的回答 */
  again?: boolean;
  /** 用户确认放弃的那一版（整段文字）。和存着的不一样就不换 */
  dropOwn?: string;
  /** 照用户新补充的情况打磨：把现在这一版当 previous 给模型，在它的基础上改 */
  polish?: boolean;
}

export type OverlayMessage =
  /** 浮窗页面 → 后台：核对一次性口令。回 OverlayHello */
  | { type: 'OVERLAY_HELLO'; token: string }
  /** 浮窗页面 → 后台：点了 ×。外壳补不回来时也发这个 */
  | { type: 'OVERLAY_CLOSE' }
  /** 浮窗页面 → 后台：查询新岗位。在后台跑，浮窗关了、网页跳走都会跑完 */
  | { type: 'RADAR_CHECK' }
  /** 浮窗页面 → 后台：给这个岗位生成匹配度。同样在后台跑完并存下来，进度看 storage/match-run.ts */
  | { type: 'MATCH_RUN'; jobId: string }
  /** 浮窗页面 → 后台：给一道开放题生成回答。在后台跑完并存下来，进度看 storage/answer-run.ts */
  | { type: 'ANSWER_RUN'; ask: AnswerAsk }
  /** 浮窗页面 → 外壳：内容有多高 */
  | { type: 'OVERLAY_SIZE'; height: number }
  /** 浮窗页面 → 外壳：按住顶部拖动，从按下算起挪了多少 */
  | { type: 'OVERLAY_DRAG'; phase: 'start' | 'move' | 'end'; dx: number; dy: number }
  /** 浮窗页面 → 外壳：鼠标进了、出了浮窗。外壳自己看不出来 */
  | { type: 'OVERLAY_HOVER'; on: boolean }
  /** 浮窗页面 → 外壳：换了深浅色，边框跟着换 */
  | { type: 'OVERLAY_THEME'; theme: 'dark' | 'light' }
  /** 外壳 → 后台：拖到了哪 */
  | { type: 'OVERLAY_POS'; pos: OverlayPos }
  /** 外壳 → 后台：被网页弄没了，要一份新口令重新放 */
  | { type: 'OVERLAY_LOST' }
  /** 外壳 → 后台：网页从「后退」里原样恢复了，核对这时还该不该开着 */
  | { type: 'OVERLAY_CHECK' };

export type OverlayHello = { ok: true; tabId: number } | { ok: false };

const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
export function isOverlayMessage(v: unknown): v is OverlayMessage {
  if (!v || typeof v !== 'object') return false;
  const m = v as Record<string, unknown>;
  switch (m.type) {
    case 'OVERLAY_HELLO': return typeof m.token === 'string';
    case 'MATCH_RUN': return typeof m.jobId === 'string';
    case 'ANSWER_RUN': { const ask = m.ask as AnswerAsk | undefined; return !!ask && typeof ask.jobId === 'string' && typeof ask.question === 'string' && !!ask.question.trim() && (ask.lang === 'zh' || ask.lang === 'en') && (ask.limit === null || (number(ask.limit?.max) && (ask.limit.unit === 'chars' || ask.limit.unit === 'words'))); }
    case 'OVERLAY_SIZE': return number(m.height);
    case 'OVERLAY_DRAG': return ['start', 'move', 'end'].includes(m.phase as string) && number(m.dx) && number(m.dy);
    case 'OVERLAY_HOVER': return typeof m.on === 'boolean';
    case 'OVERLAY_THEME': return m.theme === 'dark' || m.theme === 'light';
    case 'OVERLAY_POS': return m.pos === null || (typeof m.pos === 'object' && number((m.pos as { x?: unknown }).x) && number((m.pos as { y?: unknown }).y));
    case 'OVERLAY_CLOSE': case 'OVERLAY_LOST': case 'OVERLAY_CHECK': case 'RADAR_CHECK': return true;
    default: return false;
  }
}
