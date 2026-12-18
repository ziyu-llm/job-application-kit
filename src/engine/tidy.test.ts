import { describe, expect, it, vi } from 'vitest';
import type { ResumeDoc } from '../contracts';
import type { ModelCall } from './model';
import { applyTidy, checkLine, tidyResume, TIDY_FAILED_WARNING } from './tidy';

const doc = (lines: string[], marks?: ResumeDoc['marks']): ResumeDoc => ({ lang: 'en', text: lines.join('\n'), origin: 'pdf', warnings: [], importedAt: '2026-12-17T00:00:00.000Z', ...(marks ? { marks } : {}) });
const line = (from: number[], text: string, right = '') => ({ from, text, right });

describe('checkLine：模型给的一行只能删整块的字、接词、补连字符', () => {
  it('接回被折断的词、保留复合词的连字符、补上丢了的连字符和时间中间的短横线', () => {
    expect(checkLine('Coursework: Statistical Inference', ['Coursework: Statistical Infer-', 'ence'])).toBe(true);
    expect(checkLine('- Cut report latency to second-level', ['- Cut report latency to second-', 'level'])).toBe(true);
    expect(checkLine('built a low-latency cache for multi-region reads', ['built a lowlatency cache for multiregion reads'])).toBe(true);
    expect(checkLine('Data Intern Jun. 2024 – Sep. 2024', ['Data Intern Jun. 2024 Sep. 2024'])).toBe(true);
    expect(checkLine('compared Redis, Val key, and Dragonfly'.replace('Val key', 'Valkey'), ['compared Redis, Val key, and Dragonfly'])).toBe(true);
  });
  it('去掉图标读成的字、页面上看不见的字', () => {
    expect(checkLine('lin.qiao@example.com | linqiao.example.com', ['ENVELOPE lin.qiao@example.com | HOUSE-CHIMNEY linqiao.example.com'])).toBe(true);
    expect(checkLine('教育经历', ['Ŵ 教育经历'])).toBe(true);
    expect(checkLine('北岸理工大学（本科） 统计学', ['Ŷ北岸理工大学（本科） 统计学'])).toBe(true);
  });
  it('加字、改字、调换先后都不行', () => {
    expect(checkLine('Led a team of 5 engineers', ['Worked in a team of 5 engineers'])).toBe(false);
    expect(checkLine('GPA: 3.9', ['GPA: 3.6'])).toBe(false);
    expect(checkLine('Sep. 2024 Jun. 2024', ['Jun. 2024 Sep. 2024'])).toBe(false);
    expect(checkLine('负责评测平台', ['参与评测平台'])).toBe(false);
    expect(checkLine('', ['anything'])).toBe(false);
  });
  it('数字和一串汉字只能整块删：「3.66」删不成「3.6」，「参与搭建」删不成「搭建」', () => {
    expect(checkLine('GPA: 3.6', ['GPA: 3.66 (9.15/10.0)'])).toBe(false);
    expect(checkLine('GPA: 3.66', ['GPA: 3.66 (9.15/10.0)'])).toBe(true);
    expect(checkLine('搭建评测平台', ['参与搭建评测平台'])).toBe(false);
    expect(checkLine('served 120 users', ['served 1200 users'])).toBe(false);
  });
});

describe('checkLine：数字的意思不能变（审查发现）', () => {
  it('两个数中间的短横线不能删，两个数不能接成一个', () => {
    expect(checkLine('2 3 years of tutoring', ['2–3 years of tutoring'])).toBe(false);
    expect(checkLine('23 years of tutoring', ['2–3 years of tutoring'])).toBe(false);
    expect(checkLine('23 sections', ['2 3 sections'])).toBe(false);
    expect(checkLine('2 - 3 years of tutoring', ['2–3 years of tutoring'])).toBe(true);
    expect(checkLine('2021.09 – 2022.06 助教', ['2021.09-2022.06 助教'])).toBe(true);
    expect(checkLine('Tel: 555-0100', ['Tel: 555 0100'])).toBe(false);
  });
  it('负号不能删也不能加', () => {
    expect(checkLine('Error rate 20%', ['Error rate −20%'])).toBe(false);
    expect(checkLine('Error rate -20%', ['Error rate 20%'])).toBe(false);
    expect(checkLine('Error rate -20%', ['Error rate −20%'])).toBe(true);
    // 汉字后面紧跟的负号也算（复审发现）
    expect(checkLine('同比20%', ['同比−20%'])).toBe(false);
    expect(checkLine('同比20%', ['同比-20%'])).toBe(false);
    expect(checkLine('同比 −20%', ['同比−20%'])).toBe(true);
  });
  it('分数、比例两边的空格可以调（复审发现）', () => {
    expect(checkLine('GPA 3.8/4.0', ['GPA 3.8 / 4.0'])).toBe(true);
    expect(checkLine('GPA 3.8 / 4.0', ['GPA 3.8/4.0'])).toBe(true);
    expect(checkLine('GPA 3.84.0', ['GPA 3.8 / 4.0'])).toBe(false);
  });
  it('数和字母之间的连字符照旧可以补、可以接', () => {
    expect(checkLine('a 3-year plan with the T5-base model', ['a 3 year plan with the T5 base model'])).toBe(true);
    expect(checkLine('Jun. 2024 – Present', ['Jun. 2024 Present'])).toBe(true);
  });
});

