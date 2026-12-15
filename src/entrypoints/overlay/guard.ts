/**
 * 防骗点击：网页能盖住浮窗、把它调透明，骗用户点下去。浏览器确认浮窗真的整个看得见，按钮才生效。
 * 关闭按钮不拦：点了只是关掉。防不住的：网页在点下去的一瞬间挪开浮窗（ADR 0009）。
 */
export function guardClicks(root: HTMLElement): void {
  let visible = false; let seen = false;
  const options: IntersectionObserverInit & { trackVisibility: boolean; delay: number } = { trackVisibility: true, delay: 100, threshold: [0, .5, .9, 1] };
  const observer = new IntersectionObserver(entries => {
    visible = (entries.at(-1) as IntersectionObserverEntry & { isVisible?: boolean }).isVisible === true;
    seen ||= visible;
    root.dataset.visible = String(visible);
  }, options);
  observer.observe(root);
  // 浮窗被网页藏起来又放回来以后，Chrome 不会自己重新判断，按钮会一直没反应。看不见的时候隔一会儿重新看一次
  setInterval(() => { if (!visible) { observer.unobserve(root); observer.observe(root); } }, 400);
  const check = (event: Event) => {
    if (event.isTrusted && (visible || (event.target as Element).closest?.('[data-always]'))) return;
    event.preventDefault(); event.stopImmediatePropagation();
    // 刚打开、弹出动画还没放完时点到的不算被遮挡
    if (event.type === 'click' && seen) window.dispatchEvent(new Event('overlay-blocked'));
  };
  // 键盘按回车、空格也会变成 click
  for (const type of ['click', 'auxclick', 'submit', 'change', 'drop']) window.addEventListener(type, check, true);
}
