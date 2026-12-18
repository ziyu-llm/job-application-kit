// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { planAutofill, type AutoValue } from '../contracts';
import { pivot } from '../../tests/fixtures/personas/pivot';
import { runAutofill } from '../entrypoints/overlay/autofill';
import { adderSection, createAutofill } from './autofill';

afterEach(() => document.body.replaceChildren());

/** 浮窗那一头和网页直接连起来跑一整遍 */
async function run(lang: 'zh' | 'en' = 'en', signal = new AbortController().signal, onProgress?: () => void, profile = pivot) {
  const page = createAutofill(document);
  return (await runAutofill({
    tabId: 1, profile, lang, signal, onProgress,
    connection: {
      frames: async () => [0],
      ask: async (_t, _f, m) => m.type === 'SCAN_FORM' ? { type: 'FORM_SCANNED', scan: page.scan() } : m.type === 'AUTOFILL_FIELD' ? page.fill(m.fieldToken, m.value) : m.type === 'ADD_ENTRY' ? page.addEntry(m.token) : m.type === 'UPLOAD_FILE' ? page.upload(m.fieldToken, m) : null,
    },
  })).filled;
}
const val = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
const entry = (i: number) => `<div class="entry"><label for="t${i}">Job Title*</label><input id="t${i}"><label for="c${i}">Company*</label><input id="c${i}"><label for="d${i}">Description</label><textarea id="d${i}"></textarea></div>`;

it('填基本信息，不覆盖已有内容，不碰勾选、提交、下一步', async () => {
  document.body.innerHTML = `<form><label for="f">First Name*</label><input id="f"><label for="e">Email</label><input id="e" value="old@example.com">
    <label for="p">Phone</label><input id="p" type="tel"><label><input id="agree" type="checkbox"> I agree</label><label>Why us?<textarea id="why"></textarea></label>
    <button id="submit">Submit application</button><button type="button" id="next">Next</button><button type="button" id="save">Save and Continue</button></form>`;
  const clicked = vi.fn(); document.querySelectorAll('button, #agree').forEach((b) => b.addEventListener('click', clicked));
  document.querySelector('form')!.addEventListener('submit', clicked);
  expect(await run()).toBe(2);
  expect([val('f'), val('e'), val('p').includes('136'), val('why')]).toEqual(['Ruolan', 'old@example.com', true, '']);
  expect(clicked).not.toHaveBeenCalled();
});

it('资料里有两段实习：自动加出第二段并填对，再点一次不重复加', async () => {
  document.body.innerHTML = `<section><h3>Work Experience</h3><div id="list"></div><button type="button" id="add">+ Add another</button></section><section><h3>Skills</h3><button type="button" id="skill">Add</button></section>`;
  let count = 0; const skill = vi.fn();
  document.getElementById('skill')!.addEventListener('click', skill);
  document.getElementById('add')!.addEventListener('click', () => setTimeout(() => document.getElementById('list')!.insertAdjacentHTML('beforeend', entry(++count)), 20));
  expect(await run()).toBe(6);
  expect([count, val('c1'), val('c2')]).toEqual([2, expect.stringContaining('Thornbury Insights'), 'Muchuan Consulting']);
  expect(val('d2')).toContain('household survey');
  expect(await run()).toBe(0);
  expect(count).toBe(2); expect(skill).not.toHaveBeenCalled();
});

it('没有小标题，只是各放一个盒子：看盒子里是公司还是学校，照样加段', async () => {
  const school = (i: number) => `<label for="s${i}">School*</label><input id="s${i}">`;
  document.body.innerHTML = `<form><label for="e">Email</label><input id="e"><div><div id="jobs">${entry(1)}</div><button type="button" id="a1">Add another</button></div><div><div id="edu">${school(1)}</div><button type="button" id="a2">Add another</button></div><button>Submit</button></form>`;
  let jobs = 1; let edu = 1;
  document.getElementById('a1')!.addEventListener('click', () => document.getElementById('jobs')!.insertAdjacentHTML('beforeend', entry(++jobs)));
  document.getElementById('a2')!.addEventListener('click', () => document.getElementById('edu')!.insertAdjacentHTML('beforeend', school(++edu)));
  await run();
  expect([jobs, edu, val('c2'), val('s1'), val('s2')]).toEqual([2, 2, 'Muchuan Consulting', 'Chengxi University', 'Nanting University of Finance and Economics']);
});