describe('applyTidy：不能把一句话挪到别处，也不能写两遍（审查发现）', () => {
  const rows = ['Northbank Labs', '- Cut nightly report time by 20% with a cache', 'Harbor Systems', '- Kept the billing service running'];
  const text = (r: ResumeDoc | undefined) => r?.text.split('\n');
  it('模型把第 2 行挪到第 4 行后面：照原来的先后', () => {
    const result = applyTidy(doc(rows), { lines: [line([1], rows[0]!), line([4], rows[3]!), line([3], rows[2]!), line([2], rows[1]!)], dropped: [] });
    expect(text(result)).toEqual(rows);
  });
  it('同一行写了两遍：只留一遍', () => {
    const result = applyTidy(doc(rows), { lines: [line([1], rows[0]!), line([2], rows[1]!), line([3], rows[2]!), line([2], rows[1]!), line([4], rows[3]!)], dropped: [] });
    expect(text(result)).toEqual(rows);
  });
  it('不挨着的两行不能并成一行：业绩不能挪到另一家公司下面（复审发现）', () => {
    const result = applyTidy(doc(rows), { lines: [line([1], rows[0]!), line([2, 4], `${rows[1]!} ${rows[3]!.slice(2)}`), line([3], rows[2]!)], dropped: [] });
    expect(text(result)).toEqual(rows);
  });
  it('拆开的一截没通过：整行换回读出来的，不丢后半截（复审发现）', () => {
    const merged = ['Lakeview University GPA 3.8 / 4.0', 'Education'];
    expect(text(applyTidy(doc(merged), { lines: [line([1], 'Lakeview University'), line([1], 'GPA 3.9/4.0'), line([2], 'Education')], dropped: [] }))).toEqual(merged);
  });
  it('一行拆成两行照旧可以，前后两截不能重叠', () => {
    const merged = ['Lin Qiao lin.qiao@example.com', 'Education'];
    expect(text(applyTidy(doc(merged), { lines: [line([1], 'Lin Qiao'), line([1], 'lin.qiao@example.com'), line([2], 'Education')], dropped: [] }))).toEqual(['Lin Qiao', 'lin.qiao@example.com', 'Education']);
    expect(text(applyTidy(doc(merged), { lines: [line([1], 'Lin Qiao'), line([1], 'Qiao lin.qiao@example.com'), line([2], 'Education')], dropped: [] }))).toEqual(merged);
  });
});

