// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isExtensionMessage } from '../contracts';
import { createFieldController, fieldLabel, trackFields } from './fields';
import { handleMessage } from './messages';

function field(html: string): HTMLElement {
  document.body.innerHTML = html;
  return document.querySelector<HTMLElement>('input,textarea,select,[contenteditable]')!;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('field labels', () => {
  it.each([
    ['<label for="n">姓名</label><label>外层<input id="n" aria-label="别名"></label>', '姓名'],
    ['<label>自我介绍<textarea aria-label="别名"></textarea></label>', '自我介绍'],
    ['<input aria-label="联系邮箱" aria-labelledby="other"><span id="other">别名</span>', '联系邮箱'],
    ['<span id="a">教育</span><span id="b">背景</span><input aria-labelledby="a b">', '教育 背景'],
    ['<p>旧标题</p><span hidden>隐藏标题</span><p style="display:none">不显示</p><p>职业规划</p><div><input></div>', '职业规划'],
    ['<div>最近的文字 <input></div>', '最近的文字'],
    ['<p><span style="display:none">隐藏内容</span>申请原因</p><input>', '申请原因'],
    ['<input>', ''],
  ])('finds the expected label in %s', (html, expected) => {
    expect(fieldLabel(field(html))).toBe(expected);
  });

  it('truncates fallback text to 60 characters and limits ancestor traversal', () => {
    expect(fieldLabel(field(`<p>${'标题'.repeat(50)}</p><input>`))).toHaveLength(60);
    expect(fieldLabel(field('<p>太远</p><div><div><div><div><input></div></div></div></div>'))).toBe('');
  });
});

describe('focus tracking', () => {
  it('reports complete input metadata and a new token on every focus', () => {
    const input = field('<label for="email">邮箱</label><input id="email" name="email" type="email" placeholder="请输入" maxlength="80">');
    const fields = createFieldController(document);
    const first = fields.focus(input)!;
    expect(first).toMatchObject({ type: 'FIELD_FOCUSED', url: document.URL, label: '邮箱', name: 'email',
      inputType: 'email', tag: 'input', placeholder: '请输入', maxLength: 80, options: null });
    expect(isExtensionMessage(first)).toBe(true);
    expect(fields.focus(input)!.fieldToken).not.toBe(first.fieldToken);
  });

  it('sends unique field tokens when randomUUID is unavailable on HTTP pages', () => {
    const original = Object.getOwnPropertyDescriptor(crypto, 'randomUUID');
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: undefined });
    delete (crypto as Partial<Crypto>).randomUUID;
    // Shadow any inherited method too, as browsers may expose it on the prototype.
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: undefined });
    const input = field('<input>');
    const send = vi.fn();
    const stop = trackFields(document, createFieldController(document), send);
    try {
      input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      expect(send).toHaveBeenCalledTimes(2);
      const first = send.mock.calls[0]![0];
      const second = send.mock.calls[1]![0];
      expect(isExtensionMessage(first)).toBe(true);
      expect(first.fieldToken).toMatch(/^field-\d+-/);
      expect(second.fieldToken).not.toBe(first.fieldToken);
    } finally {
      stop();
      if (original) Object.defineProperty(crypto, 'randomUUID', original);
      else delete (crypto as Partial<Crypto>).randomUUID;
    }
  });

  it.each(['hidden', 'submit', 'button', 'checkbox', 'radio', 'file', 'password', 'image', 'reset'])(
    'never sends a message for input type %s', type => {
      const input = field(`<input type="${type}">`);
      const send = vi.fn();
      const stop = trackFields(document, createFieldController(document), send);
      input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      expect(send).not.toHaveBeenCalled();
      stop();
    });

  it('captures focus before a page handler stops propagation and supports cleanup', () => {
    const input = field('<input>');
    const send = vi.fn().mockRejectedValue(new Error('no panel'));
    const stop = trackFields(document, createFieldController(document), send);
    input.addEventListener('focusin', event => event.stopPropagation());
    input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(send).toHaveBeenCalledOnce();
    stop();
    input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(send).toHaveBeenCalledOnce();
  });

  it('handles synchronous delivery failures without disrupting focus', () => {
    const input = field('<input>');
    const stop = trackFields(document, createFieldController(document), () => { throw new Error('gone'); });
    expect(() => input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))).not.toThrow();
    stop();
  });

  it.each(['<input maxlength="0">', '<textarea></textarea>'])('uses null for absent or non-positive limits', html => {
    const element = field(html);
    expect(createFieldController(document).focus(element)!.maxLength).toBeNull();
  });

  it('reports select options and editable ancestors', () => {
    const select = field('<select name="degree"><option value="b">本科</option><option value="m">硕士</option></select>');
    const fields = createFieldController(document);
    expect(fields.focus(select)).toMatchObject({ tag: 'select', inputType: null, options: ['本科', '硕士'] });
    const editor = field('<div contenteditable="true"><span>文字</span></div>');
    expect(fields.focus(editor.firstElementChild)).toMatchObject({ tag: 'contenteditable' });
  });
});

