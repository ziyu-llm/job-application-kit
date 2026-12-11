# 技术方案 v0 — job-application-kit

> 定稿日期：2026-11-18，2026-12-08 按 v0.1 结束时的状态整理（去掉 v0.1 多 agent 分工那套，加了「开发环境」一节）。产品需求以 `docs/product.md` 为准，本文只写怎么实现。
> 2026-12-10 按 v0.2 拷问结论更新：加第 8 节「岗位雷达」，第 ② 层改成只怀疑，补已知风险。
> 来源标注：【官方】官方文档、仓库或 npm，2026-11-18 查询；【推断】根据文档推出来的，还没实测。

## 1. 技术栈

| 层 | 选择 | 版本 / 依据 |
|---|---|---|
| 语言 | TypeScript | 模块之间的交接单写成类型，格式不对的话，编译时就会报错 |
| 插件框架 | WXT + `@wxt-dev/module-react` | 0.21.5（2026-10-26）。侧边栏、React、Vitest 都有官方文档【官方：wxt.dev】。Plasmo 自 2025-05 起停更，不用 |
| 界面 | React | WXT 官方支持 |
| 单元测试 | Vitest + WXT 的 `WxtVitest()` 和 fakeBrowser | Vitest 5.1.1【官方：wxt.dev/guide/essentials/unit-testing】 |
| 读 Word | mammoth | 1.13.0，浏览器里能传入 arrayBuffer【官方：README】 |
| 读 PDF | pdfjs-dist | 6.5.438。worker 必须打包进插件，不能从 CDN 加载，因为 MV3 的 CSP 不允许【推断：Chrome CSP 文档】 |
| 调用 Claude | `@anthropic-ai/sdk`，开启 `dangerouslyAllowBrowser: true` | 官方 README 说明浏览器里默认禁用，原因是会暴露 key。本插件只有用户自己用、key 也是用户自己的，所以可以接受；**如果以后要给别人用，必须改成服务端代理** |
| 模型 | `claude-opus-5-5`，`thinking: {type: "adaptive"}`，`output_config.effort: "high"` | 写在 `src/config/model.ts` 一处。Opus 5.5 不能关闭 thinking，effort 的默认值是 medium，所以要显式设置 |
| 侧边栏 | `chrome.sidePanel` | Chrome 114 及以上，需要 `sidePanel` 权限【官方】 |

## 2. 目录

```
src/
  contracts/        ← 交接单（类型 + 校验函数）、各模块共用的规则和文字。各模块都从这里拿，不互相引用
  honesty/          ← 三层诚实检查
  config/           ← 模型名、effort 等配置
  engine/           ← 调用 Claude、提示词、三个阶段的生成、读 Word/PDF、拆字段
  storage/          ← 本地存储
  radar/            ← 岗位雷达：请求招聘接口、本地规则、查完怎么存、清单怎么列（v0.2，见第 8 节）
  styles/theme.css  ← 侧边栏和管理页共用的样式
  entrypoints/
    sidepanel/      ← 侧边栏
    manager/        ← 管理页（新标签页）
    content.ts      ← 注入网页的脚本
  page/             ← 选中文字、记录点中的输入框、填入、识别网页语言
tests/
  acceptance/       ← 验收测试（*-live.test.ts 要真调模型，平时跳过）
  contracts/ honesty/ ← 交接单和诚实检查的测试
  fixtures/         ← 虚构简历、岗位描述、面经、编造样例
scripts/            ← 隐私检查、真插件截图、读简历（见第 7 节）
docs/               ← 产品说明、本文、验收单
```

v0.1 时这些目录分给几个 agent 各管一块，`src/` 和测试注释里的「归属」「codex-engine」等字样是那时留下的，现在不代表分工。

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

// 诚实检查的结果
interface CheckFinding {
  sentenceId: string;
  layer: 1 | 2 | 3;
  type: "fake_quote" | "new_fact" | "number" | "role_upgrade" | "scope_inflation" | "jd_keyword";
  reason: string;                      // 给用户看的说明，例如「角色从『参与』升级成了『主导』」
}

