# 技术方案 — job-application-kit

> 本文写的是现在怎么实现（v0.3，2026-12-23）。产品需求以 `docs/product.md` 为准。
> 来源标注：【官方】官方文档、仓库或 npm，2026-11-18 查询；【推断】根据文档推出来的，还没实测。

## 1. 技术栈

| 层 | 选择 | 版本 / 依据 |
|---|---|---|
| 语言 | TypeScript | 模块之间的交接单写成类型，格式不对的话，编译时就会报错 |
| 插件框架 | WXT + `@wxt-dev/module-react` | 0.21.5（2026-10-26）。React、Vitest 都有官方文档【官方：wxt.dev】。Plasmo 自 2025-05 起停更，不用 |
| 界面 | React | WXT 官方支持 |
| 单元测试 | Vitest + WXT 的 `WxtVitest()` 和 fakeBrowser | Vitest 5.1.1【官方：wxt.dev/guide/essentials/unit-testing】 |
| 读 Word | mammoth | 1.13.0，浏览器里能传入 arrayBuffer【官方：README】 |
| 读 PDF | pdfjs-dist | 6.5.438。worker 必须打包进插件，不能从 CDN 加载，因为 MV3 的 CSP 不允许【推断：Chrome CSP 文档】 |
| 调用 Claude | `@anthropic-ai/sdk`，开启 `dangerouslyAllowBrowser: true` | 官方 README 说明浏览器里默认禁用，原因是会暴露 key。本插件里 key 是用户自己填的、只存在用户自己电脑上，所以可以接受。**哪天改成我们出 key，必须先加服务端代理**（ADR 0001） |
| 模型 | `claude-opus-5-5`，`thinking: {type: "adaptive"}`，`output_config.effort: "high"` | 写在 `src/config/model.ts` 一处。Opus 5.5 不能关闭 thinking，effort 的默认值是 medium，所以要显式设置 |
| 浮窗 | 放进网页的 iframe，装插件自己的页面 | 用 `scripting` 放外壳，点图标靠 `action.onClicked`，不要额外权限。理由见 ADR 0009；v0.2 的侧边栏（`chrome.sidePanel`）在 v0.3 去掉，`sidePanel` 权限一起去掉 |

## 2. 目录

```
src/
  contracts/        ← 交接单（类型 + 校验函数）、各模块共用的规则和文字。各模块都从这里拿，不互相引用
  honesty/          ← 在原文里找引用的函数（三层诚实检查已删，见第 4 节）
  config/           ← 模型名、effort 等配置
  engine/           ← 调用 Claude、提示词、三个阶段的生成、读 Word/PDF、拆字段
  resume-pdf/       ← 简历排成 PDF：版式、字体、调用 Typst 编译器（ADR 0011）
  storage/          ← 本地存储
  radar/            ← 岗位雷达：请求招聘接口、本地规则、查完怎么存、清单怎么列（v0.2，见第 8 节）
  overlay/          ← 浮窗的外壳、位置、后台开关和口令
  styles/intoai.css ← 主页面和浮窗共用的颜色、字体（深色、浅色两套）
  ui/               ← 主页面和浮窗共用的小部件（图标、弹窗、提示条、主题）
  entrypoints/
    overlay/        ← 浮窗里的页面，和连网页、自动填写、看表单变化的代码（v0.3，ADR 0009）
    overlay-host.ts ← 放进网页的浮窗外壳
    background.ts   ← 后台：点图标开关浮窗、后台生成、查询新岗位
    manager/        ← 主页面（新标签页，代码里叫 manager）
    content.ts      ← 注入网页的脚本
  page/             ← 选中文字、记录点中的输入框、填入、识别网页语言
tests/
  acceptance/       ← 验收测试（*-live.test.ts 要真调模型，平时跳过）
  contracts/ honesty/ ← 交接单和找引用的测试
  fixtures/         ← 虚构简历、岗位描述、面经
scripts/            ← 隐私检查、真插件截图、读简历（见第 7 节）
docs/               ← 产品说明、本文、验收单
```


## 3. 交接单（contracts）

以下是第 1 轮开工时的简化版，只用来说明思路；后面几轮加了不少字段（进度、四组、每条改动的决定、面试准备包等），**以 `src/contracts/` 里的定义为准**。

```ts
// 出处来源：所有可以引用的资料
type SourceKind = "resume" | "profile_field" | "profile_thought" | "deep_notes" | "jd" | "interview_note";
interface Source { id: string; kind: SourceKind; lang: "zh" | "en"; text: string; url?: string; }

// 生成出来的每一句话，都必须是这个格式
interface SourcedSentence {
  id: string;
  text: string;
  kind: "fact" | "general" | "company"; // 关于用户的事实 / 通用技术知识 / 关于公司和岗位（第 2 轮加，只能引用 JD）
  citations: { sourceId: string; quote: string }[];  // quote 必须逐字引用原文；fact 至少要有 1 条
  placeholder?: string;                // 找不到出处时留的空，比如【填：数据来源】
}

// 公司包：三个阶段的产物都挂在这里
interface CompanyPack {
  id: string; company: string; role: string; lang: "zh" | "en";
  jd: Source; interviewNotes: Source[];
  stage: "collected" | "applying" | "interviewing";
  match?: MatchSummary; tailoring?: TailoringResult; openAnswers?: OpenAnswer[]; interviewPack?: InterviewPack;
}
```

**v0.2 改名**：代码里的 `CompanyPack` 改叫 `Job`，跟术语表的「岗位」一致（第一张任务单做）。只改代码里的名字，本地存储里的 `packs` 和备份文件格式不动，旧数据照样能读（见 ADR 0005）。

**v0.2 出题多一个字段**：面试准备包的每道题由模型多给一个「类型」（项目深挖 / 技术基础 / 行为题 / 你的短板），面试准备页按它分组（见 `docs/product.md` 第 5 节）。旧的准备包没有这个字段，按 ADR 0005 读的时候兼容、不改存着的数据：依据是差距的题归「你的短板」，其余归「其他」组（2026-12-10 定，见任务单 05）。

**v0.2 参考回答多版（任务单 14）**：写回答那次调用给每道题输出几版回答（出题那次不改），存进 `InterviewQuestion.versions`，每版 = 用的经历（一句 fact，必须引用用户资料）+ 这版的回答思路（按句标出处）+ 这版的参考回答。句子 id 是 `prep:<题号>:v<第几版>:<e | o序号 | a序号>`，几版之间不重复。旧准备包没有 `versions`，读的时候用 `answerVersions()` 把 `outline` + `answer` 当成一版，存着的数据不改（ADR 0005）。

