// 插件内部消息：content script（网页里的脚本）⇄ 侧边栏。
// 用 browser.runtime.sendMessage / browser.tabs.sendMessage 传递，消息体必须是下面的类型之一。
//
// 第 2 轮：content script 注入所有 frame（all_frames，网申表常在 iframe 里）。
// - FIELD_FOCUSED 由所在 frame 用 runtime.sendMessage 发出；侧边栏从 sender.frameId 记下是哪个 frame。
// - FILL_FIELD 必须用 tabs.sendMessage(tabId, msg, { frameId }) 只发给那个 frame，不能广播给所有 frame。
// - GET_SELECTION 只问顶层页面（frameId 0）；iframe 里的岗位描述第 2 轮不支持，提示用户打开 iframe 的原页面。
import type { AutoValue, FormScan } from './autofill';
import type { Lang } from './common';

/** 网页语言判断结果 */
export interface PageLang {
  lang: Lang;
  /** high = <html lang> 和正文字符比例一致；low = 只靠一种信号或两者矛盾 */
  confidence: 'high' | 'low';
}

// ---------- 侧边栏 → content script（请求） ----------

export type PanelRequest =
  /** 第 1 轮：用户点「收进来」，要当前页面选中的文字 */
  | { type: 'GET_SELECTION' }
  /** v0.3 一键收岗位：取这一页的岗位描述，顺便看有没有选中文字，回 JOB_PAGE */
  | { type: 'GET_JOB_PAGE' }
  /** 第 1 轮：侧边栏打开或切换标签页时，问当前网页的语言 */
  | { type: 'GET_PAGE_LANG' }
  /**
   * 第 2 轮：把内容填进这个 frame 里最近一次点中的输入框。
   * fieldToken 必须和 FIELD_FOCUSED 里的一致，对不上（用户已经点了别的框）就回 FILL_RESULT ok=false。
   * 永远不点提交、不按回车。
   */
  | { type: 'FILL_FIELD'; fieldToken: string; value: string }
  /** v0.3 自动填写：把这个 frame 里的框和「添加」按钮扫一遍，回 FORM_SCANNED */
  | { type: 'SCAN_FORM' }
  /** v0.3 自动填写：填扫出来的某一格，回 FILL_RESULT。框里已经有内容的不动 */
  | { type: 'AUTOFILL_FIELD'; fieldToken: string; value: AutoValue }
  /** v0.3 开放题：把回答填进扫出来的那道题，回 FILL_RESULT。题目和 question 对不上就不填 */
  | { type: 'ANSWER_FIELD'; fieldToken: string; question: string; value: string }
  /** v0.3 自动填写：点一次「＋ 添加」，等新的框出来，回 FILL_RESULT */
  | { type: 'ADD_ENTRY'; token: string }
  /** 一段经历填完，点「保存」收进列表 */
  | { type: 'KEEP_ENTRY'; token: string }
  /** v0.3 自动填写：把简历文件放进扫出来的上传框，回 FILL_RESULT。data 是 base64 */
  | { type: 'UPLOAD_FILE'; fieldToken: string; name: string; mime: string; data: string };

// ---------- content script → 侧边栏（回复或主动推送） ----------

export type PageMessage =
  /** 回复 GET_SELECTION。没有选中文字时 text 为空字符串 */
  | { type: 'SELECTION_CAPTURED'; text: string; url: string; pageTitle: string; lang: PageLang }
  /** 回复 GET_JOB_PAGE */
  | ({ type: 'JOB_PAGE' } & JobPageRead)
  /**
   * 回复 GET_PAGE_LANG，或页面加载后主动推送一次。
   * jobLike（任务单 06）：页面文字像不像岗位描述（规则见 src/page/job-page.ts），侧边栏首页据此说「像是岗位描述」还是「这一页不像岗位描述」
   */
  | { type: 'PAGE_LANG'; url: string; lang: PageLang; jobLike?: boolean }
  /** 第 2 轮：用户点中了一个可以填的框 */
  | ({ type: 'FIELD_FOCUSED' } & FocusedField)
  /**
   * 第 2 轮：FILL_FIELD 的结果。写完要再读一次框里的值，和要填的一致才算 ok
   * （React 等框架可能把值改回去）。失败时侧边栏退回成「一键复制」，error 是给用户看的中文
   */
  | { type: 'FILL_RESULT'; ok: boolean; error?: string }
  /** v0.3：回复 SCAN_FORM */
  | { type: 'FORM_SCANNED'; scan: FormScan };

/** 这一页（或这个 frame）里读到的岗位 */
export interface JobPageRead {
  /** 岗位描述全文；取不准是 null，界面提示选中文字再收 */
  jd: string | null;
  /** 网页自己写明的岗位名、公司名，没写明是空字符串 */
  role: string;
  company: string;
  /** 选中的文字；没选是空字符串 */
  selection: string;
  /** 像岗位描述，只是没取准 */
  jobLike: boolean;
  /** 还是空壳：没有字，或者只写着「加载中」 */
  blank: boolean;
}