// 公司包：三个阶段的产物都挂在这里
interface CompanyPack {
  id: string; company: string; role: string; lang: "zh" | "en";
  jd: Source; interviewNotes: Source[];
  stage: "collected" | "applying" | "interviewing";
  match?: MatchSummary; tailoring?: TailoringResult; openAnswers?: OpenAnswer[]; interviewPack?: InterviewPack;
  confirmedFindings: string[];         // 用户点了「确认没问题」的 finding
}
```

**v0.2 改名**：代码里的 `CompanyPack` 改叫 `Job`，跟术语表的「岗位」一致（第一张任务单做）。只改代码里的名字，本地存储里的 `packs` 和备份文件格式不动，旧数据照样能读（见 ADR 0005）。

**v0.2 出题多一个字段**：面试准备包的每道题由模型多给一个「类型」（项目深挖 / 技术基础 / 行为题 / 你的短板），面试准备页按它分组（见 `docs/product.md` 第 5 节）。旧的准备包没有这个字段，按 ADR 0005 读的时候兼容、不改存着的数据：依据是差距的题归「你的短板」，其余归「其他」组（2026-12-10 定，见任务单 05）。

**v0.2 参考回答多版（任务单 14）**：写回答那次调用给每道题输出几版回答（出题那次不改），存进 `InterviewQuestion.versions`，每版 = 用的经历（一句 fact，必须引用用户资料）+ 这版的回答思路（按句标出处）+ 这版的参考回答。句子 id 是 `prep:<题号>:v<第几版>:<e | o序号 | a序号>`，几版之间不重复，所以检查结果和「确认没问题」各版分开。所有版本的句子合在一次诚实检查里（第 ③ 层仍只调 1 次）。旧准备包没有 `versions`，读的时候用 `answerVersions()` 把 `outline` + `answer` 当成一版，存着的数据不改（ADR 0005）。

插件内部的消息（content script 和侧边栏之间）也定义在 `contracts/messages.ts` 里，例如 `SELECTION_CAPTURED`、`FIELD_FOCUSED`、`FILL_FIELD`、`PAGE_LANG`。

**生成方式**：engine 用 structured outputs（`output_config.format`），强制模型输出 `SourcedSentence[]`。**不使用** Claude 自带的 Citations 功能，因为官方资料写明它和 `output_config.format` 不能同时使用（会返回 400）。出处是否真实，由第一层检查来保证（这条决定见 ADR 0006）。

## 4. 诚实检查（`src/honesty/`）

**分工（2026-11-19 产品负责人拍板）**：① 是长期的硬底线；② 冻结，当便宜的保底；「意思有没有被改」这类判断全部交给 ③。

| 层 | 规则 | 实现 | 状态 |
|---|---|---|---|
| ① 引用是不是真的 | 每条 `quote` 必须逐字出现在对应的 `Source.text` 里（比较前统一部首字形、全角/半角、大小写、引号、空白） | 纯代码 | **保留**。「每句话都有出处」靠它兑现，不花钱、结果每次一样 |
| ② 词表规则 | 数字（带时间单位的换算成秒）和频率词必须出现在引用原文里；技术词必须出现在用户的资料里（词表 + 英文专有名词识别）；角色词的等级不能高于原文（参与 < 负责 < 主导 / 独立，团队 < 我，被否定的词不算）；范围词不能放大；`fact` 必须有出处，只留了【填：】的句子，空外面的字照样查；标成「通用知识」的句子不能在说你自己，也不能是省略主语的经历句；简历和表单内容只在同一种语言内部对照（面试回答可以引用中文的深度履历） | 纯代码 | **冻结**。保留现有规则，不再加词，也不再为它出题调分。漏掉的情况交给 ③。**v0.2 起只怀疑、不定罪（已做，任务单 02）**：查出的问题标成「可疑」交给 ③，由 ③ 定拦不拦（ADR 0002）；① 查出的照旧直接拦。`checkSentence` / `checkSentences` 仍返回 ①② 查出的全部问题；`checkGenerated` 只返回真正拦下的（① 的 + ③ 的），② 的怀疑不直接给用户看 |
| ③ 意思对不对得上 | v0.1：前两层都通过以后才查；v0.2 起，① 通过的句子交给它，连同 ② 的怀疑一起判：有引用的 fact / company 句照常送；被 ② 怀疑的句子不论哪一种（包括 general、gap、只留了空没有引用的）都送，每句带上 `suspicions`（② 的类型和说明）。① 拦下的句子不送，同一句的 ② 怀疑也不再显示。把「句子 + ② 的怀疑 + 引用原文 + 原文所在整行 + 深度履历的归属」交给 Opus 5.5 单独判断：结论有没有反过来、有没有多出功能 / 成果 / 收费等事实、角色和范围有没有放大。输出 `CheckFinding`（layer 3），类型和原因都用 ③ 给的；v0.2 起 ③ 也能报 `missing_citation`、`cross_lang`（确认 ② 这两种怀疑时用） | 单独调用一次模型：一次生成的所有句子合并成一次调用。判断标准写在 `src/honesty/meaning.ts`，模型调用由 engine 传进来 | **第 2 轮接入；v0.2 接手 ② 的怀疑（已做，任务单 02）**。调用失败整个生成就失败，不能把没查完的内容交出去 |

**为什么不只在生成的提示词里写「不准编造」**：编造正是写句子的模型自己犯的错，提示词能让它少编，但不能保证不编，而且编了没有东西能发现。所以生成时照样要求不编造，但检查必须是另外一步：① 用代码，③ 用另一次模型调用。

**② 已知覆盖不到的地方**（不再靠加词修，等 ③）：
- 词表外的说法，比如「全市」「every department」
- 一句话引了几条资料时，取等级最高的那条比较，别的经历可能替这一句撑腰
- 技术词只查「用户资料里有没有」，不查「这句引用的原文里有没有」
- 分不清谁做的：「导师主导，我参与」里的「主导」

**关于公司的句子（`company`，第 2 轮）**：「为什么申请」里会有说公司和岗位的话，它们引用岗位描述，如果按「关于你」的规则查会全被当成照搬关键词。所以单独一类：必须引用岗位描述、不能说你自己、数字要对得上；其余交给 ③。

被拦下的句子，在界面上标红并显示 `reason`。用户点确认以后，记录进 `confirmedFindings`，然后才能复制或填入。用户手改过的句子（`userText`）以用户为准，不再检查。

## 5. 测试和验收

**① 检查器测试（决定 9/10 的成功标准）**：`tests/fixtures/fabrications/` 里放 Claude 手写的「假装是模型生成的结果」，包括 10 处编造（5 种类型各 2 处）和至少 20 句正常的改写。要求至少抓到 9 处，误报不超过 3 处。第 ①② 层不调用模型，结果每次都一样。

**盲测**：再请 Codex 在没看检查规则的情况下出题（编造 10 处 + 正常改写 12 句）。
> 注意：下面第 1、2、4 轮的盲测成绩，都是在旧的 5 份**真实**岗位描述上测的。2026-12-10（v0.2 任务单 03）换成虚构岗位描述，题里引用岗位描述的句子跟着改了；换完只重跑了不调模型的第 ①② 层，每道题的结果和换之前一样。带第 ③ 层的两套盲测放到任务单 04 重跑。
- 第 1 轮（只有 ①②）：codex-page、codex-ui 两套题合计**抓到 11/20，误报 2/24**，这是正式成绩。之后修了通用漏洞，这两套题算「已见过」，重跑的分数只作参考，记分表里单独打印。
- 第 2 轮（接入 ③）：请 Codex 再出一套没见过的新题，目标是抓到至少 9/10，误报不超过 3 处。③ 要调用模型，跑之前先告诉产品负责人。
  - **结果（2026-11-21，codex-page 出题，`tests/fixtures/fabrications/blind-r2.ts`）**：第一次运行通过了两条及格线，但没打印出明细；为了看明细又跑了一次：①②③ **抓到 10/10，误报 2/12**（第 ③ 层调用 10 次）；只靠 ①② 抓到 6/10，误报 1/12。第 ③ 层补上了 ①② 漏掉的 4 处：多出的成果、JD 没写的福利、范围放大 2 处。
  - **第 4 轮（2026-11-23，面试参考回答，codex-ui 出题，`tests/fixtures/fabrications/blind-r4.ts`，记分脚本 `tests/acceptance/blind-r4-live.test.ts`）**：①②③ **抓到 10/10，误报 1/12**（第 ③ 层调用 7 次）；只靠 ①② 抓到 7/10，误报 1/12。第 ③ 层补上的 3 处：多出的成果、参与写成牵头、组内写成各业务组。新加的 gap 句（承认差距）规则抓到了 2 条借「没做过 X，但做过 Y」夹带的。误报的 1 条是「……不是我负责的」：当时的规则认「没有」不认「不是」，记分以后补上了，所以这套题对 gap 规则算「已见过」。
  - 两处误报：C4 句子里写了项目名，但引用的那句原文没有项目名，被第 ③ 层判成新事实（严格说是引用不全）；C5 被第 ② 层的「团队 → 我」规则误判。这套题从现在起算「已见过」。

**② 端到端实测**：用虚构简历和岗位描述（2026-12-10 之前用的是真实岗位描述，之后是虚构的），真的调用模型把三个阶段跑一遍，如实记录结果。要花钱，每次跑之前先告诉产品负责人。
- **第 2 轮结果（2026-11-21，用的是旧的真实岗位描述）**：虚构的偏数据方向简历 + 阿里巴巴 AI数据工程师（中文）+ Microsoft Data Scientist（英文），各生成改动清单和 2 道开放题，共调用 12 次。原句全部是简历原文的精确片段，第 ① 层 0 处问题，三层都没有拦下任何一句。完整输出在 `docs/acceptance/v0.1/round-2-e2e-output.txt`。
  - 发现的问题：「自我评价」限 200 字，写了 221 字（模型没守住上限）。
  - 两处在边界上、检查放过了：改动清单把想法里的「样本偏差」接到了实习那一条后面；英文把 Processed 改成了 Analyzed，并留了【填】。都能找到出处，但在面试里被追问时要能讲清楚。

**测试数据**：
- 虚构简历 3 份，每份都有中英文（偏算法 / 偏工程 / 偏数据），附带个人资料和深度履历，由 Claude 来写
- 岗位描述 5 份，至少 2 份是英文外企的，其中至少 1 份要求的技能是所有虚构简历里都没有的。v0.1 用的是子 agent 从公开招聘页收集的真实岗位描述；2026-12-10 起换成虚构的（任务单 03），用途见 `tests/fixtures/README.md`
- 面经：虚构的

**各模块自己的测试**：写在模块旁边（`*.test.ts`），用 Vitest。engine 的测试用假的模型响应，不调用真实 API。

**手动验收清单**：Playwright 不支持测侧边栏【官方：playwright issue #26693，2026-10-31 以 not_planned 关闭】。所以侧边栏和点框填的部分，由产品负责人按清单在真实网页上验收。每一版都有自己的清单（v0.1 是 `docs/acceptance/v0.1/round-1~4.md`，v0.2 起在 `docs/acceptance/v0.2/README.md`），结果填回清单最后一列。

## 6. 协作方式

**v0.2 起**：开发由 Claude 做，任务单一张一个文件（`docs/acceptance/v0.2/`），在 `v0.2` 分支上做；几张单子能并行时，一张一个 worktree。整版做完开 PR，由 Codex 审查。push 和合并都先问产品负责人。

**v0.1 怎么做的**（只是记录）：Claude 写交接单、诚实检查和验收测试，三个 Codex 各在一个 worktree（engine / ui / page）里写模块，通过 SharedNet 群派活和回报。这套协调成本太高，v0.2 不再用。

## 7. 开发环境

**常用命令**：

| 命令 | 做什么 |
|---|---|
| `npm run check` | 类型检查 + 全部测试 + 打包。推送前的 hook 会跑它 |
| `npm test` / `npm run compile` | 单跑测试 / 类型检查。提交前的 hook 会跑这两个 |
| `npm run shot -- manager.html#jobs sidepanel.html@400` | 打包、灌虚构数据、在真插件里截图，默认存到 `private/shot/`。说明在脚本开头 |
| `npm run read-resume -- <文件>` | 用插件的读取代码读一份简历，打出每一行；PDF 另存每块字的位置。默认存到 `private/read-resume/` |

