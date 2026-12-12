// engine 对外提供的函数（codex-engine 实现，侧边栏和管理页调用）。第 1 轮三个，第 2 轮加两个（我要投），第 4 轮加一个（面试准备包）。
// engine 的测试用假的模型响应，不调用真实 API。
import type { Lang } from './common';
import type { CheckFinding } from './finding';
import type { AnswerLimit, OpenAnswer, TailoringResult } from './job';
import type { InterviewPack } from './interview';
import type { MatchSummary } from './match';
import type { Profile, ProfileField, ResumeDoc } from './profile';
import type { RadarScoreInput, RadarBatchResult } from './radar';
import type { Source } from './source';

export interface EngineOptions {
  /** 用户在管理页填的 key，由 ui 从存储里取出来传进来；engine 不自己读存储 */
  apiKey: string;
}

export interface EngineApi {
  /** 读 Word / PDF，得到纯文本。不调用模型。扫描件（几乎没有文字）要抛出能读懂的错误 */
  extractResumeText(input: { data: ArrayBuffer; fileName: string; lang: Lang }): Promise<ResumeDoc>;

  /**
   * 从简历拆出网申字段，拆出来就能用，不用等用户确认（confirmed 已废弃，带不带都行，读的地方不看）。
   * value 必须能在简历原文里找到（honesty 的 checkProfileField 会检查），找不到的字段丢掉。
   */
  splitFields(resume: ResumeDoc): Promise<ProfileField[]>;

  /**
   * 阶段 ①：看匹配度（v2，见 match.ts 顶部说明）。
   * - 资料：优先用和 JD 同语言的简历 + 已确认字段（含 shared）；这种语言没有简历，就用另一种语言的。
   *   一份简历都没有：抛 NoResumeError，不调用模型。
   * - 提示词里带上 MATCH_RUBRIC 原文，模型按评分尺给 4 个维度分；总分和结论档不让模型给。
   * - 维度分不合格（validateDimensionScores）：抛错，提示重试。strengths / gaps 超过 3 条只留前 3 条。
   * - 文字（总评、优势、差距、建议）一律用中文写，summary.lang 固定 'zh'（不管 JD 是什么语言）。
   *   只给用户自己看，不过诚实检查；findings 返回空数组。
   * - langRequirement：模型读出的 JD 对申请材料语言的明确要求；quote 不在 JD 原文里就置 null。
   *   提示词里仍要求：只根据提供的简历判断，简历里没写的不要当成用户会。
   */
  buildMatch(input: { jd: Source; profile: Profile }): Promise<{
    company: string;
    role: string;
    summary: MatchSummary;
    findings: CheckFinding[];
  }>;

  // ---------- 第 2 轮：阶段 ② 我要投 ----------
  // 两个函数共同的规则：
  // - 资料只用 lang 这种语言的：resume:<lang>、已确认字段（含 shared 和网申常用资料）、这种语言的想法；再加岗位描述。
  //   不用深度履历（它只用于面试准备）。lang 这种语言没有简历：抛 MissingResumeError，不调用模型。
  // - 提示词里原样放 apply.ts 的 HONESTY_RULES 和各自的规则（TAILORING_RULES / OPEN_ANSWER_RULES）。
  // - 生成后用 honesty 的 checkGenerated 跑三层检查（第 ③ 层的那次模型调用由 engine 发，见 honesty/meaning.ts），
  //   返回的 findings 交给 ui 合并进 job.findings。检查的那次调用失败：整个函数抛错，不能把没查完的内容交出去。
  // - 模型输出格式不对：抛「Claude 返回的…格式不正确，请重试」。单条不合格（引用的 sourceId 不存在也算合格，交给第 ① 层标红）只丢那一条。

  /**
   * 改动清单。每条的 before 用 honesty 的 findQuoteSpan 在简历原文里定位，取原文那一段替换掉模型给的 before；
   * 定位不到的整条丢掉（dropped 计数，界面显示「有 N 条与原文不符，已移除」）。
   * changes 的 id 为 c1、c2…，after.id = `tailor:<changeId>`。
   */
  buildTailoring(input: { jd: Source; profile: Profile; lang: Lang }): Promise<{
    tailoring: TailoringResult;
    findings: CheckFinding[];
    dropped: number;
  }>;