describe('fill fields', () => {
  it.each(['input', 'textarea'])('uses the native prototype setter for %s and emits bubbling events', tag => {
    const input = field(`<form><${tag}></${tag}></form>`) as HTMLInputElement | HTMLTextAreaElement;
    const fields = createFieldController(document);
    const message = fields.focus(input)!;
    const instanceSetter = vi.fn();
    const prototype = tag === 'input' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    const nativeGet = Object.getOwnPropertyDescriptor(prototype, 'value')!.get!;
    Object.defineProperty(input, 'value', { configurable: true, get: () => nativeGet.call(input), set: instanceSetter });
    const events: string[] = [];
    const submit = vi.fn();
    input.parentElement!.addEventListener('input', () => events.push('input'));
    input.parentElement!.addEventListener('change', () => events.push('change'));
    input.parentElement!.addEventListener('submit', submit);
    const click = vi.fn();
    input.addEventListener('click', click);
    expect(handleMessage({ type: 'FILL_FIELD', fieldToken: message.fieldToken, value: '周屿' }, document, window, fields))
      .toEqual({ type: 'FILL_RESULT', ok: true });
    expect(input.value).toBe('周屿');
    expect(instanceSetter).not.toHaveBeenCalled();
    expect(events).toEqual(['input', 'change']);
    expect(submit).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });

  it.each(['硕士', 'm'])('selects an option by its text or value (%s)', value => {
    const select = field('<form><select><option value="b">本科</option><option value="m">硕士</option></select></form>') as HTMLSelectElement;
    const fields = createFieldController(document);
    const token = fields.focus(select)!.fieldToken;
    const change = vi.fn();
    const submit = vi.fn();
    select.parentElement!.addEventListener('change', change);
    select.parentElement!.addEventListener('submit', submit);
    expect(fields.fill(token, value).ok).toBe(true);
    expect(select.value).toBe('m');
    expect(change).toHaveBeenCalledOnce();
    expect(submit).not.toHaveBeenCalled();
    expect(fields.fill(token, '博士')).toMatchObject({ ok: false, error: expect.any(String) });
  });

  it('fills contenteditable as plain text and emits input without submitting', () => {
    const editor = field('<form><div contenteditable="true"></div></form>');
    const fields = createFieldController(document);
    const token = fields.focus(editor)!.fieldToken;
    const input = vi.fn();
    const submit = vi.fn();
    editor.parentElement!.addEventListener('input', input);
    editor.parentElement!.addEventListener('submit', submit);
    expect(fields.fill(token, '<b>不作为 HTML</b>').ok).toBe(true);
    expect(editor.textContent).toBe('<b>不作为 HTML</b>');
    expect(editor.querySelector('b')).toBeNull();
    expect(input).toHaveBeenCalledOnce();
    expect(submit).not.toHaveBeenCalled();
  });

  it('rejects stale tokens, disconnected fields and a move to password', () => {
    const input = field('<input><input type="password">') as HTMLInputElement;
    const fields = createFieldController(document);
    const first = fields.focus(input)!;
    expect(fields.fill('wrong-token', '禁止').ok).toBe(false);
    expect(input.value).toBe('');
    const second = fields.focus(input)!;
    expect(fields.fill(first.fieldToken, '禁止').ok).toBe(false);
    fields.focus(document.querySelector('[type=password]'));
    expect(fields.fill(second.fieldToken, '禁止').ok).toBe(false);
    const third = fields.focus(input)!;
    input.remove();
    expect(fields.fill(third.fieldToken, '禁止')).toMatchObject({ ok: false, error: expect.any(String) });
  });

  it.each(['input', 'textarea', 'select', 'contenteditable'])('detects a page restoring the value for %s', tag => {
    const element = field(tag === 'contenteditable' ? '<div contenteditable="true"></div>'
      : tag === 'select' ? '<select><option>旧</option><option>新</option></select>' : `<${tag}></${tag}>`);
    const fields = createFieldController(document);
    const token = fields.focus(element)!.fieldToken;
    element.addEventListener(tag === 'select' ? 'change' : 'input', () => {
      if (tag === 'contenteditable') element.textContent = '旧';
      else (element as HTMLInputElement).value = '旧';
    });
    expect(fields.fill(token, '新')).toMatchObject({ ok: false, error: expect.any(String) });
  });

  it('does not fill a field changed to password or disabled after focus', () => {
    const input = field('<input>') as HTMLInputElement;
    const fields = createFieldController(document);
    const token = fields.focus(input)!.fieldToken;
    input.type = 'password';
    expect(fields.fill(token, 'secret').ok).toBe(false);
    expect(input.value).toBe('');
    input.type = 'text';
    input.disabled = true;
    expect(fields.fill(token, '禁止').ok).toBe(false);
    expect(input.value).toBe('');
  });
});
