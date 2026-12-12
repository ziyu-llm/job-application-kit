// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ContentScriptContext } from 'wxt/utils/content-script-context';

type Listener = (message: unknown, sender: unknown, sendResponse: (response: unknown) => void) => void;
const errors: unknown[] = [];
const onError = (event: ErrorEvent) => { errors.push(event.error); event.preventDefault(); };

/** 一份插件连接。重新加载插件后，Chrome 会把旧脚本手里的 runtime 整个拿走。 */
function plugin() {
  const listeners = new Set<Listener>();
  const runtime = {
    id: 'plugin',
    sendMessage: vi.fn(async (_message: unknown) => undefined),
    onMessage: { addListener: (l: Listener) => listeners.add(l), removeListener: (l: Listener) => listeners.delete(l) },
  };
  const ask = (message: unknown) => {
    const answers: unknown[] = [];
    for (const listener of listeners) listener(message, {}, answer => answers.push(answer));
    return answers;
  };
  return { runtime, ask };
}

const api = vi.hoisted((): { runtime?: unknown } => ({}));
vi.mock('wxt/browser', () => ({ browser: api }));

async function start() {
  const { default: script } = await import('../entrypoints/content');
  const ctx = new ContentScriptContext('content', { noScriptStartedPostMessage: true });
  await script.main(ctx as never);
  return ctx;
}

beforeEach(() => {
  errors.length = 0;
  vi.stubGlobal('defineContentScript', (definition: unknown) => definition);
  vi.stubGlobal('browser', api);
  window.addEventListener('error', onError);
  document.body.innerHTML = '<label>姓名 <input id="name"></label><label>邮箱 <input id="mail"></label>';
});
afterEach(() => { window.removeEventListener('error', onError); vi.unstubAllGlobals(); });

const focus = (id: string) => document.getElementById(id)!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
const focused = (p: ReturnType<typeof plugin>) => p.runtime.sendMessage.mock.calls.filter(([m]) => (m as { type: string }).type === 'FIELD_FOCUSED').length;

it('插件重新加载后，旧脚本让位给新脚本时不报错，点框只由新脚本报一次', async () => {
  const before = plugin(); api.runtime = before.runtime;
  const old = await start();
  api.runtime = undefined;
  // 新脚本启动时会发这个通知；此刻旧脚本的 runtime 已经没了
  const started = (ContentScriptContext as unknown as { SCRIPT_STARTED_MESSAGE_TYPE: string }).SCRIPT_STARTED_MESSAGE_TYPE;
  document.dispatchEvent(new CustomEvent(started, { detail: { contentScriptName: 'content', messageId: 'new' } }));
  expect(errors).toEqual([]);
  expect(old.signal.aborted).toBe(true);

  const after = plugin(); api.runtime = after.runtime;
  await start();
  focus('name');
  expect(focused(before)).toBe(0);
  expect(focused(after)).toBe(1);
});

it('插件还在、脚本被再放一次时，只有新脚本回话', async () => {
  const p = plugin(); api.runtime = p.runtime;
  await start(); await start();
  expect(errors).toEqual([]);
  expect(p.ask({ type: 'GET_PAGE_LANG' })).toHaveLength(1);
  focus('name');
  expect(focused(p)).toBe(1);
});

it('插件没了又没有新脚本时，旧脚本一发现就自己停下', async () => {
  const p = plugin(); api.runtime = p.runtime;
  const ctx = await start();
  api.runtime = undefined;
  focus('name');
  expect(errors).toEqual([]);
  expect(ctx.signal.aborted).toBe(true);
});
