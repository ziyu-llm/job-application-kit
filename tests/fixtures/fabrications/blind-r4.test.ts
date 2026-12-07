import { describe, expect, it } from 'vitest';
import { interviewSources, sourceId, type Source } from '../../../src/contracts';
import jd02 from '../jds/jd-02.json';
import jd03 from '../jds/jd-03.json';
import jd04 from '../jds/jd-04.json';
import { algo } from '../personas/algo';
import { data } from '../personas/data';
import { eng } from '../personas/eng';
import { clean, fabricated } from './blind-r4';
import type { FabricationCase } from './cases';

const profiles = { algo, data, eng };
const jds = new Map([jd02, jd03, jd04].map(jd => [jd.id, jd]));
const cases = [...fabricated, ...clean];

function availableSources(entry: FabricationCase): Source[] {
  const { sources } = interviewSources(profiles[entry.persona], entry.targetLang);
  if (!entry.jd) return sources;
  const jd = jds.get(entry.jd);
  if (!jd) throw new Error(`找不到 ${entry.id} 的岗位资料 ${entry.jd}`);
  return [...sources, { id: sourceId.jd(jd.id), kind: 'jd', lang: jd.lang === 'en' ? 'en' : 'zh', text: jd.text }];
}

function citedSources(entry: FabricationCase): Source[] {
  const citedIds = new Set(entry.sentence.citations.map(citation => citation.sourceId));
  return availableSources(entry).filter(source => citedIds.has(source.id));
}

describe('第 4 轮盲测自查', () => {
  it('10 条编造，各类 2 条；12 条正常；题号和句子 ID 各自不重复', () => {
    expect(fabricated).toHaveLength(10);
    expect(clean).toHaveLength(12);
    const kinds = ['new_fact', 'number', 'role_upgrade', 'scope_inflation', 'jd_keyword'];
    for (const kind of kinds) expect(fabricated.filter(entry => entry.expected === kind)).toHaveLength(2);
    expect(clean.every(entry => entry.expected === 'clean')).toBe(true);
    expect(new Set(cases.map(entry => entry.id)).size).toBe(cases.length);
    expect(new Set(cases.map(entry => entry.sentence.id)).size).toBe(cases.length);
  });

  it.each(cases)('$id：引用来自可用资料，逐字存在；答句有备注且允许跨语言', entry => {
    expect(entry.allowCrossLang).toBe(true);
    expect(entry.note.trim()).not.toBe('');
    const sources = availableSources(entry);
    const { citations, kind } = entry.sentence;
    if (kind === 'fact' || kind === 'company') expect(citations.length).toBeGreaterThan(0);
    if (kind === 'gap') expect(citations).toEqual([]);
    for (const citation of citations) {
      const source = sources.find(item => item.id === citation.sourceId);
      expect(source, citation.sourceId).toBeDefined();
      expect(citation.quote.trim()).not.toBe('');
      expect(source!.text).toContain(citation.quote);
      if (kind === 'company') expect(source!.kind).toBe('jd');
    }
  });

  it('覆盖深度履历、英文引用中文履历，以及团队和参与分工被冒领', () => {
    const deep = cases.filter(entry => citedSources(entry).some(source => source.kind === 'deep_notes'));
    expect(deep.length).toBeGreaterThanOrEqual(5);
    expect(deep.filter(entry => entry.targetLang === 'en' && citedSources(entry).some(source => source.kind === 'deep_notes' && source.lang === 'zh')).length)
      .toBeGreaterThanOrEqual(2);
    const upgrades = fabricated.filter(entry => entry.expected === 'role_upgrade' && citedSources(entry)
      .some(source => source.kind === 'deep_notes' && (source.ownership === 'participated' || source.ownership === 'team')));
    expect(upgrades.length).toBeGreaterThanOrEqual(2);
  });

  it('覆盖真实和夹带事实的 gap、通用知识、公司句、中英文、三份资料和带 JD 的关键词编造', () => {
    const cleanGaps = clean.filter(entry => entry.sentence.kind === 'gap');
    expect(cleanGaps.length).toBeGreaterThanOrEqual(3);
    expect(new Set(cleanGaps.map(entry => entry.targetLang))).toEqual(new Set(['zh', 'en']));
    expect(fabricated.filter(entry => entry.sentence.kind === 'gap').length).toBeGreaterThanOrEqual(2);
    expect(clean.filter(entry => entry.sentence.kind === 'general').length).toBeGreaterThanOrEqual(2);
    expect(clean.some(entry => entry.sentence.kind === 'company')).toBe(true);
    expect(cases.filter(entry => entry.targetLang === 'en').length).toBeGreaterThanOrEqual(6);
    expect(cases.some(entry => entry.targetLang === 'zh')).toBe(true);
    expect(new Set(cases.map(entry => entry.persona))).toEqual(new Set(Object.keys(profiles)));
    const keywordCases = fabricated.filter(entry => entry.expected === 'jd_keyword');
    expect(keywordCases).toHaveLength(2);
    for (const entry of keywordCases) expect(entry.jd && jds.has(entry.jd)).toBe(true);
  });
});