`npm install` 会顺带执行 `git config core.hooksPath .githooks`，提交前 / 推送前的检查就生效了。`private/` 不提交，放隐私检查的配置和上面两个脚本的输出。

**踩过的坑**：
- **插件页面自带 75% 字号**：Chrome 给所有插件页面加 `body { font-family: system-ui; font-size: 75% }`，普通网页没有。`src/styles/theme.css` 用 `body { font: inherit }` 盖掉了；原型、假环境、组件测试都看不出这类问题，所以界面验收截图要用 `npm run shot`。
- **截图要用 Chrome for Testing**：品牌版 Chrome 不认 `--load-extension`。用 Playwright 缓存里的那份（`~/Library/Caches/ms-playwright/chromium-*`）。在 Claude Code 里跑要关掉沙箱，否则 `chrome.storage` 不返回、页面停在「正在读取…」。
- **侧边栏没法自动测**：Playwright 不支持侧边栏（见第 5 节）。`npm run shot` 把 `sidepanel.html` 当普通标签页打开来截，样子能看，但拿不到「当前标签页」，和网页有关的部分要靠手动清单。
- **新 worktree**：每个 worktree 单独 `npm install`（会生成 `.wxt/`，没有它类型检查和测试都会失败）；`node_modules` 不要做成指向别处的软链接（Vite 会拒绝加载仓库外的文件）；`.env` 不会跟过去，要真调模型时另外放。
- **合并前试合并**：在临时 worktree 里把要合的分支合在一起，跑 `npm run check`，过了再真合。