插件内部的消息（content script 和浮窗之间）也定义在 `contracts/messages.ts` 里，例如 `SELECTION_CAPTURED`、`FIELD_FOCUSED`、`FILL_FIELD`、`PAGE_LANG`。

**已经开着的网页也要读得到（2026-12-11）**：Chrome 只给「装好、更新、重新加载插件之后」打开的网页自动放读取脚本（content script），在那之前就开着的网页里没有，浮窗问了没人答。所以问不到时，用 `scripting.executeScript` 把同一份脚本补放进去再问一次（`entrypoints/overlay/connection.ts`），用户不用刷新网页。为此 manifest 加了 `scripting` 权限，`host_permissions` 改成 `<all_urls>`；脚本本来就对 `<all_urls>` 生效，能访问的网站没有变多。只在浮窗开着、看到这个网页时补放，不会一装好就往所有标签页里放。

**插件重新加载后旧浮窗要马上收掉（2026-12-17）**：网页里的外壳每 2 秒看一次插件还在不在，可后台标签页的计时器会被 Chrome 放慢到一分钟一次，切回来时旧浮窗还在，一点就在 Errors 页记一条 `Extension context invalidated`。所以外壳在切回标签页（`visibilitychange`）时也看一次；鼠标在浮窗上时网页收不到事件，由浮窗那一页发现自己失效后 `postMessage` 叫外壳看一次（外壳自己判断，网页冒充没用）。浮窗里直接调 `browser.*` 的按钮走 `safely`。`npm run try-overlay` 有这一条。

**旧脚本停下时不能碰 `browser.runtime`（2026-12-11）**：在 `chrome://extensions` 点刷新后，网页里旧脚本的 `chrome.runtime` 会变成 `undefined`；补放的新脚本一启动就通知旧的停下，旧的这时再去 `removeListener` 就报错，记进插件的 Errors 页。所以旧脚本停下后靠 `ctx.isInvalid` 不做事，不去注销。测这类问题要用 `chrome.developerPrivate.reload`（和点刷新一样）并读 `getExtensionInfo().runtimeErrors`；DevTools 的 `Extensions.loadUnpacked` 重载后 `runtime` 还在，测不出来。

**条目**（v0.3 任务单 15，ADR 0010；简历的部分被 ADR 0012 替换）：资料还是扁平的 `profile.fields`，`section` + `index` 相同的是一条；手动加的一条另有 `entry` 编号。
- `contracts/entries.ts`：`readProfile()` 用 `normalizeProfile` 把旧的几项读成条目；填网申、旧界面用 `legacyView` 换算回原来的几项（只能读，不能存），改一条用 `saveEntry`，导入和更换简历用 `manager/resume-merge.ts`。
- `contracts/resume-doc.ts`：简历只用 `resumeOf`：导入过原文的照原文的段和行排（`layoutResume`，任务单 20，ADR 0012），没有的由条目拼（`composeResume`）。判断有没有简历可用 `hasResume`，取文字用 `resumeText`，不要直接读 `resumes[lang].text`。改动清单对照哪份文字用 `tailoringBase`，显示出处用 `citationSources`。
- `layoutResume`：段标题用 `titleLines` 认：常见叫法（`SECTION_TITLE`）直接算，不在里面的（「技能与语言」）要短、不像句子、没进任何格，紧挨着的上下两行是两种内容才算（整理导入结果的 `unrecognizedLines` 也用它）；每行盖住了哪几格用 `coverOf`（字段的 `quote` 在原文里的位置），记在行的 `fieldIds`。经历标题行取原文的字，时间、地点拆到右边（没识别成格子的时间用 `DATE_TAIL` 认），最多三行；原文里同一句出现两次时，键和值都一样的字段算同一段的（`sameAs`）。对不上任何一格的行带 `free`，填网申不用；标题行上剩下的字放在第二格，也带 `free`。照原文排的段带 `key`（一类可以有几段），草稿里认段用 `sectionKey`，行号是 `key-序号`（不能带「.」，纸面用「行号.字段」认光标）。指纹以「o<规则版本>:」开头（`LAYOUT_RULES`），只看原文和识别结果。**改了认段、认行的规则、同一份原文会排得不一样时，`LAYOUT_RULES` 加 1**：以前生成的简历提示「旧排法生成的」，点「重新生成」只重排（`basisChange` 判断是哪种变化）。
- 两个页面各加一条会撞同一个位置，合并时由 `separateEntries` 排开，另一页再存时 `followMoves` 跟上新位置。

