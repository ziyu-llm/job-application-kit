// 整页自动填写的网页这一边：扫出有哪些框、把值写进去、点「＋ 添加」。填什么由 src/contracts/autofill.ts 决定。
// 上传框只认交简历的那个，文件由浮窗给。这里只会点这几种东西：网站自己画的下拉框和日历、它弹出来的选项（和弹窗里的「确认」「添加学校全称」）、单选题里的一项、「目前在职」、「＋ 添加」，和自己点开的那段经历的「保存」。提交、下一步一律不碰。
import { classifyHeading, ONGOING, CURRENT_BOX, ENTRY_ANCHORS, FULL_DATE, fieldTitle, fileSlotLang, fileSlotOf, isOpenQuestion, limitFromField, normalizeTitle, parseLimitText, showsFile, parseYearMonth, pickAutoOption, provinceOf, sameChinaCity, sameTitle, searchText, splitChinaPlace, strictTargets, type AnswerLimit, type AutoValue, type FormScan, type FormSection, type PageMessage, type PageQuestion, type ScannedField } from '../contracts';
import { compact, dateTextPair, fieldLabel, fieldToken, isDateText, questionText, writeInto, pickerEdge, pickerOf, shownText, textWithoutErrors, titleBefore, visible, wrappingLabel } from './fields';

type FillResult = Extract<PageMessage, { type: 'FILL_RESULT' }>;
const ok: FillResult = { type: 'FILL_RESULT', ok: true };
const fail = (error: string): FillResult => ({ type: 'FILL_RESULT', ok: false, error });
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const YEAR_TEXT = /^(19|20|21)\d{2}\s*年?$/;
const ZH_MONTHS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
const MONTH_TEXT = /^(\d{1,2}|[一二三四五六七八九十]{1,2})\s*月$/;
/** 起止时间画在一个框里时，两格各写着「开始月份」「结束月份」 */
const RANGE_END = /^(请选择)?(开始|结束|起始|截止)(时间|日期|月份|年月)?$|^(start|end) (date|month)$/i;
const TEXT_TYPES = new Set(['text', 'email', 'tel', 'url', 'number', 'date', 'month']);
/** Workday 的搜索框：选中的内容显示成小标签，选项只画看得见的几个 */
const PROMPT = '[data-uxi-widget-type="selectinput"]';
const FIELDS = 'input, textarea, select, [role="combobox"], button[aria-haspopup="listbox"], [class*="picker" i]';
/** 网站自己做的多行输入框 */
const EDITOR = '[contenteditable=""], [contenteditable="true" i], [contenteditable="plaintext-only" i]';
const HEADINGS = 'h1, h2, h3, h4, h5, h6, legend, [role="heading"]';
/** 中文网站常用 div 当小标题；只有认得出是哪一块经历的才算 */
const SOFT_HEADINGS = '[class*="title" i], [class*="header" i], [class*="heading" i]';
const REAL_BUTTONS = 'button, [role="button"], a';
/** 有的网站用 div 画「添加」（飞书），只有字整个就是「添加」的才算，见 isButton */
const BUTTONS = `${REAL_BUTTONS}, [class*="add" i], [class*="btn" i]`;
const OPTIONS = '[role="option"], .ant-select-item-option, .el-select-dropdown__item';
/** 下拉框还没选时显示的字 */
const EMPTY_CHOICE = /^(select( one| an option)?|choose( one)?|please select|start typing|search|请选择|请输入|-+)?[\s.…]*$/i;
/** 空着的必填框下面，网站写的提示。不是框里的内容 */
const BLANK_ALERT = /^(此项|该项|本项|这是)?(为)?(必填项?|必选项?)(未填写|未选择|不能为空|不可为空|没有填写)?[。！!.]?$|^.{0,12}(不能为空|不可为空|未填写)[。！!.]?$|^(this (field|question) is required|.{0,60} (field )?is required|required( field)?|please (complete|fill (in|out)) this field)[.!]?$/i;
/** 选项还在从网上查 */
const LOADING = /^(loading|searching|加载中|搜索中|正在加载)[\s.…]*$/i;
const ADD_TEXT = /^[+＋]?\s*(?:add(?![a-z])|添加|新增|增加)\s*(?:(?:another|more|new|an?)(?![a-z])|一[条段项个]|更多)?\s*(.{0,16})$/i;
/** 弹窗里「搜不到就自己写」的按钮（Moka 的「添加学校全称」） */
const CUSTOM_TEXT = /^[+＋]?\s*(添加|新增|手动输入|手动填写|自定义).{0,8}$/;
const CONFIRM_TEXT = /^(添加|确定|确认|ok)$/i;
/** 日期类的资料：框是日历时要一层层点年、月、日 */
const DATE_TARGET = /\.(start|end|date|birthDate|availableFrom)$/;
/** 一段经历填完，要点它才收进列表、才能加下一段（Oracle）。旁边一定有「取消」 */
const KEEP_TEXT = /^[+＋]?\s*(add|save|done|ok|添加|新增|保存|确定|确认|完成)(?![a-z])\s*(.{0,20})$/i;
const CANCEL_TEXT = /^(cancel|discard|取消|放弃)$/i;
const KEEP_NEVER = /submit|next|continue|apply|application|draft|提交|下一步|继续|投递|申请|草稿/i;
/** 用一排按钮画的单选（Oracle 的学历） */
const PILLS = '[role="radiogroup"]';
/** Ashby 的「Yes / No」：两个并排的按钮，按下的那个 aria-pressed */
const YES_NO = 'button[aria-pressed]';
const YES_NO_TEXT = /^(yes|no|是|否)$/i;
const PLACE_TARGET = /^(form\.(nativePlace|hukou|expectedCity)|basic\.city)$/;
const NEVER_CLICK = /submit|next|continue|save|apply|upload|attach|send|remove|delete|提交|下一步|继续|保存|投递|申请|上传|附件|发送|删除/i;

/** 一段经历的小表单：填完点 button 才收进列表 */
interface Draft { box: HTMLElement; button: HTMLElement; section: 'education' | 'experience' | 'project' }
type Control = { element: HTMLElement; kind: ScannedField['tag'] };