## 8. 岗位雷达（v0.2）

产品上怎么用见 `docs/product.md` 第 6 节。下面是 2026-12-10 用一次性脚本实测三家公开接口得到的情况（脚本和数据在本机 `private/prototypes/radar/`，不进仓库）。

**插件里能直接请求 NVIDIA、Intel（2026-12-10 实测，任务单 07）**：在真插件（Chrome for Testing 加载打包后的插件）的管理页里直接 `fetch` 两家的 Workday 接口，全部返回 200 和正常的 JSON，没有跨域报错，也不用登录或 cookie。做法：
- manifest 加 `host_permissions`：`https://nvidia.wd5.myworkdayjobs.com/*`、`https://intel.wd1.myworkdayjobs.com/*`，从管理页（插件自己的页面）发请求。没加这两项时跨域请求会不会被拦，没试（省请求次数）。
- 用户看到的提示：
  - 官方文档写了：在 `host_permissions` 和 `content_scripts.matches` 里加或改网址规则会触发权限提示；更新时加了会触发提示的权限，插件会先被停用，用户同意后才重新启用；要看提示，文档给的办法是打包成 .crx 拖进 `chrome://extensions`，或用 Extension Update Testing Tool【官方：developer.chrome.com/docs/extensions/develop/concepts/permission-warnings、/declare-permissions，2026-12-10 查询】。
  - 实测：加了这两项以后，在 `chrome://extensions` 详情页看到的网站访问权限是「Allow on all sites」（插件本来就有一个对所有网站生效的网页脚本，`content_scripts` 的 `<all_urls>`），没有单独列出这两个网址。
  - **未核实**：开发者模式加载的插件点「重新加载」会不会弹确认框；已有的 `<all_urls>` 网页脚本能不能让这两项不再单独提示。官方文档都没写，也没实测（要打包 .crx 才能看）。
  - **未核实**：用户如果在详情页把网站访问权限改成「点击时」或「在特定网站上」，雷达的请求可能会被拦。
