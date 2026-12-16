// @vitest-environment happy-dom
// 网申页上有哪些开放题、填进对的那一格。题目都是虚构的
import { afterEach, expect, it } from 'vitest';
import { createAutofill } from './autofill';
import { createFieldController } from './fields';

afterEach(() => document.body.replaceChildren());
const read = (html: string) => { document.body.innerHTML = html; const page = createAutofill(document); return { page, list: () => page.scan().questions ?? [] }; };
const box = (label: string, extra = '') => `<label>${label}<textarea ${extra}></textarea></label>`;

it('0 道、1 道、多道都列得出，按网页上的顺序', () => {
  expect(read('<label>姓名<input></label>').list()).toEqual([]);
  expect(read(box('为什么想加入我们')).list().map(q => q.question)).toEqual(['为什么想加入我们']);
  expect(read(box('为什么想加入我们') + '<label>邮箱<input></label>' + box('Describe a project you are proud of.')).list().map(q => q.question)).toEqual(['为什么想加入我们', 'Describe a project you are proud of.']);
});
it('是非题、下拉框、认得出的资料、经历里的描述都不算', () => {
  expect(read(`<label>是否接受调剂<textarea></textarea></label>${box('你有相关证书吗？')}${box('Are you authorized to work in China?')}${box('Do you need sponsorship? (Yes/No)')}
    <label>为什么想来<select><option>请选择</option><option>喜欢</option></select></label>${box('备注')}${box('Comments')}${box('获奖情况')}${box('简历内容')}
    <section><h3>实习经历</h3><label>公司<input></label><label>职位<input></label>${box('工作内容')}${box('业绩')}</section>`).list()).toEqual([]);
});
it('是非题里还要求说明的，算开放题', () => {
  expect(read(box('是否做过大模型项目？请说明你负责的部分') + box('Have you shipped a side project? If so, describe it.')).list()).toHaveLength(2);
});
it('字数限制：maxlength、题目里、灰字、框旁边的计数和说明', () => {
  const { list } = read(box('甲题目：讲讲你自己', 'maxlength="200"') + box('乙题目：讲一个项目（300 字以内）') + box('丙题目：讲一次失败', 'placeholder="不超过 150 字"')
    + `<div><label for="d">丁题目：为什么是你</label><div><textarea id="d"></textarea><span>0 / 500</span></div></div>`
    + `<label for="e">Why this team?</label><textarea id="e" aria-describedby="h"></textarea><p id="h">Max 120 words</p>`);
  expect(list().map(q => q.limit)).toEqual([{ max: 200, unit: 'chars' }, { max: 300, unit: 'chars' }, { max: 150, unit: 'chars' }, { max: 500, unit: 'chars' }, { max: 120, unit: 'words' }]);
});
it('长题目不截断，去掉必填的星号', () => {
  const long = '请结合一段具体经历，说明你怎样把一个模糊的需求拆成可以执行的步骤，中间遇到了什么阻力，最后结果怎么样，如果重来一次你会在哪一步做得不一样？'.repeat(1);
  expect(read(`<div><div class="title">${long}<i>*</i></div><div><textarea></textarea></div></div>`).list()[0]!.question).toBe(long);
});
it('可编辑区域也算，看不见的不算', () => {
  expect(read('<label id="l">介绍一个你做过的项目</label><div contenteditable="true" aria-labelledby="l"></div><div style="display:none">' + box('藏起来的题目') + '</div>').list().map(q => q.question)).toEqual(['介绍一个你做过的项目']);
});
it('填进对的那一格；已有内容时，点了就换掉', () => {
  const { page, list } = read(box('题目一：为什么选我们', 'id="a"') + box('题目二：讲一个项目', 'id="b"')); const [, second] = list();
  expect(page.answer(second!.fieldToken, second!.question, '虚构回答')).toEqual({ type: 'FILL_RESULT', ok: true });
  expect([...document.querySelectorAll('textarea')].map(t => t.value)).toEqual(['', '虚构回答']);
  expect(page.answer(second!.fieldToken, second!.question, '改过的')).toMatchObject({ ok: true }); expect(document.querySelectorAll('textarea')[1]!.value).toBe('改过的');
  expect(list()[1]!.value).toBe('改过的');
});
it('网站沿用同一个框、换了题目：不填，说清楚', () => {
  const { page, list } = read('<label for="a" id="t">为什么选我们</label><textarea id="a"></textarea>'); const [one] = list();
  document.getElementById('t')!.textContent = '讲一次失败的经历';
  expect(page.answer(one!.fieldToken, one!.question, '虚构回答')).toMatchObject({ ok: false, error: expect.stringContaining('题目') }); expect(document.querySelector('textarea')!.value).toBe('');
  document.body.replaceChildren(); expect(page.answer(one!.fieldToken, one!.question, '虚构回答').ok).toBe(false);
});
it('网站把填进去的内容改掉：算没填上', () => {
  const { page, list } = read(box('为什么选我们')); const area = document.querySelector('textarea')!; area.addEventListener('input', () => { area.value = ''; });
  const [one] = list(); expect(page.answer(one!.fieldToken, one!.question, '虚构回答')).toMatchObject({ ok: false });
});
it('点中一格后网站沿用同一个框、换了标题：不填', () => {
  document.body.innerHTML = '<label for="a" id="t">邮箱</label><input id="a">'; const fields = createFieldController(document);
  const focused = fields.focus(document.getElementById('a'))!; expect(focused.filled).toBeUndefined();
  document.getElementById('t')!.textContent = '户口所在地';
  expect(fields.fill(focused.fieldToken, 'someone@example.com')).toMatchObject({ ok: false }); expect((document.getElementById('a') as HTMLInputElement).value).toBe('');
});
it('点中的多行框和清单里的开放题对得上号；已有内容的会标出来', () => {
  const { page, list } = read(box('为什么选我们')); const fields = createFieldController(document, page.tokenOf); const area = document.querySelector('textarea')!;
  expect(fields.focus(area)!.questionToken).toBe(list()[0]!.fieldToken); area.value = '写过了'; expect(fields.focus(area)!.filled).toBe(true);
});
it('标题里包着下拉框：选项的字不算标题', () => {
  document.body.innerHTML = '<label>学历<select><option>请选择</option><option>本科</option></select></label>'; const select = document.querySelector('select')!;
  Object.defineProperty(select, 'getClientRects', { value: () => [{}] }); expect(createFieldController(document).focus(select)?.label).toBe('学历');
});
it('自我评价算开放题；题目只写在灰字里的也算，「请输入」不算', () => {
  expect(read(box('自我评价') + '<textarea placeholder="为什么想来我们公司？"></textarea><textarea placeholder="请输入"></textarea>').list().map(q => q.question)).toEqual(['自我评价', '为什么想来我们公司？']);
});