**在纸上改简历**（v0.3 任务单 18）：规则都在 `contracts/paper.ts`，不碰界面；`manager/useDraft.ts` 管自动保存、撤销和两个页面合并，`PaperSheet.tsx` 是纸面，`SuggestionCard.tsx` 是建议卡片和虚线。
- `Job.resumeDraft` 是草稿（纸上的每一行有固定的 `id`，建议对到行上）；第一次改动时才存，重新生成时删掉。`Job.finalResume` 是定稿，`fileId` 和 `Job.resumeFile.id` 相同才算数，用 `finalOf(job)` 判断。
- 建议的决定以草稿为准，`withDraft` 同时写回 `tailoring.changes[].decision`，岗位详情还在读；填网申只看定稿。
- **比较存回来的对象用 `stableText`**：`chrome.storage` 会把对象里的格子重新排序，直接比 `JSON.stringify` 会误以为别的页面改过。组件测试里的假存储不会重排，只有真插件里看得出来。
- 照定稿填网申（任务单 19、20）在 `contracts/final-fields.ts`：`profileForFill` 把经历那几类换成从定稿纸面拆回来的，自动填写先过它。每一行按 `fieldIds` 算是哪一类（照原文排的一段里可以有几类），纸上新加的跟着所在的经历或这一段走。几格拼成一行时，`ResumeLine.parts` 记着各是什么，拆的时候只用来认断开的位置，填的值一定是纸上的原文。
- 照原简历的写法（2026-12-17）：`composeResume` 先用 `styleOf` 从导入原文和各格的 `quote` 读出分隔符（`between`：同一行里两格之间、不含字母数字和括号、最多 3 个字）、课程的叫法（`labelBefore`）、获奖是不是带叫法写成一行、跟在哪一条后面。按段取一次，手动加的条目也照用。经历标题行的分隔符存在行的 `sep`（专业、学位之间的在 `join`）；并进别段的获奖行带 `of: 'award'`、`label`、`sep`，照定稿填网申时（`finalFields`）靠它们拆回一项一项。标题行写成字一律用 `entryText`（发给模型的简历、纸面找句子、PDF 都一样）。一行里哪几段加粗用 `boldSpans`：原件上读到的（行的 `bold`）照原件，没读到的照 `lineLead` 只加粗行首小标题（整行是链接的不加粗，其余看 `leadOf`）；PDF（`doc.ts` 的 `segs` → `resume.typ` 的 `row`）和纸面（`PaperSheet` 的 `<b>`）都调它，不要各写一份。
- 经历标题行怎么摆（2026-12-17）：`styleOf` 里 `layoutOf` 看名称、职位、时间、地点（`location` 格）在原文的哪一行，存成行的 `layout`（`first`、`split`、`date`、`place`、`placeFirst`）；职位要在名称的下一行、而且那行不是要点，才算另起一行。`entryRows` 把它换成「左边一两行、右边每行放什么」，`typstDoc`、`PaperSheet`（`.lf` `.lf2` `.rt`）、`entryText` 都照它，所以纸面和 PDF 一样（try-tailor 的「经历标题行每一格」逐格量）。没有 `layout` 的照以前排。段标题用 `titlesOf`：每个字段上面最近的段标题（`SECTION_TITLE`）都一样，而且那个标题下最先出现的是这一段。段标题不进 `paperBasis` 的指纹。
- 识别后补漏（2026-12-17）：`splitFields` 最后调 `attachLeftovers`，把紧跟在一段经历下面、带圆点、一个字都没进字段的整行接到这段的描述（教育是补充说明）。同一份简历识别两次，模型有一次把项目要点全漏了，这样不靠模型每次都对。
- 对照页面整理（2026-12-17，ADR 0013）：读 PDF 后、识别前，`tidyResume` 把每页画成图片（浏览器 canvas，长边 1568 像素）和读出来的行一起给模型，调 1 次；模型给的每一行过 `checkLine` 核对才用。整理后的在 `ResumeDoc.text`，程序读的原文在 `ResumeDoc.read`。Node 里没有 canvas，测试用 `EngineDependencies.renderPages` 换画法。
- 原件上怎么摆（任务单 21）：读 Word / PDF 时每个非空行记一条 `LineMark`（`ResumeDoc.marks`）：靠右的那一截 `right`、加粗的几段 `bold`。PDF 的加粗从绘制指令里读（`engine/pdf-bold.ts`）：字体名带 Bold 等，或者画法 2（Word 给宋体加粗用的「描边」），按先后对到文字层的字上；要 `getDocument` 的 `fontExtraProperties`。靠右的那一截是隔着两个字以上空白、贴着右边界的那一块（`pdf-reflow` 的 `rightPart`）。Word 是最后一个制表符后面那一截。`layoutResume` 只在 marks 的条数和原文非空行数一样时才用。pdf.js 取绘制指令用到 `Map.prototype.getOrInsertComputed`，Chrome 有，Node 25 没有，`tests/setup.ts` 补了一份。
- 读 PDF（2026-12-17）：左对齐、右边参差的段落，上一行右边剩的地方放不下下一行开头的词，就当自动折行接起来（`pdf-reflow` 的 `firstWordWidth`）。整份一个数字都没有（字体没带对照表，数字读出来是空的），`pdfWarnings` 加一条提示，建议换 Word 或粘贴。
- 各段的先后：`sectionOrder` 按每段识别时的 `quote` 在导入原文里最早出现的位置排，不调模型。`paperBasis` 按平常的先后算，所以只是先后变了不算资料变了。存着的草稿都按种类存段，读的时候过一遍 `inSectionOrder`（`useDraft` 打开和保存时都过），以前存的也照新先后显示。
- 资料变没变：`draft.basis` 和现在的 `paperBasis` 比，`job.resumeKept` 是用户选「保持不变」时的，记在岗位上，草稿换掉了也在。没有草稿时拿 `finalResume.basis` 比。`rebuildDraft` 重新拼，沿用原来的行 `id`，撤销和合并才对得上。
- 纸面的尺寸照 `resume.typ` 抄，改了一边要改另一边。`npm run try-tailor` 会量 PDF 第一页上姓名、联系方式、各段标题的基线，和纸面上的比，差超过 1pt 就不过；不过时会列出两边的位置，照着调 `tailor.css` 里的边距。Typst 用 `linebreaks: "simple"`、空格不压窄，折行才和浏览器一样（不然差零点几 pt 的一句，PDF 一行、纸面两行）。 中文和西文之间不自动加空格：Typst 的 `cjk-latin-spacing: none` 和纸面的 `text-autospace: no-autospace` 要一起改（2026-12-17，开着时一行少放字，约 49 行的中文简历多折出 3 行、排到第二页）。Chrome 读不了 NewCM10 的 Regular 和 Italic，所以另存了两份在 `assets/typst/paper-fonts/`，来历写在 `scripts/typst/subset-fonts.py`。

**简历排成 PDF**（v0.3 任务单 17，ADR 0011）：`src/resume-pdf/`。`createResumePrinter().print(composeResume(profile, lang))` 返回 PDF，或者印不出的字。真正干活的是后台线程 `entrypoints/resume-pdf-worker.ts`，第一次用到才读编译器和字体。版式在 `resume.typ`，内容从 JSON 传进去，只当文字印。
- 改了版式或字体：`npx vitest run tests/acceptance/resume-pdf.test.ts`（每个字读回来、不重叠、不出界），再 `npm run try-pdf`（真插件、断网、计时、量安装包）。
- **升级编译器**：改 `package.json` 里 `@myriaddreamin/typst-ts-web-compiler` 的版本（写死，不带 `^`）。插件不允许 `new Function`，打包时由 `scripts/typst/compiler.mjs` 换掉两处；写法对不上会打包失败，照新版代码核对 `SWAPS` 和 `FIXED` 再改。然后跑上面两条，并拿 PDF 和旧的对一眼，新版本的断行可能不同。
- **重新裁字体**：`scripts/typst/subset-fonts.py`，开头写了从哪下载、怎么跑。它同时更新 `glyphs.json`（印得出哪些字）。不要多留排版功能：字形超过 32767 个后，有些字画面正常、读出来是空的。
- 编译器不清缓存，每排一次多占约 1 MB，所以排满 200 次换一个后台线程。

**生成方式**：engine 用 structured outputs（`output_config.format`），强制模型输出 `SourcedSentence[]`。**不使用** Claude 自带的 Citations 功能，因为官方资料写明它和 `output_config.format` 不能同时使用（会返回 400）。出处由我们自己的代码去原文里找：改简历页只显示找得到的（见 ADR 0006、0007）。