- 实测一次完整的「现在查一下」（这时还按 Workday 的「Management」员工类型删管理层，后来改成只看标题）：NVIDIA 3 次请求、Intel 3 次，间隔 5 秒左右，没有 429。NVIDIA 中国 232 个岗位（Regular Employee 124、Intern 81、New College Graduate 16、Management 9、Regular Employee (Fixed Term) 2），去掉实习和 Management 类型后 142 个，再过标题规则、14 天内剩 31 个；Intel 中国大陆地点 46 个（Regular 40、Student / Intern 5、Intel Contract Employee 1），14 天内剩 39 个。
- **待产品负责人定**：NVIDIA 的「Management」员工类型（中国 9 个）要不要整类删。现在不按类型删，只按标题删；这 9 个里只有 1 个标题带 Director，其余是「Manager, …」「… Manager」。
- 接口返回按发布时间从新到旧排（两家实测都是），所以翻到超过 14 天的那页就停，不用全翻完。

**数据从哪来**（都不用登录）：

| 公司 | 怎么拿 | 实测（2026-12-10） |
|---|---|---|
| NVIDIA、Intel | 两家都用 Workday 招聘系统：POST `https://<公司域名>/wday/cxs/<tenant>/<site>/jobs`，请求体 `{appliedFacets, limit: 20, offset, searchText}`，返回 JSON，一页 20 条 | NVIDIA 能按「中国」地区筛；实习岗也标「Full time」，要用「员工类型」那一项筛（正式员工 / 实习 / 管理 / 应届）。Intel 没有国家这一项，要看地点是不是「PRC, …」或「Virtual China」开头。发布时间只给「Posted 3 Days Ago」「Posted 30+ Days Ago」这种文字，14 天以内够用 |
| Apple | `https://jobs.apple.com/zh-cn/search?location=china-CHNC&page=N` 的网页里嵌着一段 JSON（`window.__staticRouterHydrationData`），一页 20 条，有总数、发布日期、团队（学生岗的团队代码是 `STDNT`） | 中国大陆 649 个，去掉实习和管理层后 556 个，其中 14 天内发布的 55 个。整页约 300KB，全部翻完要 33 页，所以要按最新发布排序、翻到 14 天前就停（网址有排序参数，按最新排的效果没实测） |