export function createAutofill(doc: Document) {
  const controls = new Map<string, Control>();
  const adders = new Map<string, HTMLElement>();
  const tokens = new WeakMap<HTMLElement, string>();
  const keepers = new Map<string, Draft>();
  let lastListed: string[] = [];
  /** 我们点「添加」才冒出来的小表单：只有这些可以替用户点「保存」 */
  const opened = new WeakSet<HTMLElement>();
  /** 扫到过的开放题 */
  const asked = new Map<string, HTMLElement>();
  let busy = false;
  /** 正在填的这一会儿，网页不管从哪里提交（按下鼠标就提交的、点了按钮过一会儿才提交的）一律拦住。letThrough：收进列表的那张小表单，要让它提交 */
  let letThrough: Element | null = null;
  doc.defaultView?.addEventListener('submit', (e) => { if (busy && e.target !== letThrough) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  // 用户亲手动过的框，里面的内容一律不换
  const touched = new WeakSet<Element>();
  for (const type of ['pointerdown', 'keydown']) doc.addEventListener(type, (e) => { if (e.isTrusted && e.target instanceof doc.defaultView!.Element) for (let n: Element | null = e.target, i = 0; n && i < 8; n = n.parentElement, i++) touched.add(n); }, true);
  /** 传过简历的上传框：有的网站传完把框清空，也不显示完整文件名 */
  const sent = new WeakSet<Element>();
  /** 我们自己填好的框 */
  const mine = new WeakSet<Element>();
  // 我们动手之前每个框里有什么。填的过程中多出来的，是网站自己改的，不是用户写的：
  // 收到简历后解析出来的（Moka），或者选了年份就自动把月份设成 1 月
  let baseline = new Map<Element, string>(); let acted = 0;
  const ACTING = 20_000;
  /** 我们填完那一刻框里是什么；refilled：网站后来又改掉、我们已经重填过一次的 */
  const wrote = new WeakMap<Element, string>(); const refilled = new WeakSet<Element>();
  // 我们填好的框，网站后来又改掉了（Moka 选完年份，过一会儿把已经选好的月份改回 1 月）：也算网站改的，重填一次。只重填一次，不跟网站来回改
  const isParsed = (element: HTMLElement, value: string) => !!value && Date.now() - acted < ACTING && !touched.has(element)
    && (mine.has(element) ? wrote.has(element) && wrote.get(element) !== value && !refilled.has(element) : (baseline.get(element) ?? '') !== value);
  const tokenOf = (element: HTMLElement) => {
    const old = tokens.get(element); if (old) return old;
    const token = fieldToken(); tokens.set(element, token); return token;
  };

  function scan(): FormScan {
    controls.clear(); adders.clear(); keepers.clear();
    const idle = Date.now() - acted >= ACTING; if (idle) baseline = new Map();
    const result: FormScan = { fields: [], adders: [] };
    let section: FormSection | null = null; let scope: Element | null = null; let block = 0; let lastLabel = '';
    const unnamed: HTMLElement[] = []; // 没有小标题的「添加」按钮
    const at = (element: Element): FormSection | null => (scope?.contains(element) ? section : null);
    const groups = new Set<string>(); const questions: PageQuestion[] = [];
    const addQuestion = (node: HTMLElement, section: FormSection | null) => {
      if ((node as HTMLTextAreaElement).disabled || (node as HTMLTextAreaElement).readOnly || node.parentElement?.closest(EDITOR) || !seen(node) || node.closest('[aria-hidden="true"]') || inLogin(node)) return;
      const question = questionText(node); if (!isOpenQuestion(question, section !== null && section !== 'self')) return;
      const token = tokenOf(node); asked.set(token, node);
      questions.push({ fieldToken: token, question, limit: limitOf(node, question), value: textIn(node) });
    };
    const drafts: Draft[] = []; let signing = false; // 上面最近的小标题是不是「电子签名」
    const shared = new Map<ScannedField, ScannedField[]>(); let leader: ScannedField | null = null; // 一个标题管着好几个框
    result.page = `${doc.title} ${doc.URL}`;
    const heading = doc.querySelector('h1'); const around = heading?.parentElement ? shownLines(heading.parentElement) : '';
    result.header = `${doc.title}\n${around.length <= 400 ? around : compact(heading?.textContent ?? '')}${postedInUS(doc) ? '\nUnited States' : ''}`;
    for (const node of doc.querySelectorAll<HTMLElement>(`${FIELDS}, ${EDITOR}, ${HEADINGS}, ${SOFT_HEADINGS}, ${BUTTONS}, ${PILLS}`)) {
      if (node.matches(YES_NO)) {
        const group = node.parentElement!; const items = pillItems(group); if (items[0] !== node) continue;
        const label = titleBefore(group, 2000); if (!label || !seen(node)) continue;
        lastLabel = ''; const token = tokenOf(group); controls.set(token, { element: group, kind: 'radio' });
        result.fields.push({ fieldToken: token, label, placeholder: '', name: '', tag: 'radio', inputType: 'radio', maxLength: null, options: items.map(textOf), value: currentValue(group, 'radio'), section: at(node), block, ...(isRequired(group, label) ? { required: true as const } : {}) });
        continue;
      }
      if (node.matches(`textarea, ${EDITOR}`)) addQuestion(node, at(node));
      if (node.matches(EDITOR)) continue;
      if (node.matches(PILLS)) {
        const items = pillItems(node); const label = compact(node.getAttribute('aria-label') ?? (node.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => doc.getElementById(id)?.textContent ?? '').join(' '));
        if (!items.length || !label || !seen(node)) continue;
        lastLabel = ''; const token = tokenOf(node); controls.set(token, { element: node, kind: 'radio' });
        result.fields.push({ fieldToken: token, label, placeholder: '', name: '', tag: 'radio', inputType: 'radio', maxLength: null, options: items.map(textOf), value: currentValue(node, 'radio'), section: at(node), block, ...(isRequired(node, label) ? { required: true as const } : {}) });
        continue;
      }
      if (node.matches('input[type="radio"]')) {
        const radio = node as HTMLInputElement; const items = radioItems(radio);
        if (!radio.name || groups.has(radio.name) || !items.some((i) => seen(i.input) || (i.label && seen(i.label)))) continue;
        groups.add(radio.name); lastLabel = '';
        const label = radioTitle(radio, items.map((i) => i.input)); if (!label) continue;
        const token = tokenOf(node); controls.set(token, { element: node, kind: 'radio' });
        result.fields.push({ fieldToken: token, label, placeholder: '', name: radio.name, tag: 'radio', inputType: 'radio', maxLength: null, options: items.map((i) => i.text), value: currentValue(node, 'radio'), section: at(node), block, ...(isRequired(node) ? { required: true as const } : {}) });
        continue;
      }
      if (node.matches('input[type="checkbox"]')) {
        const box = node as HTMLInputElement; const label = compact(box.labels?.[0]?.textContent ?? box.getAttribute('aria-label') ?? '').replace(/\*/g, '').trim();
        if (box.disabled || !CURRENT_BOX.test(label) || !(seen(box) || (box.labels?.[0] && seen(box.labels[0])))) continue;
        lastLabel = '';
        const token = tokenOf(node); controls.set(token, { element: node, kind: 'checkbox' });
        result.fields.push({ fieldToken: token, label, placeholder: '', name: box.name, tag: 'checkbox', inputType: 'checkbox', maxLength: null, options: null, value: currentValue(node, 'checkbox'), section: at(node), block });
        continue;
      }
      if (node.matches('input[type="file"]')) {
        const input = node as HTMLInputElement; const slot = input.disabled ? null : resumeSlot(input); const text = slot?.text ?? null;
        if (text === null || !seen(fileBox(input))) continue;
        lastLabel = '';
        const token = tokenOf(node); controls.set(token, { element: node, kind: 'file' }); const lang = fileSlotLang(text);
        result.fields.push({ fieldToken: token, label: lang ? (lang === 'zh' ? '中文简历' : '英文简历') : '简历', placeholder: '', name: input.name, tag: 'file', inputType: 'file', maxLength: null, options: null, value: sent.has(node) ? '已上传' : currentValue(node, 'file'), section: null, block, ...(isRequired(node) ? { required: true as const } : {}), ...(input.accept ? { accept: input.accept } : {}), ...(lang ? { fileLang: lang } : {}), ...(slot!.parses ? { parses: true as const } : {}) });
        continue;
      }
      const kind = node.matches(FIELDS) ? controlKind(node) : null;
      if (kind) {
        if (!seen(node) || node.closest('[aria-hidden="true"]') || inLogin(node)) continue;
        const pair = dateTextPair(node); let { label, own } = pair ? { label: titleBefore(pair.box), own: true } : titleOf(node, kind);
        if (pair && pair.both.length === 2) label = pair.both[0] === node ? '开始时间' : '结束时间';
        const hint = (node.getAttribute('placeholder') ?? '').trim(); const range = pickerOf(node)?.querySelectorAll('input').length === 2;
        if (range && RANGE_END.test(hint)) { label = /结束|截止|end/i.test(hint) ? '结束时间' : '开始时间'; own = true; }
        else if (range && own && strictTargets(label).targets.length === 0) { label = pickerOf(node)!.querySelector('input') === node ? '开始时间' : '结束时间'; }
        // 标题是从旁边捡来的、又和上一格一样：多半是「区号 + 号码」这种两格一个标题，第二格看不出要什么
        const signature = signing || inSignature(node, label);
        const doubtful = !own && label !== '' && label === lastLabel;
        lastLabel = label;
        const token = tokenOf(node); controls.set(token, { element: node, kind });
        const input = node as HTMLInputElement;
        const now = currentValue(node, kind); if (idle) baseline.set(node, now);
        const field: ScannedField = {
          fieldToken: token, label, placeholder: node.getAttribute('placeholder') ?? '', name: node.getAttribute('name') ?? '', tag: kind,
          inputType: kind === 'input' ? input.type : null,
          maxLength: (kind === 'input' || kind === 'textarea') && input.maxLength > 0 ? input.maxLength : null,
          options: kind === 'select' ? Array.from((node as HTMLSelectElement).options).filter((o) => !o.disabled).map((o) => o.text) : null,
          value: now, section: at(node), block, ...(signature ? { signature: true as const } : {}), ...(isRequired(node, label) ? { required: true as const } : {}), ...(now && !touched.has(node) ? { preset: true } : {}), ...(isParsed(node, now) ? { parsed: true as const } : {}), ...(node.matches(PROMPT) ? { many: true as const } : {}),
        };
        result.fields.push(field);
        if (doubtful && leader) shared.set(leader, [...(shared.get(leader) ?? [leader]), field]); else leader = own ? null : field;
        continue;
      }
      if (node.matches(FIELDS) && !isButton(node)) continue;
      if (isButton(node)) {
        const draft = draftOf(node); if (draft) { drafts.push(draft); continue; }
        const about = adderSection(node, at(node));
        if (!about && !at(node) && adderSection(node, 'education')) unnamed.push(node);
        if (about && seen(node)) { const token = tokenOf(node); adders.set(token, node); result.adders.push({ token, section: about }); }
        continue;
      }
      const full = compact(node.textContent ?? '');
      // 中文网站的标题栏里常常还有「添加」按钮和一句说明，所以第一句也单独看
      const text = node.matches(HEADINGS) ? full : firstText(node);
      if (node.matches(HEADINGS) && full && seen(node)) signing = full.length <= 40 && SIGNATURE.test(full);
      const kindOfBlock = classifyHeading(text) ?? classifyHeading(full);
      if (!text || !seen(node) || node.querySelector('input, textarea, select')) continue;
      if (!node.matches(HEADINGS) && !kindOfBlock) continue;
      // 有的网站把「学校」「公司」这种框的标题也写成小标题。「获奖」「自我评价」两种都可能：那一块里有「添加」的是小标题
      const title = strictTargets(text); const box = scopeOf(node, kindOfBlock);
      if ((title.targets.length || title.part) && !(kindOfBlock && box && Array.from(box.querySelectorAll<HTMLElement>(BUTTONS)).some((b) => adderSection(b, kindOfBlock) === kindOfBlock))) continue;
      // 「证明人」这种只是一格的标题，不是另起一块：后面的框还属于原来那块
      if (kindOfBlock === 'person' && !node.matches(HEADINGS) && box && Array.from(box.querySelectorAll<HTMLElement>(FIELDS)).filter((e) => controlKind(e)).length === 1) continue;
      section = kindOfBlock; scope = box; block++;
    }
    for (const run of shared.values()) {
      const keep = splitShared(run);
      result.fields = result.fields.filter((f) => !run.includes(f) || keep.includes(f));
    }
    for (const draft of drafts) {
      const inside = result.fields.filter((f) => draft.box.contains(controls.get(f.fieldToken)!.element)); if (!inside.length) continue;
      block++; inside.forEach((f) => { f.section = draft.section; f.block = block; });
      const token = tokenOf(draft.button); keepers.set(token, draft);
      (result.drafts ??= []).push({ token, section: draft.section, block, ours: opened.has(draft.box) });
    }
    // 没有小标题：看按钮所在的盒子里放的是公司、学校还是项目名称，只对得上一类才算
    for (const button of unnamed) {
      if (!seen(button)) continue;
      let mine: ScannedField[] = [];
      // 盒子里还有别的「添加」：已经走到好几块的外面了，分不清是谁的
      for (let box = button.parentElement; box && !mine.length && ![...unnamed, ...adders.values()].some((b) => b !== button && box!.contains(b)); box = box.parentElement) mine = result.fields.filter((f) => box!.contains(controls.get(f.fieldToken)!.element));
      // 框已经有归类的（小标题只包住了框、没包住按钮）照用；没有的看标题
      const kinds = new Set<FormSection>(mine.flatMap((f) => { if (f.section) return f.section; const { targets } = strictTargets(fieldTitle(f)); return targets.length === 1 ? ENTRY_ANCHORS[targets[0]!] ?? [] : []; }));
      const about = [...kinds][0];
      if (kinds.size !== 1 || !about || about === 'person') continue;
      mine.forEach((f) => { f.section = about; });
      const token = tokenOf(button); adders.set(token, button); result.adders.push({ token, section: about });
    }
    // 小表单开着时，网站会把下面的列表藏起来：用打开之前看到的
    if (!drafts.length) lastListed = [...new Set([...adders.values()].flatMap(listedNear))].map(textOf);
    if (lastListed.length) result.listed = lastListed;
    if (questions.length) result.questions = questions;
    return result;
  }

  /** 把回答填进那道题。点了「填入」才会调，所以框里已有的内容直接换掉；题目对不上就不填 */
  function answer(token: string, question: string, value: string): FillResult {
    const element = asked.get(token);
    if (!element?.isConnected || !seen(element)) return fail('这道题已不在网页上');
    if (!sameTitle(questionText(element), question)) return fail('网页上的题目已变化，请返回后重新选择');
    busy = true;
    try {
      element.scrollIntoView?.({ block: 'center' }); focus(element);
      const result = writeInto(element, value); blur(element);
      return result.ok && textIn(element).replace(/\s/g, '') !== value.replace(/\s/g, '') ? fail('网页没有保留填入的内容，请直接在网页上填写') : result;
    } finally { busy = false; }
  }

  /** 这个按钮是不是一段经历小表单的「保存」：旁边有「取消」，框里只有一类经历 */
  function draftOf(button: HTMLElement): Draft | null {
    const text = textOf(button).normalize('NFKC'); const match = text.match(KEEP_TEXT);
    if (!match || KEEP_NEVER.test(text) || !button.matches('button, [role="button"]') || !seen(button)) return null;
    const cancels = Array.from(button.parentElement?.querySelectorAll<HTMLElement>(REAL_BUTTONS) ?? []).filter((b) => CANCEL_TEXT.test(textOf(b))); if (cancels.length !== 1) return null;
    for (let box = button.parentElement, i = 0; box && box !== doc.body && i < 5; box = box.parentElement, i++) {
      const fields = Array.from(box.querySelectorAll<HTMLElement>(FIELDS)).filter((e) => controlKind(e) && seen(e)); if (!fields.length) continue;
      const kinds = new Set(fields.flatMap((e) => { const { targets } = strictTargets(titleOf(e, controlKind(e)!).label); return targets.length === 1 ? ENTRY_ANCHORS[targets[0]!] ?? [] : []; }));
      const section = [...kinds][0]; const named = classifyHeading(match[2]!);
      return kinds.size === 1 && section && section !== 'award' && (!named || named === section || (named === 'internship' && section === 'experience')) ? { box, button, section } : null;
    }
    return null;
  }
  /** 「添加」按钮那一块里，除了框和按钮还写着哪些短句。已经收进列表的学校、公司就在里面 */
  function listedNear(from: HTMLElement): HTMLElement[] {
    let box: HTMLElement | null = from;
    while (box && box !== doc.body && !Array.from(box.querySelectorAll(`${HEADINGS}, ${SOFT_HEADINGS}`)).some((h) => !from.contains(h))) box = box.parentElement;
    if (!box || box === doc.body) return [];
    return Array.from(box.querySelectorAll<HTMLElement>('*')).filter((e) => !e.childElementCount && textOf(e) && textOf(e).length <= 120 && !e.closest(`button, a, label, legend, option, ${HEADINGS}, ${OPTIONS}, [role="listbox"], [role="grid"]`) && seen(e));
  }

  /** 点的这一下，网页的提交一律拦住：没写类型的按钮，浏览器会当成提交按钮 */
  function noSubmit(click: () => void) {
    const view = doc.defaultView!; const guard = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); };
    view.addEventListener('submit', guard, true);
    try { click(); } finally { view.removeEventListener('submit', guard, true); }
  }
  /** 一段填完，收进列表。只点我们自己点开的那张小表单 */
  async function keepEntry(token: string): Promise<FillResult> {
    const draft = keepers.get(token);
    if (!draft?.button.isConnected || !opened.has(draft.box) || !draftOf(draft.button)) return fail('这一段已经从网页上移除');
    busy = true; acted = Date.now();
    try {
      await waitFor(() => !(draft.button as HTMLButtonElement).disabled, 2000);
      draft.button.scrollIntoView?.({ block: 'center' });
      // Oracle 这个按钮没写类型，又在整页的大表单里，浏览器会当成提交按钮：点的这一下，整页的提交一律拦住
      const form = (draft.button as HTMLButtonElement).form; const whole = !!form && !draft.box.contains(form) && Array.from(form.querySelectorAll<HTMLElement>(FIELDS)).some((e) => controlKind(e) && !draft.box.contains(e));
      if (whole) noSubmit(() => draft.button.click()); else { letThrough = (draft.button as HTMLButtonElement).form; draft.button.click(); }
      const gone = () => !draft.button.isConnected || !seen(draft.button);
      if (!await waitFor(gone, 10_000)) return fail('网站没有收下这一段');
      await sleep(300); return ok;
    } finally { busy = false; letThrough = null; acted = Date.now(); }
  }

  /** 小标题管到哪：往外找到第一个装着框或「添加」按钮的盒子 */
  function scopeOf(heading: Element, kind: FormSection | null): Element | null {
    for (let box = heading.parentElement; box; box = box.parentElement) {
      if (Array.from(box.querySelectorAll<HTMLElement>(FIELDS)).some((e) => controlKind(e)) || Array.from(box.querySelectorAll<HTMLElement>(BUTTONS)).some((b) => adderSection(b, kind))) return box;
    }
    return null;
  }

  async function fill(token: string, value: AutoValue): Promise<FillResult> {
    const control = controls.get(token);
    if (!control || !control.element.isConnected) return fail('这个框已经从网页上移除');
    const { element, kind } = control;
    const append = value.append && element.matches(PROMPT);
    if (append ? pickedItems(element).includes(value.value) : currentValue(element, kind) && !(value.replace && !touched.has(element)) && !isParsed(element, currentValue(element, kind))) return fail('框里已经有内容');
    busy = true; acted = Date.now(); const had = !!currentValue(element, kind);
    try {
      const result = await write(element, kind, value, had);
      if (result.ok) { if (mine.has(element)) refilled.add(element); mine.add(element); wrote.set(element, currentValue(element, kind)); }
      return result;
    } catch {
      return fail('这个框填写失败');
    } finally { busy = false; acted = Date.now(); }
  }

  async function write(element: HTMLElement, kind: ScannedField['tag'], value: AutoValue, had: boolean): Promise<FillResult> {
      element.scrollIntoView?.({ block: 'center' });
      if (kind === 'radio' && pillItems(element).length) {
        const item = pillItems(element).find((i) => textOf(i) === value.value); if (!item) return fail('没有对得上的选项');
        press(item);
        return await waitFor(() => currentValue(element, 'radio') === value.value, 800) ? ok : fail('网页没有保留选中的选项');
      }
      if (kind === 'radio') {
        const item = radioItems(element as HTMLInputElement).find((i) => i.text === value.value); if (!item) return fail('没有对得上的选项');
        item.input.click(); await sleep(30);
        return item.input.checked ? ok : fail('网页没有保留选中的选项');
      }
      if (kind === 'checkbox') {
        element.click(); await sleep(200);
        return !element.isConnected || (element as HTMLInputElement).checked ? ok : fail('网页没有保留勾选');
      }
      if (element.matches(PROMPT)) return await choosePrompt(element as HTMLInputElement, value);
      if (kind === 'combobox') return await choose(element, value);
      if (kind === 'input' && had) setValue(element as HTMLInputElement, '');
      if (kind === 'select') {
        const select = element as HTMLSelectElement;
        const index = Array.from(select.options).findIndex((o) => o.text === value.value && !o.disabled);
        if (index < 0) return fail('下拉框里没有对得上的选项');
        focus(select); select.selectedIndex = index; emit(select, 'input'); emit(select, 'change'); blur(select);
        await sleep(30);
        return select.options[select.selectedIndex]?.text === value.value ? ok : fail('网页没有保留选中的选项');
      }
      const list = value.target === 'basic.city' && kind === 'input' ? suggestBox(element) : null;
      if (list) return await chooseSuggested(element as HTMLInputElement, list, value);
      const input = element as HTMLInputElement | HTMLTextAreaElement;
      // Workday 的年、月框：补发「离开」事件的话，它会把月份挪进年份里（2026-12-13 实测）
      if (element.matches('[role="spinbutton"]')) setValue(input, value.value);
      else { focus(input); setValue(input, value.value); emit(input, 'change'); blur(input); }
      await sleep(30);
      if (sameContent(input.value, value.value)) return ok;
      // 网站把内容改成了别的样子：清掉，不留填错的
      if (input.isConnected && input.value) { setValue(input, ''); emit(input, 'change'); }
      // 日历可能还开着，挡住网页
      if (DATE_TARGET.test(value.target)) dismiss(input);
      return fail('网页没有保留填入的内容');
  }

  /** 网站自己画的下拉框：点开，选唯一对得上的那一项；没有就关上，什么都不留 */
  /** 边打边搜的普通输入框（Lever 的所在地）：只打字、不选中一项，离开时网站会清空。选中唯一对得上的那项，没有就清掉 */
  async function chooseSuggested(input: HTMLInputElement, list: HTMLElement, value: AutoValue): Promise<FillResult> {
    const items = () => Array.from(list.querySelectorAll<HTMLElement>('*')).filter((e) => !e.children.length && compact(e.textContent ?? '') && visible(e));
    const find = () => { const all = items(); const texts = all.map((e) => compact(e.textContent ?? '')); const text = pickAutoOption(texts, value); return text === null ? null : { item: all[texts.indexOf(text)]!, text }; };
    const view = doc.defaultView!; const word = searchText(value);
    focus(input); setValue(input, word);
    for (const type of ['keydown', 'keyup']) input.dispatchEvent(new view.KeyboardEvent(type, { key: word.at(-1), bubbles: true }));
    await waitFor(() => find() !== null, 5000); await sleep(150);
    const found = find();
    if (found) {
      press(found.item);
      if (await waitFor(() => normalizeTitle(input.value) === normalizeTitle(found.text), 800)) { blur(input); await sleep(50); if (input.value) return ok; }
    }
    if (input.value) { setValue(input, ''); emit(input, 'change'); }
    blur(input); return fail('搜索结果里没有唯一对得上的选项');
  }

  async function choose(element: HTMLElement, value: AutoValue): Promise<FillResult> {
    const input = element.matches('input') ? (element as HTMLInputElement) : element.querySelector('input');
    const before = new Set(visibleOptions());
    const picker = pickerOf(element) ?? element;
    // 起止两格共用一个日历：填完开始就关掉，网站会当成没选完、整个清空，所以留着给结束那格接着选
    const pair: ArrayLike<HTMLElement> = dateTextPair(element)?.both ?? picker.querySelectorAll('input'); const keepOpen = pair.length === 2 && pair[0] === element;
    // 填结束那格时，开始那格打开的日历还在，里面的字也要算
    const shown = new Set(shownTexts().filter((e) => !(pair.length === 2 && pair[1] === element && isFloating(e, element))));
    const current = currentValue(element, 'combobox');
    const options = () => {
      const id = element.getAttribute('aria-controls') ?? element.getAttribute('aria-owns') ?? input?.getAttribute('aria-controls');
      const list = id ? doc.getElementById(id) : null;
      const mine = list ? visibleOptions(list, list.matches('[role="grid"]') ? '[role="gridcell"]' : OPTIONS) : [];
      if (mine.length) return mine;
      const known = visibleOptions().filter((o) => !before.has(o));
      // 认不出是哪家的组件：看点开以后冒出了哪些字。给读屏软件念的提示不算
      return known.length ? known : popped(shown, element).filter((o) => !o.closest('button, a') && !forReader(o) && !LOADING.test(textOf(o)));
    };
    const loading = () => {
      const id = element.getAttribute('aria-controls') ?? input?.getAttribute('aria-controls');
      return LOADING.test(compact((id && doc.getElementById(id)?.textContent) || '')) || popped(shown, element).some((o) => LOADING.test(textOf(o)));
    };
    const find = () => {
      const list = options(); const texts = list.map((o) => compact(o.textContent ?? ''));
      const picked = pickAutoOption(texts, value);
      return picked === null ? null : { option: list[texts.indexOf(picked)]!, text: picked };
    };
    /** 长列表只画看得见的几项：从头滚到尾收齐，有唯一对得上的再滚回去 */
    const scrollTo = async (): Promise<{ option: HTMLElement; text: string } | null> => {
      let list = options()[0]?.parentElement ?? null;
      while (list && list !== doc.body && !(list.clientHeight > 0 && list.scrollHeight > list.clientHeight + 4 && /auto|scroll|hidden/.test(doc.defaultView!.getComputedStyle(list).overflowY))) list = list.contains(element) ? null : list.parentElement;
      // 太长的（学校、城市）等下面打字去搜
      if (!list || list === doc.body || list.contains(element) || list.scrollHeight > list.clientHeight * 15) return null;
      const texts = new Set<string>(); const step = Math.max(40, list.clientHeight - 60);
      const walk = async (look: () => boolean) => { for (let top = 0; ; top += step) { list!.scrollTop = top; await sleep(60); if (look()) return true; if (top + list!.clientHeight >= list!.scrollHeight) return false; } };
      await walk(() => { options().forEach((o) => texts.add(textOf(o))); return false; });
      const text = pickAutoOption([...texts], value); if (text === null) { list.scrollTop = 0; return null; }
      const option = () => options().find((o) => textOf(o) === text);
      return await walk(() => !!option()) ? { option: option()!, text } : null;
    };
    // 网页没有焦点时，input.focus() 不会发出事件，有的下拉框就不展开，所以自己补发一个
    input?.focus(); focus(input ?? element);
    // Oracle 选完月份会自己展开年份的列表：这时再点一下，反而把它关上
    const id = element.getAttribute('aria-controls'); const opens = () => !!id && element.getAttribute('aria-expanded') === 'true' && !!doc.getElementById(id) && options().length > 0;
    if (!opens()) press(element);
    let listed = await waitFor(() => options().length > 0, 800);
    // 选项还在从网上取（「Loading...」）：等取完再看，这时打字去搜只会搜不到
    if (!listed && loading()) { await waitFor(() => options().length > 0 || !loading(), 8000); listed = await waitFor(() => options().length > 0, 300); }
    if (id && element.getAttribute('aria-haspopup') === 'grid') {
      await sleep(60);
      if (!opens()) { press(element); listed = await waitFor(opens, 800); }
    }
    if (listed) {
      const texts = () => popped(shown, element);
      const isPlace = PLACE_TARGET.test(value.target) && new Set(texts().map((o) => provinceOf(compact(o.textContent ?? ''))?.[0]).filter(Boolean)).size >= 10;
      const isCalendar = DATE_TARGET.test(value.target) && !value.datePart && texts().some((o) => YEAR_TEXT.test(compact(o.textContent ?? '')) || MONTH_TEXT.test(compact(o.textContent ?? '')));
      if (isPlace || isCalendar) {
        const done = await (isPlace ? pickPlace(value.value, texts) : pickDate(value.raw ?? value.value, texts, () => { const now = currentValue(element, 'combobox'); return !!now && now !== current; }));
        const good = done && await waitFor(() => { const now = currentValue(element, 'combobox'); return !!now && (now !== current || !current); }, 800);
        if (!good || !keepOpen) dismiss(input ?? element);
        // 没选成，网站却已经写了一个默认的日子（Element 点完月份就写 1 号）：清掉
        if (!good && !current && input && !input.readOnly && input.value) { focus(input); setValue(input, ''); emit(input, 'change'); blur(input); }
        // 没有接着填结束那格（还在职、资料里没有）：过一会儿自己关上
        if (good && keepOpen) { const turn = acted; setTimeout(() => { if (!busy && acted - turn < 1000) dismiss(input ?? element); }, 3000); }
        return good ? ok : fail('没有对得上的日期或地点');
      }
    }
    let found = find() ?? (listed ? await scrollTo() : null);
    if (!found && input && !input.readOnly && value.value.length <= 80) {
      setValue(input, searchText(value));
      // 有些选项是边打字边从网上查的，查完之前先显示「Loading」
      const start = Date.now();
      await waitFor(() => find() !== null || (!(loading() && !options().length) && Date.now() - start > (listed ? 1200 : 2500)), 8000);
      await sleep(150); found = find();
    }
    if (!found && input && /^education\.(school|major)$/.test(value.target) && await addCustom(value.value, () => popped(shown, element)) && await waitFor(() => sameContent(currentValue(element, 'combobox'), value.value), 800)) { dismiss(input); return ok; }
    if (found) {
      press(found.option);
      const chosen = found.text;
      // 选的是「+86 (China)」，有的框选完只显示「+86」
      const digits = (text: string) => text.replace(/\D/g, '');
      const kept = () => { const now = currentValue(element, 'combobox'); return normalizeTitle(now).includes(normalizeTitle(chosen)) || (value.target === 'basic.phoneCode' && /^\+\d+$/.test(now) && digits(now) === digits(chosen)); };
      if (await waitFor(kept, 800)) { blur(element); return ok; }
    }
    if (input && !input.readOnly && input.value) setValue(input, '');
    dismiss(input ?? element); blur(element);
    return fail('下拉框里没有唯一对得上的选项');
  }
  /** 关掉弹出来的列表：按 Esc，再点一下别处 */
  function dismiss(element: HTMLElement) {
    const win = doc.defaultView!;
    for (const type of ['keydown', 'keyup']) element.dispatchEvent(new win.KeyboardEvent(type, { key: 'Escape', code: 'Escape', bubbles: true }));
    element.blur(); blur(element);
    for (const type of ['mousedown', 'mouseup', 'click']) doc.body.dispatchEvent(new win.MouseEvent(type, { bubbles: true }));
  }
  /** 网页上看得见的、最里面一层的字 */
  function shownTexts(): HTMLElement[] {
    return Array.from(doc.body.querySelectorAll<HTMLElement>('*')).filter((e) => !e.childElementCount && !e.matches('script, style, option, input, textarea') && compact(e.textContent ?? '') !== '' && e.checkVisibility?.() !== false && seen(e));
  }
  /** 点开以后新冒出来的字。弹窗都是浮在上面的；网页别处刚好也在变的不算 */
  function popped(shown: Set<HTMLElement>, element: HTMLElement): HTMLElement[] {
    const fresh = shownTexts().filter((e) => !shown.has(e));
    const floating = fresh.filter((e) => isFloating(e, element));
    return floating.length ? floating : fresh;
  }
  function isFloating(e: HTMLElement, element: HTMLElement): boolean {
    for (let n: HTMLElement | null = e; n && n !== doc.body && !n.contains(element); n = n.parentElement) if (/absolute|fixed/.test(doc.defaultView!.getComputedStyle(n).position)) return true;
    return false;
  }
  /** 只念给读屏软件听的那块：眼睛看不见，缩成 1 像素或整个裁掉。外面带 aria-live 的普通选项不算 */
  function forReader(e: HTMLElement): boolean {
    const live = e.closest<HTMLElement>('[aria-live]'); if (!live) return false;
    const style = doc.defaultView!.getComputedStyle(live); return parseFloat(style.width) <= 2 || /rect/.test(style.clip);
  }
  const textOf = (e: Element) => compact(e.textContent ?? '');
  /** 省、市一层层点。只点得到省也算：写的都是对的 */
  async function pickPlace(value: string, texts: () => HTMLElement[]): Promise<boolean> {
    // 期望城市可能写了好几个，取第一个认得出的
    const place = value.split(/[、;；|]+/).map(splitChinaPlace).find(Boolean); if (!place) return false;
    const province = texts().find((t) => provinceOf(textOf(t))?.[0] === place.province); if (!province) return false;
    const old = new Set(texts()); press(province);
    if (place.city) {
      const city = () => texts().find((t) => !old.has(t) && sameChinaCity(textOf(t), place.city));
      if (await waitFor(() => !!city(), 1500)) { press(city()!); await sleep(200); }
    }
    const confirm = texts().find((t) => CONFIRM_TEXT.test(textOf(t))); if (confirm) { press(confirm); await sleep(150); }
    return true;
  }
  /** 日历：先点到年，再点月，再点日。要具体到哪一天、资料里没有，就不填 */
  async function pickDate(raw: string, texts: () => HTMLElement[], written: () => boolean): Promise<boolean> {
    const isNumber = (t: Element) => /^\d{1,2}$/.test(textOf(t));
    // 「至今」是日历里的一项
    if (!parseYearMonth(raw) && ONGOING.test(raw)) { const now = texts().filter((t) => /^(至今|present|now)$/i.test(textOf(t))).at(-1); if (!now) return false; press(now); return waitFor(written, 800); }
    const ym = parseYearMonth(raw); if (!ym) return false;
    // 年、月两列并排（飞书）：起止两格各有一个弹层，上一个还没收完时等一等
    const columns = () => { const all = texts(); const years = all.filter((t) => YEAR_TEXT.test(textOf(t))); const months = all.filter(isNumber); return years.length >= 6 && months.length >= 12 && months.every((t) => Number(textOf(t)) >= 1 && Number(textOf(t)) <= 12) ? { years, months } : null; };
    if (columns()) {
      if (ym.month === null || !await waitFor(() => columns()?.months.length === 12, 1500)) return false;
      const year = columns()!.years.find((t) => Number(textOf(t).match(/\d{4}/)![0]) === ym.year); if (!year) return false;
      press(year); await sleep(80);
      const month = columns()?.months.find((t) => Number(textOf(t)) === ym.month); if (!month) return false;
      press(month); return waitFor(written, 800);
    }
    // 只有年份：一打开就是年份、点完就写好的才算
    if (ym.month === null) {
      const year = texts().find((t) => YEAR_TEXT.test(textOf(t)) && Number(textOf(t).match(/\d{4}/)![0]) === ym.year);
      if (!year || texts().filter((t) => YEAR_TEXT.test(textOf(t))).length < 6) return false;
      press(year); return waitFor(written, 800);
    }
    const day = raw.match(FULL_DATE)?.[0].match(/(\d{1,2})$/)?.[1];
    // 一打开就是日子的日历：资料里没有日子就一下都不点，有的网站点到月份就先写上 1 号（Element）
    if (!day && texts().filter((t) => /^\d{1,2}$/.test(textOf(t))).length >= 28) return false;
    let yearDone = false; let monthDone = false;
    for (let step = 0; step < 24; step++) {
      const all = texts(); if (!all.length) return yearDone && monthDone; // 选完自己关掉了
      const before = all.map(textOf).join('|'); const moved = () => waitFor(() => texts().map(textOf).join('|') !== before, 800);
      const years = all.filter((t) => YEAR_TEXT.test(textOf(t))); const bare = all.filter(isNumber);
      // 有的日历月份只写 01～12，没有「月」字（飞书新版）
      const months = years.length && bare.length === 12 && bare.every((t, i) => Number(textOf(t)) === i + 1) ? bare : all.filter((t) => MONTH_TEXT.test(textOf(t)));
      const yearOf = (t: Element) => Number(textOf(t).match(/\d{4}/)![0]);
      if (years.length >= 6) {
        const hit = years.find((t) => yearOf(t) === ym.year && !t.closest('[class*="disabled" i]'));
        if (hit) { press(hit); yearDone = true; await moved(); continue; }
        const back = ym.year < Math.min(...years.map(yearOf)); const turn = arrowsOf(all[0]!)[back ? 'prev' : 'next'];
        if (!turn) return false; press(turn); if (!await moved()) return false; continue;
      }
      if (years[0] && yearOf(years[0]) !== ym.year) {
        press(years[0]); if (await moved()) continue;
        const turn = arrowsOf(years[0])[ym.year < yearOf(years[0]) ? 'prev' : 'next']; if (!turn) return false;
        press(turn); if (!await moved()) return false; continue;
      }
      if (years[0]) yearDone = true;
      const monthOf = (t: Element) => { const s = textOf(t).replace(/\s*月$/, ''); const zh = ZH_MONTHS.indexOf(s); return zh >= 0 ? zh + 1 : Number(s); };
      if (months.length >= 12) {
        press(months.find((t) => monthOf(t) === ym.month)!); monthDone = true; await moved();
        // 只选到月的日历已经写进去了。还显示着日子的，写进去的是网站默认的 1 号，要接着点
        if (written() && texts().filter((t) => /^\d{1,2}$/.test(textOf(t))).length < 28) return true;
        continue;
      }
      if (months[0] && monthOf(months[0]) !== ym.month) { press(months[0]); if (!await moved()) return false; continue; }
      if (months[0]) monthDone = true;
      const numbers = all.filter((t) => /^\d{1,2}$/.test(textOf(t))); const first = numbers.findIndex((t) => Number(textOf(t)) === 1);
      if (numbers.length < 28 || first < 0 || !yearDone || !monthDone) return yearDone && monthDone && numbers.length < 28;
      if (!day) return false;
      press(numbers.slice(first).find((t) => Number(textOf(t)) === Number(day))!); await sleep(200);
      const confirm = texts().find((t) => CONFIRM_TEXT.test(textOf(t))); if (confirm) press(confirm);
      return true;
    }
    return false;
  }
  /** 日历顶上翻页的箭头：写着年份那一行里最左和最右的图标 */
  function arrowsOf(header: HTMLElement): { prev?: HTMLElement; next?: HTMLElement } {
    let caret: HTMLElement | undefined;
    for (let row = header.parentElement, i = 0; row && i < 5; row = row.parentElement, i++) {
      const icons = Array.from(row.querySelectorAll<HTMLElement>('button, [class*="icon" i], [class*="arrow" i], svg')).filter((e) => !e.contains(header) && !e.parentElement?.closest('button'));
      // 紧挨着年份的小三角是「展开年份」，不是翻页
      if (icons.length === 1 && header.compareDocumentPosition(icons[0]!) & 4) caret = icons[0];
      if (icons.length >= 3 && icons[0] === caret) icons.shift();
      if (icons.length >= 2) return { prev: icons[0], next: icons.at(-1) };
    }
    return {};
  }
  /** 搜不到时，有的网站让你自己写学校、专业的全称（Moka）。写的是资料里的原文 */
  async function addCustom(text: string, texts: () => HTMLElement[]): Promise<boolean> {
    const button = texts().map((t) => t.closest<HTMLElement>('button, [role="button"]')).find((b) => b && CUSTOM_TEXT.test(textOf(b)));
    if (!button) return false;
    const old = new Set(doc.querySelectorAll('input')); press(button);
    const box = () => Array.from(doc.querySelectorAll('input')).find((i) => !old.has(i) && seen(i));
    if (!await waitFor(() => !!box(), 1000)) return false;
    const input = box()!; setValue(input, text); await sleep(80);
    for (let around = input.parentElement, i = 0; around && i < 3; around = around.parentElement, i++) {
      const done = Array.from(around.querySelectorAll<HTMLElement>('button')).find((b) => CONFIRM_TEXT.test(textOf(b)));
      if (done) { press(done); return true; }
    }
    return false;
  }

  /** Workday 的搜索框：选项只画看得见的几个，要滚着收齐；很长的先搜；分两层的先进大类 */
  async function choosePrompt(input: HTMLInputElement, value: AutoValue): Promise<FillResult> {
    const win = doc.defaultView!;
    const id = input.dataset.uxiMultiselectId ?? '';
    const box = input.closest('[data-uxi-widget-type="multiselect"]') ?? input.parentElement!;
    const list = () => Array.from(doc.querySelectorAll<HTMLElement>('[data-automation-id="activeListContainer"]')).find((l) => !id || l.querySelector(`[data-uxi-multiselect-id="${id}"]`)) ?? null;
    const options = () => Array.from(list()?.querySelectorAll<HTMLElement>('[role="option"]') ?? []);
    const textOf = (o: HTMLElement) => o.querySelector<HTMLElement>('[data-automation-label]')?.dataset.automationLabel ?? compact(o.textContent ?? '');
    const isGroup = (o: HTMLElement) => !!o.querySelector('[data-uxi-multiselectlistitem-hassidecharm="true"]');
    const size = () => Number(options()[0]?.getAttribute('aria-setsize') ?? 0);
    const items = () => pickedItems(input);
    const key = (name: string, keyCode: number) => { for (const type of ['keydown', 'keyup']) input.dispatchEvent(new win.KeyboardEvent(type, { key: name, code: name, keyCode, bubbles: true, cancelable: true })); };
    const pressOption = (o: HTMLElement) => press(o.querySelector<HTMLElement>('[data-automation-id="promptLeafNode"]') ?? o);
    const loaded = () => waitFor(() => options().length > 0 && options().length >= Math.min(size(), 4), 2000);
    /** 从头滚到尾，每停一处看一遍；look 返回 true 就停 */
    const walk = async (look: (o: HTMLElement) => boolean) => {
      const l = list(); if (!l) return;
      const scrolls = l.scrollHeight > l.clientHeight + 4 && l.clientHeight > 0;
      if (scrolls && l.scrollTop) { l.scrollTop = 0; await sleep(80); }
      for (let i = 0; i < 80; i++) {
        if (options().some(look)) return;
        if (!scrolls || l.scrollTop + l.clientHeight >= l.scrollHeight - 2) return;
        l.scrollTop += Math.max(40, l.clientHeight - 40); await sleep(60);
      }
    };
    /** 在现在这张列表里找唯一对得上的，找到就选 */
    const pick = async (value: AutoValue): Promise<boolean> => {
      // 技能：同名的就在眼前，直接选，不用把几十条都看一遍
      const same = value.append ? options().filter((o) => textOf(o).toLowerCase() === value.value.toLowerCase()) : [];
      if (same.length === 1) { const text = textOf(same[0]!); pressOption(same[0]!); return waitFor(() => items().includes(text), 2000); }
      const texts = new Set<string>(); await walk((o) => { if (!isGroup(o)) texts.add(textOf(o)); return false; });
      const text = pickAutoOption([...texts], value);
      if (text === null) return false;
      let hit: HTMLElement | undefined; await walk((o) => { if (textOf(o) === text) hit = o; return !!hit; });
      if (!hit) return false;
      pressOption(hit);
      return waitFor(() => items().includes(text), 2000);
    };
    const search = async (value: AutoValue): Promise<boolean> => {
      const before = items(); const added = () => items().filter((i) => !before.includes(i)); const shown = options().map(textOf).join('|');
      setValue(input, searchText(value)); key('Enter', 13);
      await waitFor(() => added().length > 0 || (options().length > 0 && options().map(textOf).join('|') !== shown), 4000);
      await sleep(200);
      // 只搜到一个时它会自己选上
      if (added().length) return pickAutoOption(added(), value) !== null;
      return pick(value);
    };
    /** 把不该留的标签去掉 */
    const undo = async (keep: string[]) => {
      if (input.value) setValue(input, '');
      for (const pill of box.querySelectorAll<HTMLElement>('[data-automation-id="selectedItem"]')) if (!keep.includes(itemText(pill))) { const remove = pill.querySelector<HTMLElement>('[data-automation-id="DELETE_charm"]'); if (remove) noSubmit(() => remove.click()); await sleep(150); }
    };
    const original = items();
    input.focus(); focus(input); press(input);
    await loaded();
    // 技能要搜，打开时的列表是空的或者是上一次的结果
    // 先选大类再选具体的那种列表，没有资料要填进去
    const good = !options().some(isGroup) && (value.append || size() > 40 || !options().length ? await search(value) : await pick(value) || await search(value));
    if (!good) await undo(original);
    else if (input.value) setValue(input, '');
    key('Escape', 27); input.blur(); blur(input);
    // 列表要点一下别处才收起来
    for (const type of ['mousedown', 'mouseup', 'click']) doc.body.dispatchEvent(new win.MouseEvent(type, { bubbles: true }));
    await sleep(100);
    return good ? ok : fail('搜索框里没有唯一对得上的选项');
  }

  /** 把简历放进上传框，等网站收下。多数网站选好文件就马上传，收下后会显示文件名，或者把框换掉 */
  async function upload(token: string, file: { name: string; mime: string; data: string }): Promise<FillResult> {
    const input = controls.get(token)?.element as HTMLInputElement | undefined;
    if (!input?.isConnected || input.type !== 'file') return fail('上传框已经从网页上移除');
    if (currentValue(input, 'file')) return fail('已经有文件了');
    busy = true;
    try {
      const win = doc.defaultView!; const box = fileBox(input);
      (seen(input) ? input : box).scrollIntoView?.({ block: 'center' });
      acted = Date.now(); const parses = !!resumeSlot(input)?.parses;
      const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
      const transfer = new win.DataTransfer(); transfer.items.add(new win.File([bytes], file.name, { type: file.mime }));
      input.files = transfer.files; emit(input, 'input'); emit(input, 'change');
      const start = Date.now();
      const taken = () => showsFile(plainText(box)) || plainText(doc.body).includes(file.name)
        // 普通的上传框不显示别的，文件留在里面就是收下了
        // 会解析简历的（Moka）收下后一定显示文件名，没显示就是没传上
        || (!parses && input.isConnected && !!input.files?.length && (seen(input) || Date.now() - start > 3000));
      // Greenhouse 上传时把框换成进度条，传完才显示文件名；传失败又换回一个空的框
      const back = () => !input.isConnected && Date.now() - start > 1000 && Array.from(doc.querySelectorAll<HTMLInputElement>('input[type="file"]')).some((i) => resumeSlot(i) !== null && !currentValue(i, 'file'));
      await waitFor(() => taken() || back(), 20_000);
      if (!taken()) return fail('没能确认网站收下了简历');
      sent.add(input); await sleep(300);
      return ok;
    } catch { return fail('简历上传失败'); } finally { busy = false; acted = Date.now(); }
  }

  async function addEntry(token: string): Promise<FillResult> {
    const button = adders.get(token);
    if (!button || !button.isConnected || !adderSection(button, 'education')) return fail('「添加」按钮已经从网页上移除');
    busy = true; acted = Date.now();
    try {
      const count = () => Array.from(doc.querySelectorAll<HTMLElement>(FIELDS)).filter((e) => controlKind(e) && seen(e)).length;
      const before = count(); const old = new Set(Array.from(doc.querySelectorAll<HTMLElement>('button, [role="button"]')).filter(seen));
      button.scrollIntoView?.({ block: 'center' }); noSubmit(() => button.click());
      if (!await waitFor(() => count() > before, 3000)) return fail('点了「添加」，没有出现新的框');
      // 新的一段可能分几次画出来，等框的数量不再变
      for (let last = -1, i = 0; i < 10 && last !== count(); i++) { last = count(); await sleep(200); }
      for (const b of doc.querySelectorAll<HTMLElement>('button, [role="button"]')) { const draft = draftOf(b); if (draft && !old.has(b)) opened.add(draft.box); }
      return ok;
    } finally { busy = false; }
  }

  function seen(element: HTMLElement): boolean {
    if (!visible(element)) return false;
    // 给机器人设的陷阱框常常只有 1 像素，或挪到屏幕外面。测试环境不排版，量不出大小，就不看这一条
    if (!doc.documentElement.getBoundingClientRect().width) return true;
    // Workday 的年、月框本身不到 1 像素，数字画在外面那层
    const box = (element.matches('[role="spinbutton"]') && element.parentElement ? element.parentElement : element).getBoundingClientRect();
    const win = doc.defaultView!;
    // 嵌在网页里的小框架本身没有大小（藏起来的）：里面的都不算
    if (win.top !== win && (win.innerWidth < 8 || win.innerHeight < 8)) return false;
    // 在页面外：滚回去也看不到。外面几层自己能滚的，滚过的距离也算上（只有里面一层能滚的网页，填的时候会往下滚，上面填过的框就到了顶上）
    let up = win.scrollY; let left = win.scrollX;
    for (let node = element.parentElement; node; node = node.parentElement) { up += node.scrollTop; left += node.scrollLeft; }
    if (box.width <= 2 || box.height <= 2 || box.right + left <= 0 || box.bottom + up <= 0) return false;
    return !tucked(element);
  }
  /**
   * 用户看不见、却照样能填的框：透明的、被裁没的、塞在一个没有大小的盒子里的。假招聘页会这样藏着手机、住址的框骗填。
   * 组件库自己把真输入框做成透明、上面另画一层的（下拉框、单选、文件框）不算：那种是只读的、带 combobox 的，或者是单选、勾选、文件框，
   * 而且透明的只是它自己，或者只包着它一个、里面没有别的字的那层壳（Element Plus 的下拉框）。连标题一起透明的不是这种。
   */
  function tucked(element: HTMLElement): boolean {
    const win = doc.defaultView!;
    const widget = element.matches('[role="combobox"], [readonly], [aria-haspopup]:not([aria-haspopup="false"]), input[type="file"], input[type="radio"], input[type="checkbox"]');
    const shell = (node: Element) => node === element || (!compact(node.textContent ?? '') && node.querySelectorAll('input, textarea, select').length === 1);
    for (let node: Element | null = element; node; node = node.parentElement) {
      const style = win.getComputedStyle(node);
      if (Number(style.opacity) < 0.1 && !(widget && shell(node))) return true;
      if (/inset\(\s*(?:[5-9]\d|100)(?:\.\d+)?%|(?:circle|ellipse)\(\s*0(?:px|%)?(?![.\d])/.test(style.clipPath) || /rect\(0(?:px)?[, ]+0(?:px)?[, ]+0(?:px)?[, ]+0(?:px)?\)/.test(style.clip)) return true;
      if (node !== element && style.overflow !== 'visible' && style.display !== 'inline' && style.display !== 'contents') { const outer = node.getBoundingClientRect(); if (outer.width <= 2 || outer.height <= 2) return true; }
    }
    return false;
  }
  function visibleOptions(root: ParentNode = doc, kind = OPTIONS): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(kind)).filter((o) => seen(o) && o.getAttribute('aria-disabled') !== 'true');
  }
  function setValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
    const win = doc.defaultView!;
    const prototype = input instanceof win.HTMLInputElement ? win.HTMLInputElement.prototype : win.HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(input, value);
    emit(input, 'input');
  }
  function emit(element: HTMLElement, type: string) { element.dispatchEvent(new (doc.defaultView!.Event)(type, { bubbles: true })); }
  // 在浮窗里点按钮时网页没有焦点，浏览器就不发这些事件；很多网站要等离开这个框才把内容记下
  function focus(element: HTMLElement) { element.dispatchEvent(new (doc.defaultView!.FocusEvent)('focusin', { bubbles: true })); }
  function blur(element: HTMLElement) {
    const win = doc.defaultView!;
    element.dispatchEvent(new win.FocusEvent('blur')); element.dispatchEvent(new win.FocusEvent('focusout', { bubbles: true }));
  }
  function press(element: HTMLElement) {
    const win = doc.defaultView!;
    for (const type of ['mousedown', 'mouseup']) element.dispatchEvent(new win.MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }));
    // 下拉框、选项、日历上的按钮常常没写类型，又在网申的表单里：点它不能变成提交
    noSubmit(() => element.click());
  }
  return { scan, fill, answer, tokenOf, addEntry, keepEntry, upload, isBusy: () => busy };
}