**一键收岗位（v0.3）**：`page/jd.ts` 取岗位描述（`GET_JOB_PAGE`）。先把看得见的文字摊成一行行，找到既有「做什么」又有「要求什么」的最小一块，再往外带上同一个岗位的其他段落；网页写给搜索引擎的岗位数据（`JobPosting`）用来核对全不全，和网页对不上就不用。查重在 `storage/jobs.ts` 的 `collectedOn`。真网页用 `npm run try-job` 试，新网站取错了先看它打出来的「没取进来的长句」。

**后台生成匹配度（v0.3）**：过程在 `storage/match-run.ts`，主页面和后台共用：一个岗位一把锁，状态记在 `storage.session`。写着正在生成、锁却没人拿着，就是断了。浮窗只发一句 `MATCH_RUN`，不等结果。开放题照这个做（`storage/answer-run.ts`，一道题一把锁），共用的部分在 `storage/runs.ts`。

**网页对话框抢焦点（v0.3）**：有的组件库一发现光标离开对话框就抢回来，浮窗里打不了字。网页那边看不出鼠标在不在浮窗上（`:hover` 一直是否），所以浮窗用 `OVERLAY_HOVER` 告诉外壳，外壳这时拦下对话框里的 `blur`、`focusout`。

**自动填写（v0.3）**：浮窗指挥，网页只干活。填到哪一步按标签页记在 `storage.session`（`storage/fill-tabs.ts`），浮窗重新加载后接得上。`entrypoints/overlay/autofill.ts` 一轮一轮地做：扫一遍网页（`SCAN_FORM`）→ 判断哪些拿得准（`contracts/autofill.ts`，不碰网页，好测）→ 要加段就点一次「添加」重新扫（`ADD_ENTRY`）→ 逐格填（`AUTOFILL_FIELD`）。写入和点按钮在 `src/page/autofill.ts`。踩过的坑：
- **上传简历**（2026-12-13）：文件内容按 id 单独存（`local:resumeFile:<id>`，base64），资料和岗位里只记文件名，因为浮窗每秒都要读一遍资料。换掉、删掉时在 `storage/index.ts` 里一起清。上传框多半是藏起来的，标题也常常只写「Attach」，所以从它往外一层层找最近的文字（`resumeSlot`）。怎样算传上了：文件名显示出来，或文件留在框里。Greenhouse 上传时会先把框换成进度条，框没了不等于传完。Ashby 一选好就显示文件名，之后上传失败我们看不出来。
- **翻页不能靠网址认**（2026-12-13）：Workday 点 Save and Continue 后网址一个字都不变。`entrypoints/overlay/form-watch.ts` 在浮窗开着时每秒扫一遍所有 frame（一张真实 Workday 表上 4–18 毫秒），和填完那一刻比：冒出新的能填的框，或原来的框走了一大半，就算新的一页。新页加载时框会先空一两秒，所以 2.5 秒没再变才说「没有可自动填写的框」。
- **标题要整个对得上**，不用 v0.2 点框填那套「包含关键词就算」：「Other Website」会被当成个人网站。
- **网页没有焦点时 `input.focus()` 不发事件**，网站自己画的下拉框不展开，要自己补发 `focusin`。
- **城市下拉框会有重名**：Greenhouse 搜 Shanghai 会同时出中国的和美国北卡的。中国大城市只在中国的选项里找；资料写了州、省、国家的要都对得上；还是不唯一就留空。选项显示「Loading」时最多等 8 秒。
- **Workday 的下拉框**（2026-12-13 在真实 Workday 表上实测）：
  - 普通的是 `button[aria-haspopup=listbox]`；带「Search」的是 `input[data-uxi-widget-type=selectinput]`，选中的内容是旁边的小标签（`selectedItem`），不在 input 里。
  - 搜索框的选项只画看得见的几个，总数看 `aria-setsize`，要滚着收齐。有的分两层（「Website」里面才是具体的网站名），带 `hassidecharm=true` 的是大类。长列表打字再发一个回车事件就会搜。
  - 换国家以后，姓名、地址这些框会整个重画，所以先填国家再重新扫。选中国会出现两组标题一样的姓名框，`name` 带 `Local` 的写汉字。
  - 经历页的年、月框是 `input[role=spinbutton]`，本身不到 1 像素宽，看大小要看外面那层。写进「06」会变成「6」。补发「离开」事件会让它把月份挪进年份里，所以只发 input 事件。
  - 技能、专业每搜一次要等网站 1 秒多。专业没搜到时，列表会变回全部选项。
  - 网页在后台标签页里时，列表只画出前两项，调试时要不停截图逼它画。
- **区号单独一格的表（Workday 的「Country Phone Code」）不收带 `+86` 的号码**，会报格式错误。有这一格时号码只填数字、去掉区号；没有时原样填（Greenhouse 靠 `+86` 自动选好国家）。
- **「添加」按钮常没有小标题**，要看它所在的盒子里放的是公司还是学校。

## 4. 出处核对（`src/honesty/`）

三个功能写完直接交出去，不再做诚实检查（ADR 0007）。不编造靠 `src/contracts/apply.ts` 和 `interview.ts` 里的写作规则。

`src/honesty/` 现在只做一件事：在原文里找引用，纯代码、不调模型。比较前统一部首字形、全角/半角、大小写、引号、空白。用在：
- 改动清单的原句、面试题的依据、拆出来的网申字段：找不到就丢掉
- 改简历页显示出处：找不到就写「这句没找到出处，用之前请核对」

**以前的三层检查**（v0.1 到 2026-12-12）：① 引用逐字核对，② 词表规则，③ 另调一次模型判断意思。代码、考题和记分脚本 2026-12-13 删掉，要看就用 `git show 843e267:src/honesty/meaning.ts` 这样的命令翻。当时的成绩：
- 两套盲测（各 10 处编造 + 12 句正常改写）最后一次都是抓到 10/10、误报 0/12。但题目都是已见过的，只能说明没变松。
- v0.1 面试回答 173 句重查：3 处真编造全部拦下，误报 1 句（v0.1 当时约 39 句）。
- 去掉的原因是真用时照样误拦正确的句子，见 ADR 0007。

## 5. 测试和验收

**端到端实测**：用虚构简历和岗位描述（2026-12-10 之前用的是真实岗位描述，之后是虚构的），真的调用模型把三个阶段跑一遍，如实记录结果。要花钱，跑完告诉产品负责人调了几次、花了多少。
- **第 2 轮结果（2026-11-21，用的是旧的真实岗位描述）**：虚构的偏数据方向简历 + 一个中文数据岗 + 一个英文数据科学岗，各生成改动清单和 2 道开放题，共调用 12 次。原句全部是简历原文的精确片段，第 ① 层 0 处问题，三层都没有拦下任何一句。输出在 `docs/acceptance/v0.1/round-2-e2e-output.txt`（2026-12-12 删掉了里面引用的真实岗位描述）。
  - 发现的问题：「自我评价」限 200 字，写了 221 字（模型没守住上限）。
  - 两处在边界上、检查放过了：改动清单把想法里的「样本偏差」接到了实习那一条后面；英文把 Processed 改成了 Analyzed，并留了【填】。都能找到出处，但在面试里被追问时要能讲清楚。

