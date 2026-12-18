// 浮窗：顶部能拖、中间随网页变、底部两个入口。照原型 app.html 的 ?p=side
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { managerHash, textLang, type Job, type ManagerRoute, type OverlayMessage } from '../../contracts';
import { looksLikeJobUrl } from '../../page/job-page';
import { useTheme } from '../../ui/theme';
import { readJobs, watchJobs } from '../../storage';
import { seenFormSlot } from '../../storage/fill-tabs';
import { pageConnection, safely, type PanelConnection } from './connection';
import { useFormWatch } from './form-watch';
import { collectedOn, sameJd } from '../../storage/jobs';
import { FillPage } from './FillPage';
import { CollectRow, JobPage } from './JobPage';
import { Loading, OtherPage } from './OtherPage';
import { useFocused } from './useFocused';
import { jobOnPage, langOn, useApplyTabs, usePage } from './usePage';
import { pickedOn, usePageJob } from './usePageJob';
import { useStored } from './useStored';
import '../../styles/intoai.css';
import './overlay.css';

export type OpenMain = (route: ManagerRoute) => { href: string; onClick: (event: MouseEvent) => void };
export const mainUrl = (route: ManagerRoute) => browser.runtime.getURL('/manager.html') + managerHash(route);
/** 主页面一律开在新标签页，正在看的网页不动 */
const openMain: OpenMain = route => ({ href: mainUrl(route), onClick: event => { event.preventDefault(); safely(() => browser.tabs.create({ url: mainUrl(route) })); } });

/** 内容跟着网页变：网申页给自动填写，岗位页给一键收岗位和匹配度，其他网页给新岗位和待办 */
function Content({ tabId, connection }: { tabId: number; connection: PanelConnection }) {
  const { page, reread } = usePage(tabId);
  const jobs = useStored(readJobs, watchJobs);
  const applyTabs = useApplyTabs();
  const [busy, setBusy] = useState(false);
  const { read, checked } = usePageJob(connection, tabId, page?.url);
  const jd = read?.jd ?? null;
  const collected = page && jobs.value ? collectedOn(jobs.value, { url: page.url, jd, picked: pickedOn(read), opened: id => applyTabs?.[id] === tabId }) : undefined;
  const guessed = page && jobs.value && applyTabs ? jobOnPage(jobs.value, page, tabId, applyTabs) : undefined;
  // 页面上没有描述、也没选中字，只是网址和某个岗位收的那页一样：这个标签页是从另一个岗位点「打开投递页」开的、投递链接也对得上，算那个（几个岗位共用一个投递页）
  const opened = (one?: Job) => !!one && applyTabs?.[one.id] === tabId;
  const byUrlOnly = !!collected && jd === null && !pickedOn(read) && !opened(collected);
  // 网页上写着另一份岗位描述，就不是猜的那个岗位。同一个岗位在两个网站上写法会有出入，所以放宽到一半；语言不同的没法比，不因此否掉
  const job = (byUrlOnly && opened(guessed) ? guessed : collected) ?? (guessed && jd && textLang(jd) === textLang(guessed.jd.text) && !sameJd(guessed.jd.text, jd, .5) ? undefined : guessed);
  const seen = useMemo(() => seenFormSlot(tabId), [tabId]);
  const form = useFormWatch(connection, page ? tabId : undefined, page?.url ?? '', page ? langOn(page, job) : 'zh', job, seen);
  const { focused, forget } = useFocused(tabId, page?.url);
  const asks = form.look?.questions ?? [];
  const wanted = !!focused && !focused.field.filled && asks.some(one => one.fieldToken === focused.field.questionToken);
  // 网页一开始常是空壳，表单出来以后再认一次语言
  const shape = form.look?.keys.length;
  useEffect(() => { if (shape) reread(); }, [shape]);
  if (!page || !form.checked && !busy || !checked && !busy && !form.onForm || !applyTabs || (!jobs.value && !jobs.failed)) return <Loading />;
  // 收过的岗位交完表、跳到没有表单的页面：留在这里，好点「标记为已投递」
  if (busy || form.onForm || wanted || (job && (form.seen || (!jd && asks.length > 0)))) return <FillPage connection={connection} tabId={tabId} page={page} form={form} read={read} job={job} jobs={jobs.value ?? []} focused={focused} forget={forget} openMain={openMain} onBusy={setBusy} skeleton={<Loading />} />;
  if (collected || jd || read?.jobLike || looksLikeJobUrl(page.url)) return <JobPage connection={connection} tabId={tabId} page={page} read={read} job={collected} openMain={openMain} />;
  return <OtherPage openMain={openMain} before={<CollectRow connection={connection} tabId={tabId} page={page} read={read} />} />;
}

