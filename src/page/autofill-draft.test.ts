// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pivot } from '../../tests/fixtures/personas/pivot';
import { runAutofill } from '../entrypoints/sidepanel/autofill';
import { createAutofill } from './autofill';

// 照 Oracle 招聘系统的结构写的：点「Add」开一张小表单，填完点「Add Education」才收进列表，开着的时候列表藏起来
const pills = (id: string, title: string, items: string[]) => `<label for="${id}">${title}<span class="required"></span></label><ul role="radiogroup" aria-label="${title}">${items.map((i) => `<li><button type="button" role="radio" aria-checked="false">${i}</button></li>`).join('')}</ul>`;
const text = (name: string, title: string, required = false) => `<div><label for="${name}"${required ? ' class="label--required"' : ''}>${title}</label><input id="${name}"></div>`;
const combo = (id: string, title: string, small: string) => `<div><div><span id="s-${id}">${small}</span><input id="${id}" type="text" role="combobox" aria-haspopup="grid" aria-expanded="false" aria-controls="${id}-list" aria-labelledby="t-${title} s-${id}"></div><div class="pop"></div></div>`;
const date = (id: string, title: string) => `<div><label id="t-${id}">${title}</label><div>${combo(`m-${id}`, id, 'Month')}${combo(`y-${id}`, id, 'Year')}</div></div>`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const YEARS = Array.from({ length: 20 }, (_, i) => String(2030 - i));

let submitted: ReturnType<typeof vi.fn<() => void>>; let saves: string[][];
function oracle({ refuse = false, school = true } = {}) {
  saves = []; submitted = vi.fn<() => void>();
  document.body.innerHTML = `<form id="whole"><h3>Work and Education History</h3><div id="list"></div>
    <div id="adds"><button type="button" id="edu">Add Education</button></div><div id="slot"></div>
    <h3>E-Signature</h3><p>By clicking submit, I acknowledge the statements.</p><label for="sign">Full Name<b class="required"></b></label><input id="sign">
    <button type="submit" id="submit">Submit</button></form>`;
  const $ = (id: string) => document.getElementById(id)!;
  $('whole').addEventListener('submit', () => submitted());
  const rows: string[] = []; const show = (open: boolean) => { $('adds').style.display = open ? 'none' : ''; $('list').innerHTML = open ? '' : rows.join(''); };
  $('edu').addEventListener('click', () => {
    show(true);
    $('slot').innerHTML = `<div class="mini"><div>${pills('degree', 'Degree', ["Bachelor's Degree", "Master's Degree", 'Doctorate Degree'])}${school ? text('school', 'School', true) : `${text('school', 'School')}${text('city', 'Campus Code', true)}`}${text('major', 'Major')}${date('start', 'Start Date')}${date('end', 'End Date')}</div>
      <div><button id="cancel">Cancel</button><button id="keep">Add Education</button></div></div>`;
    $('slot').querySelectorAll<HTMLElement>('[role="radio"]').forEach((b) => b.addEventListener('click', () => { $('slot').querySelectorAll('[role="radio"]').forEach((o) => o.setAttribute('aria-checked', String(o === b))); }));
    $('slot').querySelectorAll<HTMLInputElement>('[role="combobox"]').forEach((input) => {
      const pop = input.parentElement!.nextElementSibling!;
      const toggle = (on: boolean) => {
        input.setAttribute('aria-expanded', String(on)); pop.innerHTML = on ? `<div role="grid" id="${input.id}-list">${(input.id.startsWith('m') ? MONTHS : YEARS).map((o) => `<div role="row"><div role="gridcell">${o}</div></div>`).join('')}</div>` : '';
        pop.querySelectorAll<HTMLElement>('[role="gridcell"]').forEach((cell) => cell.addEventListener('click', () => {
          input.value = cell.textContent!; toggle(false);
          // 选完月份，网站自己展开年份；这时再点一下会关上
          if (input.id.startsWith('m')) $('slot').querySelector<HTMLInputElement>(`#y${input.id.slice(1)}`)?.dispatchEvent(new CustomEvent('open'));
        }));
      };
      input.addEventListener('click', () => toggle(input.getAttribute('aria-expanded') !== 'true')); input.addEventListener('open', () => toggle(true));
    });
    $('cancel').addEventListener('click', (e) => { e.preventDefault(); $('slot').innerHTML = ''; show(false); });
    $('keep').addEventListener('click', () => {
      const of = (id: string) => ($(id) as HTMLInputElement).value;
      saves.push([$('slot').querySelector('[aria-checked="true"]')?.textContent ?? '', of('school'), of('m-start'), of('y-start'), of('m-end'), of('y-end')]);
      if (refuse) return;
      rows.push(`<div role="group"><span class="item__title">${of('major')}</span><span>${of('school')}</span></div>`); $('slot').innerHTML = ''; show(false);
    });
  });
}
async function run() {
  const web = createAutofill(document);
  return runAutofill({ tabId: 1, profile: pivot, lang: 'en', signal: new AbortController().signal, connection: { frames: async () => [0], ask: async (_t, _f, m) => m.type === 'SCAN_FORM' ? { type: 'FORM_SCANNED', scan: web.scan() } : m.type === 'AUTOFILL_FIELD' ? web.fill(m.fieldToken, m.value) : m.type === 'ADD_ENTRY' ? web.addEntry(m.token) : m.type === 'KEEP_ENTRY' ? web.keepEntry(m.token) : null } });
}
beforeEach(() => oracle()); afterEach(() => document.body.replaceChildren());

it('一段一段填好、收进列表；再点一次不重复加；整页没有被提交', async () => {
  await run();
  expect(saves).toEqual([["Master's Degree", 'Chengxi University', 'September', '2025', 'June', '2027'], ["Bachelor's Degree", 'Nanting University of Finance and Economics', 'September', '2021', 'June', '2025']]);
  await run();
  expect(saves).toHaveLength(2); expect(submitted).not.toHaveBeenCalled();
}, 20_000);

it('电子签名留给本人签', async () => {
  await run(); expect((document.getElementById('sign') as HTMLInputElement).value).toBe('');
}, 20_000);

it('小表单里有必填的没填上：留着给用户补，不点保存，也不再加下一段', async () => {
  oracle({ school: false }); await run();
  expect(saves).toEqual([]); expect((document.getElementById('school') as HTMLInputElement).value).toBe('Chengxi University');
}, 20_000);

it('网站没收下：只试一次', async () => {
  oracle({ refuse: true }); await run(); expect(saves).toHaveLength(1);
}, 30_000);

it('用户自己点开的小表单：只填，不替用户点保存', async () => {
  document.getElementById('edu')!.click(); await run();
  expect(saves).toEqual([]); expect((document.getElementById('school') as HTMLInputElement).value).toBe('Chengxi University');
}, 20_000);