describe('applyTidy：核对后并进简历', () => {
  const resume = doc([
    'Lin Qiao lin.qiao@example.com',
    'Experience',
    '- Harbor Analytics Duluth, MN',
    'Data Intern Jun. 2024 Sep. 2024',
    '- Cut report latency to second-',
    'level for 40 dashboards',
    'Page 1',
    '- Wrote the weekly churn report in SQL and reviewed it with two product managers before each planning meeting',
    '- Moved nine scheduled notebooks to a tested pipeline so that a failed run pages the on-call analyst',
  ], [{ bold: ['Lin Qiao'] }, { bold: ['Experience'] }, { bold: ['Harbor Analytics'] }, {}, {}, {}, {}, {}, {}]);
  const rest = [line([8], '- Wrote the weekly churn report in SQL and reviewed it with two product managers before each planning meeting'), line([9], '- Moved nine scheduled notebooks to a tested pipeline so that a failed run pages the on-call analyst')];
  const tail = rest.map((l) => l.text);

  it('通过的用模型的行；靠右那一截程序没量到就用模型看的；加粗只认程序读到的', () => {
    const out = applyTidy(resume, {
      lines: [line([1], 'Lin Qiao'), line([1], 'lin.qiao@example.com'), line([2], 'Experience'), line([3], 'Harbor Analytics Duluth, MN', 'Duluth, MN'),
        line([4], 'Data Intern Jun. 2024 – Sep. 2024', 'Jun. 2024 – Sep. 2024'), line([5, 6], '- Cut report latency to second-level for 40 dashboards'), ...rest],
      dropped: [{ line: 7, why: 'header_footer' }],
    })!;
    expect(out.text.split('\n')).toEqual(['Lin Qiao', 'lin.qiao@example.com', 'Experience', 'Harbor Analytics Duluth, MN', 'Data Intern Jun. 2024 – Sep. 2024', '- Cut report latency to second-level for 40 dashboards', ...tail]);
    expect(out.marks).toEqual([{ bold: ['Lin Qiao'] }, {}, { bold: ['Experience'] }, { right: 'Duluth, MN', bold: ['Harbor Analytics'] }, { right: 'Jun. 2024 – Sep. 2024' }, {}, {}, {}]);
    expect(out.read).toBe(resume.text);
  });
  it('没通过核对的那一行换回程序读的，别的行照用', () => {
    const out = applyTidy(resume, {
      lines: [line([1], 'Lin Qiao lin.qiao@example.com'), line([2], 'Experience'), line([3], 'Harbor Analytics Duluth, MN'), line([4], 'Senior Data Intern Jun. 2024 Sep. 2024'), line([5, 6], '- Cut report latency to second-level for 40 dashboards'), ...rest],
      dropped: [{ line: 7, why: 'header_footer' }],
    })!;
    expect(out.text.split('\n')[3]).toBe('Data Intern Jun. 2024 Sep. 2024');
    expect(out.text).toContain('second-level for 40 dashboards');
  });
  it('模型漏掉的行按原来的先后补回去；dropped 的原因不在名单里的不算', () => {
    const out = applyTidy(resume, {
      lines: [line([1], 'Lin Qiao lin.qiao@example.com'), line([3], 'Harbor Analytics Duluth, MN'), line([5, 6], '- Cut report latency to second-level for 40 dashboards'), ...rest],
      dropped: [{ line: 4, why: 'not_important' }, { line: 7, why: 'header_footer' }],
    })!;
    expect(out.text.split('\n')).toEqual(['Lin Qiao lin.qiao@example.com', 'Experience', 'Harbor Analytics Duluth, MN', 'Data Intern Jun. 2024 Sep. 2024', '- Cut report latency to second-level for 40 dashboards', ...tail]);
    expect(out.marks).toHaveLength(7);
  });
  it('删得太多整份不用', () => {
    expect(applyTidy(resume, { lines: [line([1], 'Lin Qiao')], dropped: [2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ line: n, why: 'decoration' })) })).toBeUndefined();
    expect(applyTidy(resume, { lines: [line([1], 'Somebody Else')], dropped: [] })).toBeUndefined();
  });
  it('全角标点原样留着', () => {
    const zh = doc(['Ŵ 教育经历', '北岸理工大学（本科） 统计学：数据方向']);
    expect(applyTidy(zh, { lines: [line([1], '教育经历'), line([2], '北岸理工大学（本科） 统计学：数据方向')], dropped: [] })!.text).toBe('教育经历\n北岸理工大学（本科） 统计学：数据方向');
  });
});

describe('tidyResume：调 1 次模型，带上每页图片', () => {
  const resume = doc(['Lin Qiao', '', 'Experience'], [{}, {}]);
  const pages = [{ mediaType: 'image/jpeg' as const, data: 'AAAA' }, { mediaType: 'image/jpeg' as const, data: 'BBBB' }];
  const answer = (value: unknown): ModelCall => vi.fn(async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(value) }] }));
  it('图片和带编号的行一起给模型，换页的地方标出来', async () => {
    const model = answer({ lines: [line([1], 'Lin Qiao'), line([2], 'Experience')], dropped: [] });
    const out = await tidyResume(model, resume, pages);
    const request = vi.mocked(model).mock.calls[0]![0];
    expect(request.images).toEqual(pages);
    expect(JSON.parse(request.prompt).lines).toBe('—— 第 1 页 ——\n1| Lin Qiao\n—— 第 2 页 ——\n2| Experience');
    expect(out).toMatchObject({ text: 'Lin Qiao\nExperience', read: resume.text, warnings: [] });
  });
  it('模型出错、格式不对、删得太多：原样返回，多一条提示，不抛错', async () => {
    for (const model of [vi.fn(async () => { throw new Error('网络断了'); }), answer({ nope: 1 }), answer({ lines: [line([1], 'Completely different')], dropped: [] })]) {
      const out = await tidyResume(model, resume, pages);
      expect(out.text).toBe(resume.text); expect(out.read).toBeUndefined(); expect(out.warnings).toEqual([TIDY_FAILED_WARNING]);
    }
  });
  it('没有图片、页数太多：不调模型', async () => {
    const model = answer({});
    expect(await tidyResume(model, resume, [])).toBe(resume);
    expect(await tidyResume(model, resume, Array.from({ length: 7 }, () => pages[0]!))).toBe(resume);
    expect(model).not.toHaveBeenCalled();
  });
});
