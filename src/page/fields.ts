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

const PICKER = /(?:^|[^a-zA-Z])(?:[Ss]elect|[Dd]ropdown|[Pp]icker|[Cc]ascader|date-editor)(?!ed|able|ion)|[a-z](?:Select|Dropdown|Picker|Cascader)(?!ed|able|ion)/;
const ARROW = 'svg, i, [class*="arrow" i], [class*="caret" i], [class*="suffix" i], [class*="icon" i], [class*="indicator" i]';
/** 网站自己画的下拉框、日历：外面那层的 class 里有 select、dropdown、picker 这类词，里面只有这一个框，还画着箭头或图标 */
export function pickerOf(element: HTMLElement): HTMLElement | null {
  if (!element.matches('input')) return null;
  for (let box = element.parentElement, i = 0; box && i < 4; box = box.parentElement, i++) {
    const count = box.querySelectorAll('input:not([type="hidden"]), select, textarea').length;
    // 起止时间画在一个框里的，有两格
    if (count > 1 && !(count === 2 && /range/i.test(box.getAttribute('class') ?? ''))) return null;
    if (PICKER.test(box.getAttribute('class') ?? '') && (element.hasAttribute('readonly') || box.querySelector(ARROW))) return box;
  }
  return null;
}
/** 这个组件最外面那一层。再往外就是标题了 */
export function pickerEdge(element: HTMLElement): HTMLElement | null {
  let edge = pickerOf(element);
  for (let box = edge?.parentElement; box && PICKER.test(box.getAttribute('class') ?? '') && box.querySelectorAll('input:not([type="hidden"]), select, textarea').length === 1; box = box.parentElement) {
    if (Array.from(box.querySelectorAll('label, legend')).some((l) => !edge!.contains(l))) break; // 标题也装在里面了
    edge = box;
  }
  return edge;
}
/** 套在下拉框里的 label 装的是选中的内容（Moka），不是标题 */
export function wrappingLabel(element: HTMLElement): HTMLElement | null {
  const label = element.closest('label');
  return label && pickerOf(element)?.contains(label) ? null : label;
}
const TITLE_CLASS = /title|label/i;

/** 校验没过时冒出来的红字。既不是标题，也不是填好的内容（Moka 解析完简历就会把空着的全标红） */
const ERROR_TEXT = /^(此项|该项|本项|此为|该题)?为?(必填|必选)(项|字段)?(未填写|未选择|未填|不能为空)?[!！。.]?$|^.{0,20}不能为空[!！。.]?$|^请(输入|填写|选择)(正确|有效)的.{0,20}$|^.{0,20}格式(不正确|错误|有误)[!！。.]?$|^(this |the )?(field|question)?( is)? ?(required|mandatory)( field)?[.!]?$/i;
const ERROR_BOX = '[role="alert"], [class*="form-item__error"], [class*="explain-error"], [class*="error-message" i], [class*="error-msg" i], [class*="errorMessage"], [class*="error-text" i], [class*="invalid-feedback" i]';
export const isErrorText = (text: string) => ERROR_TEXT.test(compact(text));
/** 去掉红字以后的文字 */
export function textWithoutErrors(element: Element): string {
  const walker = element.ownerDocument.createTreeWalker(element, 4); const texts: string[] = [];
  while (walker.nextNode()) { const text = walker.currentNode.textContent ?? ''; if (!isErrorText(text) && !walker.currentNode.parentElement?.closest(ERROR_BOX)) texts.push(text); }
  return compact(texts.join(''));
}

export function fieldLabel(element: HTMLElement): string {
  const doc = element.ownerDocument;
  if (element.id) {
    const label = Array.from(doc.querySelectorAll('label[for]'))
      .find(label => label.getAttribute('for') === element.id && compact(label.textContent ?? ''));
    if (label) return compact(label.textContent ?? '');
  }
  const wrapping = wrappingLabel(element);
  const wrapped = wrapping ? textWithoutErrors(wrapping) : ''; if (wrapped) return wrapped;
  const aria = compact(element.getAttribute('aria-label') ?? '');
  if (aria) return aria;
  const referenced = (element.getAttribute('aria-labelledby') ?? '').split(/\s+/)
    .map(id => doc.getElementById(id)?.textContent ?? '').join(' ');
  if (compact(referenced)) return compact(referenced);
  // 选中的内容常常画在下拉框里、input 的前面，所以先从整个下拉框外面找标题
  const picker = pickerEdge(element);
  return (picker && titleBefore(picker)) || titleBefore(element);
}

