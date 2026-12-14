// @vitest-environment happy-dom
// 中文网申常见的自画组件。每一条都来自 2026-12-13 在 Moka、Ant Design、Element Plus 上真的碰到过的问题。
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Profile } from '../contracts';
import { pivot } from '../../tests/fixtures/personas/pivot';
import { runAutofill } from '../entrypoints/sidepanel/autofill';
import { createAutofill } from './autofill';

beforeEach(() => Object.defineProperty(HTMLInputElement.prototype, 'files', { configurable: true, get() { return this._files ?? []; }, set(v) { this._files = v; } }));
afterEach(() => { document.body.replaceChildren(); Reflect.deleteProperty(HTMLInputElement.prototype, 'files'); });

async function run(profile: Profile = pivot) {
  const web = createAutofill(document);
  return runAutofill({
    tabId: 1, profile, lang: 'zh', signal: new AbortController().signal, readFile: async () => btoa('%PDF-'),
    connection: { frames: async () => [0], ask: async (_t, _f, m) => m.type === 'SCAN_FORM' ? { type: 'FORM_SCANNED', scan: web.scan() } : m.type === 'AUTOFILL_FIELD' ? web.fill(m.fieldToken, m.value) : m.type === 'ADD_ENTRY' ? web.addEntry(m.token) : web.upload(m.fieldToken, m) },
  });
}
const val = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
const now = (id: string) => document.querySelector(`#${id} .display-value`)!.textContent;
/** Moka 的下拉框：选中的字画在 span 里，弹窗挂在 body 上 */
const select = (id: string, hint = '请选择', value = '') => `<label id="${id}" class="sd-Select-container-x"><span class="sd-Select-display-value display-value">${value}</span><input placeholder="${value ? '' : hint}"><i class="arrow"></i></label>`;
function wire(id: string, options: string[], picked: (text: string) => void = () => {}) {
  const box = document.getElementById(id)!; let menu: HTMLElement | null = null;
  const close = () => { menu?.remove(); menu = null; };
  box.querySelector('input')!.addEventListener('click', (e) => {
    e.stopPropagation(); if (menu) return;
    menu = document.createElement('div'); menu.style.position = 'fixed'; menu.innerHTML = options.map((o) => `<div><span>${o}</span></div>`).join(''); document.body.append(menu);
    menu.addEventListener('click', (ev) => { ev.stopPropagation(); const text = (ev.target as Element).textContent!; box.querySelector('.display-value')!.textContent = text; close(); picked(text); });
  });
  document.body.addEventListener('click', close);
}
const item = (title: string, body: string) => `<div class="item"><div class="item-title">${title}</div><div class="item-body">${body}</div></div>`;

it('一个标题管着区号和号码：号码填进第二格，不写横线', async () => {
  document.body.innerHTML = `<form>${item('手机号码', `${select('code', '', '+86')}<input id="p" placeholder="请输入手机号">`)}${item('姓名', '<input id="n">')}</form>`;
  await run();
  expect([val('p'), val('n'), now('code')]).toEqual(['13600008192', '许若澜', '+86']);
});

it('自画的下拉框：点开看冒出来的字，选唯一对得上的', async () => {
  document.body.innerHTML = `<form>${item('性别', select('g'))}${item('政治面貌', select('s'))}</form>`;
  wire('g', ['男', '女']); wire('s', ['中共党员', '群众']);
  await run();
  expect([now('g'), now('s')]).toEqual(['女', '']); // 没有「共青团员」就留空
});

it('选了年份、网站自动把月份设成 1 月：改成资料里的月份', async () => {
  document.body.innerHTML = `<form><h3>教育经历</h3><div>${item('学校名称', '<input id="school">')}${item('就读时间', ['y1', 'm1', 'y2', 'm2'].map((id) => select(id, id[0] === 'y' ? '年' : '月')).join(''))}</div></form>`;
  const years = Array.from({ length: 12 }, (_, i) => String(2030 - i)); const months = Array.from({ length: 12 }, (_, i) => String(i + 1));
  for (const n of [1, 2]) { wire(`y${n}`, years, () => { const m = document.querySelector(`#m${n} .display-value`)!; if (!m.textContent) m.textContent = '1'; }); wire(`m${n}`, months); }
  const one = { ...pivot, fields: pivot.fields.filter((f) => f.section !== 'education' || f.index === 0) };
  await run(one);
  expect(['y1', 'm1', 'y2', 'm2'].map(now)).toEqual(['2025', '9', '2027', '6']);
}, 20000);