  /**
   * 一道开放题的回答。answer.id 由 engine 生成；句子 id = `answer:<answerId>:<序号>`。
   * limit 由界面从网申框读出（limit.ts 的 limitFromField / parseLimitText），null = 不限；写进提示词，原样存进 answer.limit。
   * 第 2 轮收尾（2026-11-21 产品负责人定）：第一次生成超了 limit（用 limitOverBy 判断），自动压缩一次——
   *   再调一次模型，提示词 = HONESTY_RULES + OPEN_ANSWER_COMPRESS_RULES，prompt 里带 previous（上一版的句子和出处）、limit、资料、岗位描述，
   *   输出格式同 openAnswerOutputSchema；answer.compressedFrom = 压缩前的字数（按 limit.unit 数）。
   *   只压缩一次；压缩后还超也照样返回，界面黄色提示「还超 N 字，建议手改」，「填入」不拦。
   *   压缩那次的输出格式不对：抛错（和第一次一样），不悄悄退回上一版。
   * 三层诚实检查只查最后交出去的那一版（压缩过就只查压缩后的），省一次第 ③ 层调用。
   * 所以一道题最多 3 次模型调用：生成、压缩、第 ③ 层检查；没超就是 2 次。
   */
  buildOpenAnswer(input: { jd: Source; profile: Profile; lang: Lang; question: string; limit: AnswerLimit | null }): Promise<{
    answer: OpenAnswer;
    findings: CheckFinding[];
  }>;

  // ---------- 第 4 轮：阶段 ③ 拿到面试 ----------

