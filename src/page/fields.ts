import type { FocusedField, PageMessage } from '../contracts';

type Fillable = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLElement;
type FillResult = Extract<PageMessage, { type: 'FILL_RESULT' }>;
const EXCLUDED_TYPES = new Set(['hidden', 'submit', 'button', 'checkbox', 'radio', 'file', 'password', 'image', 'reset']);
export const compact = (text: string) => text.replace(/\s+/g, ' ').trim();

export function visible(element: Element): boolean {
  const win = element.ownerDocument.defaultView;
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = win?.getComputedStyle(node);
    if (node.hasAttribute('hidden') || style?.display === 'none' || style?.visibility === 'hidden') return false;
  }
  return true;
}

function visibleText(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? '';
  if (node.nodeType !== 1) return '';
  const element = node as Element;
  if (!visible(element) || element.matches('script, style, input, textarea, select, button')) return '';
  return Array.from(element.childNodes, visibleText).join(' ');
}

export function fieldLabel(element: HTMLElement): string {
  const doc = element.ownerDocument;
  if (element.id) {
    const label = Array.from(doc.querySelectorAll('label[for]'))
      .find(label => label.getAttribute('for') === element.id && compact(label.textContent ?? ''));
    if (label) return compact(label.textContent ?? '');
  }
  const wrapping = element.closest('label');
  if (wrapping && compact(wrapping.textContent ?? '')) return compact(wrapping.textContent ?? '');
  const aria = compact(element.getAttribute('aria-label') ?? '');
  if (aria) return aria;
  const referenced = (element.getAttribute('aria-labelledby') ?? '').split(/\s+/)
    .map(id => doc.getElementById(id)?.textContent ?? '').join(' ');
  if (compact(referenced)) return compact(referenced);
  // Search the preceding siblings of this field and up to three enclosing groups.
  for (let node: Element | null = element, depth = 0; node && depth < 4; node = node.parentElement, depth++) {
    for (let sibling = node.previousSibling; sibling; sibling = sibling.previousSibling) {
      if (sibling.nodeType === 1) {
        const candidate = sibling as Element;
        if (!visible(candidate) || candidate.matches('script, style, input, textarea, select, button')) continue;
        const text = compact(visibleText(candidate));
        if (text) return text.slice(0, 60);
      } else if (sibling.nodeType === 3) {
        const text = compact(sibling.textContent ?? '');
        if (text && visible(node)) return text.slice(0, 60);
      }
    }
  }
  return '';
}

function editableTarget(target: EventTarget | null, doc: Document): Fillable | null {
  const win = doc.defaultView;
  if (!win || !(target instanceof win.HTMLElement)) return null;
  if (target instanceof win.HTMLInputElement) {
    return !EXCLUDED_TYPES.has(target.type) && !target.disabled && !target.readOnly ? target : null;
  }
  if (target instanceof win.HTMLTextAreaElement) return !target.disabled && !target.readOnly ? target : null;
  if (target instanceof win.HTMLSelectElement) return !target.disabled ? target : null;
  let editor: HTMLElement | null = target;
  while (editor) {
    const attr = editor.getAttribute('contenteditable');
    if (attr !== null) return attr === '' || attr.toLowerCase() === 'true' || attr.toLowerCase() === 'plaintext-only' ? editor : null;
    editor = editor.parentElement;
  }
  return null;
}

let fallbackTokenSequence = 0;

export function fieldToken(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  // HTTP pages may not expose randomUUID. Tokens identify a focus event, not a secret.
  return `field-${++fallbackTokenSequence}-${Math.random().toString(36).slice(2)}`;
}

export function createFieldController(doc: Document) {
  let current: { element: Fillable; token: string } | null = null;
  return {
    focus(target: EventTarget | null): Extract<PageMessage, { type: 'FIELD_FOCUSED' }> | null {
      // Moving to an unsupported field also invalidates the previous target.
      current = null;
      const element = editableTarget(target, doc);
      if (!element) return null;
      const token = fieldToken();
      current = { element, token };
      const tag: FocusedField['tag'] = element.tagName === 'INPUT' ? 'input'
        : element.tagName === 'TEXTAREA' ? 'textarea' : element.tagName === 'SELECT' ? 'select' : 'contenteditable';
      const limit = tag === 'input' || tag === 'textarea' ? (element as HTMLInputElement).maxLength : -1;
      return {
        type: 'FIELD_FOCUSED', url: doc.URL, fieldToken: token, label: fieldLabel(element),
        placeholder: element.getAttribute('placeholder') ?? '', name: element.getAttribute('name') ?? '', tag,
        inputType: tag === 'input' ? (element as HTMLInputElement).type : null,
        maxLength: limit > 0 ? limit : null,
        options: tag === 'select' ? Array.from((element as HTMLSelectElement).options, option => option.text) : null,
      };
    },
    fill(fieldToken: string, value: string): FillResult {
      const fail = (error: string): FillResult => ({ type: 'FILL_RESULT', ok: false, error });
      if (!current || current.token !== fieldToken) return fail('输入框已切换，请重新点选要填的框');
      const element = current.element;
      if (!element.isConnected || element.ownerDocument !== doc) return fail('输入框已从页面移除，请重新点选');
      if (editableTarget(element, doc) !== element) return fail('这个输入框现在不能填写，请重新点选');
      const win = doc.defaultView!;
      try {
        if (element instanceof win.HTMLSelectElement) {
          const index = Array.from(element.options).findIndex(option => option.text === value || option.value === value);
          if (index < 0) return fail('下拉框里没有这个选项，请手动选择');
          if (element.options[index]?.disabled || element.options[index]?.parentElement?.hasAttribute('disabled')) return fail('这个选项不可用，请手动选择');
          element.selectedIndex = index;
          element.dispatchEvent(new win.Event('change', { bubbles: true }));
          if (element.selectedIndex !== index || (element.value !== value && element.options[index]?.text !== value)) return fail('网页没有保留填入的选项，请改用复制');
        } else if (element instanceof win.HTMLInputElement || element instanceof win.HTMLTextAreaElement) {
          const prototype = element instanceof win.HTMLInputElement ? win.HTMLInputElement.prototype : win.HTMLTextAreaElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
          if (!setter) return fail('这个输入框不支持自动填写，请改用复制');
          setter.call(element, value);
          element.dispatchEvent(new win.Event('input', { bubbles: true }));
          element.dispatchEvent(new win.Event('change', { bubbles: true }));
          if (element.value !== value) return fail('网页没有保留填入的内容，请改用复制');
        } else {
          element.textContent = value;
          element.dispatchEvent(new win.Event('input', { bubbles: true }));
          if (element.textContent !== value) return fail('网页没有保留填入的内容，请改用复制');
        }
        return { type: 'FILL_RESULT', ok: true };
      } catch {
        return fail('这个输入框填写失败，请改用复制');
      }
    },
  };
}

/** Connect capture-phase focus tracking; delivery errors must not disturb the page. */
export function trackFields(doc: Document, controller: ReturnType<typeof createFieldController>, send: (message: PageMessage) => unknown) {
  const listener = (event: Event) => {
    const message = controller.focus(event.target);
    if (message) {
      try { void Promise.resolve(send(message)).catch(() => {}); } catch { /* Receiver may be absent. */ }
    }
  };
  doc.addEventListener('focusin', listener, true);
  return () => doc.removeEventListener('focusin', listener, true);
}
