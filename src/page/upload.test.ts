// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pivot } from '../../tests/fixtures/personas/pivot';
import { runAutofill, timing } from '../entrypoints/overlay/autofill';
import { createAutofill } from './autofill';

// 填完不等网站再改（真插件里等 0.8 秒）
timing.settle = 0;

const en = { ...pivot, resumes: { ...pivot.resumes, en: { ...pivot.resumes.en!, file: { id: 'f1', name: 'Resume_Xu.pdf', type: 'application/pdf' } } } };
// happy-dom 的上传框不收自己拼的文件列表，换成能存的
beforeEach(() => Object.defineProperty(HTMLInputElement.prototype, 'files', { configurable: true, get() { return this._files ?? []; }, set(v) { this._files = v; } }));
afterEach(() => { document.body.replaceChildren(); Reflect.deleteProperty(HTMLInputElement.prototype, 'files'); });

const page = () => createAutofill(document);
const run = (web = page(), readFile: (id: string) => Promise<string | null> = async () => btoa('%PDF-')) => runAutofill({
  tabId: 1, profile: en, lang: 'en', signal: new AbortController().signal, readFile,
  connection: { frames: async () => [0], ask: async (_t, _f, m) => m.type === 'SCAN_FORM' ? { type: 'FORM_SCANNED', scan: web.scan() } : m.type === 'AUTOFILL_FIELD' ? web.fill(m.fieldToken, m.value) : m.type === 'ADD_ENTRY' ? web.addEntry(m.token) : m.type === 'UPLOAD_FILE' ? web.upload(m.fieldToken, m) : null },
});
const file = (id: string) => (document.getElementById(id) as HTMLInputElement).files?.[0];
const greenhouse = `<form><label for="e">Email</label><input id="e">
  <div role="group" aria-labelledby="r-l"><div id="r-l">Resume/CV*</div><div><button type="button">Attach</button><label for="r">Attach</label><input id="r" type="file" style="display:none" accept=".pdf,.docx"><button type="button">Dropbox</button></div><p>Accepted file types: pdf, docx</p></div>
  <div role="group" aria-labelledby="c-l"><div id="c-l">Cover Letter</div><div><label for="c">Attach</label><input id="c" type="file" style="display:none"></div></div></form>`;

it('只往简历那一格传，最后才传，不碰求职信', async () => {
  document.body.innerHTML = greenhouse; const filled = vi.fn();
  document.getElementById('r')!.addEventListener('change', (e) => { filled((document.getElementById('e') as HTMLInputElement).value); (e.target as Element).parentElement!.insertAdjacentHTML('beforeend', '<p>Resume_Xu.pdf</p>'); });
  expect(await run()).toMatchObject({ filled: 2 });
  expect(file('r')).toMatchObject({ name: 'Resume_Xu.pdf', type: 'application/pdf', size: 5 }); expect(file('c')).toBeUndefined();
  expect(filled).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('@'));
});

it('网站收下后把框清空、只留文件名（Workday）：再点一次不重复传', async () => {
  document.body.innerHTML = `<div><h3>Resume/CV</h3><p>Upload a file (5MB max)</p><div id="list"></div><input id="r" type="file" multiple style="display:none"><button type="button">Select files</button></div>`;
  const sent = vi.fn();
  document.getElementById('r')!.addEventListener('change', (e) => { sent(); const input = e.target as HTMLInputElement; input.files = [] as never; setTimeout(() => { document.getElementById('list')!.innerHTML = '<b>Resume_Xu.pdf</b>'; }, 100); });
  expect((await run()).filled).toBe(1);
  // 换一份网页脚本再来（浮窗重开、插件补放脚本）也认得出传过了
  expect((await run()).filled).toBe(0); expect(sent).toHaveBeenCalledOnce();
});

it('已经有文件的不动；替人填表的上传框不碰', async () => {
  document.body.innerHTML = `<div><h3>Autofill from resume</h3><p>Upload your resume here to autofill key application fields.</p><input id="a" type="file" style="display:none"></div><div><label for="r">Resume</label><input id="r" type="file" style="display:none"><span>mine.docx</span></div>`;
  expect((await run()).filled).toBe(0); expect([file('a'), file('r')]).toEqual([undefined, undefined]);
});

it('本机的文件不见了：说没有上传，不算填好', async () => {
  document.body.innerHTML = greenhouse;
  expect(await run(page(), async () => null)).toMatchObject({ filled: 1, resumeProblem: 'missing' });
});

it.each([['传完显示文件名', '<b>Resume_Xu.pdf</b>', undefined], ['传失败，换回空的框', '<label for="r2">Resume</label><input id="r2" type="file" style="display:none">', 'failed']])('上传时框换成进度条（Greenhouse）：%s', async (_name, after, resumeProblem) => {
  document.body.innerHTML = '<div id="box"><label for="r">Resume</label><input id="r" type="file" style="display:none"></div>'; const box = document.getElementById('box')!;
  document.getElementById('r')!.addEventListener('change', () => { box.innerHTML = '<span>Resume</span><progress></progress>'; setTimeout(() => { box.innerHTML = after; }, 1200); });
  const start = Date.now(); const got = await run();
  expect(got.resumeProblem).toBe(resumeProblem); expect(Date.now() - start).toBeGreaterThan(1000);
});