const textIn = (element: HTMLElement) => element.matches('textarea') ? (element as HTMLTextAreaElement).value : (element.innerText ?? element.textContent ?? '').replace(/\u200b/g, '').trim();
/** 字数限制：框自己写的优先，没有再看框旁边的说明和计数（0 / 300） */
function limitOf(element: HTMLElement, question: string): AnswerLimit | null {
  const max = (element as HTMLTextAreaElement).maxLength ?? -1;
  const own = limitFromField({ maxLength: max > 0 ? max : null, label: fieldLabel(element, 2000), placeholder: element.getAttribute('placeholder') ?? element.getAttribute('data-placeholder') ?? '' }) ?? parseLimitText(question);
  if (own) return own;
  const doc = element.ownerDocument;
  const described = (element.getAttribute('aria-describedby') ?? '').split(/\s+/).map((id) => (id && doc.getElementById(id)?.textContent) || '').join(' ');
  const around: string[] = [described];
  for (let box = element.parentElement, i = 0; box && i < 4 && box.querySelectorAll(`input:not([type="hidden"]), select, textarea, ${EDITOR}`).length <= 1; box = box.parentElement, i++) around.push(shownText(box));
  for (const text of around) {
    const written = parseLimitText(text); if (written) return written;
    const count = /(?:^|[^\d/／])\d+\s*[/／]\s*(\d{2,5})(?![\d/／])\s*(words?)?/i.exec(text);
    if (count) return { max: Number(count[1]), unit: count[2] ? 'words' : 'chars' };
  }
  return null;
}

