import type { OverlayPos } from '../contracts';

export const OVERLAY_WIDTH = 368;
/** 没拖过时离网页右上角多远；最高也留出这么多 */
const EDGE = 16;
/** 拖动时离窗口边至少多远 */
const GAP = 8;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export interface Box { x: number; y: number; width: number; height: number }
/** 浮窗放在哪、多大：随内容变高，高不过窗口；拖不出窗口，窗口变小也整个看得见 */
export function overlayBox(pos: OverlayPos, content: number, view: { width: number; height: number }): Box {
  const width = Math.max(0, Math.min(OVERLAY_WIDTH, view.width - GAP * 2));
  const height = Math.max(0, Math.min(Math.ceil(content), view.height - EDGE * 2));
  return {
    width, height,
    x: clamp(pos ? pos.x : view.width - width - EDGE, GAP, Math.max(GAP, view.width - width - GAP)),
    y: clamp(pos ? pos.y : EDGE, GAP, Math.max(GAP, view.height - height - GAP)),
  };
}