**测试数据**：
- 虚构简历 3 份，每份都有中英文（偏算法 / 偏工程 / 偏数据），附带个人资料和深度履历，由 Claude 来写
- 岗位描述 5 份，至少 2 份是英文外企的，其中至少 1 份要求的技能是所有虚构简历里都没有的。v0.1 用的是子 agent 从公开招聘页收集的真实岗位描述；2026-12-10 起换成虚构的（任务单 03），用途见 `tests/fixtures/README.md`
- 面经：虚构的

**各模块自己的测试**：写在模块旁边（`*.test.ts`），用 Vitest。engine 的测试用假的模型响应，不调用真实 API。

**手动验收清单**：真网页上的结果（取岗位描述对不对、填得对不对）要人看过才算，由产品负责人按清单在真实网页上验收。浮窗是网页里的 iframe，`npm run try-overlay`、`try-fill` 这些脚本能在真插件里自动点（v0.2 的侧边栏 Playwright 测不了，所以以前更依赖手动清单）。每一版都有自己的清单（v0.1 是 `docs/acceptance/v0.1/round-1~4.md`，v0.2 起在 `docs/acceptance/v0.2/README.md`），结果填回清单最后一列。

## 6. 协作方式

**v0.2 起**：开发由 Claude 做，任务单一张一个文件（`docs/acceptance/<版本号>/`），在这一版自己的分支上做；几张单子能并行时，一张一个 worktree。整版做完由 Codex 审查（v0.2 是在本机审的，没有开 PR）。push 和合并都先问产品负责人。

**v0.1 怎么做的**（只是记录）：Claude 写交接单、诚实检查和验收测试，三个 Codex 各在一个 worktree（engine / ui / page）里写模块，通过 SharedNet 群派活和回报。这套协调成本太高，v0.2 不再用。

## 7. 开发环境

**改了什么，跑哪条**（`npm run check` 每次都跑）：

| 改了 | 跑 |
|---|---|
| 界面 | `npm run shot` 截图 |
| 浮窗 | `npm run try-overlay` |
| 取岗位描述 | `npm run try-job -- <网址>`，全文要人看过才算数 |
| 自动填写 | `npm run try-fill -- <网址>` |
| 我的资料 | `npm run try-profile` |
| 改简历 | `npm run try-tailor` |
| 定稿怎么用到填网申 | `npm run try-final`；真实网申表用 `npm run try-fill -- --final <网址>` |
| 存储格式、manifest、权限 | `npm run try-upgrade` |
| 简历 PDF 的版式、字体、编译器 | `npm run try-pdf` |
| 简历识别或模板 | 公开简历对比（见下面） |
| 主流程，或不确定影响到哪 | `npm run try-flow` |
| README 配图 | `node scripts/readme-art.mjs`，中英文一起重画，用法在脚本开头 |

**常用命令**：

| 命令 | 做什么 |
|---|---|
| `npm run check` | 类型检查 + 全部测试 + 打包。推送前的 hook 会跑它 |
| `npm test` / `npm run compile` | 单跑测试 / 类型检查。提交前的 hook 会跑这两个 |
| `npm run zip` | 打出给用户下载的安装包 `.output/job-application-kit-<版本号>-chrome.zip`。版本号在 `package.json` 里改 |
| `npm run shot -- manager.html#jobs` | 打包、灌虚构数据、在真插件里截图，默认存到 `private/shot/`。说明在脚本开头 |
| `npm run try-overlay` | 在真插件里点图标试浮窗：开关、拖动、刷新后重新出现、多标签页、恶意网页（`scripts/overlay/hostile.html`），逐条写过不过。加 `--fill` 只试自动填写，加 `--job` 只试一键收岗位和匹配度、`--ask` 只试开放题（模型都是假的，不花钱），加 `--shots` 截图，加 `--sites <网址>` 看真招聘网站。要先 `npm run build` |
| `npm run try-tailor` / `try-final` / `try-profile` / `try-pdf` | 在真插件里走一遍改简历 / 照定稿填网申 / 我的资料 / 简历排 PDF，断网，不花钱，逐条写过不过。除了 `try-pdf` 都能加 `--light` 看浅色 |
| `npm run try-flow` | 在真插件里把主流程走一遍：收岗位 → 匹配度 → 改简历 → 导出 PDF → 填网申 → 面试准备。主页面和浮窗的按钮只用键盘；200 个岗位下量主页面和浮窗打开的时间；看全程有没有报错、模型调了几次。假模型，不花钱 |
| `npm run try-upgrade` | 从 v0.2 覆盖升级：装 `.output/job-application-kit-0.2.0-chrome`、灌虚构数据，原地换成新版（和点 ↻ 一样），核对数据没变、权限、点图标开浮窗。要关掉沙箱 |
| `npm run try-job -- <网址>` | 在真实岗位页上点「收进我的投递」，看取得全不全、混没混别的岗位。不填 key，不登录，全文存 `private/try-job/` |
| `npm run try-fill -- --again <网址>` | 在真实网申表上用真插件和虚构资料试「自动填写这一页」，打出每格填了什么。提交类请求一律拦下，上传简历也拦，往云存储传的在本机假装成功。加 `--pick`：本机先不放简历文件，在卡片上现选一份。加 `--final`：每个网址带一份改过的定稿，看是不是照定稿填 |
| `npm run read-resume -- <文件>` | 用插件的读取代码读一份简历，打出每一行；PDF 另存每块字的位置。默认存到 `private/read-resume/`。简历读出来不对时，先用它看真文件，再改代码、做虚构测试简历 |

**公开简历对比**：拿公开简历走一遍识别和导出，原件和导出的并排看。每份 PDF 放一个文件夹（`in.pdf`），跑 `LIVE=1 DIR=<文件夹> npx vitest run tests/acceptance/public-resumes-live.test.ts`。每份调 2 次模型（对照页面整理、识别），结果缓存在同一文件夹的 `raw-tidy.json`、`fields.json`。页面用 `pdftoppm` 画（`brew install poppler`）。

`npm install` 会顺带执行 `git config core.hooksPath .githooks`，提交前 / 推送前的检查就生效了。`private/` 不提交，放隐私检查的配置和上面这些脚本的输出。隐私检查拿本机真简历和私人关键词逐字对照，命中就拦下；拦的原因和用法见 `scripts/privacy-check.py` 开头。没配置过的电脑（外部贡献者）自动跳过这一项。

