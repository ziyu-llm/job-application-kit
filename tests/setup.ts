import { beforeEach } from 'vitest';

// pdf.js 取绘制指令（认加粗，任务单 21）要用 Map 的 getOrInsertComputed，Chrome 有，这个版本的 Node 还没有
for (const proto of [Map.prototype, WeakMap.prototype] as { getOrInsertComputed?: unknown; getOrInsert?: unknown; has(k: unknown): boolean; get(k: unknown): unknown; set(k: unknown, v: unknown): unknown }[]) {
  proto.getOrInsertComputed ??= function (this: typeof proto, key: unknown, make: (key: unknown) => unknown) { if (!this.has(key)) this.set(key, make(key)); return this.get(key); };
  proto.getOrInsert ??= function (this: typeof proto, key: unknown, value: unknown) { if (!this.has(key)) this.set(key, value); return this.get(key); };
}

// 同样是 pdf.js 要用、Chrome 有的：Promise.try（Node 24 起有）、Uint8Array 的 toHex（Node 25 起有）
const promise = Promise as unknown as { try?: unknown };
promise.try ??= (fn: (...args: unknown[]) => unknown, ...args: unknown[]) => new Promise((done) => { done(fn(...args)); });
const bytes = Uint8Array.prototype as unknown as { toHex?: unknown };
bytes.toHex ??= function (this: Uint8Array) { return Array.from(this, (b) => b.toString(16).padStart(2, '0')).join(''); };

/** happy-dom 没有 navigator.locks；每个测试给一份新的，上个测试没跑完的查询不会占着锁。只做到代码用到的：排队、ifAvailable、谁占着 */
function fakeLocks() {
  const tails = new Map<string, Promise<unknown>>();
  const held = new Map<string, number>();
  return {
    request(name: string, options: unknown, callback?: unknown) {
      const work = (callback ?? options) as (lock: { name: string } | null) => unknown;
      const ifAvailable = callback !== undefined && (options as { ifAvailable?: boolean }).ifAvailable;
      if (ifAvailable && held.get(name)) return Promise.resolve().then(() => work(null));
      held.set(name, (held.get(name) ?? 0) + 1);
      const run = (tails.get(name) ?? Promise.resolve()).then(() => work({ name })).finally(() => held.set(name, held.get(name)! - 1));
      tails.set(name, run.catch(() => {}));
      return run;
    },
    query: async () => ({ held: [...held].filter(([, count]) => count > 0).map(([name]) => ({ name })) }),
  };
}

beforeEach(() => { Object.defineProperty(navigator, 'locks', { value: fakeLocks(), configurable: true }); });
