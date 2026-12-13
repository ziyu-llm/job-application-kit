// v0.1 导出的备份在 v0.2 里照样能导进来（ADR 0005：代码里的岗位类型改叫 Job，存储和备份里的 packs 不动）。
// 备份文件用 v0.1 标签的代码生成，内容全是虚构的，见 tests/fixtures/README.md。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { answerVersions, changeDecision, groupOf, makeBackup, parseBackup, prepDeck, prepGroups, progressOf, type Job } from '../../src/contracts';
import { readManagerData, restoreManagerBackup } from '../../src/entrypoints/manager/useManagerJobs';
import { readJobs, readProfile } from '../../src/storage';

const text = readFileSync(resolve(__dirname, '../fixtures/backups/v0.1.backup.json'), 'utf8');
const raw = JSON.parse(text) as { data: { profile: unknown; packs: Job[] } };

beforeEach(() => fakeBrowser.reset());

async function importV01(): Promise<Job[]> {
  const parsed = parseBackup(text);
  if (!parsed.ok) throw new Error(parsed.error);
  await restoreManagerBackup(parsed.data);
  return readJobs();
}

const byId = (jobs: Job[], id: string) => jobs.find(job => job.id === id)!;

describe('导入 v0.1 的备份', () => {
  it('岗位和个人资料原样读出来', async () => {
    const jobs = await importV01();
    expect(jobs).toEqual(raw.data.packs);
    expect(await readProfile()).toEqual(raw.data.profile);
  });

  it('投递进度原样读出来，没有 group 的旧岗位按旧规则归组', async () => {
    const jobs = await importV01();
    expect(jobs.map(job => [job.id, groupOf(job)])).toEqual([
      ['p-submitted', 'submitted'], ['p-legacy', 'interviewing'], ['p-interview', 'interviewing'], ['p-ended', 'ended'],
    ]);
    expect(byId(jobs, 'p-ended').endReason).toBe('offer');
    expect(progressOf(byId(jobs, 'p-submitted'))).toEqual({ resume: 'done', applyOpenedAt: '2026-11-17T10:00:00.000Z', formDoneAt: '2026-11-17T11:00:00.000Z' });
    expect(progressOf(byId(jobs, 'p-interview')).resume).toBe('skipped');
    expect(progressOf(byId(jobs, 'p-ended'))).toEqual({ resume: 'todo' });
  });

  it('改动清单的决定原样读出来，第 3 轮前的旧清单按旧规则读', async () => {
    const jobs = await importV01();
    const decisions = (job: Job) => job.tailoring!.changes.map(change => changeDecision(job, change));
    expect(decisions(byId(jobs, 'p-submitted'))).toEqual(['accept', 'reject', 'edit']);
    expect(byId(jobs, 'p-submitted').tailoring!.changes[2]!.userText).toBe('平均排队时间由 40 分钟缩短至 15 分钟');
    expect(decisions(byId(jobs, 'p-legacy'))).toEqual(['accept', 'edit']);
    // v0.1 存的诚实检查结果不再用（ADR 0007），但存着的数据不改
    expect(byId(jobs, 'p-submitted')).toHaveProperty('confirmedFindings', ['tailor:c1:meaning_changed']);
  });

  it('面试准备包原样读出来', async () => {
    const jobs = await importV01();
    const prep = byId(jobs, 'p-interview').interviewPack!;
    expect(prep).toEqual(byId(raw.data.packs, 'p-interview').interviewPack);
    expect(prep.questions.map(q => q.basis.kind)).toEqual(['interview_note', 'gap']);
    expect(prep.drillDowns[0]!.chain).toHaveLength(3);
    expect(prep.noteIds).toEqual(byId(jobs, 'p-interview').interviewNotes.map(note => note.id));
  });

  it('旧准备包的题没有类型：依据是差距的进「你的短板」，其余进「其他」；存着的数据不改（v0.2 任务单 05）', async () => {
    const jobs = await importV01();
    const prep = byId(jobs, 'p-interview').interviewPack!;
    expect(prepGroups(prep).map(group => [group.label, group.questions.map(q => q.id)])).toEqual([['你的短板', ['q2']], ['其他', ['q1']]]);
    expect(prepDeck(prep, 'all').map(card => card.kind)).toEqual(['question', 'question', 'drill']);
    expect(await readJobs()).toEqual(raw.data.packs);
  });

  it('旧准备包的参考回答读出来是一版：思路和回答就是存着的那份，没有「用的经历」；存着的数据不改（v0.2 任务单 14）', async () => {
    const jobs = await importV01();
    const job = byId(jobs, 'p-interview');
    for (const question of job.interviewPack!.questions) {
      const versions = answerVersions(question);
      expect(versions).toHaveLength(1);
      expect(versions[0]!.experience).toBeNull();
      expect(versions[0]!.answer).toEqual(question.answer);
      expect(versions[0]!.outline.map(line => line.text)).toEqual(question.outline);
    }
    expect(await readJobs()).toEqual(raw.data.packs);
  });

  it('导进来以后再导出，备份格式和 v0.1 一样：岗位还在 data.packs 里', async () => {
    await importV01();
    const again = JSON.parse(JSON.stringify(makeBackup(await readManagerData(), '2026-12-02T00:00:00.000Z')));
    const v01 = JSON.parse(text);
    expect(Object.keys(again).sort()).toEqual(Object.keys(v01).sort());
    // v0.2 起备份多一项 radar（岗位雷达，任务单 07），其余和 v0.1 一样
    expect(Object.keys(again.data).sort()).toEqual(['packs', 'profile', 'radar', 'settings']);
    expect(again.data.packs).toEqual(v01.data.packs);
    expect(Object.keys(await fakeBrowser.storage.local.get()).sort()).toEqual(['packs', 'profile']);
  });

  it('没有诚实检查结果的备份（2026-12-12 起）照样能导入', () => {
    const now = JSON.parse(text);
    for (const job of now.data.packs) { delete job.findings; delete job.confirmedFindings; }
    expect(parseBackup(JSON.stringify(now)).ok).toBe(true);
  });
});
