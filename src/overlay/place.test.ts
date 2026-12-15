import { describe, expect, it } from 'vitest';
import { isOverlayMessage } from '../contracts';
import { overlayBox } from './place';

const view = { width: 1280, height: 800 };
describe('浮窗放在哪、多大', () => {
  it('没拖过靠右上角，随内容变高，高不过窗口', () => {
    expect(overlayBox(null, 312.4, view)).toEqual({ x: 896, y: 16, width: 368, height: 313 });
    expect(overlayBox(null, 5000, view).height).toBe(768);
  });
  it('拖到窗口外面会停在边上；窗口变小整个还看得见', () => {
    expect(overlayBox({ x: 5000, y: 5000 }, 300, view)).toMatchObject({ x: 904, y: 492 });
    expect(overlayBox({ x: -50, y: -50 }, 300, view)).toMatchObject({ x: 8, y: 8 });
    const small = overlayBox({ x: 800, y: 500 }, 600, { width: 320, height: 400 });
    expect(small.x + small.width).toBeLessThanOrEqual(320);
    expect(small.y + small.height).toBeLessThanOrEqual(400);
  });
});

it('不认识的、格式不对的消息丢掉', () => {
  expect(isOverlayMessage({ type: 'OVERLAY_POS', pos: { x: 1, y: 2 } })).toBe(true);
  expect(isOverlayMessage({ type: 'OVERLAY_POS', pos: null })).toBe(true);
  for (const bad of [null, 'OVERLAY_CLOSE', { type: 'x' }, { type: 'OVERLAY_POS', pos: { x: '1', y: 2 } }, { type: 'OVERLAY_SIZE', height: NaN }, { type: 'OVERLAY_HELLO' }, { type: 'OVERLAY_DRAG', phase: 'jump', dx: 0, dy: 0 }]) expect(isOverlayMessage(bad)).toBe(false);
});
