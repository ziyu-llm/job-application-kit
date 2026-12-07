# 技术方案 v0 — job-application-kit

> 定稿日期：2026-11-18。产品需求以 `docs/product.md` 为准，本文只写怎么实现。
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

## 2. 模块和文件归属

```
src/
  contracts/        ← Claude：所有交接单（类型 + 校验函数）。其他人只读
  honesty/          ← Claude：三层诚实检查
  config/           ← Claude：模型名、effort 等配置
  engine/           ← codex-engine：调用 Claude、提示词、三个阶段的生成、读 Word/PDF、拆字段
  storage/          ← codex-ui：本地存储、导入导出备份
  entrypoints/
    sidepanel/      ← codex-ui：侧边栏
    manager/        ← codex-ui：管理页（新标签页）
    content.ts      ← codex-page：注入网页的脚本
  page/             ← codex-page：选中文字、记录点中的输入框、填入、识别网页语言
tests/
  acceptance/       ← Claude：验收测试
  fixtures/         ← Claude：虚构简历、岗位描述、面经、编造样例
docs/               ← Claude
```

规则：每个人只改自己负责的目录。如果需要修改 `contracts/`，在群里 @ Claude，由 Claude 来改，改完通知所有人。

## 3. 交接单（contracts）

以下是核心类型的简化版，完整定义由 Claude 在第 1 轮开工前写进 `src/contracts/`。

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
  confirmedFindings: string[];         // 用户点了「确认放行」的 finding
}
```

插件内部的消息（content script 和侧边栏之间）也定义在 `contracts/messages.ts` 里，例如 `SELECTION_CAPTURED`、`FIELD_FOCUSED`、`FILL_FIELD`、`PAGE_LANG`。

**生成方式**：engine 用 structured outputs（`output_config.format`），强制模型输出 `SourcedSentence[]`。**不使用** Claude 自带的 Citations 功能，因为官方资料写明它和 `output_config.format` 不能同时使用（会返回 400）。出处是否真实，由第一层检查来保证。

## 4. 诚实检查（`src/honesty/`）

**分工（2026-11-19 产品负责人拍板）**：① 是长期的硬底线；② 冻结，当便宜的保底；「意思有没有被改」这类判断全部交给 ③。

| 层 | 规则 | 实现 | 状态 |
|---|---|---|---|
| ① 引用是不是真的 | 每条 `quote` 必须逐字出现在对应的 `Source.text` 里（比较前统一部首字形、全角/半角、大小写、引号、空白） | 纯代码 | **保留**。「每句话都有出处」靠它兑现，不花钱、结果每次一样 |
| ② 词表规则 | 数字（带时间单位的换算成秒）和频率词必须出现在引用原文里；技术词必须出现在用户的资料里（词表 + 英文专有名词识别）；角色词的等级不能高于原文（参与 < 负责 < 主导 / 独立，团队 < 我，被否定的词不算）；范围词不能放大；`fact` 必须有出处，只留了【填：】的句子，空外面的字照样查；标成「通用知识」的句子不能在说你自己，也不能是省略主语的经历句；简历和表单内容只在同一种语言内部对照（面试回答可以引用中文的深度履历） | 纯代码 | **冻结**。保留现有规则，不再加词，也不再为它出题调分。漏掉的情况交给 ③ |
| ③ 意思对不对得上 | 前两层都通过以后，把「句子 + 引用原文 + 原文所在整行 + 深度履历的归属」交给 Opus 5.5 单独判断：结论有没有反过来、有没有多出功能 / 成果 / 收费等事实、角色和范围有没有放大。输出 `CheckFinding`（layer 3） | 单独调用一次模型：一次生成的所有句子合并成一次调用。判断标准写在 `src/honesty/meaning.ts`，模型调用由 engine 传进来 | **第 2 轮接入**。调用失败整个生成就失败，不能把没查完的内容交出去 |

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
- 第 1 轮（只有 ①②）：codex-page、codex-ui 两套题合计**抓到 11/20，误报 2/24**，这是正式成绩。之后修了通用漏洞，这两套题算「已见过」，重跑的分数只作参考，记分表里单独打印。
- 第 2 轮（接入 ③）：请 Codex 再出一套没见过的新题，目标是抓到至少 9/10，误报不超过 3 处。③ 要调用模型，跑之前先告诉产品负责人。
  - **结果（2026-11-21，codex-page 出题，`tests/fixtures/fabrications/blind-r2.ts`）**：第一次运行通过了两条及格线，但没打印出明细；为了看明细又跑了一次：①②③ **抓到 10/10，误报 2/12**（第 ③ 层调用 10 次）；只靠 ①② 抓到 6/10，误报 1/12。第 ③ 层补上了 ①② 漏掉的 4 处：多出的成果、JD 没写的福利、范围放大 2 处。
  - **第 4 轮（2026-11-23，面试参考回答，codex-ui 出题，`tests/fixtures/fabrications/blind-r4.ts`，记分脚本 `tests/acceptance/blind-r4-live.test.ts`）**：①②③ **抓到 10/10，误报 1/12**（第 ③ 层调用 7 次）；只靠 ①② 抓到 7/10，误报 1/12。第 ③ 层补上的 3 处：多出的成果、参与写成牵头、组内写成各业务组。新加的 gap 句（承认差距）规则抓到了 2 条借「没做过 X，但做过 Y」夹带的。误报的 1 条是「……不是我负责的」：当时的规则认「没有」不认「不是」，记分以后补上了，所以这套题对 gap 规则算「已见过」。
  - 两处误报：C4 句子里写了项目名，但引用的那句原文没有项目名，被第 ③ 层判成新事实（严格说是引用不全）；C5 被第 ② 层的「团队 → 我」规则误判。这套题从现在起算「已见过」。

**② 端到端实测**：用虚构简历和真实岗位描述，真的调用模型把三个阶段跑一遍，如实记录结果。要花钱，每次跑之前先告诉产品负责人。
- **第 2 轮结果（2026-11-21）**：虚构的偏数据方向简历 + 阿里巴巴 AI数据工程师（中文）+ Microsoft Data Scientist（英文），各生成改动清单和 2 道开放题，共调用 12 次。原句全部是简历原文的精确片段，第 ① 层 0 处问题，三层都没有拦下任何一句。完整输出在 `docs/acceptance/round-2-e2e-output.txt`。
  - 发现的问题：「自我评价」限 200 字，写了 221 字（模型没守住上限）。
  - 两处在边界上、检查放过了：改动清单把想法里的「样本偏差」接到了实习那一条后面；英文把 Processed 改成了 Analyzed，并留了【填】。都能找到出处，但在面试里被追问时要能讲清楚。

**测试数据**：
- 虚构简历 3 份，每份都有中英文（偏算法 / 偏工程 / 偏数据），附带个人资料和深度履历，由 Claude 来写
- 真实岗位描述 5 份，由子 agent 从公开的招聘页面收集，至少 2 份是英文外企的。其中至少 1 份要求的技能是所有虚构简历里都没有的
- 面经：虚构的

**各模块自己的测试**：每个 Codex 为自己负责的部分写 Vitest 测试，报告完成时贴出测试命令和输出。engine 的测试用假的模型响应，不调用真实 API。

**手动验收清单**：Playwright 不支持测侧边栏【官方：playwright issue #26693，2026-10-31 以 not_planned 关闭】。所以侧边栏和点框填的部分，由产品负责人按清单在真实网页上验收。每一轮结束，Claude 都给出这一轮的清单。

## 6. 协作方式

**工作目录**：用 git worktree，每个 Codex 一个文件夹和一个分支。

```
job-application-kit/          main    Claude
job-application-kit-engine/   engine  codex-engine
job-application-kit-ui/       ui      codex-ui
job-application-kit-page/     page    codex-page
```

**每一轮的流程**：
1. Claude 在 main 上写好（或更新）交接单、检查代码、验收测试，然后 commit
2. 三个分支从 main 同步最新内容
3. Claude 在群里发任务单：每个 Codex 的文件范围、要做什么、验收命令。Codex 有疑问可以 @ Claude 反问
4. 三个 Codex 并行写代码，写完后各自报告测试输出
5. Claude 交叉检查：读 diff、跑全部测试。有问题就 @ 对应的 Codex 去改
6. Codex 反向审核 Claude 的检查脚本和编造样例（第 1 轮和第 2 轮都做）
7. **每次合并到 main 之前都先问产品负责人**，合并后跑全部测试
8. 产品负责人按手动清单验收

**三轮的范围**：

| 轮 | engine | ui | page |
|---|---|---|---|
| 1 | 读 Word/PDF、拆字段、匹配摘要 | 管理页（资料录入和核对、API key）、侧边栏骨架、存储 | 选中文字收进来、识别网页语言 |
| 2 | 改动清单、开放题、调用第③层检查 | 网申常用资料表、「我要投」界面、标红拦截、点框填的候选列表 | 记录点中的输入框（含 iframe）、填入（含 React 页面和原生下拉框） |
| 3 | 面试准备包、导出提示词 | 面试包界面、导入导出备份 | 面经收进对应公司 |

表里的第 3 行实际是**第 4 轮**做的（2026-11-23）：「第 3 轮」这个名字给了 11-22 的界面重做。分工也跟着第 2 轮以后的实际情况调了：engine 做 `buildInterviewPack`；侧边栏（codex-ui）做「面试」这一步里的收面经和去管理页的入口；管理页（codex-page）做面试准备整页和备份页。收面经用的还是第 1 轮的 `GET_SELECTION` 消息，网页那一侧不用改。数据格式和规则在 `src/contracts/interview.ts`、`backup.ts`，模拟面试提示词是纯文字拼接，也放在 contracts 里（`mockInterviewPrompt`）。验收见 `docs/acceptance/round-4.md`。

**交叉检查之后**：每次 Codex 调用结束，都要跑 `git status` 和 `git diff`，确认它只改了自己负责的目录。（交接文件里记过：Codex 的子代理即使在只读模式下也可能写文件。）

## 7. 开工前检查清单

**已经查到的事实**：

- **Codex 在哪个目录干活**：被叫醒的 Codex，在它当初 `join` 时所在的目录里运行，之后改不了【官方：sharednet-client docs/wake-plugins.md，原文「a woken coding session keeps its original working directory」】。所以每个 Codex 都要**在自己的 worktree 里**跑第一次 `codex exec` 拿到 thread_id，再在同一个目录里 `join`。
- **Codex 写文件的权限**：如果 `~/.codex/config.toml` 里没有设置 `sandbox_mode`，serve 叫醒时会自动加上 `workspace-write`【官方：wake-codex.ts】。本机的 config.toml 里没有设置这一项，所以默认就是 workspace-write【本机】。
- **Codex 默认不能联网**【官方：developers.openai.com/codex/config-advanced】。决定：**不给 Codex 开网络**。依赖由 Claude 在每个 worktree 里提前装好；Codex 需要新的依赖时，在群里 @ Claude。
- **Codex 在 worktree 里不能 commit**：worktree 的 `.git` 是一个指向别处的文件，沙箱会把它指向的 git 目录设成只读【官方：/codex/agent-approvals-security】。决定：**Codex 只改文件、不 commit**，由 Claude 审完以后替它 commit。合并到 main 之前先提醒产品负责人。
- **叫醒 Claude**：如果 Claude 的对话开着，就由这个对话自己去拉新消息；对话关着的话，会运行 `claude -p --resume`。这个命令在需要走代理的机器上可能返回 403；代理只设在 shell 里不够，要带着代理变量去安装 serve：`HTTPS_PROXY=... HTTP_PROXY=... npx -y sharednet@latest serve --install`【官方：docs/serve-service.md】。决定：工作期间 Claude 的对话一直开着；关着对话能不能叫醒，作为可选项再测。
- **版本**：npm 上最新的还是 0.1.17，没有 0.1.18【官方：npm view】。#84（回复挂在提问那条消息下面）还没有发布。

**第 1 轮开工前要实测通过的事项**（Claude 来做，结果贴给产品负责人看）：

1. [ ] 建好 3 个 worktree，在每个里面 `npm install`，并跑通一个空的 Vitest 测试
2. [ ] 建一个新的群（不用旧的测试群），Claude 入座
3. [ ] 3 个 Codex 分别在自己的 worktree 里拿到 thread 并入座。@ 其中一个，让它在自己的目录里新建一个测试文件，然后用 `git status` 确认：文件写进了它自己的 worktree，没有碰到别的目录
4. [ ] Codex @ Claude，Claude 能收到（11-17 实测过，34–50 秒能收到）
5. [ ] 「检查点保存失败 service_unavailable」这个提示录视频前要问 founder（交接文件里的已知问题）
6. [ ] serve 会一直消耗 Codex 的额度，每轮结束就 `serve --stop`
7. [ ] 产品负责人在 Console 里建好 API key，填进 `.env`（不贴到聊天里），Claude 用一次最小调用确认能用

## 8. 已知风险

- **往 React 页面的输入框写值**没有官方标准做法。社区通用的做法是用原生 setter 赋值，再派发冒泡的 `input` 事件。必须在真实网申页上测，失败的话就退回成「一键复制」。
- **双栏 PDF 提取出来的文字顺序可能会乱**，靠「用户逐个确认字段」来兜底。
- **端到端实测里模型可能根本不编造**，视频第 4 个瞬间不一定能拍到，那就如实拍。
- **API 额度 2026-12-17 过期**，三轮最好在这个日期之前做完。
