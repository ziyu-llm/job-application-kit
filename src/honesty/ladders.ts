// 角色词和范围词的等级表。句子里的等级不能高于引用原文。
import type { Ownership } from '../contracts';

interface Rung {
  level: number;
  words: string[];
}

/** 参与 < 负责 < 主导 / 独立一个人完成（「独立」说的是没有别人参与，比「负责」强） */
export const ROLE_LADDER: Rung[] = [
  { level: 1, words: ['参与', '协助', '配合', '辅助', 'participated', 'participate', 'assisted', 'assist', 'helped', 'contributed', 'contribute', 'involved'] },
  { level: 2, words: ['负责', '承担', 'responsible', 'owned'] },
  { level: 3, words: ['主导', '牵头', '带领', '领导', '主持', '统筹', '带队', '独立', '独自', '独力', '一个人', 'led', 'lead', 'leading', 'headed', 'spearheaded', 'drove', 'directed', 'managed', 'architected', 'independently', 'on my own', 'by myself', 'single-handedly', 'singlehandedly', 'solely', 'sole'] },
];

/** 个人 / 组内 < 公司级 < 对外 / 海量用户 */
export const SCOPE_LADDER: Rung[] = [
  { level: 1, words: ['组内', '内部', '部门内', '课程', '个人项目', '小组', '校内', '校园', 'internal', 'in-house', 'course project', 'personal project', 'campus', 'within the team'] },
  { level: 2, words: ['公司级', '全公司', '全集团', '跨部门', '多个部门', '多条业务线', '各条业务线', '各业务线', 'company-wide', 'across the company', 'cross-team', 'across teams', 'organization-wide', 'across departments', 'multiple business lines'] },
  { level: 3, words: ['百万用户', '千万用户', '亿级', '海量用户', '全网', '全国', '行业领先', '业界领先', '生产环境', '线上', '面向用户', '对外', '商用', 'production', 'customer-facing', 'millions of users', 'industry-leading', 'nationwide', 'external customers', 'at scale'] },
];

function wordRe(word: string) {
  if (/[一-鿿]/.test(word)) return new RegExp(word, 'g');
  return new RegExp(`(?<![a-z])${word.replace(/[-]/g, '\\-').replace(/ /g, '\\s+')}(?![a-z])`, 'g');
}

function hasWord(text: string, word: string) {
  return wordRe(word).test(text.normalize('NFKC').toLowerCase());
}

/** 词前面紧挨着否定：「没有主导」「并非独立」「did not lead」「never owned」 */
const NEG_ZH = /(没有|没|未|未曾|不是|并非|并不是|非|不)\s*$/;
const NEG_EN = /((?<![a-z])(not|never|no)|n't)\s+(?:[a-z]+\s+)?$/;

/** 文本里出现了这个词，并且至少有一处前面没有否定词 */
function hasAffirmedWord(text: string, word: string) {
  const t = text.normalize('NFKC').toLowerCase();
  for (const m of t.matchAll(wordRe(word))) {
    const before = t.slice(Math.max(0, m.index - 20), m.index);
    if (!(NEG_ZH.test(before) || NEG_EN.test(before))) return true;
  }
  return false;
}

/** 文本里最高的等级和对应的词（被否定的词不算）；没有命中返回 null */
export function topRung(text: string, ladder: Rung[]): { level: number; word: string } | null {
  for (const rung of [...ladder].reverse()) {
    const word = rung.words.find((w) => hasAffirmedWord(text, w));
    if (word) return { level: rung.level, word };
  }
  return null;
}

/** 引用没有角色词时，按深度履历标的归属推断；什么信息都没有就当「做了」（等级 2） */
export function ownershipLevel(ownership: Ownership | undefined): number {
  if (ownership === 'participated' || ownership === 'team') return 1;
  return 2;
}

const TEAM_MARKERS = ['团队', '小组', '我们', '组内', '组里', '一起', '协作', 'team', 'we', 'our', 'us', 'together', 'group'];
const SELF_MARKERS_ZH = /我(?!们)/;
const SELF_MARKERS_EN = /(?<![a-z])(i|my|me)(?![a-z])/i;

export function mentionsTeam(text: string) {
  return TEAM_MARKERS.some((w) => hasWord(text, w));
}

export function mentionsSelf(text: string) {
  const t = text.normalize('NFKC');
  return SELF_MARKERS_ZH.test(t) || SELF_MARKERS_EN.test(t);
}
