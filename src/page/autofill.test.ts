// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { planAutofill, type AutoValue } from '../contracts';
import { pivot } from '../../tests/fixtures/personas/pivot';
import { runAutofill } from '../entrypoints/sidepanel/autofill';
import { adderSection, createAutofill } from './autofill';

afterEach(() => document.body.replaceChildren());

/** 侧边栏和网页直接连起来跑一整遍 */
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

it.each([
  ['<button type="button">+ Add</button>', 'experience'], ['<button type="button">Add Another</button>', 'experience'], ['<button type="button">＋ 添加实习经历</button>', 'internship'],
  ['<button type="button">Add education</button>', 'education'], ['<a href="#">添加</a>', 'experience'],
  ['<form><button>Add</button></form>', null], ['<a href="/apply">Add</a>', null], ['<button type="button">Add and continue</button>', null], ['<button type="button">Submit</button>', null],
  ['<button type="button">添加附件</button>', null], ['<button type="button">Add Skill</button>', null], ['<button type="button">Address</button>', null], ['<button type="button">新增并提交</button>', null],
])('「添加」按钮认得严：%s → %s', (html, expected) => {
  document.body.innerHTML = html;
  expect(adderSection(document.querySelector<HTMLElement>('button, a')!, 'experience')).toBe(expected);
});

it('Workday 的两层搜索框：先进「Website」，再选和网址对得上的公司官网', async () => {
  const happy = (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM; happy.setURL('https://northlake.example.com/apply');
  document.body.innerHTML = '<label for="s">How Did You Hear About Us?*</label><div data-uxi-widget-type="multiselect"><input id="s" type="text" data-uxi-widget-type="selectinput" data-uxi-multiselect-id="m"><ul data-automation-id="selectedItemList"></ul></div><div id="pop"></div>';
  const pop = document.getElementById('pop')!; const clicked: string[] = [];
  const show = (names: string[], group: boolean) => {
    pop.innerHTML = `${group ? '' : '<button data-automation-id="backButton"></button>'}<div data-automation-id="activeListContainer" role="listbox">${names.map((n) => `<div role="option" aria-setsize="${names.length}"><div data-automation-id="promptLeafNode" data-uxi-multiselect-id="m" data-uxi-multiselectlistitem-hassidecharm="${group}"><div data-automation-label="${n}">${n}</div></div></div>`).join('')}</div>`;
    pop.querySelectorAll('[data-automation-id="promptLeafNode"]').forEach((e) => e.addEventListener('click', () => {
      const name = e.textContent!; clicked.push(name);
      if (group) show(name === 'Website' ? ['Alumni Program', 'NORTHLAKE.COM', 'Udacity'] : ['Other'], false);
      else { document.querySelector('[data-automation-id="selectedItemList"]')!.innerHTML = `<li><div data-automation-id="selectedItem"><p data-automation-label="${name}">${name}</p></div></li>`; pop.replaceChildren(); }
    }));
  };
  document.getElementById('s')!.addEventListener('click', () => show(['Job Board', 'University', 'Website'], true));
  const page = createAutofill(document); const field = page.scan().fields[0]!;
  expect(field).toMatchObject({ tag: 'combobox', value: '' });
  expect(await page.fill(field.fieldToken, { target: 'form.jobSource', value: 'Company Website', raw: '公司官网' })).toMatchObject({ ok: true });
  expect(clicked).toEqual(['Website', 'NORTHLAKE.COM']); expect(page.scan().fields[0]!.value).toBe('NORTHLAKE.COM');
});

it('单选题：读得到题目和选项，只点对得上的那一项', async () => {
  document.body.innerHTML = '<fieldset><legend>Have you previously worked for Northlake?*</legend><input type="radio" name="w" id="y"><label for="y">Yes</label><input type="radio" name="w" id="n"><label for="n">No</label></fieldset>';
  const page = createAutofill(document); const field = page.scan().fields[0]!;
  expect(field).toMatchObject({ tag: 'radio', label: 'Have you previously worked for Northlake?', options: ['Yes', 'No'], value: '' });
  expect(await page.fill(field.fieldToken, { target: 'form.workedBefore', value: 'No' })).toMatchObject({ ok: true });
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