export function Overlay({ tabId, connection = pageConnection }: { tabId: number; connection?: PanelConnection }) {
  const [theme] = useTheme();
  const [blocked, setBlocked] = useState(false);
  const header = useRef<HTMLElement>(null); const body = useRef<HTMLDivElement>(null); const inner = useRef<HTMLDivElement>(null); const footer = useRef<HTMLElement>(null);
  /** 浏览器放大了几倍 */
  const zoom = useRef(1);
  const tell = (message: OverlayMessage) => safely(() => browser.tabs.sendMessage(tabId, message, { frameId: 0 }));

  useEffect(() => tell({ type: 'OVERLAY_THEME', theme }), [theme]);
  useEffect(() => {
    const page = document.documentElement; const enter = () => tell({ type: 'OVERLAY_HOVER', on: true }); const leave = () => tell({ type: 'OVERLAY_HOVER', on: false });
    page.addEventListener('pointerenter', enter); page.addEventListener('pointerleave', leave);
    return () => { page.removeEventListener('pointerenter', enter); page.removeEventListener('pointerleave', leave); };
  }, []);
  useEffect(() => {
    const changed = (info: { tabId: number; newZoomFactor: number }) => { if (info.tabId === tabId) zoom.current = info.newZoomFactor; };
    browser.tabs.onZoomChange.addListener(changed);
    void browser.tabs.getZoom(tabId).then(now => { zoom.current = now; }).catch(() => {});
    return () => browser.tabs.onZoomChange.removeListener(changed);
  }, [tabId]);
  // 内容多高就告诉外壳多高；外壳按窗口大小封顶，放不下的在中间那一块里滚动
  useLayoutEffect(() => {
    const parts = [header.current!, inner.current!, footer.current!];
    const measure = () => {
      const space = getComputedStyle(body.current!);
      tell({ type: 'OVERLAY_SIZE', height: parts.reduce((sum, part) => sum + part.getBoundingClientRect().height, 0) + (parseFloat(space.paddingTop) || 0) + (parseFloat(space.paddingBottom) || 0) });
    };
    const watcher = new ResizeObserver(measure);
    parts.forEach(part => watcher.observe(part));
    measure();
    return () => watcher.disconnect();
  }, []);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = () => { setBlocked(true); clearTimeout(timer); timer = setTimeout(() => setBlocked(false), 5000); };
    window.addEventListener('overlay-blocked', show);
    return () => { clearTimeout(timer); window.removeEventListener('overlay-blocked', show); };
  }, []);

  /** 按住顶部拖动。浮窗自己在动，窗口里的坐标会跟着变，所以看屏幕坐标；屏幕坐标不跟着浏览器放大，要除回来 */
  function drag(event: PointerEvent<HTMLElement>) {
    if (event.button || (event.target as Element).closest('button')) return;
    const bar = event.currentTarget; const from = { x: event.screenX, y: event.screenY };
    const moved = (to: globalThis.PointerEvent) => ({ dx: (to.screenX - from.x) / zoom.current, dy: (to.screenY - from.y) / zoom.current });
    bar.setPointerCapture(event.pointerId);
    // 只点了一下不算拖：记了位置以后，窗口变宽就不再跟着右上角
    let dragging = false;
    const move = (next: globalThis.PointerEvent) => {
      const by = moved(next);
      if (!dragging) { if (Math.hypot(by.dx, by.dy) < 3) return; dragging = true; tell({ type: 'OVERLAY_DRAG', phase: 'start', dx: 0, dy: 0 }); }
      tell({ type: 'OVERLAY_DRAG', phase: 'move', ...by });
    };
    const end = (last: globalThis.PointerEvent) => {
      if (dragging) tell({ type: 'OVERLAY_DRAG', phase: 'end', ...moved(last) });
      bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', end); bar.removeEventListener('pointercancel', end);
    };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  }

  return <aside className="pop" aria-label="IntoAI">
    <header ref={header} onPointerDown={drag}><b>IntoAI</b><button type="button" className="ib" data-always aria-label="关闭" title="关闭" onClick={() => safely(() => browser.runtime.sendMessage({ type: 'OVERLAY_CLOSE' } satisfies OverlayMessage))}><svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button></header>
    <div className="popb" ref={body}><div ref={inner}>
      {blocked && <p role="alert" className="warn blocked">浮窗被网页内容遮挡，暂时无法操作。</p>}
      <Content tabId={tabId} connection={connection} />
    </div></div>
    <footer ref={footer}>
      <a className="u" {...openMain({ page: 'resume' })}><svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.8" /><path d="M4.5 20c.9-4 3.8-6 7.5-6s6.6 2 7.5 6" /></svg>我的资料</a>
      <a className="o" {...openMain({ page: 'board' })}>打开主页面<svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 16L17 7M9.5 7H17v7.5" /></svg></a>
    </footer>
  </aside>;
}