it('小标题只包住第一段、没包住「添加」按钮，也能加', async () => {
  document.body.innerHTML = `<form><div id="box"><div><h3>Employment</h3>${entry(1)}</div><button type="button" id="a">Add another</button></div></form>`;
  document.getElementById('a')!.addEventListener('click', (e) => (e.target as Element).insertAdjacentHTML('beforebegin', entry(2)));
  await run();
  expect([val('c1'), val('c2')]).toEqual([expect.stringContaining('Thornbury'), 'Muchuan Consulting']);
});

it('网页把填进去的内容清掉时，不会一直重填', async () => {
  document.body.innerHTML = '<label for="f">First Name</label><input id="f">';
  const input = document.getElementById('f') as HTMLInputElement; const seen = vi.fn(() => { input.value = ''; });
  input.addEventListener('change', seen);
  expect(await run()).toBe(0);
  expect(seen).toHaveBeenCalledTimes(1);
});

it('点了停下就不再往下填', async () => {
  document.body.innerHTML = '<label for="f">First Name</label><input id="f"><label for="l">Last Name</label><input id="l">';
  const stop = new AbortController();
  expect(await run('en', stop.signal, () => stop.abort())).toBe(1);
  expect(val('l')).toBe('');
});

it('一个标题下面有区号和号码两格时，只认第一格；陷阱框不碰', () => {
  document.body.innerHTML = '<div><span>手机号</span><input id="a"><input id="b"></div><div style="display:none"><label for="h">邮箱</label><input id="h"></div><div aria-hidden="true"><label for="g">邮箱</label><input id="g"></div>';
  expect(createAutofill(document).scan().fields.map((f) => f.label)).toEqual(['手机号']);
});

it('年月分开的框，跟着外面的 From / To 走', () => {
  document.body.innerHTML = `<h4>Work Experience 1</h4><label for="c">Company</label><input id="c">
    <fieldset><legend>From*</legend><input aria-label="Month"><input aria-label="Year"></fieldset><fieldset><legend>To*</legend><input aria-label="Month"><input aria-label="Year"></fieldset>`;
  const plan = planAutofill(createAutofill(document).scan(), { profile: pivot, lang: 'en' });
  expect(plan.fills.map((f) => f.value).slice(1)).toEqual(['06', '2026', '09', '2026']);
});

function customSelect(options: string[]) {
  document.body.innerHTML = '<label id="l" for="s">Degree</label><div id="box"><div id="now">Select...</div><input id="s" role="combobox" aria-controls="menu"></div><div id="menu" role="listbox"></div>';
  const menu = document.getElementById('menu')!; const input = document.getElementById('s') as HTMLInputElement;
  input.addEventListener('mousedown', () => { menu.innerHTML = options.map((o) => `<div role="option">${o}</div>`).join(''); });
  menu.addEventListener('click', (e) => { document.getElementById('now')!.textContent = (e.target as Element).textContent; menu.replaceChildren(); input.value = ''; });
}
const degree: AutoValue = { target: 'education.degree', value: 'M.S.' };
it('网站自己画的下拉框：选唯一对得上的；没有就留空，不留打进去的字', async () => {
  customSelect(["Bachelor's Degree", "Master's Degree"]);
  let page = createAutofill(document);
  expect(await page.fill(page.scan().fields[0]!.fieldToken, degree)).toMatchObject({ ok: true });
  expect(document.getElementById('now')!.textContent).toBe("Master's Degree");
  expect(page.scan().fields[0]!.value).toBe("Master's Degree");

  customSelect(["Bachelor's Degree", 'High School']);
  page = createAutofill(document);
  expect(await page.fill(page.scan().fields[0]!.fieldToken, degree)).toMatchObject({ ok: false });
  expect([val('s'), document.getElementById('now')!.textContent]).toEqual(['', 'Select...']);
});