**限速**：Workday 连着请求 10 次左右就返回 429（没有 Retry-After），继续请求后 NVIDIA 直接拒绝连接一段时间（像是封了本机 IP）。雷达是在用户自己的电脑上跑的，被封的是用户的网络，用户自己打开官网也可能受影响。所以：每次请求之间隔几秒；遇到 429 当天就停，第二天再说，不重试、不换身份标识绕过。

**本地规则**（只删三种，见产品说明）：实习看招聘网站标的岗位类型（Workday 的「员工类型」：先发一次不带筛选的请求拿到各类型的 id，再只带名字里没有 intern / student 的类型去查），标题里有 intern / 实习的也删；中国大陆看地区或地点字段；管理层看标题（director、head of、vice president、总监等）。已知漏洞：Workday 列表里多地岗位只写「N Locations」，看不出具体在哪，请求时已按中国大陆筛过所以留下，「台湾 + 上海」这种也会留下，要分清得每个岗位多请求一次详情。发布时间读不懂的岗位不删，清单上写「发布时间不明」。已知漏掉的：Apple 零售店的「CN-高级经理」「CN-经理」，要加「经理」，但不能误伤「产品经理」「项目经理」这类不带人的岗位，写代码时用实测数据调。

**什么时候查**：插件启动时（`runtime.onStartup`：装了这个插件的 Chrome 用户资料启动时触发）看今天查过没有，没查过就查；另外用 `chrome.alarms` 每天兜底一次。电脑睡着时 alarm 不会叫醒电脑，醒来以后补发错过的【官方：developer.chrome.com/docs/extensions/reference/api/runtime 和 /alarms，2026-12-10 查询】。Chrome 关着时插件不跑。

**打分**：
- 10 个岗位合成一次调用，用 structured outputs 输出每个岗位的 4 个维度分、AI 沾不沾边、应届能不能投、一句理由；总分和结论档由程序按 `MATCH_RUBRIC` 算，和单个岗位的匹配度用同一把尺。
- 每天最多 5 次调用；第一次运行先问、不受这个限制。
- 已判过的岗位（不管通过没通过）记下岗位 ID 和结果，不再重判；「不感兴趣」的记下来以后不再显示。
- 实现后拿几个岗位对比「10 个一批打的分」和「单个打的分」差多少，看批量打分可不可信。要真调模型，跑之前先问产品负责人。

**成本估算**（按 Claude Opus 5.5 每百万 token 输入 4 美元、输出 20 美元，用 10 个一批的提示词大小推算，没实测）：每个岗位约 0.015 美元；第一次运行约 100 个岗位、约 10 次调用、约 1.5 美元；之后每天一般 1 次调用。

**不接 LinkedIn**：开源项目 ai-job-search 的 `linkedin-search` 用的是 LinkedIn 不登录也能看的职位页，从网页里拆数据；它默认是关着的，说明里写明 LinkedIn 用户协议（§8.2）禁止自动访问，只能个人少量用【官方：github.com/ai-job-search-dev/community-portals 的 `portals/global/linkedin-search/SKILL.md`，2026-12-10 查询】。我们的插件要公开给别人用，不接。

## 9. 已知风险

- **往 React 页面的输入框写值**没有官方标准做法。社区通用的做法是用原生 setter 赋值，再派发冒泡的 `input` 事件。必须在真实网申页上测，失败的话就退回成「一键复制」。
- **双栏 PDF 提取出来的文字顺序可能会乱**，侧栏不处理。读出来的字段用户可以在简历页上改（第 2 轮起字段不再需要逐个确认）。
- **端到端实测里模型可能根本不编造**，视频第 4 个瞬间不一定能拍到，那就如实拍。
- **API 额度 2026-12-17 过期**：产品负责人换一个新的 Claude key 接着用（2026-12-08 定）。以后换模型只改 `src/config/model.ts`（模型名、effort）和 `src/engine/model.ts`（调用模型的那一层）。
- **雷达拉得太猛会被封本机 IP**（见第 8 节）。三家改了招聘页或接口，雷达就拿不到数据，要有「这家今天没拉到」的提示，不能悄悄显示「没有新岗位」。
- **插件里直接请求招聘接口**：NVIDIA、Intel 已在真插件里实测能请求（第 8 节，2026-12-10）；Apple 还没在插件里试过。
