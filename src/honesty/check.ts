// 诚实检查第 ① ② 层：纯代码，不调用模型，结果每次都一样。规则见 docs/tech.md 第 4 节。
import {
  type CheckFinding,
  type Lang,
  type ProfileField,
  type Source,
  type SourcedSentence,
  USER_SOURCE_KINDS,
} from '../contracts';
import { containsQuote, stripPlaceholders } from './normalize';
import { newNumbers, newPeriods } from './numbers';
import { ROLE_LADDER, SCOPE_LADDER, mentionsSelf, mentionsTeam, ownershipLevel, topRung } from './ladders';
import { missingTerms } from './terms';

export interface CheckContext {
  /** 本次生成可以引用的全部资料（用户资料 + JD + 面经） */
  sources: Source[];
  /** 生成内容的语言 */
  targetLang: Lang;
  /** 面试回答可以引用另一种语言的资料（深度履历只有中文）；简历和表单内容不行 */
  allowCrossLang?: boolean;
  /**
   * 这是面试参考回答（第 4 轮）。和简历、开放题不一样，面试回答是口语，会说「我会先……」「I'd start with…」这种打算怎么做的话。
   * 打开以后：general / company 句里出现「我」不再一律拦下，只拦在说做过什么的（「我做过」「我实习时」「I built」）；
   * 「实现时先……」「上线要看……」这种动词开头的讲解也不再当成简历里省略主语的经历句。
   */
  interviewAnswer?: boolean;
  /** 这些句子的种类不是模型标的，是程序统一标成「通用知识」的（面试题没写思路时顶上的出题思路）：标得准不准没人看过，一律交第 ③ 层 */
  unlabeled?: ReadonlySet<string>;
}

/** 给用户看的数字：一万以上加千位逗号；四位数不加（年份写成「2,026」很怪） */
function fmt(n: number) {
  return Number.isInteger(n) && Math.abs(n) >= 10000 ? n.toLocaleString('en-US') : String(n);
}