it('没标 role 的选项外面有 aria-live、底下一直挂着「加载中」：照样马上选上', async () => {
  for (const [attr, foot] of [['aria-live="polite"', ''], ['', '<div>加载中...</div>']]) {
    document.body.innerHTML = `<label for="s">Degree</label><div id="box"><div id="now"></div><input id="s" role="combobox"></div><div id="pop" ${attr} style="position:absolute"></div>`;
    const pop = document.getElementById('pop')!; const input = document.getElementById('s') as HTMLInputElement;
    input.addEventListener('mousedown', () => { pop.innerHTML = `<div>Bachelor's Degree</div><div>Master's Degree</div>${foot}`; });
    pop.addEventListener('click', (e) => { document.getElementById('now')!.textContent = (e.target as Element).textContent; pop.replaceChildren(); input.value = ''; });
    const page = createAutofill(document); const at = Date.now();
    expect(await page.fill(page.scan().fields[0]!.fieldToken, degree)).toMatchObject({ ok: true }); expect(document.getElementById('now')!.textContent).toBe("Master's Degree"); expect(Date.now() - at).toBeLessThan(3000);
  }
}, 20000);

it('选项要从网上查、显示 Loading 时多等一会儿', async () => {
  document.body.innerHTML = '<label for="s">Location (City)</label><div id="box"><div id="now"></div><input id="s" role="combobox" aria-controls="menu"></div><div id="menu" role="listbox"></div>';
  const menu = document.getElementById('menu')!; const input = document.getElementById('s') as HTMLInputElement; let asked = '';
  input.addEventListener('input', () => {
    if (!input.value) return;
    asked = input.value; menu.textContent = 'Loading...';
    setTimeout(() => { menu.innerHTML = '<div role="option">New York, New York, United States</div>'; }, 3200);
  });
  menu.addEventListener('click', (e) => { document.getElementById('now')!.textContent = (e.target as Element).textContent; menu.replaceChildren(); input.value = ''; });
  const page = createAutofill(document);
  expect(await page.fill(page.scan().fields[0]!.fieldToken, { target: 'basic.city', value: 'New York, NY' })).toMatchObject({ ok: true });
  expect(asked).toBe('New York');
}, 10000);

it('点开时先冒出读屏提示，再显示 Loading，选项过一会儿才到：等到了再选，不急着打字去搜（Greenhouse 的学历）', async () => {
  // 只有打了字才筛；资料里是 M.S.，选项叫 Master's Degree，打字搜不到
  document.body.innerHTML = '<label for="s">Degree</label><div id="box"><div id="now"></div><input id="s" role="combobox"></div>';
  const input = document.getElementById('s') as HTMLInputElement; const box = document.getElementById('box')!; let loaded = false; let asking = false;
  const draw = () => { document.getElementById('menu')?.remove(); const all = ["Bachelor's Degree", "Master's Degree"].filter((x) => x.includes(input.value));
    document.getElementById('live')?.remove(); box.insertAdjacentHTML('beforeend', `<span id="live" aria-live="polite" style="position:absolute;width:1px;height:1px;overflow:hidden">Select is focused, type to refine list</span><div id="menu" style="position:absolute">${!loaded ? (asking ? '<div>Loading...</div>' : '') : all.length ? all.map((x) => `<div role="option">${x}</div>`).join('') : '<div>No options</div>'}</div>`); };
  input.addEventListener('mousedown', () => { draw(); setTimeout(() => { asking = true; draw(); }, 120); setTimeout(() => { loaded = true; draw(); }, 1500); }); input.addEventListener('input', () => { if (document.getElementById('menu')) draw(); });
  box.addEventListener('click', (e) => { const one = (e.target as Element).closest('[role=option]'); if (!one) return; document.getElementById('now')!.textContent = one.textContent; input.value = ''; document.getElementById('menu')!.remove(); });
  const page = createAutofill(document); await page.fill(page.scan().fields[0]!.fieldToken, { target: 'education.degree', value: 'M.S.' });
  expect(document.getElementById('now')!.textContent).toBe("Master's Degree");
}, 15000);

it.each([
  ['<button type="button">+ Add</button>', 'experience'], ['<button type="button">Add Another</button>', 'experience'], ['<button type="button">＋ 添加实习经历</button>', 'internship'],
  ['<button type="button">Add education</button>', 'education'], ['<a href="#">添加</a>', 'experience'],
  ['<form><button>Add</button></form>', null], ['<a href="/apply">Add</a>', null], ['<button type="button">Add and continue</button>', null], ['<button type="button">Submit</button>', null],
  ['<button type="button">添加附件</button>', null], ['<button type="button">Add Skill</button>', null], ['<button type="button">Address</button>', null], ['<button type="button">新增并提交</button>', null],
])('「添加」按钮认得严：%s → %s', (html, expected) => {
  document.body.innerHTML = html;
  expect(adderSection(document.querySelector<HTMLElement>('button, a')!, 'experience')).toBe(expected);
});