/** 被点中的框。侧边栏靠 label / placeholder / name 猜这个框要填什么（见 fill.ts） */
export interface FocusedField {
  url: string;
  /** page 生成的一次性标记，FILL_FIELD 原样带回 */
  fieldToken: string;
  /** 框的标题：<label for>、包着它的 <label>、aria-label、aria-labelledby，或框前面最近的一段文字。都没有就是空字符串 */
  label: string;
  /** 当成开放题时的题目：label 太长会截断，这个不截 */
  question?: string;
  placeholder: string;
  /** name 属性，没有就是空字符串 */
  name: string;
  tag: 'input' | 'textarea' | 'contenteditable' | 'select';
  /** input 的 type（text / email / tel / date …），其他为 null */
  inputType: string | null;
  /** maxlength 属性，没有就是 null。开放题的字数上限默认取它 */
  maxLength: number | null;
  /** 只有原生 <select> 有：每个选项的文字。自己画的下拉框认不出来，侧边栏退回成复制 */
  options: string[] | null;
  /** 不是用户点进去的，是网站自己把光标放进来的 */
  auto?: true;
  /** 框里已经有内容 */
  filled?: true;
  /** 多行框：和开放题清单（FormScan.questions）里的 fieldToken 对得上 */
  questionToken?: string;
}

export type ExtensionMessage = PanelRequest | PageMessage;

const TYPES: readonly ExtensionMessage['type'][] = [
  'GET_SELECTION',
  'GET_PAGE_LANG',
  'GET_JOB_PAGE',
  'JOB_PAGE',
  'FILL_FIELD',
  'SELECTION_CAPTURED',
  'PAGE_LANG',
  'FIELD_FOCUSED',
  'FILL_RESULT',
  'SCAN_FORM',
  'AUTOFILL_FIELD',
  'ANSWER_FIELD',
  'ADD_ENTRY',
  'KEEP_ENTRY',
  'UPLOAD_FILE',
  'FORM_SCANNED',
];

function isPageLang(v: unknown): v is PageLang {
  const p = v as PageLang;
  return !!p && (p.lang === 'zh' || p.lang === 'en') && (p.confidence === 'high' || p.confidence === 'low');
}

/** 收到消息时先过这个函数，不认识的消息直接丢掉 */
export function isExtensionMessage(v: unknown): v is ExtensionMessage {
  if (!v || typeof v !== 'object') return false;
  const m = v as Record<string, unknown>;
  if (!TYPES.includes(m.type as ExtensionMessage['type'])) return false;
  switch (m.type) {
    case 'SELECTION_CAPTURED':
      return typeof m.text === 'string' && typeof m.url === 'string' && typeof m.pageTitle === 'string' && isPageLang(m.lang);
    case 'PAGE_LANG':
      return typeof m.url === 'string' && isPageLang(m.lang) && (m.jobLike === undefined || typeof m.jobLike === 'boolean');
    case 'JOB_PAGE':
      return (m.jd === null || typeof m.jd === 'string') && [m.role, m.company, m.selection].every((v) => typeof v === 'string') && typeof m.jobLike === 'boolean' && typeof m.blank === 'boolean';
    case 'FILL_FIELD':
      return typeof m.fieldToken === 'string' && typeof m.value === 'string';
    case 'FIELD_FOCUSED':
      return typeof m.url === 'string' && typeof m.fieldToken === 'string' && typeof m.label === 'string' &&
        (m.question === undefined || typeof m.question === 'string') && typeof m.placeholder === 'string' && typeof m.name === 'string' &&
        ['input', 'textarea', 'contenteditable', 'select'].includes(m.tag as string) &&
        (m.inputType === null || typeof m.inputType === 'string') &&
        (m.maxLength === null || (typeof m.maxLength === 'number' && m.maxLength > 0)) &&
        (m.options === null || (Array.isArray(m.options) && m.options.every((o) => typeof o === 'string')));
    case 'AUTOFILL_FIELD':
      return typeof m.fieldToken === 'string' && typeof (m.value as AutoValue | undefined)?.value === 'string' && typeof (m.value as AutoValue).target === 'string';
    case 'ANSWER_FIELD':
      return [m.fieldToken, m.question, m.value].every((v) => typeof v === 'string');
    case 'UPLOAD_FILE':
      return [m.fieldToken, m.name, m.mime, m.data].every((v) => typeof v === 'string');
    case 'ADD_ENTRY':
    case 'KEEP_ENTRY':
      return typeof m.token === 'string';
    case 'FORM_SCANNED': {
      const scan = m.scan as FormScan | undefined;
      return !!scan && Array.isArray(scan.fields) && Array.isArray(scan.adders) &&
        scan.fields.every((f) => !!f && typeof f.fieldToken === 'string' && typeof f.label === 'string' && typeof f.value === 'string') &&
        (scan.questions === undefined || (Array.isArray(scan.questions) && scan.questions.every((q) => !!q && typeof q.fieldToken === 'string' && typeof q.question === 'string' && typeof q.value === 'string')));
    }
    case 'FILL_RESULT':
      return typeof m.ok === 'boolean';
    default:
      return true;
  }
}
