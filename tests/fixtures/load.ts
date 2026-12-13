// 测试数据的统一读取入口。
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Profile, type Source, sourceId } from '../../src/contracts';
import { algo } from './personas/algo';
import { data } from './personas/data';
import { eng } from './personas/eng';
import { pivot } from './personas/pivot';

/** pivot（数据科学转 AI）是演示数据用的人物 */
export const personas: Record<'algo' | 'eng' | 'data' | 'pivot', Profile> = { algo, eng, data, pivot };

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
