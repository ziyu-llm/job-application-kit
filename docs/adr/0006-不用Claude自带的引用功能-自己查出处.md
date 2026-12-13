# 不用 Claude 自带的引用功能（Citations），出处由我们自己查

> 2026-12-12 注：诚实检查去掉了（0007），不用 Citations 的决定不变。下文的「第一层」现在只用在显示出处：找不到的不显示，不再拦句子。

生成改动清单、开放题、面试回答时，用「按格式输出」（`output_config.format`）让模型直接交出我们定的结构：每句话带着它引用的原文和来源（见 `src/contracts/`）。不打开 Claude 自带的 Citations。出处是不是真的、是不是一字不差，由诚实检查第一层的代码去原文里找（见 0002）。

## 为什么

两样不能同时用：官方文档写明，打开 Citations 的同时用 `output_config.format`，接口直接返回 400 错误【官方：platform.claude.com/docs/en/build-with-claude/structured-outputs，2026-12-10 核对】。我们整个流程靠固定结构（每句话分「关于你 / 通用知识 / 关于公司」、带出处、能逐条采用），离不开按格式输出，只能放弃 Citations。

## 后果

- 模型给的引用可能是编的或者改过字，所以第一层「代码查引用」是长期底线，不能省。
- 官方给了另一条路：不要求输出 JSON，让模型一行写一个值并带引用，再由我们的代码拆成结构【官方：platform.claude.com/docs/en/build-with-claude/citations「Get structured data with citations」】。以后想改用 Citations，得先证明这样拆出来的结构和现在一样稳，并且重跑两套盲测。
- 这套做法不依赖哪一家模型的特有功能，以后加别的厂商照样能用。
