// 诚实检查的结果。由 src/honesty 产出，ui 负责标红展示。

/**
 * 前 5 种对应 product.md 第 2 节「算编造的 5 种情况」；
 * 接着 3 种是结构问题：引用不是原文、该有出处却没有、跨语言引用。
 * meaning_changed 只由第 ③ 层（模型判断意思）给出。
 */
export type FindingType =
  | 'new_fact' // 凭空出现的新事实（技能、工具、项目、公司）
  | 'number' // 新增或改动的数字
  | 'role_upgrade' // 参与 → 主导，团队 → 我
  | 'scope_inflation' // 内部工具 → 服务百万用户
  | 'jd_keyword' // 从岗位描述照搬了用户没有的关键词
  | 'fake_quote' // 引用在原文里找不到，或引用了不存在的资料
  | 'missing_citation' // 关于用户的话没有出处
  | 'cross_lang' // 简历 / 表单内容引用了另一种语言的资料
  | 'meaning_changed'; // 第 ③ 层：结论反了、多出原文没有的因果，或把计划 / 尝试写成已完成

export const FABRICATION_TYPES = [
  'new_fact',
  'number',
  'role_upgrade',
  'scope_inflation',
  'jd_keyword',
] as const satisfies readonly FindingType[];

export interface CheckFinding {
  sentenceId: string;
  /** 1 = 引用真伪；2 = 硬规则；3 = 模型判断意思（第 2 轮接入，见 src/honesty/meaning.ts） */
  layer: 1 | 2 | 3;
  type: FindingType;
  /** 给用户看的说明，例如「角色从『参与』升级成了『主导』」 */
  reason: string;
}