/** 不是输入框、只显示「YYYY-MM」的时间（飞书的起止月份）：点它才弹出年月 */
const DATE_TEXT = /^(YYYY|(19|20|21)\d{2})\s*[-./年]\s*(MM|\d{1,2})\s*月?$/;
const NOW_TEXT = /^(至今|present|now)$/i;
export function isDateText(element: Element): boolean {
  if (element.matches('input, textarea, select, button') || !element.matches('[class*="picker" i]') || element.querySelector('input, textarea, select')) return false;
  const text = compact(element.textContent ?? ''); if (text.length > 12) return false;
  const parent = element.parentElement; if (!parent || compact(parent.textContent ?? '') === text) return DATE_TEXT.test(text) && !parent?.matches('[class*="picker" i]');
  return DATE_TEXT.test(text) || (NOW_TEXT.test(text) && Array.from(parent.children).some((e) => e !== element && DATE_TEXT.test(compact(e.textContent ?? ''))));
}
/** 这个时间所在的组件，和里面的一格或两格（开始、结束） */
export function dateTextPair(element: Element): { box: HTMLElement; both: HTMLElement[] } | null {
  if (!isDateText(element)) return null;
  const parent = element.parentElement!; const both = Array.from(parent.children).filter(isDateText) as HTMLElement[];
  return { box: both.length > 1 ? parent : (element as HTMLElement), both };
}
/** 看得见的字 */
export const shownText = (element: Element) => {
  const walker = element.ownerDocument.createTreeWalker(element, 4); const texts: string[] = [];
  while (walker.nextNode()) if (walker.currentNode.parentElement && visible(walker.currentNode.parentElement)) texts.push(walker.currentNode.textContent ?? '');
  return compact(texts.join(''));
};

const NOTE_CLASS = /desc|help|hint|tip|extra|note/i;
/** 标题和框之间夹着一句说明（飞书的「无准确的毕业时间可填写预计毕业时间」）：真标题在说明的上面 */
function titleAbove(note: Element, element: HTMLElement): string {
  if (note.matches('label, legend') || note.querySelector('label, legend')) return '';
  const isNote = NOTE_CLASS.test(note.getAttribute('class') ?? '');
  for (let above = note.previousElementSibling; above; above = above.previousElementSibling) {
    if (above.matches('input, textarea, select, button') || above.querySelector('input:not([type="hidden"]), textarea, select')) return '';
    if (!visible(above) || above.matches(`script, style, ${ERROR_BOX}`)) continue;
    const label = above.matches('label, legend') ? above : above.querySelector('label, legend');
    // 写明是别的框的标题，不拿来用
    const owner = label?.getAttribute('for'); if (owner && owner !== element.id && element.ownerDocument.getElementById(owner)) return '';
    const text = compact(visibleText(above));
    if ((label || (isNote && TITLE_CLASS.test(above.getAttribute('class') ?? ''))) && !isErrorText(text) && /[\p{L}\p{N}]/u.test(text)) return text;
  }
  return '';
}

export function titleBefore(element: HTMLElement): string {
  // Search the preceding siblings of this field and up to three enclosing groups.
  // 组件库常常套七八层，再往外就只认 class 写明是标题的，而且里面最多是一道题的几个框（起止年月 + 至今）
  for (let node: Element | null = element, depth = 0; node && depth < 10; node = node.parentElement, depth++) {
    if (depth >= 4 && node.querySelectorAll('input:not([type="hidden"]), select, textarea').length > 6) break;
    for (let sibling = node.previousSibling; sibling; sibling = sibling.previousSibling) {
      if (sibling.nodeType === 1) {
        const candidate = sibling as Element;
        if (!visible(candidate) || candidate.matches('script, style, input, textarea, select, button')) continue;
        // 旁边那块里有别的框：里面的字是那个框的（区号框里的「+86」）
        if (candidate.querySelector('input:not([type="hidden"]), select, textarea')) continue;
        if (depth >= 4 && !TITLE_CLASS.test(candidate.getAttribute('class') ?? '')) continue;
        if (candidate.matches(ERROR_BOX) || !textWithoutErrors(candidate)) continue;
        const text = compact(visibleText(candidate));
        // 只有一个「-」「*」的不是标题
        if (/[\p{L}\p{N}]/u.test(text)) return (titleAbove(candidate, element) || text).slice(0, 60);
      } else if (sibling.nodeType === 3) {
        const text = compact(sibling.textContent ?? '');
        if (depth < 4 && !isErrorText(text) && /[\p{L}\p{N}]/u.test(text) && visible(node)) return text.slice(0, 60);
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