export function checkSentence(s: SourcedSentence, ctx: CheckContext): CheckFinding[] {
  const findings: CheckFinding[] = [];
  const add = (layer: 1 | 2, type: CheckFinding['type'], reason: string) =>
    findings.push({ sentenceId: s.id, layer, type, reason });

  const byId = new Map(ctx.sources.map((src) => [src.id, src]));
  const text = stripPlaceholders(s.text);

  // ---------- 第 ① 层：引用是不是真的 ----------
  const valid: { quote: string; source: Source }[] = [];
  for (const c of s.citations) {
    const source = byId.get(c.sourceId);
    if (!source) {
      add(1, 'fake_quote', '这句标的出处不存在');
    } else if (!containsQuote(source.text, c.quote)) {
      add(1, 'fake_quote', `引用「${c.quote.slice(0, 30)}」在原文里找不到`);
    } else {
      valid.push({ quote: c.quote, source });
    }
  }

  // ---------- 第 ② 层：硬规则 ----------
  if (s.kind === 'general') {
    if (ctx.interviewAnswer) {
      // 面试准备页不显示「通用知识」标签（v0.2 任务单 05），原因也不提它
      if (claimsExperience(text)) add(2, 'missing_citation', '这句像在说你自己的经历，但没有出处');
    } else if (mentionsSelf(text) || /我们|(?<![a-z])(we|our)(?![a-z])/i.test(text)) {
      add(2, 'missing_citation', '这句被标成「通用知识」，但内容在说你自己，需要出处');
    } else if (startsWithAction(text)) {
      add(2, 'missing_citation', '这句被标成「通用知识」，但写法是简历里省略主语的经历句，需要出处');
    }
    return findings;
  }

  // 承认差距的话（第 4 轮，面试参考回答）：「我没有用过 Spark」。没有原文可引，所以不要出处，也不查技术词（点名缺的那项技能正是这句话要说的）。
  // 但它只能说缺什么：不像在承认的、用转折夹带了别的内容的，都拦下。
  if (s.kind === 'gap') {
    const plain = text.normalize('NFKC');
    if (!ADMISSION.test(plain)) {
      add(2, 'missing_citation', '这句被标成「承认差距」，但不是在说你缺什么；关于你的话需要出处');
    } else if (CONTRAST.test(plain) || tooLongForAdmission(plain)) {
      add(2, 'missing_citation', '「承认差距」的句子里夹带了别的内容；做过的事要另起一句并标出处');
    }
    return findings;
  }

  // 关于公司 / 岗位的话（第 2 轮）：只能引用岗位描述，不能说你自己，数字要对得上原文。
  // 技术词、角色、范围这几条规则是给「关于你的话」用的，这里不查；意思有没有说过头交给第 ③ 层。
  if (s.kind === 'company') {
    if (s.citations.length === 0) {
      add(2, 'missing_citation', '这句关于公司的话没有引用岗位描述');
      return findings;
    }
    if (valid.some((v) => v.source.kind !== 'jd')) {
      add(2, 'missing_citation', '这句被标成「关于公司」，但引用的不是岗位描述');
    }
    if (ctx.interviewAnswer ? claimsExperience(text) : mentionsSelf(text) || startsWithAction(text)) {
      add(2, 'missing_citation', '这句被标成「关于公司」，但内容在说你自己，需要你资料里的出处');
    }
    const companyNums = newNumbers(text, valid.map((v) => v.quote));
    if (companyNums.length) add(2, 'number', `数字 ${companyNums.map(fmt).join('、')} 在引用原文里找不到`);
    return findings;
  }

  // 没有引用：没留空就是缺出处；留了空，空外面的字照样要查（不能靠一个【填：】让整句免检）
  if (s.citations.length === 0 && s.placeholder === null) {
    add(2, 'missing_citation', '这句关于你的话没有标出处');
    return findings;
  }

  for (const { source } of valid) {
    if (!ctx.allowCrossLang && source.lang !== ctx.targetLang) {
      add(2, 'cross_lang', `${ctx.targetLang === 'zh' ? '中文' : '英文'}内容引用了${source.lang === 'zh' ? '中文' : '英文'}资料「${source.id}」，简历和表单只在同一种语言内对照`);
    }
  }

  const quotes = valid.map((v) => v.quote);

  // 数字
  const nums = newNumbers(text, quotes);
  if (nums.length) add(2, 'number', `数字 ${nums.map(fmt).join('、')} 在引用原文里找不到`);
  const periods = newPeriods(text, quotes);
  if (periods.length) add(2, 'number', `频率「${periods.join('、')}」在引用原文里找不到`);

  // 技术词：只要在用户资料里出现过就算有
  const userMaterial = ctx.sources.filter((src) => USER_SOURCE_KINDS.includes(src.kind)).map((src) => src.text).join('\n');
  const jdText = ctx.sources.filter((src) => src.kind === 'jd').map((src) => src.text).join('\n');
  for (const hit of missingTerms(text, userMaterial, jdText)) {
    if (hit.inJd) add(2, 'jd_keyword', `「${hit.term}」来自岗位描述，你的资料里没有`);
    else add(2, 'new_fact', `「${hit.term}」在你的资料里找不到`);
  }

  // 只有留空、没有引用的句子：「参与」以上的角色、公司级以上的范围都没有依据
  const bare = s.citations.length === 0;

  // 角色等级：参与 < 负责 < 主导
  const sRole = topRung(text, ROLE_LADDER);
  if (sRole && (valid.length || bare)) {
    const qLevel = bare
      ? 1
      : Math.max(...valid.map((v) => topRung(v.quote, ROLE_LADDER)?.level ?? ownershipLevel(v.source.ownership)));
    if (sRole.level > qLevel) {
      const qWord = valid.map((v) => topRung(v.quote, ROLE_LADDER)?.word).find(Boolean);
      add(2, 'role_upgrade', qWord ? `角色从「${qWord}」升级成了「${sRole.word}」` : `原文没有说你「${sRole.word}」`);
    }
  }

  // 团队 → 我
  if (valid.length && mentionsSelf(text) && !mentionsTeam(text)) {
    const allTeam = valid.every(
      (v) => v.source.ownership === 'team' || (mentionsTeam(v.quote) && !mentionsSelf(v.quote)),
    );
    if (allTeam) add(2, 'role_upgrade', '原文说的是团队做的，这句写成了你自己做的');
  }

  // 范围：个人 / 组内 < 公司级 < 对外 / 海量用户
  const sScope = topRung(text, SCOPE_LADDER);
  if (sScope && sScope.level >= 2 && (valid.length || bare)) {
    const qLevel = Math.max(0, ...valid.map((v) => topRung(v.quote, SCOPE_LADDER)?.level ?? 0));
    if (sScope.level > qLevel) {
      const qWord = valid.map((v) => topRung(v.quote, SCOPE_LADDER)?.word).find(Boolean);
      add(2, 'scope_inflation', qWord ? `范围从「${qWord}」放大成了「${sScope.word}」` : `原文没有提到「${sScope.word}」这个范围`);
    }
  }

  return findings;
}

/** 在承认「没有 / 没做过 / 不熟」。只收意思明确的说法：「有限」「不足」「without」这类词也常出现在讲成绩的句子里，不收 */
const ADMISSION =
  /没有|没(?=[\u4e00-\u9fff])|未曾|尚未|还未|从未|不是|并非|并不|不会|不懂|不熟|不太熟|不了解|不太了解|缺少|缺乏|欠缺|(?<![a-z])(not|never|no|lack|lacks|lacking)(?![a-z])|n't/i;