/** 只认得出字的日历：点月份就先写上 1 号（Element Plus） */
function calendar() {
  document.body.innerHTML = `<form>${item('出生日期', '<div class="el-date-editor"><i class="el-icon"></i><input id="b"></div>')}${item('姓名', '<input id="n">')}</form>`;
  const input = document.getElementById('b') as HTMLInputElement; let menu: HTMLElement | null = null; let view = 'day'; let y = 2002; let m = 12; const clicks = vi.fn();
  const cells = (list: (string | number)[]) => list.map((t) => `<span class="c">${t}</span>`).join('');
  const draw = () => { menu!.innerHTML = view === 'year' ? cells(Array.from({ length: 10 }, (_, i) => `${2000 + i}年`)) : view === 'month' ? `<span class="c">${y} 年</span>${cells(Array.from({ length: 12 }, (_, i) => `${i + 1}月`))}` : `<span class="c">${y} 年</span><span class="c">${m} 月</span>${cells(Array.from({ length: 31 }, (_, i) => i + 1))}`; };
  const close = () => { menu?.remove(); menu = null; };
  input.addEventListener('click', (e) => { e.stopPropagation(); if (menu) return; y = 2026; view = 'day'; menu = document.createElement('div'); menu.style.position = 'absolute'; document.body.append(menu); draw();
    menu.addEventListener('click', (ev) => { ev.stopPropagation(); clicks(); const t = (ev.target as Element).textContent!;
      if (view === 'year') { y = parseInt(t); view = 'month'; } else if (view === 'month') { if (/月/.test(t)) { m = parseInt(t); view = 'day'; input.value = `${y}-${m}-1`; } else view = 'year'; }
      else if (/年/.test(t)) view = 'year'; else if (/月/.test(t)) view = 'month'; else { input.value = `${y}-${m}-${t}`; return close(); }
      draw(); }); });
  document.body.addEventListener('click', close);
  return clicks;
}
it('日历：点到年、月、日', async () => { calendar(); await run(); expect(val('b')).toBe('2002-8-16'); });
it('日历要选到哪一天、资料里只有年月：一下都不点，提醒补', async () => {
  const clicks = calendar();
  const result = await run({ ...pivot, formInfo: { ...pivot.formInfo, birthDate: '2002-08' } });
  expect([val('b'), result.missing.includes('birthDate')]).toEqual(['', true]); expect(clicks).not.toHaveBeenCalled();
});

it('登录小窗里的邮箱和验证码不填', async () => {
  document.body.innerHTML = `<form>${item('姓名', '<input id="n">')}${item('邮箱', '<input id="e">')}${['a', 'b', 'c', 'd'].map((i) => item(`其他 ${i}`, '<input>')).join('')}</form><div class="modal"><input id="le" placeholder="请输入邮箱"><input id="lc" placeholder="请输入验证码"></div>`;
  await run();
  expect([val('e'), val('le'), val('lc')]).toEqual([expect.stringContaining('@'), '', '']);
});

it('收到简历会自动解析的网站：先传，等它改完再填，解析错的改回来', async () => {
  document.body.innerHTML = `<form>${item('上传简历', '<div><input id="r" type="file" style="display:none"><button type="button">上传简历</button></div><p>上传附加简历后，会自动解析、填充申请表信息。</p>')}${item('姓名', '<input id="n">')}${item('邮箱', '<input id="e">')}</form>`;
  const before = vi.fn();
  document.getElementById('r')!.addEventListener('change', (ev) => { before(val('n')); setTimeout(() => { (ev.target as Element).nextElementSibling!.textContent = 'Resume_zh.pdf'; (document.getElementById('n') as HTMLInputElement).value = '解析错的名字'; }, 300); });
  const profile = { ...pivot, resumes: { ...pivot.resumes, zh: { ...pivot.resumes.zh!, file: { id: 'z', name: 'Resume_zh.pdf', type: 'application/pdf' } } } };
  const result = await run(profile);
  expect(before).toHaveBeenCalledExactlyOnceWith('');
  expect([val('n'), result.resumeProblem]).toEqual(['许若澜', undefined]);
}, 20000);

it('校验冒出来的红字不是标题，也不是填好的内容', async () => {
  const red = '<div class="sd-Input-message">必填项未填写</div>';
  document.body.innerHTML = `<form>${item('性别', select('g').replace('</label>', `${red}</label>`))}${item('语种', `<label class="sd-Input-container"><input id="l">${red}</label>`)}${item('邮箱', '<input id="e"><div class="ant-form-item-explain-error">请填邮箱</div>')}${item('姓名', '<input id="n">')}</form>`;
  wire('g', ['男', '女']);
  await run();
  expect([now('g'), val('l'), val('e'), val('n')]).toEqual(['女', '英语', expect.stringContaining('@'), '许若澜']);
});