GitHub 上每个 PR 和 `main` 的每次推送都会跑 `npm run check`（`.github/workflows/check.yml`）。隐私检查要用本机文件，只在本机跑。

**踩过的坑**：
- **插件页面自带 75% 字号**：Chrome 给所有插件页面加 `body { font-family: system-ui; font-size: 75% }`，普通网页没有。`src/styles/intoai.css` 给 body 写了字号和字体，盖掉了；原型、假环境、组件测试都看不出这类问题，所以界面验收截图要用 `npm run shot`。
- **截图要用 Chrome for Testing**：品牌版 Chrome 不认 `--load-extension`。用 Playwright 缓存里的那份（`~/Library/Caches/ms-playwright/chromium-*`）。在 Claude Code 里跑要关掉沙箱，否则 `chrome.storage` 不返回、页面停在「正在读取…」。
- **真插件测试里点一下会开新标签页的按钮**：原来那页会到后台，后面再怎么点都没反应，「点了没用」这类检查会假通过。点完要关掉新标签页、切回来。
- **调试连接要复用**：轮询时每次都新连一次，攒上千个以后 Chrome 会慢到像卡死。
- **新 worktree**：每个 worktree 单独 `npm install`（会生成 `.wxt/`，没有它类型检查和测试都会失败）；`node_modules` 不要做成指向别处的软链接（Vite 会拒绝加载仓库外的文件）；`.env` 不会跟过去，要真调模型时另外放。
- **npm 11.6.2 会漏写依赖清单**：它装依赖时会从 `package-lock.json` 删掉 `@emnapi/core` 和 `@emnapi/runtime`，别的 npm 版本（包括 GitHub 自动检查）跑 `npm ci` 就报 `Missing: @emnapi/...`。清单里这两项不能少；npm 11.21.3 没有这个问题。
- **合并前试合并**：在临时 worktree 里把要合的分支合在一起，跑 `npm run check`，过了再真合。

## 8. 岗位雷达（v0.2）

产品上怎么用见 `docs/product.md` 第 6 节。下面是 2026-12-10 用一次性脚本实测三家公开接口得到的情况（脚本和数据在本机 `private/prototypes/radar/`，不进仓库）。

**插件里能直接请求 NVIDIA、Intel（2026-12-10 实测，任务单 07）**：在真插件（Chrome for Testing 加载打包后的插件）的主页面里直接 `fetch` 两家的 Workday 接口，全部返回 200 和正常的 JSON，没有跨域报错，也不用登录或 cookie。做法：
- manifest 加 `host_permissions`：`https://nvidia.wd5.myworkdayjobs.com/*`、`https://intel.wd1.myworkdayjobs.com/*`，从主页面（插件自己的页面）发请求。任务单 08 又加了 `https://jobs.apple.com/*`（Apple 招聘页），用户看到的提示同下。没加这两项时跨域请求会不会被拦，没试（省请求次数）。2026-12-11 起这三项合并成 `<all_urls>`（原因见第 3 节末尾）。
- 用户看到的提示：
  - 官方文档写了：在 `host_permissions` 和 `content_scripts.matches` 里加或改网址规则会触发权限提示；更新时加了会触发提示的权限，插件会先被停用，用户同意后才重新启用；要看提示，文档给的办法是打包成 .crx 拖进 `chrome://extensions`，或用 Extension Update Testing Tool【官方：developer.chrome.com/docs/extensions/develop/concepts/permission-warnings、/declare-permissions，2026-12-10 查询】。
  - 实测：加了这两项以后，在 `chrome://extensions` 详情页看到的网站访问权限是「Allow on all sites」（插件本来就有一个对所有网站生效的网页脚本，`content_scripts` 的 `<all_urls>`），没有单独列出这两个网址。
  - **未核实**：开发者模式加载的插件点「重新加载」会不会弹确认框；已有的 `<all_urls>` 网页脚本能不能让这两项不再单独提示。官方文档都没写，也没实测（要打包 .crx 才能看）。
  - **未核实**：用户如果在详情页把网站访问权限改成「点击时」或「在特定网站上」，雷达的请求可能会被拦。
- 实测一次完整的查询（按钮当时叫「现在查一下」，2026-12-11 改名「查询近 14 天发布的岗位」；这时还按 Workday 的「Management」员工类型删管理层，后来改成只看标题）：NVIDIA 3 次请求、Intel 3 次，间隔 5 秒左右，没有 429。NVIDIA 中国 232 个岗位（Regular Employee 124、Intern 81、New College Graduate 16、Management 9、Regular Employee (Fixed Term) 2），去掉实习和 Management 类型后 142 个，再过标题规则、14 天内剩 31 个；Intel 中国大陆地点 46 个（Regular 40、Student / Intern 5、Intel Contract Employee 1），14 天内剩 39 个。
- **已定（2026-12-11 产品负责人）**：Workday 的「Management」员工类型整类删（NVIDIA 中国当时 9 个，只有 1 个标题带 Director，其余是「Manager, …」「… Manager」，光看标题删不掉）。请求里就不带这一类；标题规则照旧兜底。
- 接口返回按发布时间从新到旧排（两家实测都是），所以翻到超过 14 天的那页就停，不用全翻完。

**数据从哪来**（都不用登录）：

| 公司 | 怎么拿 | 实测（2026-12-10） |
|---|---|---|
| NVIDIA、Intel | 两家都用 Workday 招聘系统：POST `https://<公司域名>/wday/cxs/<tenant>/<site>/jobs`，请求体 `{appliedFacets, limit: 20, offset, searchText}`，返回 JSON，一页 20 条 | NVIDIA 能按「中国」地区筛；实习岗也标「Full time」，要用「员工类型」那一项筛（正式员工 / 实习 / 管理 / 应届）。Intel 没有国家这一项，要看地点是不是「PRC, …」或「Virtual China」开头。发布时间只给「Posted 3 Days Ago」「Posted 30+ Days Ago」这种文字，14 天以内够用 |
| Apple | `https://jobs.apple.com/zh-cn/search?location=china-CHNC&sort=newest&page=N` 的网页里嵌着一段 JSON（`window.__staticRouterHydrationData`），一页 20 条，有总数、发布日期（`postDateInGMT`，GMT 时间）、团队（学生岗的团队代码是 `STDNT`）、一段岗位摘要（`jobSummary`） | 中国大陆 649 个，去掉实习和管理层后 556 个，其中 14 天内发布的 55 个。整页约 300KB，全部翻完要 33 页，所以按最新发布排、翻到 14 天前就停。排序参数实测见下面 |