/** 转折：后面多半跟着「但我做过……」，那是另一句话，要单独标出处 */
const CONTRAST = /但|不过|然而|可是|只是|尽管|虽然|(?<![a-z])(but|however|though|although|whereas)(?![a-z])/i;
/** 承认差距的句子一句说完：中文 50 个字符、英文 160 个字符以内（字母、空格、标点都算）。再长多半夹带了别的内容 */
function tooLongForAdmission(text: string) {
  const chars = Array.from(text.trim()).length;
  return /\p{Script=Han}/u.test(text) ? chars > 50 : chars > 160;
}

/**
 * 面试回答里的一句话是不是在说「我做过什么」（而不是「我会怎么做」）。只在 ctx.interviewAnswer 时用。
 * 靠说法判断，不求全：漏掉的还有提示词规则兜着；宁可少拦，免得「我会先定位问题」这种讲思路的话满篇标红（2026-11-23 端到端实测：英文 86 句里误拦 24 句）。
 */
const EXPERIENCE_ZH = [
  // 我……过：做过、用过、负责过（「通过」「经过」「过程」「过滤」「过拟合」这些不算）
  /我们?[^，。；！？,.;!?、]{0,10}(?<![通经超不太])过(?![程滤拟度于多大小高低长短快慢期去来渡])/,
  // 我……了：做了、搭了、用了
  /我们?[^，。；！？,.;!?、]{0,6}(?:做|用|搭|写|训|调|跑|完成|实现|负责|参与|设计|开发|优化|上线|部署|清洗|整理|比较|提升|降低|发现|拿到|得到)[^，。；,.;]{0,4}了/,
  /我们?(?:之前|以前|当时|那时|曾)/, /(?:之前|以前|当时|那时)[，,]?我/, /我们(?:组|团队|小组|部门|公司|实验室)/,
  /我们?在[^，。；,.;]{0,12}(?:实习|项目|公司|课程|比赛|实验室)/, /(?:实习|项目|工作|课程|比赛)(?:时|期间|里|中|的时候)[，,]?我/,
  /我(?:的|那[个段次]|这[个段次])(?:实习|项目|论文|毕设|课程设计|比赛)/,
];
const EXPERIENCE_EN = [
  /(?<![a-z])(?:i|we)(?:'ve| have| had)(?![a-z'’])(?! to(?![a-z]))/i,
  /(?<![a-z])(?:i|we) (?:also |then |first |later |personally |mainly |once |already |actually )?(?:was|were|did|built|used|led|worked|developed|designed|implemented|wrote|trained|fine-tuned|owned|managed|created|ran|shipped|deployed|cleaned|collected|analyzed|analysed|evaluated|compared|improved|reduced|increased|participated|contributed|helped|set up|learned|found|got|made|took|tried|chose|handled|tuned|tested|measured|interned|joined|completed|finished)(?![a-z])/i,
  /(?<![a-z])(?:my|our) (?:own )?(?:internship|project|projects|team|previous|last|past|experience|thesis|research|coursework|course project|personal project|work at|time at|role at)(?![a-z])/i,
  /(?<![a-z])(?:during|in|at|from) my(?![a-z])/i,
];
function claimsExperience(text: string) {
  const plain = text.normalize('NFKC');
  return EXPERIENCE_ZH.some((re) => re.test(plain)) || EXPERIENCE_EN.some((re) => re.test(plain));
}

/** 简历里常见的省略主语经历句：「Built …」「负责 …」开头 */
const ACTION_EN =
  /^(built|developed|designed|implemented|created|launched|shipped|deployed|trained|fine-tuned|wrote|led|managed|owned|architected|spearheaded|drove|optimized|improved|reduced|increased|analyzed|maintained|contributed|participated|collaborated|delivered|established|automated|migrated|refactored|integrated|conducted|completed|served)(?![a-z])/i;
const ACTION_ZH =
  /^(负责|参与|主导|牵头|带领|独立|协助|搭建|开发|设计|实现|完成|优化|构建|训练|微调|部署|上线|推动|撰写|编写|分析|维护|落地|重构|迁移|对接|提升|降低)/;

function startsWithAction(text: string) {
  const t = text.normalize('NFKC').trim().replace(/^[-•·*\s]+/, '');
  return ACTION_EN.test(t) || ACTION_ZH.test(t);
}

export function checkSentences(list: SourcedSentence[], ctx: CheckContext): CheckFinding[] {
  return list.flatMap((s) => checkSentence(s, ctx));
}

/** 拆出来的网申字段：值和引用都必须在简历原文里 */
export function checkProfileField(field: ProfileField, resumeText: string): CheckFinding[] {
  const out: CheckFinding[] = [];
  if (!containsQuote(resumeText, field.quote)) {
    out.push({ sentenceId: field.id, layer: 1, type: 'fake_quote', reason: `引用「${field.quote.slice(0, 30)}」在简历里找不到` });
  }
  if (!containsQuote(resumeText, field.value)) {
    out.push({ sentenceId: field.id, layer: 1, type: 'fake_quote', reason: `字段值「${field.value.slice(0, 30)}」在简历里找不到` });
  }
  return out;
}