async function waitFor(done: () => boolean, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; ;) {
    if (done()) return true;
    if (Date.now() > end) return false;
    await sleep(50);
  }
}

/** 上传框那一块：往外走，直到碰上别的框 */
function fileBox(input: HTMLInputElement): HTMLElement {
  let box: HTMLElement = input;
  for (let next = box.parentElement; next && next !== input.ownerDocument.body; next = next.parentElement) {
    if (Array.from(next.querySelectorAll<HTMLElement>(FIELDS)).some((e) => e !== input && (e.matches('input[type="file"], input[type="radio"], input[type="checkbox"]') || controlKind(e)))) break;
    box = next;
  }
  return box === input ? input.parentElement ?? input : box;
}
/** 一块里的文字，相邻两处之间隔一个空格：「简历.pdf」后面紧跟「Remove」按钮时，直接取会粘成一个词 */
function plainText(element: Element): string {
  const walker = element.ownerDocument.createTreeWalker(element, 4 /* 只要文字 */); const texts: string[] = [];
  while (walker.nextNode()) if (!walker.currentNode.parentElement?.closest('script, style, noscript')) texts.push(walker.currentNode.textContent ?? '');
  return compact(texts.join(' '));
}
/** 一个标题管着好几个框时，看出每一格各要什么，把标题写完整；看不出的只留第一格 */
function splitShared(run: ScannedField[]): ScannedField[] {
  const title = run[0]!.label; const { targets } = strictTargets(title);
  const code = run.find((f) => /^\+\s?\d{1,4}$/.test(f.value.trim()) || /区号|country code/i.test(f.placeholder));
  if (targets.includes('basic.phone') && code && run.length === 2) { code.label = '区号'; return run; }
  // 选好以后「年」「月」这种提示字就没了，看里面的数字
  const parts = run.map((f) => (/^(年|年份|yyyy|year)$/i.test(f.placeholder.trim()) || /^(19|20|21)\d{2}年?$/.test(f.value.trim()) ? '年份' : /^(月|月份|mm|month)$/i.test(f.placeholder.trim()) || /^\d{1,2}月?$/.test(f.value.trim()) ? '月份' : null));
  if (/时间|日期|年月|\bdates?\b|period/i.test(title)) {
    const twice = parts.filter((p) => p === '年份').length === 2;
    if (parts.every(Boolean) && new Set(parts).size === 2 && (twice ? run.length === 4 : run.length === 2)) {
      run.forEach((f, i) => { f.label = `${twice ? (i < 2 ? '开始时间' : '结束时间') : title.replace(/[*＊]/g, '').trim()} ${parts[i]}`; });
      return run;
    }
    if (run.length === 2 && parts.every((p) => !p) && /起止|在校|就读|在职|任职|工作时间|实习时间|项目时间|period/i.test(title)) { run[0]!.label = '开始时间'; run[1]!.label = '结束时间'; return run; }
  }
  return run.slice(0, 1);
}
/** 标题栏里的第一句话 */
function firstText(element: Element): string {
  const walker = element.ownerDocument.createTreeWalker(element, 4);
  while (walker.nextNode()) { const text = compact(walker.currentNode.textContent ?? ''); if (text) return text; }
  return '';
}

