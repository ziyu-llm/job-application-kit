import { afterEach, expect, it, vi } from 'vitest';
import { getEngine } from './engine-client';
import { extractResumeText } from '../engine/resume';

afterEach(() => vi.unstubAllGlobals());

it('返回真实 engine 的三个方法，构造时不发送请求', () => {
  const fetch = vi.fn(() => { throw new Error('测试禁止联网'); });
  vi.stubGlobal('fetch', fetch);
  const engine = getEngine({ apiKey: 'fixture-only' });
  expect(engine.extractResumeText).toBe(extractResumeText);
  expect(engine.splitFields).toBeTypeOf('function');
  expect(engine.buildMatch).toBeTypeOf('function');
  expect(fetch).not.toHaveBeenCalled();
});
