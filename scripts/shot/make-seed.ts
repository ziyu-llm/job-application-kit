// 生成截图用的虚构数据（备份文件格式），给 scripts/shot-extension.mjs 灌进插件。
// 不要直接跑，shot-extension.mjs 没收到 --seed 时会自动跑它。不调用模型。
// 人物是 tests/fixtures/personas/pivot（虚构：数据科学硕士转 AI，投外企在华岗位）；岗位描述用 tests/fixtures/jds，四组各放几个。
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { makeBackup, parseBackup, type Job, type EndReason, type JobGroup } from '../../src/contracts';
import { jdSource, loadJds } from '../../tests/fixtures/load';
import { pivot } from '../../tests/fixtures/personas/pivot';

const out = resolve(process.env.SEED_OUT ?? 'private/shot/seed.backup.json');

const plan: { group: JobGroup; endReason?: EndReason }[] = [
  { group: 'todo' }, { group: 'todo' }, { group: 'submitted' }, { group: 'interviewing' }, { group: 'ended', endReason: 'rejected' },
];

it('生成截图用的虚构数据', async () => {
  const jds = loadJds();
  expect(jds.length, 'tests/fixtures/jds 里没有岗位描述').toBeGreaterThan(0);
  const jobs: Job[] = jds.map((jd, i) => {
    const { group, endReason } = plan[i % plan.length]!;
    const day = String(10 + i).padStart(2, '0');
    return {
      id: `seed-${jd.id}`,
      company: jd.company,
      role: jd.role,
      lang: jd.lang,
      jd: jdSource(jd),
      interviewNotes: [],
      stage: group === 'todo' ? 'collected' : 'applying',
      createdAt: `2026-11-${day}T09:00:00.000Z`,
      findings: [],
      confirmedFindings: [],
      group,
      ...(endReason ? { endReason } : {}),
      groupChangedAt: `2026-11-${day}T10:00:00.000Z`,
    };
  });
  const backup = makeBackup({ profile: pivot, packs: jobs, settings: { apiKey: null } }, '2026-12-01T00:00:00.000Z');
  const parsed = parseBackup(JSON.stringify(backup));
  expect(parsed.ok ? '' : parsed.error).toBe('');

  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(backup, null, 2));
  console.log(`虚构数据：${out}（${jobs.length} 个岗位）`);
});
