<p align="right"><strong>简体中文</strong> · <a href="README.en.md">English</a></p>

<p align="center">
  <img src="docs/img/readme/zh/hero.gif" width="100%" alt="IntoAI，帮应届生投 AI 岗的 Chrome 插件：收岗位、改简历、填网申、准备面试">
</p>

**IntoAI 是一个帮应届生投 AI 岗的 Chrome 插件**，收岗位、改简历、填网申、准备面试都在一个地方做完，中文、英文岗位都能用。数据只存在你自己的电脑上，生成内容时用你自己的 Claude API key。

[安装](#安装) · [第一次用](#第一次用) · [花费](#花费) · [数据和隐私](#数据和隐私)

## 能做什么

### 1. 收岗位

<p align="center">
  <img src="docs/img/readme/zh/collect.svg" width="100%" alt="在招聘网页上打开浮窗，看到匹配度 83 分，分技能、相关经历、学历专业、行业领域四项">
</p>

在岗位页点工具栏图标，右上角出现浮窗，点「收进我的投递」，自动取下岗位描述，再和你的简历比一遍，给出匹配度、优势和短板。

### 2. 改简历

<p align="center">
  <img src="docs/img/readme/zh/tailor.svg" width="100%" alt="左边是简历原句，右边是修改建议，写明修改理由和出处，可以采用或不采用">
</p>

逐条给修改建议，采用、不采用，或者直接在纸上改。改完导出 PDF，和你在屏幕上看到的版式一样。

### 3. 填网申

<p align="center">
  <img src="docs/img/readme/zh/fill.svg" width="100%" alt="网申表里拿得准的都已填好，期望薪资资料里没有所以留空，提交由你自己点">
</p>

在网申页点「自动填写这一页」，填好表格、传上简历。资料里没有的留空并提醒你，不点提交，不点下一步。遇到开放题，可以生成参考答案，改好再填进去。

### 4. 准备面试

<p align="center">
  <img src="docs/img/readme/zh/prep.svg" width="100%" alt="三张模拟面试题卡片，依据分别来自面经、岗位描述和你的短板">
</p>

贴进面经，生成模拟题库。每道题注明依据，有回答思路和参考回答，可以按卡片练习。

### 真实界面

<p align="center">
  <img src="docs/img/readme/zh/gallery.webp" width="100%" alt="插件真实截图：改简历页、看板、面试准备页">
</p>

看板里有投递进度和今日待办；「新岗位」可以查 NVIDIA、Intel、Apple 在中国大陆新开的岗位并打分。

<sub>示例里的人物、经历、岗位都是虚构的。上面四张是示意图，这张是插件的真实截图。</sub>

## 不编造

<p align="center">
  <img src="docs/img/readme/zh/honest.svg" width="100%" alt="简历、资料、岗位描述、面经里找得到出处的写进正文，找不到的放进可自行补充，由你决定">
</p>

简历和面试回答里关于你的每一句话，都要能找到出处。这条靠生成时的写作规则做到，写完没有再自动检查，所以**交出去之前请自己读一遍**。

开放题例外：资料里没有的个人内容会写成示例，界面上会提醒你改成自己的。完整规则见 [`docs/product.md`](docs/product.md) 第 2 节。

## 安装

需要 Chrome 和 [Node.js](https://nodejs.org) 22 以上。

```bash
git clone https://github.com/ziyu-llm/job-application-kit.git
cd job-application-kit
npm install
npm run build
```

1. 打开 `chrome://extensions`，打开右上角的「开发者模式」。
2. 点「加载已解压的扩展程序」，选项目里的 `.output/chrome-mv3` 文件夹。文件夹名以点开头，Mac 上默认看不见，在选择窗口里按 `Command + Shift + .` 就会显示。
3. 点工具栏上的 IntoAI 图标。在普通网页上会打开浮窗，在 Chrome 自带的页面上会直接打开主页面。

## 第一次用

1. **填 API key**：主页面 → 设置 → API key。key 在 [Claude 控制台](https://platform.claude.com/settings/keys)创建。
2. **导入简历**：主页面 → 我的资料，上传 PDF 或 Word，或者直接粘贴文字。中文、英文各一份。没认出来的内容会列出来让你补。
3. **补网申常用资料**：电话、邮箱、学历、到岗时间这些，自动填写时用。

## 花费

插件免费，调用 Claude 按用量付费，费用由 Anthropic 收取。下面是 2026 年 12 月的实测，实际以账单为准。

| 做什么 | 大约花费 |
|---|---|
| 导入一份 PDF 简历 | 0.15–0.45 美元 |
| 生成一次匹配度 | 0.05 美元 |
| 在纸上改简历、预览、导出 PDF、自动填写 | 不花钱 |

## 数据和隐私

<p align="center">
  <img src="docs/img/readme/zh/privacy.svg" width="100%" alt="数据都存在本机，只有三种情况会发出去：调用 Claude API、查新岗位、填写你打开的网申页">
</p>

- **发给 Claude API**：生成时用到的简历、资料、岗位描述、面经。导入 PDF 简历时，还会把每页画成图片一起发过去核对版面。
- **发给 NVIDIA、Intel、Apple 的招聘网站**：查新岗位时的搜索条件，不带你的资料。
- **填进你打开的网申页**：你点了「自动填写这一页」之后。只填看得见的框，网页上藏起来的框不填。

API key 只存在本机，不进备份文件。备份可以在设置里导出、导入。

<details>
<summary>插件要的权限，分别用来做什么</summary>

| 权限 | 用来做什么 |
|---|---|
| 读取和更改所有网站上的数据 | 在网页上放浮窗、读岗位描述、填网申表。网页内容只在本机处理；点了「收进我的投递」或生成，岗位描述才会发给 Claude |
| `storage`、`unlimitedStorage` | 把数据存在本机；每个岗位可以存一份简历文件，默认的 10 MB 不够 |
| `scripting` | 把读网页、填表的脚本放进你点了图标的标签页 |

</details>

## 已知的限制

- 只支持 Chrome，只接 Claude。
- 自动填写在 Greenhouse、Ashby、Lever、Workday、Moka、飞书招聘上试过；别的网站用的是通用规则，可能填得少。
- 导入 PDF 简历时版面由模型对照页面整理，两次导入的结果可能略有不同；数字读不出来的 PDF 建议改传 Word。
- 领英的页面不自动读取。

## 参与开发

从 [`AGENTS.md`](AGENTS.md) 开始看，里面有产品说明、技术说明和常用命令。

## 许可证

[AGPL-3.0](LICENSE)。安装包里带的排版编译器和字体各有自己的许可证，见 `assets/typst/licenses/`。

界面上的 NVIDIA、Intel、Apple 标志是各自公司的商标，只用来标明岗位来自哪家公司。