/** 是交简历的上传框就返回说明它的那段文字，不是就返回 null。从最近的文字看起，提到别的文件（求职信、作品集）就不算 */
function resumeSlot(input: HTMLInputElement): { text: string; /** 说明里写着传了会自动解析、改写表单 */ parses: boolean } | null {
  const doc = input.ownerDocument; const box = fileBox(input);
  const named = (e: Element) => `${e.getAttribute('aria-label') ?? ''} ${(e.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => (id && doc.getElementById(id)?.textContent) || '').join(' ')}`;
  const texts: string[] = [`${Array.from(input.labels ?? []).map((l) => plainText(l)).join(' ')} ${named(input)}`];
  for (let e = input.parentElement; e && box.contains(e); e = e.parentElement) texts.push(`${named(e)} ${plainText(e)}`);
  // 文件名里常带「简历」「resume」，不能拿来认框
  const clean = (t: string) => compact(t.replace(/[^\s]+\.(pdf|docx?|rtf|odt|txt|pages)\b/gi, ' '));
  for (const text of texts.map(clean)) {
    if (text.length > 600) break;
    const about = fileSlotOf(text);
    if (about !== 'resume') { if (about) return null; continue; }
    const whole = fileSlotOf(clean(texts.at(-1)!).slice(0, 600));
    return whole === 'other' ? null : { text: text.slice(0, 120), parses: whole === 'parser' };
  }
  const code = `${input.name} ${input.id}`.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^a-zA-Z\u4e00-\u9fff]+/g, ' ');
  return fileSlotOf(code) === 'resume' ? { text: code, parses: false } : null;
}

