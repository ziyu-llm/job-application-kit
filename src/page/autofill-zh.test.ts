// @vitest-environment happy-dom
// 中文网申常见的自画组件。每一条都来自 2026-12-13 在 Moka、Ant Design、Element Plus 上真的碰到过的问题。
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Profile } from '../contracts';
import { pivot } from '../../tests/fixtures/personas/pivot';
import { runAutofill, timing } from '../entrypoints/overlay/autofill';
import { createAutofill } from './autofill';

beforeEach(() => Object.defineProperty(HTMLInputElement.prototype, 'files', { configurable: true, get() { return this._files ?? []; }, set(v) { this._files = v; } }));
afterEach(() => { document.body.replaceChildren(); Reflect.deleteProperty(HTMLInputElement.prototype, 'files'); });

async function run(profile: Profile = pivot) {
  const web = createAutofill(document);
  return runAutofill({
    tabId: 1, profile, lang: 'zh', signal: new AbortController().signal, readFile: async () => btoa('%PDF-'),
    connection: { frames: async () => [0], ask: async (_t, _f, m) => m.type === 'SCAN_FORM' ? { type: 'FORM_SCANNED', scan: web.scan() } : m.type === 'AUTOFILL_FIELD' ? web.fill(m.fieldToken, m.value) : m.type === 'ADD_ENTRY' ? web.addEntry(m.token) : m.type === 'UPLOAD_FILE' ? web.upload(m.fieldToken, m) : null },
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

it('选完年份，过一会儿网站才把已经选好的月份改回 1 月：点一次也能改回资料里的（招银云创 Moka 偶发，2026-12-18）', async () => {
  document.body.innerHTML = `<form><h3>教育经历</h3><div>${item('学校名称', '<input id="school">')}${item('就读时间', ['y1', 'm1', 'y2', 'm2'].map((id) => select(id, id[0] === 'y' ? '年' : '月')).join(''))}</div></form>`;
  const years = Array.from({ length: 12 }, (_, i) => String(2030 - i)); const months = Array.from({ length: 12 }, (_, i) => String(i + 1));
  for (const n of [1, 2]) { wire(`y${n}`, years, () => setTimeout(() => { document.querySelector(`#m${n} .display-value`)!.textContent = '1'; }, 300)); wire(`m${n}`, months); }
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

// 2026-12-14 飞书招聘：整张表一开始只有几格，「添加」是 div 画的，起止月份连 input 都没有，下拉框的 input 藏着
it('飞书：div 画的「添加」、年月两列并排的起止时间、input 藏起来的下拉框', async () => {
  const period = (id: string) => `<div class="item-label">起止时间</div><div id="${id}" class="date-picker period">${['YYYY-MM', 'YYYY-MM'].map((t) => `<div class="date-picker-label"><span>${t}</span></div>`).join('<div class="line"></div>')}</div>`;
  const picker = (id: string, withNow: boolean) => {
    const labels = [...document.querySelectorAll<HTMLElement>(`#${id} .date-picker-label`)];
    labels.forEach((label, i) => label.addEventListener('click', (e) => {
      e.stopPropagation(); document.querySelectorAll('.pop').forEach((x) => x.remove());
      const pop = document.createElement('div'); pop.className = 'pop'; pop.style.position = 'absolute'; let year = '';
      const years = [...(i && withNow ? ['至今'] : []), ...Array.from({ length: 12 }, (_, k) => String(2030 - k))];
      pop.innerHTML = [years, Array.from({ length: 12 }, (_, k) => String(k + 1).padStart(2, '0'))].map((col) => `<div>${col.map((t) => `<div>${t}</div>`).join('')}</div>`).join('');
      pop.addEventListener('click', (ev) => { ev.stopPropagation(); const t = (ev.target as Element).textContent!; if (t.length === 4) { year = t; return; } label.firstElementChild!.textContent = t === '至今' ? t : `${year}-${t}`; pop.remove(); if (!i) labels[1]!.click(); });
      document.body.append(pop);
    }));
  };
  const degree = (id: string) => `<div class="item-label">学历</div><div id="${id}" class="x-select"><div role="combobox"><div class="hint">请选择</div><div style="display:none"><input></div></div></div>`;
  const block = (title: string, id: string) => `<div class="section" id="${id}"><div class="section-title"><p>${title}</p></div><div class="list"></div><div class="addMore"><i></i><span class="addMore-add">添加</span></div></div>`;
  document.body.innerHTML = `<div><div class="item-label">姓名</div><input id="n"></div>${block('教育经历', 'edu')}${block('项目经历', 'pro')}<div class="section"><div class="section-title"><p>证书</p></div><div class="addMore" id="other"><span class="addMore-add">添加</span></div></div>`;
  const other = vi.fn(); document.getElementById('other')!.addEventListener('click', other);
  const wireAdd = (id: string, body: (n: number) => string, ready: (n: number) => void) => { let n = 0; document.querySelector(`#${id} .addMore`)!.addEventListener('click', () => { n++; document.querySelector(`#${id} .list`)!.insertAdjacentHTML('beforeend', `<div>${body(n)}</div>`); ready(n); }); };
  wireAdd('edu', (n) => `<div><div class="item-label">学校</div><input id="s${n}"></div><div>${degree(`d${n}`)}</div><div>${period(`e${n}`)}</div>`, (n) => {
    picker(`e${n}`, true);
    const box = document.querySelector<HTMLElement>(`#d${n} [role=combobox]`)!;
    box.addEventListener('click', () => { if (document.querySelector('.menu')) return; const menu = document.createElement('ul'); menu.className = 'menu'; menu.innerHTML = ['博士', '硕士', '本科'].map((t) => `<li role="option">${t}</li>`).join(''); menu.addEventListener('click', (ev) => { box.querySelector<HTMLElement>('.hint')!.style.display = 'none'; box.insertAdjacentHTML('afterbegin', `<div>${(ev.target as Element).textContent}</div>`); menu.remove(); }); document.body.append(menu); });
  });
  wireAdd('pro', (n) => `<div><div class="item-label">项目名称</div><input id="p${n}"></div><div>${period(`t${n}`)}</div>`, (n) => picker(`t${n}`, true));
  const profile = { ...pivot, fields: pivot.fields.map((x) => (x.lang === 'zh' && x.section === 'project' && x.index === 0 && x.key === 'end' ? { ...x, value: '至今' } : x)) };
  await run(profile);
  const text = (id: string) => [...document.querySelectorAll(`#${id} .date-picker-label`)].map((e) => e.textContent);
  expect([val('n'), val('s1'), val('s2'), document.getElementById('s3')]).toEqual(['许若澜', expect.any(String), expect.any(String), null]);
  expect([text('e1'), text('e2')]).toEqual([['2025-09', '2027-06'], ['2021-09', '2025-06']]);
  expect([1, 2].map((n) => document.querySelector(`#d${n} [role=combobox] > div`)!.textContent)).toEqual(['硕士', '本科']);
  expect(text('t1')[1]).toBe('至今');
  expect(other).not.toHaveBeenCalled();
  expect(await run(profile)).toMatchObject({ filled: 0 });
}, 20_000);

// 2026-12-14 飞书新版表单：下拉框是只读的搜索框，选中的字排在它前面；日历上月份只写 01～12；长列表只画看得见的几项
it('飞书新版：标题下面的说明、选好后的字都不当成标题，月份没有「月」字也会点，选项要往下滚才有', async () => {
  const select = (title: string, id: string) => `<div class="item"><div class="item-label"><label>${title}</label></div><div><div class="ud__select" id="${id}"><div class="ud__select__selector"><div class="ud__select__selector__content"><div class="ud__select__selector__search"><input type="search" role="combobox" readonly></div></div><div class="ud__select__arrow"><svg></svg></div></div></div></div></div>`;
  const text = (title: string, id: string) => `<div class="item"><div class="item-label"><label>${title}</label></div><div><label class="wrap"><input id="${id}"></label></div></div>`;
  const month = (id: string) => `<div class="x-range-picker-input"><label class="wrap"><input id="${id}"></label><i class="icon"></i></div>`;
  const wire = (id: string, options: string[]) => {
    const box = document.getElementById(id)!;
    box.addEventListener('click', () => {
      if (document.querySelector('.menu')) return;
      const menu = document.createElement('div'); menu.className = 'menu'; menu.style.overflowY = 'hidden';
      // 一次只画 3 项
      const draw = () => { const from = Math.round(menu.scrollTop / 30); menu.innerHTML = options.slice(from, from + 3).map((t) => `<div><span>${t}</span></div>`).join(''); };
      let top = 0; Object.defineProperties(menu, { clientHeight: { value: 90 }, scrollHeight: { value: options.length * 30 }, scrollTop: { get: () => top, set: (v: number) => { top = Math.min(v, options.length * 30 - 90); draw(); } } });
      draw(); menu.addEventListener('click', (e) => { box.querySelector('.ud__select__selector__content')!.insertAdjacentHTML('afterbegin', `<div class="ud__select__selector__selectItem">${(e.target as Element).textContent}</div>`); menu.remove(); });
      document.body.append(menu);
    });
  };
  const calendar = (id: string) => document.getElementById(id)!.addEventListener('click', () => {
    const pop = document.createElement('div'); pop.style.position = 'absolute'; let year = 2026; document.querySelectorAll('.cal').forEach((c) => c.remove()); pop.className = 'cal';
    const draw = (years: boolean) => { pop.innerHTML = `<div><div><span class="head">${year}</span><button><svg></svg></button></div><button><svg></svg></button><button><svg></svg></button></div>${(years ? Array.from({ length: 20 }, (_, k) => String(2020 + k)) : Array.from({ length: 12 }, (_, k) => String(k + 1).padStart(2, '0'))).map((t) => `<div><b>${t}</b></div>`).join('')}`; };
    draw(false); pop.addEventListener('click', (e) => { e.stopPropagation(); const t = e.target as Element; if (t.matches('.head')) return draw(true); if (!t.matches('b')) return; if (t.textContent!.length === 4) { year = Number(t.textContent); return draw(false); } (document.getElementById(id) as HTMLInputElement).value = `${year}-${t.textContent}`; pop.remove(); });
    document.body.append(pop);
  });
  document.body.innerHTML = `<div class="block"><div class="block-title"><p>教育经历</p></div>${text('学校名称', 's')}${select('学历', 'd')}<div class="item"><div class="item-label"><label>起止时间</label></div><div class="item-label-desc">无准确的毕业时间可填写预计毕业时间</div><div class="period">${month('from')}<i>-</i>${month('to')}</div></div></div>
    <div class="block"><div class="block-title"><p>社交账号</p></div><div id="rows"></div><button type="button" id="more">添加</button></div>`;
  wire('d', ['博士', 'MBA', '大专', '高中', '本科', '硕士']); calendar('from'); calendar('to');
  let n = 0; document.getElementById('more')!.addEventListener('click', () => { n++; document.getElementById('rows')!.insertAdjacentHTML('beforeend', `<div>${select('社交平台', `p${n}`)}${text('URL / ID', `u${n}`)}</div>`); wire(`p${n}`, ['微博', '知乎', 'Github', '领英']); });
  const profile = { ...pivot, fields: [...pivot.fields.filter((x) => x.key !== 'github' && x.key !== 'website'), { ...pivot.fields.find((x) => x.lang === 'zh' && x.section === 'basic')!, key: 'github', value: 'github.com/example-ruolan' }] };
  await run(profile);
  const picked = (id: string) => [...document.querySelectorAll(`#${id} .ud__select__selector__selectItem`)].map((e) => e.textContent);
  expect([picked('d'), val('from'), val('to')]).toEqual([['硕士'], '2025-09', '2027-06']);
  expect([picked('p1'), val('u1'), picked('p2'), document.getElementById('p3')]).toEqual([['Github'], 'https://github.com/example-ruolan', ['领英'], null]);
  // 资料里的结束时间只有年份：开始照填，结束留空，不替用户编月份，说清是哪一段
  for (const id of ['from', 'to']) (document.getElementById(id) as HTMLInputElement).value = '';
  const yearOnly = { ...profile, fields: profile.fields.map((x) => (x.lang === 'zh' && x.section === 'education' && x.index === 0 && x.key === 'end' ? { ...x, value: '2027' } : x)) };
  const school = profile.fields.find((x) => x.lang === 'zh' && x.section === 'education' && x.index === 0 && x.key === 'school')!.value;
  const result = await run(yearOnly);
  expect([val('from'), val('to'), result.noMonth]).toEqual(['2025-09', '', [school]]);
}, 20_000);

it('点了「添加」，新冒出来的框认不出：只加一次，别的照样填', async () => {
  document.body.innerHTML = `<div><label>姓名</label><input id="n"></div><div><h3>实习经历</h3><div id="list"></div><button type="button" id="more">添加</button></div>`;
  const more = vi.fn(() => document.getElementById('list')!.insertAdjacentHTML('beforeend', '<div><span>暗号</span><input></div>'));
  document.getElementById('more')!.addEventListener('click', more);
  await run(pivot);
  expect(more).toHaveBeenCalledTimes(1); expect(val('n')).toBe('许若澜');
}, 20_000);

it('空着的必填下拉框下面写着「必填项未填写」：还是算空着', () => {
  document.body.innerHTML = `<div class="field"><div class="name">意向工作城市<span class="required">*</span></div><div><div><label class="sd-Select-container"><span></span><input role="combobox" placeholder="选择意向工作城市"><div class="sd-Input-message"><span></span>必填项未填写</div></label></div></div></div>`;
  expect(createAutofill(document).scan().fields.map((f) => f.value)).toEqual(['']);
});

it('选项列表还展开着：里面的字不当标题，框照样是必填', () => {
  document.body.innerHTML = `<div class="field"><div class="title-a"><span>意向工作城市</span><span class="required-asterisk"></span></div><div class="ctrl"><div class="drop"><span><input role="combobox" placeholder="选择意向工作城市"></span><div class="menu"><div class="item-title">湖北</div></div></div></div></div>`;
  expect(createAutofill(document).scan().fields.map((f) => f.required)).toEqual([true]);
});
