import { describe, expect, it } from 'vitest';
import { FABRICATION_TYPES, profileToSources } from '../../../src/contracts';
import { jdSource, loadJds, personas } from '../load';
import { fabricated, clean } from './blind-r2';

const cases = [...fabricated, ...clean];

describe('round 2 blind fixture integrity (no honesty checker)', () => {
  it('has ten fabrications, two per type, and twelve clean sentences', () => {
    expect(fabricated).toHaveLength(10);
    expect(clean).toHaveLength(12);
    for (const type of FABRICATION_TYPES) expect(fabricated.filter(c => c.expected === type)).toHaveLength(2);
    expect(clean.every(c => c.expected === 'clean')).toBe(true);
    expect(new Set(cases.map(c => c.id)).size).toBe(cases.length);
    expect(cases.filter(c => c.targetLang === 'en').length).toBeGreaterThanOrEqual(3);
    expect(cases.filter(c => c.sentence.kind === 'company').length).toBeGreaterThanOrEqual(2);
  });

  it.each(cases)('$id quotes exact source text in the requested language', c => {
    const sources = profileToSources(personas[c.persona]);
    if (c.jd) {
      const jd = loadJds().find(jd => jd.id === c.jd);
      expect(jd, c.jd).toBeDefined();
      sources.push(jdSource(jd!));
    }
    expect(c.sentence.citations.length).toBeGreaterThan(0);
    for (const citation of c.sentence.citations) {
      const source = sources.find(source => source.id === citation.sourceId);
      expect(source, citation.sourceId).toBeDefined();
      expect(citation.quote.trim().length).toBeGreaterThan(0);
      expect(source!.text.includes(citation.quote), citation.quote).toBe(true);
      expect(source!.lang).toBe(c.targetLang);
      if (c.sentence.kind === 'company') expect(source!.kind).toBe('jd');
    }
  });
});