  /**
   * 面试准备包。类型、模型输出格式、规则原文都在 interview.ts。
   * 输入：notes = 这个岗位收的面经（可以是空数组）；gaps = interviewGaps(job)（可以是空数组）；lang = interviewLang(job)。
   * 资料：interviewSources(profile, lang)，一份简历都没有时它抛 NoResumeError，这时不调用模型。项目列表：interviewProjects(profile, resumeLang)。
   *
   * 分三步，模型调用次数 = 1 + ⌈题数 / INTERVIEW_ANSWER_BATCH⌉ + 1，20 道题是 9 次：
   *
   * 1. 出题（1 次）：system 里原样放 INTERVIEW_QUESTION_RULES，
   *    prompt = JSON.stringify({ lang, jd, notes, gaps, projects, sources })，schema = interviewQuestionsOutputSchema。
   *    每道题的依据由程序核对，对不上的整道丢掉并计入 dropped（界面显示「有 N 道题缺少依据，已移除」）：
   *    - jd：sourceId 必须等于 jd.id，quote 用 honesty 的 findQuoteSpan 在 jd.text 里定位；
   *    - interview_note：sourceId 必须是 notes 里某一篇的 id，quote 在那一篇的 text 里定位；
   *    - gap：sourceId 必须是 null，quote 去掉首尾空白后等于 gaps 里的某一条；
   *    - jd / interview_note 定位到以后，basis.quote 换成原文里那一段（和 buildTailoring 处理 before 一样）。
   *    题目是空的、单项格式不对的（包括 type 不在 QUESTION_TYPES 里），也丢掉并计入 dropped。outline 里的空字符串去掉。
   *    v0.2 起每道题带模型给的 type（项目深挖 / 技术基础 / 行为题 / 你的短板），原样存进 InterviewQuestion.type。
   *    合格的题按模型给的顺序只留前 INTERVIEW_MAX_QUESTIONS 道（多出来的不计入 dropped），id 依次为 q1、q2…。
   *    追问链逐条核对，不合格的丢掉（不计入 dropped）：projectId 必须在 projects 里，同一个项目只留第一条合格的；
   *    sourceId 必须是 sources 里的 id，quote 在那条资料里定位并换成原文那一段；chain 恰好 3 个非空字符串。
   *    projectTitle 用 projects 里的标题，不用模型给的。
   *
   * 2. 写参考回答：合格的题按顺序每 INTERVIEW_ANSWER_BATCH 道一批，每批 1 次调用（几批可以同时发）：
   *    system 里原样放 INTERVIEW_HONESTY_RULES 和 INTERVIEW_ANSWER_RULES，
   *    prompt = JSON.stringify({ lang, jd, sources, questions })，questions 只有这一批，每项是 { id, question, type, basis, outline }；
   *    schema = interviewAnswersOutputSchema。这一步不带面经原文（面经不是用户的资料，不能当出处）。
   *    v0.2 任务单 14 起每道题输出几版回答（versions），每版 = 用的经历 + 这版的思路 + 这版的回答，存进 InterviewQuestion.versions，answer 留空数组：
   *    - 只有 MULTI_VERSION_TYPES（项目深挖、行为题）留最多 INTERVIEW_MAX_VERSIONS 版，别的类型只留第 1 版；
   *    - 第 2 版起必须写了用的经历，而且不是前面留下来的某一版用过的经历（引的原文一样，或者引了深度履历里的同一条，都算同一段），否则丢掉那一版、不占号；
   *    - 用的经历一律存成 kind = fact、placeholder = null 的句子；思路和回答的句子格式按 interviewSentenceSchema（比改简历多一种 kind：gap = 承认差距）；
   *    - 句子 id = prepVersionSentenceId(questionId, 第几版, 'e' | 'o序号' | 'a序号')，序号从 1 开始、只数留下来的。
   *    不合格的句子只丢那一句；格式不对的版本只丢那一版；既没有思路也没有回答的版本丢掉；questionId 不在这一批里的那一项忽略；
   *    同一道题出现两次只用第一次；某道题一版都没留下时没有 versions 字段（界面显示「这道题没有生成参考回答」）。
   *    一道合格的题都没有时，第 2、3 步都不调用。
   *
   * 3. 三层诚实检查，所有题、所有版本的句子（用的经历、思路、回答；没写思路的版本是顶上去的出题思路，界面显示什么就查什么）合在一起只发 1 次第 ③ 层调用：
   *    checkGenerated(全部句子, { sources: [...sources, jd], targetLang: lang, allowCrossLang: true, interviewAnswer: true }, model)。
   *    例外：用的经历一条用户资料都没引（没标出处、只引了岗位描述）的，直接给一条 layer 1、missing_citation 的检查结果，不送检查（任务单 14）。
   *    allowCrossLang：深度履历只有中文，英文回答可以引用它。
   *    interviewAnswer（2026-11-23 端到端实测后加）：面试回答是口语，「我会先……」这种讲思路的 general 句不拦，只拦在说做过什么的。
   *
   * 任何一次调用失败、或某次输出的最外层格式不对：整个函数抛错（格式不对抛「Claude 返回的面试准备包格式不正确，请重试」），不交出半份。
   * 返回的 interviewPack.noteIds = notes 每一篇的 id；createdAt = 现在。
   */
  buildInterviewPack(input: { jd: Source; notes: Source[]; gaps: string[]; profile: Profile; lang: Lang }): Promise<{
    interviewPack: InterviewPack;
    findings: CheckFinding[];
    dropped: number;
  }>;

  // ---------- v0.2 任务单 09：岗位雷达打分 ----------

  /**
   * 一批新岗位（最多 RADAR_BATCH_SIZE 个）合成一次模型调用打分。类型、输出格式、读回复的规则都在 radar.ts。
   * - 资料：和 buildMatch 一样只用一种语言的简历 + 网申字段，按这一批岗位描述里多数的语言挑（textLang），没有就用另一种；
   *   一份简历都没有：抛 NoResumeError，不调用模型。
   * - 提示词里带上 MATCH_RUBRIC 原文（和匹配度同一把评分尺）；总分和结论档不让模型给。
   * - 回复用 parseRadarScores 一个个岗位读：合格的进 scores，不合格的进 problems（带原因），调用方再打。
   *   调用本身失败（网络、key、额度）才抛错。
   */
  scoreRadarBatch(input: { jobs: RadarScoreInput[]; profile: Profile }): Promise<RadarBatchResult>;
}
