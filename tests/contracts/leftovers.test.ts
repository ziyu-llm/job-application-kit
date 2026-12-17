// 识别时漏掉的要点补回去（attachLeftovers）：只补紧跟在一段经历下面、带圆点、一个字都没认出来的整行
import { describe, expect, it } from 'vitest';
import { attachLeftovers, unrecognizedLines, type ProfileField } from '../../src/contracts';

const TEXT = [
  'Mira Okafor',
  'Projects',
  'Tidewatch | Rust, SQLite  Mar 2025 – Present',
  '- Logged harbor tide readings from three public sensors',
  '- Drew a weekly chart for the rowing club',
  'Lantern Notes  Jan 2024 – Jun 2024',
  '- Kept reading notes in plain files',
  'Skills',
  '- Rust, SQLite',
].join('\n');
const f = (section: ProfileField['section'], index: number, key: string, value: string, quote = value): ProfileField =>
  ({ id: `en.${section}.${index}.${key}`, section, index, key, value, quote, lang: 'en' });
const head0 = 'Tidewatch | Rust, SQLite  Mar 2025 – Present'; const head1 = 'Lantern Notes  Jan 2024 – Jun 2024';
const base = [f('basic', 0, 'name', 'Mira Okafor'), f('project', 0, 'name', 'Tidewatch', head0), f('project', 0, 'start', 'Mar 2025', head0),
  f('project', 1, 'name', 'Lantern Notes', head1), f('project', 1, 'start', 'Jan 2024', head1), f('skill', 0, 'skills', '- Rust, SQLite')];

describe('识别漏掉的要点补回去', () => {
  it('项目下面的要点整段漏了：补成这个项目的描述，逐字是原文', () => {
    const out = attachLeftovers(TEXT, base, 'en');
    const desc = (i: number) => out.find((x) => x.id === `en.project.${i}.description`);
    expect(desc(0)?.value).toBe('- Logged harbor tide readings from three public sensors\n- Drew a weekly chart for the rowing club');
    expect(desc(1)?.value).toBe('- Kept reading notes in plain files');
    expect(desc(0)?.quote).toBe(desc(0)?.value);
    expect(unrecognizedLines(TEXT, out).filter((line) => line.startsWith('-'))).toEqual([]);
  });

  it('描述只认了前几行：后面连着的接上去', () => {
    const first = '- Logged harbor tide readings from three public sensors';
    const out = attachLeftovers(TEXT, [...base, f('project', 0, 'description', first)], 'en');
    expect(out.find((x) => x.id === 'en.project.0.description')?.value).toBe(`${first}\n- Drew a weekly chart for the rowing club`);
  });

  it('不是经历下面的（技能段里的圆点、段标题后面的）不动；全都认出来时原样返回', () => {
    const all = attachLeftovers(TEXT, base, 'en');
    expect(attachLeftovers(TEXT, all, 'en')).toEqual(all);
    const noSkill = base.filter((x) => x.section !== 'skill');
    expect(attachLeftovers(TEXT, noSkill, 'en').some((x) => x.value.includes('- Rust, SQLite') && x.section !== 'skill')).toBe(false);
  });
});