**Apple 按最新排的参数（2026-12-10 实测，任务单 08）**：
- `sort=newest` 有效：第 1 页 20 条的发布日期从新到旧（12-11 GMT → 12-08 GMT），网页里那段 JSON 也回写了 `sort: "newest"`。
- 不带 `sort` 时（JSON 里 `sort` 是空字符串）第 1 页的 20 个岗位和带 `sort=newest` 时一模一样、顺序也一样，说明现在的默认排序就是最新在前。代码里仍然写明 `sort=newest`，默认排序以后变了也不受影响；另外最多翻 8 页，排序万一失效也不会一路翻到底。
- 发布时间是 GMT：太平洋时间 12 月 10 日晚上看到的「2026-12-11T06:57Z」是本机的 12 月 10 日，代码按本机日期算发布了几天。
- 用了 2 次请求（带和不带 `sort` 各 1 次第 1 页），用本机脚本发的，不是插件。

**Apple 的岗位描述**（任务单 08）：列表里每个岗位带一段 `jobSummary`（实测一般几百到一千多字），只讲这个岗位做什么，**没有任职要求**。2026-12-10 产品负责人定：Apple 列表摘要没有任职要求，补拉详情页（09 判断「应届能不能投」要用）。详情页就是原帖 `https://jobs.apple.com/zh-cn/details/<positionId>/<标题>`，网页里同样嵌着 JSON（`loaderData.jobDetails.jobsData`），有 `jobSummary`、`description`（职责）、`minimumQualifications`（最低要求）、`preferredQualifications`（加分项），都是用换行分条的纯文字；一页约 170KB。只存拼好的纯文字（「岗位简介 / 职责 / 最低要求 / 加分项」四段），不存网页。规矩和 NVIDIA、Intel 的全文一样：只拉过了规则、14 天内、还没拉过的；共用 4 秒间隔；429 这一家当天停；单个出错跳过、下次再试；过了 14 天一起删。职责和最低要求都找不到时当改版，算这个岗位没拉到。

**NVIDIA、Intel 的岗位描述全文**（任务单 08）：列表接口只给岗位名、地点、发布时间。详情接口是 GET `https://<公司域名>/wday/cxs/<tenant>/<site><externalPath>`（`externalPath` 就是列表里每个岗位的那一项），返回 JSON，全文在 `jobPostingInfo.jobDescription`（HTML，转成纯文字存）。只给通过本地规则、14 天内、还没拉过的岗位拉；每个隔 4 秒，和列表请求共用一个间隔。拉到一个存一个（页面中途关了也不白拉）；同一个岗位不重复拉；岗位过了 14 天、不再列出时，全文一起删。单个岗位出错（例如刚下线）跳过，下次再试。

**插件里实测一次完整的查询（2026-12-10，任务单 08；按钮当时叫「现在查一下」）**：真插件（Chrome for Testing 加载打包后的插件，本机原来没有雷达数据）：
- 第 1 次：82 个请求，全部 200，没有 429，两次请求最短隔 4.5 秒，共 415 秒（约 7 分钟）。列表 10 个（NVIDIA 3、Intel 3、Apple 4 页），岗位描述全文 72 个（NVIDIA 33、Intel 39，约 6 分钟）。过了规则、14 天内：NVIDIA 33、Intel 39、Apple 46，共 118 个。全文长度（字符）中位数 NVIDIA 约 2900、Intel 约 4400；Apple 这时还用列表摘要，中位数约 800（后来改成拉详情页，见下面）。
- 紧接着第 2 次：10 个请求（只有列表），全文 0 个，46 秒。拉过的不重复拉。
- Apple 在插件里直接请求能通（加了 `https://jobs.apple.com/*` 以后），没有跨域报错。
- 补拉 Apple 详情页（同一天另跑一次，本机先灌进上面第 2 次的数据、去掉 Apple 的旧摘要）：列表 10 个 + Apple 详情页 46 个，全部 200，没有 429，共 318 秒（约 5 分钟）；NVIDIA、Intel 没有新的要拉。46 个都拉到了，每个都有「最低要求」和「加分项」，拼好的纯文字中位数约 2900 字符。调试工具另外记到 5 个没有状态码的请求，看时间间隔（最短 1.6 秒）像是其中 5 个详情页跳转了一次（插件的 fetch 自动跟着跳转），没另外核实。

**什么时候查**（2026-12-11 产品负责人定：全手动）：只在用户点「新岗位」页的「查询近 14 天发布的岗位」或浮窗里的「开始查询」「重新查询」时查，没有启动时查、定时查。点了先查各家列表、拉还没拉过的全文，同时打分（过程在 `src/storage/radar-run.ts`。主页面点的由 `useRadarRun.ts` 跑，切到别的页不影响；浮窗点的在后台跑，浮窗关了、网页跳走都会跑完）。

**两队同时拉**（2026-12-11，任务单 16）：NVIDIA 和 Intel 用同一家招聘系统（Workday），排一队，两次请求之间隔 4 秒；Apple 自己一队，也隔 4 秒；两队同时进行（`RadarSite.queue`、`makeSends`）。先等各家列表都查完，再一起拉全文。

**插件里实测一次完整的查询（2026-12-11，任务单 16）**：真插件、本机没有雷达数据，三家网站是真拉，打分用假的模型回复（每个岗位故意等 4 秒，10 个一批约 40 秒，和真打分差不多）。113 个岗位（NVIDIA 30、Intel 39、Apple 44）全部拉完、打完共 432 秒（7 分 12 秒），约 2 分钟时列出第一批。请求全部 200，没有 429：Workday 一队 75 个请求，最短隔 4.4 秒，345 秒拉完；Apple 一队 48 个，另有 5 次页面跳转（跳转是浏览器自动跟的，和上一个请求只隔 1.8 秒）。打分 13 批，同时最多 2 批；故意让一批漏掉 1 个岗位，自动单独重打那 1 个，打上了。产品负责人同一天用旧版真用，从点查询到打完 15 到 20 分钟（包括等她点弹窗）。