it('单选题：读得到题目和选项，只点对得上的那一项', async () => {
  document.body.innerHTML = '<fieldset><legend>Are you open to relocation?*</legend><input type="radio" name="w" id="y"><label for="y">Yes</label><input type="radio" name="w" id="n"><label for="n">No</label></fieldset>';
  const page = createAutofill(document); const field = page.scan().fields[0]!;
  expect(field).toMatchObject({ tag: 'radio', label: 'Are you open to relocation?', options: ['Yes', 'No'], value: '' });
  expect(await page.fill(field.fieldToken, { target: 'form.relocate', value: 'No' })).toMatchObject({ ok: true });
  expect([(document.getElementById('y') as HTMLInputElement).checked, (document.getElementById('n') as HTMLInputElement).checked]).toEqual([false, true]);
});

it('Workday 经历页：目前在职打勾、年月框、网址一块加到够', async () => {
  const date = (name: string, i: number) => `<fieldset><legend><label>${name}*</label></legend><div aria-labelledby="now"><input role="spinbutton" aria-label="Month" id="${name}m${i}">/<input role="spinbutton" aria-label="Year" id="${name}y${i}"></div></fieldset>`;
  const job = (i: number) => `<div><h5>Work Experience ${i}</h5><label for="t${i}">Job Title*</label><input id="t${i}"><label for="c${i}">Company*</label><input id="c${i}">
    <label for="now${i}">I currently work here</label><input type="checkbox" id="now${i}">${date('From', i)}${date('To', i)}<label for="r${i}">Role Description</label><textarea id="r${i}"></textarea></div>`;
  document.body.innerHTML = `<div id="now">current value is MM/YYYY</div><div><h4>Work Experience</h4>${job(1)}${job(2)}</div>
    <div><h4>Websites</h4><div id="webs"></div><button type="button" id="add">Add</button></div>
    <div><h4>Social Network URLs</h4><label for="li">Please provide a link to your LinkedIn profile:</label><input id="li"></div>
    <label><input type="checkbox" id="terms"> I agree to the terms</label>`;
  let webs = 0;
  document.getElementById('add')!.addEventListener('click', () => document.getElementById('webs')!.insertAdjacentHTML('beforeend', `<div><h5>Websites ${++webs}</h5><label for="u${webs}">URL*</label><input id="u${webs}"></div>`));
  // 月份框会把「06」记成「6」；收到「离开」事件会把月份弄丢
  document.querySelectorAll<HTMLInputElement>('[aria-label="Month"]').forEach((m) => {
    m.addEventListener('input', () => { if (/^0\d$/.test(m.value)) m.value = m.value.slice(1); });
    m.addEventListener('focusout', () => { m.value = ''; });
  });
  const basic = (key: string, value: string) => ({ id: `shared.basic.0.${key}`, section: 'basic' as const, index: 0, key, lang: 'shared' as const, value, quote: value });
  const profile = { ...pivot, formInfo: { ...pivot.formInfo, linkedin: 'https://linkedin.example.com/in/ruolan-xu' }, fields: [
    ...pivot.fields.filter((f) => !['github', 'website'].includes(f.key)).map((f) => (f.lang === 'en' && f.section === 'experience' && f.index === 0 && f.key === 'end' ? { ...f, value: 'Present' } : f)),
    basic('github', 'github.example.com/ruolan-xu'), basic('website', 'https://ruolan.example.com'),
  ] };
  const again = () => run('en', undefined, undefined, profile);
  await again();
  const checked = (id: string) => (document.getElementById(id) as HTMLInputElement).checked;
  expect([checked('now1'), checked('now2'), checked('terms')]).toEqual([true, false, false]);
  expect([val('Fromm1'), val('Fromy1'), val('Tom1'), val('Toy1')]).toEqual(['6', '2026', '', '']);
  expect([val('Fromm2'), val('Fromy2'), val('Tom2'), val('Toy2')]).toEqual(['7', '2024', '9', '2024']);
  expect([val('r1') !== '', val('u1'), val('u2'), val('li')]).toEqual([true, 'https://github.example.com/ruolan-xu', 'https://ruolan.example.com', 'https://linkedin.example.com/in/ruolan-xu']);
  expect(await again()).toBe(0); expect(webs).toBe(2);
});

