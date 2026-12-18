// 嵌在网页里、用户看不见的小框架（0 大小、透明、挪到页面外）不读也不填：正规招聘页里嵌的第三方小框架可以藏一张表收走资料。
// 小框架自己量不出自己在外面看不看得见，所以让外面那层来量：
//   1. 每个 frame 里放一个监听（在插件自己的隔离环境里，网页脚本改不了它记的东西）
//   2. 小框架向上一层说「量我」；上一层靠消息的来源窗口认出是哪个 <iframe>，量完回给它一个随机口令，自己记下「口令 → 看不看得见」
//   3. 把各层记的收上来对：小框架拿到的口令在上一层记的是看得见、上一层自己也看得见，才算
// 口令只发给那一个窗口，别的小框架拿不到。防不住的：最外层网页自己就是恶意的（它能替小框架转交口令），那种情况靠 src/page/autofill.ts 的 seen 挡同一页里藏着的框。

interface Told { kids: Record<string, boolean>; mine: string[] }
type Run = <A extends unknown[], R>(func: (...args: A) => R, args: A) => Promise<{ frameId: number; result?: R }[]>;
/** 一个 frame 里只放一个监听；每次量（tag）各记各的：填写和浮窗每秒一次的查看会同时在量，不能互相盖掉。只留最近几次的 */
interface Hub { states: Map<string, Told> }

/* v8 ignore start -- 这三个函数整个搬进网页里跑，真插件测试（npm run try-overlay -- --fill）里验 */
function listen(tag: string): void {
  const w = window as unknown as { __intoaiFrameHub?: Hub };
  let hub = w.__intoaiFrameHub;
  if (!hub) {
    const made: Hub = hub = w.__intoaiFrameHub = { states: new Map() };
    const all = (root: Document | ShadowRoot): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('*')).flatMap((e) => [...(e.matches('iframe, frame, object, embed') ? [e] : []), ...(e.shadowRoot ? all(e.shadowRoot) : [])]);
    const shown = (frame: HTMLElement): boolean => {
      const box = frame.getBoundingClientRect();
      // 在页面外：滚回去也看不到。外面几层自己能滚的，滚过的距离也算上（只有里面一层能滚的网页，填的时候会往下滚）
      let up = scrollY; let left = scrollX;
      for (let node = frame.parentElement; node; node = node.parentElement) { up += node.scrollTop; left += node.scrollLeft; }
      if (box.width < 8 || box.height < 8 || box.right + left <= 0 || box.bottom + up <= 0) return false;
      for (let node: Element | null = frame; node; node = node.parentElement ?? (node.getRootNode() as ShadowRoot).host ?? null) {
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.1 || /inset\(\s*(?:[5-9]\d|100)(?:\.\d+)?%|(?:circle|ellipse)\(\s*0(?:px|%)?(?![.\d])/.test(style.clipPath) || /rect\(0(?:px)?[, ]+0(?:px)?[, ]+0(?:px)?[, ]+0(?:px)?\)/.test(style.clip)) return false;
        if (node !== frame && style.overflow !== 'visible') { const outer = node.getBoundingClientRect(); if (outer.width < 8 || outer.height < 8) return false; }
      }
      return true;
    };
    addEventListener('message', (event) => {
      const data = event.data as { intoaiFrame?: string; ask?: boolean; key?: string } | null;
      const state = data && typeof data === 'object' && typeof data.intoaiFrame === 'string' ? made.states.get(data.intoaiFrame) : undefined;
      if (!state) return;
      if (data!.ask && event.source && event.source !== window) {
        const frame = all(document).find((f) => (f as HTMLIFrameElement).contentWindow === event.source);
        const key = crypto.randomUUID(); state.kids[key] = !!frame && shown(frame);
        (event.source as Window).postMessage({ intoaiFrame: data!.intoaiFrame, key }, '*');
      } else if (typeof data!.key === 'string' && parent !== window && event.source === parent) state.mine.push(data!.key);
    }, true);
  }
  if (!hub.states.has(tag)) { hub.states.set(tag, { kids: {}, mine: [] }); for (const old of hub.states.keys()) if (hub.states.size > 8) hub.states.delete(old); }
}
function askUp(tag: string): void { if (parent !== window) parent.postMessage({ intoaiFrame: tag, ask: true }, '*'); }
function told(tag: string): Told | null { return (window as unknown as { __intoaiFrameHub?: Hub }).__intoaiFrameHub?.states.get(tag) ?? null; }
/* v8 ignore stop */

/** 各层报上来的，算出哪些 frame 用户看得见。最外层（0）总是算 */
export function pickShown(ids: number[], reports: Map<number, Told | null>): number[] {
  const ok = new Map<number, boolean>([[0, true]]);
  const check = (id: number, depth = 0): boolean => {
    if (ok.has(id)) return ok.get(id)!;
    const mine = reports.get(id)?.mine ?? []; let result = false;
    // 口令只该收到一个；收到几个不一样的，是有人在冒充上一层
    if (depth < 16 && new Set(mine).size === 1) for (const [up, report] of reports) if (up !== id && report?.kids[mine[0]!] === true && check(up, depth + 1)) { result = true; break; }
    ok.set(id, result); return result;
  };
  return ids.filter((id) => check(id));
}

export async function shownFrames(run: Run, ids: number[], wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))): Promise<number[]> {
  if (ids.every((id) => id === 0)) return ids;
  const tag = crypto.randomUUID();
  await run(listen, [tag]); await run(askUp, [tag]);
  let reports = new Map<number, Told | null>();
  // 消息一来一回要一小会儿；等到每个小框架都拿到口令，最多 600 毫秒
  for (let i = 0; i < 12; i++) {
    await wait(i ? 50 : 20);
    reports = new Map((await run(told, [tag])).map((r) => [r.frameId, r.result ?? null]));
    if (ids.every((id) => id === 0 || reports.get(id)?.mine.length)) break;
  }
  return pickShown(ids, reports);
}
