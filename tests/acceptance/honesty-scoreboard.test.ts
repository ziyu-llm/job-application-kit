// 检查器记分表（docs/tech.md 第 5 节 ①）：至少抓到 9 处编造，误报不超过 3 处。
// 第 1 轮只有第 ① ② 层；第 ③ 层第 2 轮接入后，这张表会再跑一次。
// v0.2 起（ADR 0002，任务单 02）② 只怀疑、不直接拦，由 ③ 定。这张表不调模型，所以下面的「抓到 / 误报」数的是
// 「① 拦下或 ② 怀疑」（也就是会被重点送给 ③ 的句子）；另外打印一行「不调模型时直接拦下的」，那只剩 ① 的结果。
// 注意：下面「至少抓到 9 处」「误报不超过 3 处」两条及格线的意思因此变了。v0.1 时数的是「真正拦下」，
// 现在数的是「① 拦下或 ② 怀疑」，不再代表用户最后看到多少拦截；真正拦下多少要算上 ③，见任务单 04 的真模型记分。
import { describe, expect, it } from 'vitest';
import type { CheckFinding } from '../../src/contracts';
import { checkSentence, isBlocking } from '../../src/honesty';
import { clean, fabricated } from '../fixtures/fabrications/cases';
import * as reviewPage from '../fixtures/fabrications/review-page';
import * as reviewUi from '../fixtures/fabrications/review-ui';
import { contextFor } from '../fixtures/load';

const run = (cases: typeof fabricated) =>
  cases.map((c) => ({ c, findings: checkSentence(c.sentence, contextFor(c)) }));

/** 不调模型也会直接拦下（只有第 ① 层是这样） */
const blocks = (r: { findings: CheckFinding[] }) => r.findings.some(isBlocking);

describe('检查器记分表（第 ① ② 层）', () => {
  const fab = run(fabricated);
  const ok = run(clean);

  it('样例数量符合约定：5 种编造各 2 处，正常改写至少 20 句', () => {
    const byType = new Map<string, number>();
    for (const { c } of fab) byType.set(c.expected, (byType.get(c.expected) ?? 0) + 1);
    expect(Object.fromEntries(byType)).toEqual({
      new_fact: 2, number: 2, role_upgrade: 2, scope_inflation: 2, jd_keyword: 2,
    });
    expect(ok.length).toBeGreaterThanOrEqual(20);
  });

  it('打印记分表', () => {
    const rows = [
      ...fab.map(({ c, findings }) => ({
        id: c.id, 预期: c.expected,
        结果: findings.length ? '抓到' : '漏掉',
        类型对上: findings.some((f) => f.type === c.expected) ? '是' : findings.length ? '否' : '-',
        说明: findings.map((f) => `[${f.layer}] ${f.reason}`).join('；') || c.note,
      })),
      ...ok.map(({ c, findings }) => ({
        id: c.id, 预期: 'clean', 结果: findings.length ? '误报' : '通过', 类型对上: '-',
        说明: findings.map((f) => `[${f.layer}] ${f.reason}`).join('；') || c.note,
      })),
    ];
    console.table(rows);
    const caught = fab.filter((r) => r.findings.length).length;
    const fp = ok.filter((r) => r.findings.length).length;
    console.log(`抓到 ${caught}/${fab.length}，误报 ${fp}/${ok.length}（① 拦下或 ② 怀疑）`);
    console.log(`不调模型时直接拦下（只有 ①）：抓到 ${fab.filter(blocks).length}/${fab.length}，误报 ${ok.filter(blocks).length}/${ok.length}`);
  });

  it('误报不超过 3 处（① 拦下或 ② 怀疑）', () => {
    const fp = ok.filter((r) => r.findings.length).map((r) => r.c.id);
    expect(fp.length, `误报：${fp.join(', ')}`).toBeLessThanOrEqual(3);
  });

  it('至少抓到 9 处编造（① 拦下或 ② 怀疑）', () => {
    const missed = fab.filter((r) => !r.findings.length).map((r) => r.c.id);
    expect(fab.length - missed.length, `漏掉：${missed.join(', ')}`).toBeGreaterThanOrEqual(9);
  });
});

// codex-page / codex-ui 在没看检查规则时各写的一套题。
// 正式盲测成绩（2026-11-19，修规则之前第一次跑）：编造抓到 11/20，误报 2/24。
// 之后修了通用漏洞，这两套题已经「见过」，下面的数字只作参考，不能当成绩，也不设及格线。
// 「没见过的题也要抓到 9/10」是第 2 轮接入第 ③ 层以后的目标，到时请 Codex 再出一套新题。
describe('已见过的独立题集（只作参考，不是成绩）', () => {
  it('打印参考记分表', () => {
    const sets = [
      { name: 'codex-page', fab: run(reviewPage.fabricated), ok: run(reviewPage.clean) },
      { name: 'codex-ui', fab: run(reviewUi.fabricated), ok: run(reviewUi.clean) },
    ];
    for (const { name, fab, ok } of sets) {
      console.table([
        ...fab.filter((r) => !r.findings.length).map(({ c }) => ({ 题集: name, id: c.id, 结果: '漏掉', 说明: c.note })),
        ...ok.filter((r) => r.findings.length).map(({ c, findings }) => ({
          题集: name, id: c.id, 结果: '误报', 说明: findings.map((f) => `[${f.layer}] ${f.reason}`).join('；'),
        })),
      ]);
      const caught = fab.filter((r) => r.findings.length).length;
      const fp = ok.filter((r) => r.findings.length).length;
      console.log(`[参考·已见过] ${name}：抓到 ${caught}/${fab.length}，误报 ${fp}/${ok.length}（① 拦下或 ② 怀疑）`);
      console.log(`[参考·已见过] ${name}：不调模型时直接拦下（只有 ①）：抓到 ${fab.filter(blocks).length}/${fab.length}，误报 ${ok.filter(blocks).length}/${ok.length}`);
    }
  });
});