it('只剩别的块有「添加」时，不把网址、技能的按钮当成加经历的', async () => {
  document.body.innerHTML = `<form><div><h4>Work Experience</h4>${entry(1)}</div><div><h4>Languages</h4><button type="button" class="other">Add</button></div><div><h4>Certifications</h4><button type="button" class="other">Add</button></div></form>`;
  const clicked = vi.fn(); document.querySelectorAll('.other').forEach((b) => b.addEventListener('click', clicked));
  await run();
  expect(clicked).not.toHaveBeenCalled();
});

it('必填标记是「✱」的（Lever）也认得出', async () => {
  document.body.innerHTML = '<form><label>Full name ✱<input id="n"></label><label>Email ✱<input id="e"></label></form>';
  expect(await run()).toBe(2); expect(val('e')).toContain('@');
});

it('认得出必填：属性、标题上的星号、画星号的元素；旁边那格的不算', () => {
  document.body.innerHTML = '<div><label for="a">Email*</label><input id="a"></div><div><label for="b">City</label><input id="b"></div><div><label for="c">Phone</label><input id="c" aria-required="true"></div><div class="field"><div class="title-x"><span>籍贯</span><span class="required-asterisk-x"></span></div><input></div><div class="field"><div class="title-x"><span>民族</span></div><input></div>';
  expect(createAutofill(document).scan().fields.map((x) => !!x.required)).toEqual([true, false, true, true, false]);
});

it('边打边搜的所在地：选中对得上的那项；离开时没选中会被网站清空', async () => {
  document.body.innerHTML = '<label><div>Current location ✱</div><div><input id="loc" type="text"><div class="dropdown-container"></div></div></label>';
  const input = document.getElementById('loc') as HTMLInputElement; const list = document.querySelector('.dropdown-container')!; let chosen = '';
  input.addEventListener('keyup', () => { list.innerHTML = ['Suzhou, Jiangsu, CHN', 'Suzhou, Su Hsien, Anhui, CHN'].map((x) => `<div>${x}</div>`).join(''); });
  list.addEventListener('click', (e) => { chosen = input.value = (e.target as HTMLElement).textContent!; });
  input.addEventListener('blur', () => { if (input.value !== chosen) input.value = ''; });
  const auto = createAutofill(document); const field = auto.scan().fields[0]!;
  expect((await auto.fill(field.fieldToken, { target: 'basic.city', value: 'Suzhou', raw: 'Jiangsu|中国大陆' })).ok).toBe(true);
  expect(input.value).toBe('Suzhou, Jiangsu, CHN');
});

it('「Yes / No」两个按钮的题：按资料点，不触发提交；岗位不在美国就留空', async () => {
  const form = (country: string) => `<script type="application/ld+json">{"@type":"JobPosting","jobLocation":{"address":{"addressCountry":"${country}"}}}</script><h1>Analyst</h1><form><label for="e">Email*</label><input id="e">
    <div><label for="x">Are you authorized to work in the country where the job is located?*</label><div><button aria-pressed="false">Yes</button><button aria-pressed="false">No</button></div></div></form>`;
  const submitted = vi.fn();
  for (const [country, want] of [['USA', 'No'], ['Canada', undefined]]) {
    document.body.innerHTML = form(country!); document.querySelector('form')!.addEventListener('submit', () => submitted());
    document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => b.setAttribute('aria-pressed', 'true')));
    await run('en', undefined, undefined, { ...pivot, formInfo: { ...pivot.formInfo, usWorkAuth: '没有' } });
    expect(document.querySelector('[aria-pressed="true"]')?.textContent).toBe(want);
  }
  expect(submitted).not.toHaveBeenCalled();
});

