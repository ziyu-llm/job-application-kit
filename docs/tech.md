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
- manifest 加 `host_permissions`：`https://nvidia.wd5.myworkdayjobs.com/*`、`https://intel.wd1.myworkdayjobs.com/*`，从管理页（插件自己的页面）发请求。任务单 08 又加了 `https://jobs.apple.com/*`（Apple 招聘页），用户看到的提示同下。没加这两项时跨域请求会不会被拦，没试（省请求次数）。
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

**什么时候查**（2026-12-11 产品负责人定：全手动）：只在用户点「新岗位」页的「查询近 14 天发布的岗位」时查，没有启动时查、定时查。点了先查各家列表、拉还没拉过的全文，查完接着打分（`RadarPage` 的 `runCheck`）。

**打分**（任务单 09）：
- 送去打分的岗位：清单上列着的（过了本地规则、14 天内、公司勾着）、**已经拉到全文**、还没判过的。每 10 个合成一次调用（`engine.scoreRadarBatch`，代码在 `src/engine/radar.ts`、`src/radar/score.ts`）。没拉到全文的先不打，等拉到再打。
- 资料和匹配度一样只带一种语言的简历和网申字段：按这一批岗位描述里多数的语言挑（`textLang`），没有就用另一种。挑简历和评分尺的代码两边共用（`src/engine/rubric.ts`）。
- 模型用 structured outputs 给每个岗位：4 个维度分（`MATCH_RUBRIC` 原文）、`aiRelated`、`newGradOk`、`category`（2026-12-11 加：`tech` 研发 / 算法 / 工程，`product` 产品，`other` 运营、市场、销售、开发者关系、技术支持等）、一句理由、中文两三句岗位描述摘要。类别不认识也算格式不对。总分和结论档由程序用匹配度的 `overallScore`、`matchVerdict` 算。
- 判断通过（AI 相关、应届能投）的才显示；判过的（通过、没通过都算）存进 `RadarData.scores`，不再送去打分；岗位过了 14 天一起删。
- 回复到了但用不了（拒绝、超长、不是 JSON、少了 / 多了 / 重复的岗位、维度不全、摘要是空的）：这一批**整批**算没打分，不记「判过」，下次重来；这次调用算进今天的次数（钱花了）。调用本身失败（网络、key、额度）：已经打完的批存着，错误显示出来，这次不算次数。
- 花钱上限（2026-12-11 产品负责人定；界面上只说岗位数和钱，不说调用次数）：
  - 第一次打分（`firstScoreDone` 还没有）：查完先弹窗「给新岗位打分」，只写岗位数和大约多少钱；点〔开始打分〕才跑，全部打完，不算次数。只要有一次调用拿到回复就记成打过了。
  - 之后每次查完：今天累计最多直接发 5 次调用（`scoreCalls`，按本机日期，第二天清零），也就是最多 50 个，不问。打完还剩、并且是因为今天的 5 次用完了（不是格式不对留下的），弹窗「今天新岗位比较多」：今天打完几个（按打分时间的本机日期数）、还剩几个、大约还要多少钱，〔继续打分〕〔明天再说〕。今天的 5 次已经用完、又查到新岗位时，一次也不发，直接弹这个窗。
  - 〔继续打分〕（弹窗里、页面上都有）把剩下的全打完，算进今天的次数。页面上写「还有 N 个岗位没打分，约 X 美元」。

**成本估算**（任务单 09，界面上写的钱都标「估算」）：一次调用的钱 = 0.03 美元（固定部分：提示词、评分尺、简历）+ 每个岗位 0.012 美元（岗位描述、输出、思考）。10 个一批估 0.15 美元，单个估 0.042 美元。代码在 `src/contracts/radar.ts` 的 `estimateScoreCost`。两个数是下面 11 次实测按 Opus 5.5 价格（输入 4 美元 / 百万 token、输出 20 美元 / 百万 token）拟合的：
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
