# 测试数据

| 位置 | 内容 |
|---|---|
| `personas/{algo,eng,data}.ts` | 3 份虚构应届生资料（偏算法 / 工程 / 数据）：中英文简历原文、确认过的字段、想法、中文深度履历。人名、学校、公司都是编的 |
| `personas/pivot.ts` | 第 4 份虚构应届生资料（2026-12-10 任务单 11 加）：数据科学硕士转做 AI，投外企在华的全职岗。中英文简历、字段、想法、中文深度履历（三种「我做的 / 我参与的 / 团队做的」都有）、17 项网申常用资料全填。每一句从头写，人名、学校、公司都是编的。**演示数据（`npm run shot` 灌进插件的数据，见 `scripts/shot/make-seed.ts`）用的就是它**。`pivot.test.ts` 检查资料齐全、字段引用逐字在简历里、和另外 3 个人物不撞 |
| `personas/demo.ts`、`personas/demo/*.json`、`resumes/demo.{zh,en}.{html,pdf}` | 录演示视频用的虚构人物顾清越（2026-12-18 加）：简历篇幅和结构照产品负责人真简历的样子（中文一页满，英文导出两页），每一句从头写。PDF 用同名 `.html` 在 Chrome 里打印；`demo/*.json` 是拿这两份 PDF 真走插件识别存下的整理结果和条目，改了简历要删掉 `private/demo/recog/<语言>/` 里的旧结果重新识别。`npm run demo` 生成可在「设置 → 备份」导入的演示备份（`private/demo/demo.backup.json`，带两份 PDF）。`demo.test.ts` 检查每行都认出来、字段出处、篇幅和不撞名 |
| `layout-zh.ts`、`layout-en.ts`、`layout-draft.ts` | 虚构的照原文排的简历（任务单 19、20）：技能和语言写在一起、获奖写在教育背景下、项目标题行带技术栈、有没识别进条目的行；`layout-draft.ts` 是以前按类别拼的旧草稿。人名、学校、公司都是编的 |
| `match.ts` | 一份虚构的匹配度（`matchFixture`），可以覆盖其中几项。给主页面、浮窗、后台生成匹配度的测试和截图用的演示数据（`scripts/shot/make-seed.ts`）用（2026-12-17 从侧边栏的文件夹挪来） |
| `resumes/*.docx`、`resumes/*.pdf` | 同一份简历原文生成的 Word 和 PDF，给 engine 测试「读 Word / PDF」用。原文以 `personas/*.ts` 为准 |
| `resumes/wrap.{zh,en}.pdf` | 会折行的虚构简历（林晓），用同名 `.html` 在 Chrome 里打印成 PDF：两端对齐的长句折行、一行被拉宽、日期靠右、画出来的圆点和打出来的「•」。给 `tests/acceptance/pdf-reflow.test.ts` 用（2026-11-23 加，真简历读出来句子断开） |
| `resumes/dash.{zh,en}.pdf` | 照产品负责人插件截图猜的排版做的虚构简历（后来量了真 PDF，真排版不是这样，见下一行；这几份留着防退步）（内容全是编的）：手打「- 」续行顶格、「学校 \| 专业 \| 学历 日期」一行、一行「相关课程：」恰好写满、下一行「荣誉奖项：」。2026-11-23 第二轮加。`dash-asym{1,2}.zh.pdf` 是同一份改了左右页边距（20/15mm、15/22mm） |
| `resumes/marks.en.pdf` | 插件自己的简历模板排的虚构英文简历（Mira Castell，内容和 `tests/contracts/resume-marks.test.ts` 一样，每句新写）：学校和地点一行、学位带绩点和时间一行，地点、时间靠右，学校名和小标题加粗。给 `npm run try-profile` 在真插件里核对读 PDF 时记下的位置和加粗（任务单 21，2026-12-17 加） |
| `resumes/list.{zh,en}.docx` | 结构照产品负责人真简历的 Word 做的虚构简历（林晓）：bullet 是 Word 的项目符号列表、「项目概览」「技术栈」是普通段落、「相关课程」和「荣誉奖项」之间是软回车、日期前是一长串空格或 Tab、技能在表格里。用同目录 `make-list-docx.py` 生成。给 `tests/acceptance/docx-structure.test.ts` 用（2026-11-23 第三轮加）。真 PDF 的排版（圆点贴左、正文悬挂缩进 2 个字、英文圆点读出来是 U+009F）没法用 Chrome 打印出来，直接把量到的位置写在 `tests/acceptance/pdf-hanging.test.ts` 里 |
| `resumes/expected/*.docx.txt` | 原来 6 份 Word 测试简历应该读出来的样子：字和原来一样，去掉空行和多余空白 |
| `resumes/expected/*.pdf.txt` | 6 份不折行的 PDF 在 2026-11-23 改读法之前读出来的文字，用来确认改读法后它们一字不变 |
| `resumes/scanned-like.pdf` | 一页几乎没有文字的 PDF，模拟扫描件，应该报错 |
| `jds/jd-0*.json` | 5 份虚构岗位描述（2026-12-10 任务单 03 换掉了原来从公开招聘页复制的真实岗位描述）：公司、职责、要求都是编的，链接是 `jobs.example.com` 的假链接。保留了原来的用途：jd-01 中文工程（AI 应用）、jd-02 中文算法（NLP，写了 LoRA、RLHF、HuggingFace、知识图谱）、jd-03 中文数据（写了 Flink、流批处理）、jd-04 英文数据科学（A/B tests）、jd-05 英文工程（C++、CUDA、JAX、vLLM、NCCL，所有虚构简历都没有）。都没写要哪种语言的简历。 |
| `interview-notes.ts` | 虚构面经 |
| `backups/v0.1.backup.json` | v0.1 格式的备份（虚构的 4 个岗位：已投递、第 3 轮前的旧数据、面试中带准备包、已结束），给 `tests/contracts/v01-backup.test.ts` 确认旧备份照样能导入。2026-12-10 用 `v0.1` 标签的代码（`git archive v0.1`）跑一个生成脚本导出，不要手改；格式以后变了也不重新生成，它就是用来守住旧格式的 |
| `backups/v0.2.backup.json`、`backups/v0.3-before-entries.backup.json` | v0.2 收尾时（`1d4dd56`）和资料改成条目之前（`9d4dd10`）的备份，给 `tests/contracts/entries.test.ts` 用。2026-12-16 用 `git archive` 取出当时的代码跑 `scripts/shot/make-seed.ts` 导出，人物是 `pivot`，另加了 GitHub、个人网站两项。不要手改，也不重新生成 |
| `radar/workday.ts` | Workday 招聘接口（NVIDIA、Intel 都用）回复的样子，给岗位雷达的测试用（`src/radar/workday.test.ts`）。字段名、facet 结构、「Posted N Days Ago」写法照 2026-12-10 在插件里实测的回复；岗位名、岗位号、facet id、数量全是编的。接口回复里本来就没有招聘人等个人信息 |
| `radar/apple.ts` | Apple 招聘页（`jobs.apple.com/zh-cn/search`）的样子，给岗位雷达的测试用（`src/radar/apple.test.ts`、`run.test.ts`，任务单 08）。网页里嵌 JSON 的写法、字段名、团队代码（学生岗 `STDNT`）、GMT 发布时间照 2026-12-10 实测的网页；岗位名、岗位号、摘要全是编的。「CN-高级经理」「CN-经理」「CN-Store Leader」是 Apple 零售店真实用的通用岗位名（不是个人信息），用来测管理层规则 |
| `load.ts` | 读取以上数据的辅助函数 |

**这里的简历全部是虚构的，也可以直接在插件里导入，用来手动试**（读 PDF / Word、拆字段、改简历、填网申）。
`wrap`、`dash`、`list` 这几份的排版是照真实简历量的，但文字是重新编的（2026-12-03 重写过一次：之前只换了人名、学校、公司，经历句子还是真简历的原句）。
**照真实资料做虚构数据时，每一句都要重新写**；提交前 `scripts/privacy-check.py` 会拿本机真简历逐字对照，连续 20 个汉字或 40 个英文字符相同就拦下。

**PDF 抽出来的文字和原文不会一字不差**（换行、空格会变）。engine 的测试只需检查关键内容都在，例如姓名、学校、每段经历的标题。
例外：`wrap.*.pdf` 要求每条经历读出来是完整的一行（见 pdf-reflow.test.ts）。