it('没写类型的按钮画的下拉框和选项在表单里：点开、选中都不触发提交；没写类型的「添加」按钮不点', async () => {
  document.body.innerHTML = `<form id="whole"><label for="e">Email*</label><input id="e">
    <div><label id="cl">Country*</label><button id="country" aria-haspopup="listbox" aria-labelledby="cl">Select One</button><div id="menu"></div></div>
    <section><h3>Work Experience</h3><div id="list">${entry(1)}</div><button id="add">+ Add another</button></section></form>`;
  const submitted = vi.fn(); document.getElementById('whole')!.addEventListener('submit', (e) => { submitted(); e.preventDefault(); });
  const country = document.getElementById('country')!; const menu = document.getElementById('menu')!;
  country.addEventListener('click', () => { menu.innerHTML = ['China', 'United States'].map((o) => `<button role="option">${o}</button>`).join(''); });
  menu.addEventListener('click', (e) => { country.textContent = (e.target as HTMLElement).textContent; menu.innerHTML = ''; });
  let count = 1; document.getElementById('add')!.addEventListener('click', () => document.getElementById('list')!.insertAdjacentHTML('beforeend', entry(++count)));
  const auto = createAutofill(document); const scan = auto.scan();
  const field = scan.fields.find((x) => x.label.includes('Country'))!;
  expect((await auto.fill(field.fieldToken, { target: 'basic.country', value: 'China' })).ok).toBe(true);
  expect(country.textContent).toBe('China');
  expect([scan.adders, count]).toEqual([[], 1]);
  expect(submitted).not.toHaveBeenCalled();
});

it('网页在按下鼠标（mousedown）时就提交表单：填写的整个过程中都拦住（复审发现）', async () => {
  document.body.innerHTML = `<form id="whole"><label id="cl">Country*</label><button type="button" id="country" aria-haspopup="listbox" aria-labelledby="cl">Select One</button><div id="menu"></div></form>`;
  const form = document.getElementById('whole') as HTMLFormElement; const submitted = vi.fn(); form.addEventListener('submit', (e) => { submitted(); e.preventDefault(); });
  const country = document.getElementById('country')!; const menu = document.getElementById('menu')!;
  country.addEventListener('mousedown', () => form.requestSubmit());
  country.addEventListener('click', () => { menu.innerHTML = ['China', 'United States'].map((o) => `<div role="option">${o}</div>`).join(''); });
  menu.addEventListener('mousedown', (e) => { form.requestSubmit(); country.textContent = (e.target as HTMLElement).textContent; menu.innerHTML = ''; });
  const auto = createAutofill(document); const field = auto.scan().fields.find((x) => x.label.includes('Country'))!;
  await auto.fill(field.fieldToken, { target: 'basic.country', value: 'China' });
  expect(submitted).not.toHaveBeenCalled();
  // 不在填的时候，网页自己的提交照常
  form.requestSubmit(); expect(submitted).toHaveBeenCalledTimes(1);
});

it('网站在选了年份以后过一会儿把月份改回 1 月：再扫一遍时看得出来，重填一次（招银云创 Moka 偶发，2026-12-18）', async () => {
  document.body.innerHTML = `<form><label for="y">开始年份</label><select id="y"><option value=""></option><option>2025</option><option>2026</option></select>
    <label for="m">开始月份</label><select id="m"><option value=""></option>${Array.from({ length: 12 }, (_, i) => `<option>${i + 1}</option>`).join('')}</select></form>`;
  const year = document.getElementById('y') as HTMLSelectElement; const month = document.getElementById('m') as HTMLSelectElement;
  let at = 0; year.addEventListener('change', () => { at = Date.now(); setTimeout(() => { month.value = '1'; }, 400); });
  const auto = createAutofill(document); const fields = auto.scan().fields; const token = (label: string) => fields.find((f) => f.label.includes(label))!.fieldToken;
  expect((await auto.fill(token('年份'), { target: 'education.start', value: '2026' })).ok).toBe(true);
  expect((await auto.fill(token('月份'), { target: 'education.start', value: '9' })).ok).toBe(true);
  expect(Date.now() - at).toBeLessThan(400); await new Promise((done) => setTimeout(done, 450)); expect(month.value).toBe('1');
  const again = auto.scan().fields; expect(again.find((f) => f.label.includes('月份'))).toMatchObject({ value: '1', parsed: true }); expect(again.find((f) => f.label.includes('年份'))!.parsed).toBeUndefined();
  expect((await auto.fill(token('月份'), { target: 'education.start', value: '9', replace: true })).ok).toBe(true); expect(month.value).toBe('9');
  // 只重填一次：网站又改回去，就不再跟它来回改
  month.value = '1'; expect(auto.scan().fields.find((f) => f.label.includes('月份'))!.parsed).toBeUndefined();
});