interface RadioItem { input: HTMLInputElement; label: HTMLElement | null; text: string }
function radioItems(radio: HTMLInputElement): RadioItem[] {
  const root: ParentNode = radio.form ?? radio.ownerDocument;
  return Array.from(root.querySelectorAll<HTMLInputElement>('input[type="radio"]')).filter((i) => i.name === radio.name && !i.disabled).map((input) => {
    const label = input.labels?.[0] ?? null;
    return { input, label, text: compact(label?.textContent ?? input.getAttribute('aria-label') ?? '') };
  });
}
/** 单选题的题目：包住所有选项、又不止有选项的那一层里的 legend / 标题 */
function radioTitle(radio: HTMLInputElement, all: HTMLInputElement[]): string {
  const doc = radio.ownerDocument;
  for (let box = radio.parentElement, i = 0; box && i < 8; box = box.parentElement, i++) {
    if (!all.every((a) => box!.contains(a))) continue;
    if (box.querySelectorAll('input[type="radio"]').length > all.length || box.querySelector('input[type="text"], textarea, select')) return '';
    const named = (box.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => doc.getElementById(id)?.textContent ?? '').join(' ') || box.getAttribute('aria-label') || '';
    const own = box.querySelector('legend')?.textContent || Array.from(box.querySelectorAll('label')).find((l) => !l.querySelector('input') && !all.some((a) => a.id && l.htmlFor === a.id))?.textContent || '';
    const title = compact(own || named).replace(/\*/g, '').trim(); if (title) return title;
  }
  return '';
}

