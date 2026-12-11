// 测试数据的统一读取入口。
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Profile, type Source, profileToSources, sourceId } from '../../src/contracts';
import type { CheckContext } from '../../src/honesty';
import type { FabricationCase, PersonaId } from './fabrications/cases';
import { algo } from './personas/algo';
import { data } from './personas/data';
import { eng } from './personas/eng';
import { pivot } from './personas/pivot';

/** pivot（数据科学转 AI）是演示数据用的人物，编造样例和盲测题不用它 */
export const personas: Record<PersonaId | 'pivot', Profile> = { algo, eng, data, pivot };

const here = fileURLToPath(new URL('.', import.meta.url));

export interface JdFixture {
  id: string;
  company: string;
  role: string;
  lang: 'zh' | 'en';
  /** 岗位页链接；测试数据里都是不指向真实页面的假链接 */
  url: string;
  direction: 'algorithm' | 'engineering' | 'data';
  text: string;
}

export function loadJds(): JdFixture[] {
  const dir = join(here, 'jds');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as JdFixture);
}

export function jdSource(jd: JdFixture): Source {
  return { id: sourceId.jd(jd.id), kind: 'jd', lang: jd.lang, text: jd.text, url: jd.url };
}

export function contextFor(c: FabricationCase): CheckContext {
  const sources = profileToSources(personas[c.persona]);
  if (c.jd) {
    const jd = loadJds().find((j) => j.id === c.jd);
    if (!jd) throw new Error(`找不到 JD fixture: ${c.jd}`);
    sources.push(jdSource(jd));
  }
  return { sources, targetLang: c.targetLang, allowCrossLang: c.allowCrossLang };
}
