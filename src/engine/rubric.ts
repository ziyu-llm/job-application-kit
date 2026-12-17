// 匹配度和岗位雷达打分共用的部分（任务单 09）：挑哪种语言的简历、带哪些资料、评分尺怎么写进提示词。两边用同一把评分尺，分数才能比。
import { MATCH_DIMENSIONS, MATCH_RUBRIC, NoResumeError, hasResume, profileToSources, type Lang, type Profile, type Source } from '../contracts';

/** 优先用 lang 这种语言的简历，没有就用另一种；一份都没有抛 NoResumeError。资料只带这种语言的简历和网申字段 */
export function matchResume(profile: Profile, lang: Lang): { resumeLang: Lang; sources: Source[] } {
  const otherLang = lang === 'zh' ? 'en' : 'zh';
  const resumeLang = hasResume(profile, lang) ? lang : hasResume(profile, otherLang) ? otherLang : undefined;
  if (!resumeLang) throw new NoResumeError();
  const sources = profileToSources(profile).filter((source) => source.lang === resumeLang
    && (source.kind === 'resume' || source.kind === 'profile_field'));
  return { resumeLang, sources };
}

/** 提示词里的评分尺：每个维度一行，原样放 MATCH_RUBRIC */
export const RUBRIC_TEXT = '按以下评分尺给固定的 4 个维度打 0-100 的整数分，每个维度恰好一次。'
  + '不要输出总分或结论档，它们由程序计算。';
export const RUBRIC_LINES = MATCH_DIMENSIONS.map((key) => `${key}: ${MATCH_RUBRIC[key]}`).join('\n');