function controlKind(element: HTMLElement): ScannedField['tag'] | null {
  const control = element as HTMLInputElement;
  if (control.disabled || element.getAttribute('aria-disabled') === 'true') return null;
  if (element.matches('select')) return 'select';
  if (element.matches('textarea')) return control.readOnly ? null : 'textarea';
  const custom = element.matches(PROMPT) || element.getAttribute('role') === 'combobox' || element.getAttribute('aria-haspopup') === 'listbox' || !!element.closest('.el-select') || (element.matches('input') && !!pickerOf(element));
  if (element.matches('input')) {
    if (custom && (control.type === 'text' || control.type === 'search')) return 'combobox';
    return !control.readOnly && TEXT_TYPES.has(control.type) ? 'input' : null;
  }
  // 外面一层和里面的 input 都标了 combobox 时，只算里面那个
  // 旧版 Ant Design 把搜索用的 input 藏在里面，点开才显示
  return (custom && !Array.from(element.querySelectorAll('input:not([type="hidden"]), select, textarea')).some(visible)) || isDateText(element) ? 'combobox' : null;
}

/** 输入框旁边专门放候选的那一层 */
function suggestBox(input: HTMLElement): HTMLElement | null {
  const near = input.parentElement; if (!near || near.querySelectorAll('input:not([type="hidden"]), select, textarea').length !== 1) return null;
  return near.querySelector<HTMLElement>('[role="listbox"], [class*="dropdown" i], [class*="autocomplete" i], [class*="suggest" i]');
}

/** 一排按钮画的单选里有哪几项。有真单选框的、按钮上没字的不算 */
function pillItems(group: HTMLElement): HTMLElement[] {
  const pair = Array.from(group.children).filter((e): e is HTMLElement => e.matches(YES_NO));
  if (pair.length === 2 && pair.every((e) => YES_NO_TEXT.test(compact(e.textContent ?? '')))) return pair;
  const items = Array.from(group.querySelectorAll<HTMLElement>('button[role="radio"]'));
  return items.length > 1 && !group.querySelector('input[type="radio"]') && items.every((i) => compact(i.textContent ?? '')) ? items : [];
}

const STAR = /^\s*[*＊✱]|[*＊✱]\s*$/;
const REQUIRED_MARK = '[class*="required" i], [class*="asterisk" i]';
/** 网页标没标必填：属性、标题上的星号，或者这一格里专门画星号的元素 */
function isRequired(element: HTMLElement, label = ''): boolean {
  if ((element as HTMLInputElement).required || element.getAttribute('aria-required') === 'true' || STAR.test(label)) return true;
  const own = element.matches('input[type="radio"]') ? radioItems(element as HTMLInputElement).map((i) => i.input as Element) : [element];
  for (let box = element.parentElement, i = 0; box && i < 8; box = box.parentElement, i++) {
    // 走到装着别的框的那一层就停。区号和号码两格共一个标题，多放一格
    if (Array.from(box.querySelectorAll('input:not([type="hidden"]):not([aria-hidden="true"]), select, textarea')).filter((e) => !own.includes(e)).length > 1) return false;
    if (box.matches('.is-required') || Array.from(box.querySelectorAll(REQUIRED_MARK)).some((m) => !/(not|non|un)[-_]?required/i.test(m.getAttribute('class') ?? '') && !m.matches('input, select, textarea'))) return true;
    const title = Array.from(box.querySelectorAll('label, legend, [class*="title" i], [class*="label" i]'))
      // 排在框后面的，只认 label：展开着的选项列表也画在框后面，里面的字不是标题
      .find((l) => !own.some((e) => l.contains(e)) && (l.matches('label, legend') || !!(l.compareDocumentPosition(element) & 4)) && compact(l.textContent ?? ''));
    if (title) return STAR.test(compact(title.textContent ?? ''));
  }
  return false;
}
/** 网页自带的岗位数据（给搜索引擎看的 JobPosting）写着所有地点都在美国 */
function postedInUS(doc: Document): boolean {
  const countries: string[] = [];
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const data = [JSON.parse(script.textContent ?? '')].flat() as { '@type'?: string; jobLocation?: unknown }[];
      for (const job of data) if (job?.['@type'] === 'JobPosting') for (const place of [job.jobLocation ?? []].flat() as { address?: { addressCountry?: string | { name?: string } } }[]) {
        const country = place?.address?.addressCountry; countries.push((typeof country === 'string' ? country : country?.name) ?? '');
      }
    } catch { /* 不是合法的 JSON */ }
  }
  return countries.length > 0 && countries.every((c) => /^(us|usa|u\.s\.a?\.?|united states( of america)?)$/i.test(c.trim()));
}
/** 看得见的字，块和块之间留分隔，「Data Analyst」「New York, NY」不会粘在一起 */
function shownLines(element: Element): string {
  const walker = element.ownerDocument.createTreeWalker(element, 4); const texts: string[] = [];
  while (walker.nextNode()) { const text = compact(walker.currentNode.textContent ?? ''); if (text && walker.currentNode.parentElement && visible(walker.currentNode.parentElement)) texts.push(text); }
  return texts.join('\n');
}

