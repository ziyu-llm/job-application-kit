// @vitest-environment happy-dom
// 确认 page / ui 写 DOM 测试需要的模拟网页环境可用
import { expect, it } from 'vitest';

it('happy-dom 可用：能建元素、能读选中文字', () => {
  document.body.innerHTML = '<p id="jd">熟悉 PyTorch</p>';
  const range = document.createRange();
  range.selectNodeContents(document.getElementById('jd')!);
  window.getSelection()!.addRange(range);
  expect(window.getSelection()!.toString()).toBe('熟悉 PyTorch');
});