**打分**（任务单 09）：
- 送去打分的岗位：清单上列着的（过了本地规则、14 天内、公司勾着）、**已经拉到全文**、还没判过的。每 10 个合成一次调用（`engine.scoreRadarBatch`，代码在 `src/engine/radar.ts`、`src/radar/score.ts`）。没拉到全文的先不打，等拉到再打。
- 资料和匹配度一样只带一种语言的简历和网申字段：按这一批岗位描述里多数的语言挑（`textLang`），没有就用另一种。挑简历和评分尺的代码两边共用（`src/engine/rubric.ts`）。
- 模型用 structured outputs 给每个岗位：4 个维度分（`MATCH_RUBRIC` 原文）、`aiRelated`、`newGradOk`、`category`（2026-12-11 加：`tech` 研发 / 算法 / 工程，`product` 产品，`other` 运营、市场、销售、开发者关系、技术支持等）、一句理由、中文两三句岗位描述摘要。类别不认识也算格式不对。总分和结论档由程序用匹配度的 `overallScore`、`matchVerdict` 算。
- 判断通过（AI 相关、应届能投）的才显示；判过的（通过、没通过都算）存进 `RadarData.scores`，不再送去打分；岗位过了 14 天一起删。
- 回复一个岗位一个岗位地验收（`parseRadarScores`，任务单 16）：漏了、出现两次、维度不全、缺字段、理由或摘要是空的，只有这个岗位算没打分，别的留下；整个回复用不了（拒绝、超长、不是 JSON）时每个岗位都算。不合格的自动再打一次（5 个一批），还不合格就留到下次。原因存进 `RadarData.scoreProblems`（程序写的固定说法，不含模型原话），后来打上了也留着，方便查问题。以前是有一个不对就整批 10 个作废，也不记原因：2026-12-11 真用时有一批连着作废两次，多花了约 0.3 美元，当时具体哪里不合格已经查不到。
- 边拉边打（`createScorer`，任务单 16）：每存下一个全文就交给打分，攒够 10 个打一批，同时最多 2 批；拉完了剩下不够 10 个的也打掉。查询和打分各存各的：查询只改岗位和全文，打分只改分数，都走 `updateRadar` 排队，不互相盖掉。
- 调用本身失败（网络、key、额度）：马上显示原因，不再开始新的，正在打的照常存下；岗位描述接着拉完。页面上留着「N 个岗位待评分」和〔继续评分〕。
- 不弹窗、没有每天上限（2026-12-11 产品负责人定，任务单 16；09 的两个弹窗、每天 5 次都去掉了）。`scoreCalls`、`firstScoreDone` 不再用，旧数据和旧备份里有也照样能读。

**收进来、不感兴趣**（任务单 10）：
- 收没收过不另外记：「我的投递」里有岗位的 `jd.url` 和雷达岗位的网址一样（不看 `?`、`#` 后面的）就算收过（`collectedFrom`）。在「我的投递」里删掉以后又能收。
- 收进来的岗位描述用雷达存的全文，语言按全文判断（`textLang`）。先存岗位再调 `buildMatch`（`useRadarCollect`），状态放在主页面最外层，切到别的页面不会断；关掉标签页会断，岗位留着，没有匹配度。
- 「不感兴趣」存在 `RadarData.dismissed`（岗位 id），进备份；岗位过了 14 天也不删这条，重新发布也不再出现。点过的不拉全文、不打分。
- 雷达数据的写入都走 `updateRadar` 排队：查询、打分边跑边存，用户同时点「不感兴趣」或改设置时不会互相盖掉。排队用浏览器自带的跨页面锁（`src/storage/lock.ts`，`navigator.locks`）：浮窗、后台和每个主页面各跑各的代码，只在自己页面里排队挡不住别的页面。岗位的写入（`updateJobs`、`addJob`）同样。
- 查询和打分从头到尾占着一把锁（`tryRadarRun`）：两个主页面不能同时查，查询时也不能导入带雷达数据的备份。
- 拉全文只请求这家招聘网站自己的地址（`detailUrlOf`）；翻到页数上限还没翻完 14 天时，界面说明只查到一部分，上次查到的留着。

**成本估算**（任务单 09；2026-12-11 起界面上不写价钱，这里留着给开发时算钱用）：一次调用的钱 = 0.03 美元（固定部分：提示词、评分尺、简历）+ 每个岗位 0.012 美元（岗位描述、输出、思考）。10 个一批估 0.15 美元，单个估 0.042 美元。两个数是下面 11 次实测按 Opus 5.5 价格（输入 4 美元 / 百万 token、输出 20 美元 / 百万 token）拟合的：
- 实测的输入里，固定部分约 5900 token（单个调用的输入 6554–7242 token，减去一个岗位描述）；每个岗位约 940 token 输入、约 390 token 输出（含思考）。
- 简历和岗位描述更长的用户会更贵；`effort: high` 下思考 token 每次不一样（这次 0–1095）。
- 产品说明里「约 100 个岗位、约 10 次调用、约 1.5 美元」和这个对得上。

**10 个一批和一个一个打的分差多少**（2026-12-11 实测，任务单 09，产品负责人批了 0.8 美元。这次对比是加岗位类别 `category` 之前做的，提示词和输出格式比现在少一项，没有重跑）：
- 做法：从任务单 08 存在本机的真岗位全文里挑 10 个（NVIDIA 5、Apple 4、Intel 1；有应届岗、资深岗、AI 工程、AI 非技术岗、和 AI 无关的品牌 / 销售 / 芯片岗），简历用虚构人物 `tests/fixtures/personas/pivot`（英文岗位用英文简历）。同一套提示词，1 次 10 个一批 + 10 次一个一个打，共 11 次调用。脚本和结果只在本机，岗位原文不进仓库。
- **通过与否 10 个里 9 个一致**。不一致的 1 个是 NVIDIA 一个面向应届的系统基础设施软件岗（做芯片验证基础设施，C++）：一批里判「跟 AI 不沾边」，单个判「沾边」，所以单个打会显示、一批打不显示。「应届能不能投」10 个全一致（都是按岗位写的年限判的）；「跟 AI 沾不沾边」8 个一致，另一个不一致的是芯片时钟设计岗，两边都判应届不能投，不影响显示。
- **总分**：差的绝对值平均 2.9 分，最多 8 分（40 对 36）。**单个维度**：平均差 4.0 分，最多 15 分（Apple 大模型岗的「行业领域」30 对 45）。**结论档** 10 个里 8 个一样，不一样的 2 个都卡在 40 分那条线上（40 对 36、39 对 40）。
- 理由和摘要：两边说的依据一样（年限、学历、缺的技术），单个的写得长一点。
- 钱：一批 0.143 美元（输入 15271、输出 4090 token），10 个单个合计 0.394 美元（每个 0.035–0.044），一批约是单个的 1/3。11 次共 0.537 美元。
- 结论：10 个一批可以用。分数差几分和「同一岗位跑两次分数可能差几分」（`docs/product.md` 第 5 节）是一个量级；会影响显示的是边界上的「跟 AI 沾不沾边」，这次 10 个里有 1 个。样本只有 10 个、只用了一个虚构人物，没有重复跑，不能说明一批里排在前后的岗位会不会被影响。