const SIGNATURE = /e-?signature|electronic signature|signature|电子签名|签名|签字/i;
/** 电子签名那一块：签名是本人同意声明，不替用户签 */
function inSignature(element: HTMLElement, label: string): boolean {
  if (SIGNATURE.test(label)) return true;
  for (let box = element.parentElement, i = 0; box && i < 8; box = box.parentElement, i++) {
    if (Array.from(box.querySelectorAll(FIELDS)).filter((e) => controlKind(e as HTMLElement) && visible(e as HTMLElement)).length > 2) return false;
    if (Array.from(box.querySelectorAll(`${HEADINGS}, ${SOFT_HEADINGS}`)).some((h) => !h.contains(element) && compact(h.textContent ?? '').length <= 40 && SIGNATURE.test(compact(h.textContent ?? '')))) return true;
  }
  return false;
}

/** 登录、收验证码的小窗，不是网申表：框不多，里面有密码或验证码 */
function inLogin(element: HTMLElement): boolean {
  for (let box = element.parentElement; box; box = box.parentElement) {
    const inputs = Array.from(box.querySelectorAll<HTMLInputElement>('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, select'));
    if (inputs.length > 4) return false;
    if (inputs.some((i) => i.type === 'password' || /验证码|verification code/i.test(i.placeholder ?? ''))) return true;
  }
  return false;
}

/** own = 标题明确写给这个框的（label for、aria-label 等），不是从旁边捡来的 */
function titleOf(element: HTMLElement, kind: ScannedField['tag']): { label: string; own: boolean } {
  const doc = element.ownerDocument;
  const byId = element.id ? Array.from(doc.querySelectorAll('label[for]')).find((l) => l.getAttribute('for') === element.id) : undefined;
  const wrapped = wrappingLabel(element); const own = !!byId || !!(wrapped && textWithoutErrors(wrapped)) || !!element.getAttribute('aria-label') || !!element.getAttribute('aria-labelledby');
  let label = byId ? compact(byId.textContent ?? '') : fieldLabel(element);
  // Oracle 的区号框：label 写的是「Phone Number」，画在框里的小标题才是「Country code」
  const inner = kind === 'combobox' && byId ? (element.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => doc.getElementById(id)).filter((e) => e && e !== byId && !byId.contains(e)).map((e) => compact(e!.textContent ?? '')).join(' ') : '';
  if (inner && strictTargets(inner).targets.includes('basic.phoneCode')) label = inner;
  // 按钮样子的下拉框，标题里会带着「Select One」「Required」
  if (kind === 'combobox' && !byId) label = compact(label.replace(compact(element.textContent ?? '') || /$^/, '').replace(/\brequired\b/i, ''));
  // 只写了「Month」「Year」的框，要看外面那层是 From 还是 To
  const { part, targets } = strictTargets(label);
  if (part && !targets.length) {
    for (let box = element.parentElement, i = 0; box && i < 6; box = box.parentElement, i++) {
      const group = box.getAttribute('aria-label') || (box.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => doc.getElementById(id)?.textContent ?? '').join(' ')
        || Array.from(box.querySelectorAll('legend, label')).find((l) => !l.contains(element) && !strictTargets(compact(l.textContent ?? '')).part)?.textContent || '';
      if (strictTargets(compact(group)).targets.length) return { label: `${compact(group).replace(/\*/g, '')} ${label}`, own: true };
    }
  }
  return { label, own };
}

/** Workday 搜索框里已经选中的小标签 */
const itemText = (item: HTMLElement) => item.querySelector<HTMLElement>('[data-automation-label]')?.dataset.automationLabel ?? compact(item.textContent ?? '');
const pickedItems = (input: HTMLElement) => Array.from(input.closest('[data-uxi-widget-type="multiselect"]')?.querySelectorAll<HTMLElement>('[data-automation-id="selectedItem"]') ?? []).map(itemText);

function currentValue(element: HTMLElement, kind: ScannedField['tag']): string {
  if (kind === 'select') {
    const select = element as HTMLSelectElement; const option = select.options[select.selectedIndex];
    return !option || !option.value || EMPTY_CHOICE.test(option.text.trim()) ? '' : option.text;
  }
  if (kind === 'radio' && pillItems(element).length) return compact(pillItems(element).find((i) => (i.getAttribute('aria-checked') ?? i.getAttribute('aria-pressed')) === 'true')?.textContent ?? '');
  if (kind === 'radio') return radioItems(element as HTMLInputElement).find((i) => i.input.checked)?.text ?? '';
  if (kind === 'checkbox') return (element as HTMLInputElement).checked ? '是' : '';
  if (kind === 'file') { const input = element as HTMLInputElement; return input.files?.[0]?.name ?? (showsFile(plainText(fileBox(input))) ? '已上传' : ''); }
  if (element.matches(PROMPT)) return pickedItems(element).join(', ');
  if (kind !== 'combobox') return (element as HTMLInputElement).value;
  if (isDateText(element)) { const text = compact(element.textContent ?? ''); return /YYYY|MM/.test(text) ? '' : text; }
  if (!element.matches('input')) { const text = element.matches('button') ? compact(element.textContent ?? '') : shownText(element); return EMPTY_CHOICE.test(text) ? '' : text; }
  const typed = (element as HTMLInputElement).value.trim();
  if (typed) return typed;
  // 选中的内容常常不在 input 里，而是画在它旁边。往外看两三层，碰到标题或别的框就停
  let text = ''; const edge = pickerEdge(element);
  for (let box = element.parentElement, i = 0; box && i < 3 && (!edge || edge.contains(box)); box = box.parentElement, i++) {
    if (box.querySelector('label, legend') || box.querySelectorAll('input:not([type="hidden"]):not([aria-hidden="true"]), select, textarea').length > 1) break;
    const copy = box.cloneNode(true) as HTMLElement;
    // 画在框里面的小标题（「Month」）不是选中的内容
    for (const id of (element.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean)) Array.from(copy.querySelectorAll('[id]')).find((e) => e.id === id)?.remove();
    copy.querySelectorAll('[role="listbox"], [role="option"], [aria-live], [role="log"], button, style, script, svg').forEach((e) => e.remove());
    Array.from(copy.querySelectorAll('*')).filter((e) => !e.childElementCount && BLANK_ALERT.test(compact(e.textContent ?? ''))).forEach((e) => e.remove());
    text = textWithoutErrors(copy);
    if (text) break;
  }
  return EMPTY_CHOICE.test(text) || BLANK_ALERT.test(text) ? '' : text;
}

/** 按钮，或者用 div、span 画的「添加」。一层套一层都写着「添加」时只算最里面那个：点它，外面几层都收得到 */
function isButton(element: HTMLElement): boolean {
  if (element.matches(REAL_BUTTONS)) return true;
  if (!element.matches(BUTTONS) || element.closest(REAL_BUTTONS) || element.querySelector('input, textarea, select')) return false;
  const text = compact(element.textContent ?? '');
  return text.length <= 24 && ADD_TEXT.test(text.normalize('NFKC')) && !Array.from(element.querySelectorAll<HTMLElement>('*')).some((e) => (e.matches(BUTTONS)) && compact(e.textContent ?? '') === text);
}
/** 这是「＋ 添加」一段经历的按钮吗，是哪一类。认得要严：在表单里会触发提交的按钮、带提交 / 保存字样的都不算 */
export function adderSection(element: HTMLElement, around: FormSection | null): FormSection | null {
  const button = element as HTMLButtonElement;
  if (!isButton(element)) return null;
  if (button.disabled || element.getAttribute('aria-disabled') === 'true' || element.getAttribute('aria-haspopup')) return null;
  if (element.matches('a') && !/^(#.*|javascript:.*)?$/i.test(element.getAttribute('href') ?? '')) return null;
  if (element.matches('button') && button.type === 'submit' && button.form) return null;
  const text = compact(element.textContent ?? ''); const full = `${text} ${element.getAttribute('aria-label') ?? ''}`;
  if (NEVER_CLICK.test(full)) return null;
  const match = text.normalize('NFKC').match(ADD_TEXT);
  if (!match) return null;
  const rest = match[1]!.trim();
  const named = classifyHeading(rest) ?? classifyHeading(element.getAttribute('aria-label')?.replace(/^\s*add( another)?\s*/i, '') ?? '');
  if (named) return named === 'person' ? null : named;
  // 「Add Skill」「添加证书」说的是别的东西，不能当成这一块的
  return rest === '' && around !== 'person' ? around : null;
}

/** 电话这类框会自己加空格、横线：数字和字母一样就算保留了 */
function sameContent(now: string, want: string): boolean {
  if (now === want || now.trim() === want.trim()) return true;
  // 月份框会把「06」记成「6」
  if (/^\d{1,2}$/.test(now) && /^\d{1,2}$/.test(want)) return Number(now) === Number(want);
  const n = (s: string) => s.replace(/\r\n/g, '\n').replace(/[\s\-()+]/g, '');
  return n(now) === n(want) || (/^[\d\s\-()+]+$/.test(want) && n(want).endsWith(n(now)) && n(now).length >= 7);
}
