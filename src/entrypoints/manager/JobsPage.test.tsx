// @vitest-environment happy-dom
// 我的投递（v0.3 任务单 03）：四列卡片、拖动、菜单、撤销、详情
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { resumeFileKey, sourceId, type EngineApi, type Job } from '../../contracts';
import { readJobs, readResumeFile, readTodos, saveResumeFile, updateJobs, writeJobs, writeProfile, writeSettings } from '../../storage';
import { readApplyTabs } from '../../storage/apply-tabs';
import { eng } from '../../../tests/fixtures/personas/eng';
import { matchFixture } from '../sidepanel/match.test-fixtures';
import { App } from './App';

let host: HTMLDivElement; let root: Root;
const engine = { buildMatch: vi.fn<EngineApi['buildMatch']>() } as unknown as EngineApi & { buildMatch: ReturnType<typeof vi.fn<EngineApi['buildMatch']>> };
const job = (id: string, overrides: Partial<Job> = {}): Job => ({
  id, company: `${id} 公司`, role: `${id} 岗位`, lang: 'zh', stage: 'collected', createdAt: '2026-11-20T00:00:00Z',
  jd: { id: sourceId.jd(id), kind: 'jd', lang: 'zh', text: `${id} 的岗位描述全文`, url: `https://example.com/${id}` }, interviewNotes: [], ...overrides,
});
const $ = <T extends HTMLElement = HTMLElement>(selector: string) => {
  const el = host.querySelector<T>(selector); if (!el) throw new Error(`没有元素：${selector}`); return el;
};
const click = (selector: string) => act(async () => $(selector).click());
const press = (text: string) => act(async () => {
  const all = [...host.querySelectorAll('button')].filter(b => b.textContent === text);
  if (!all.length) throw new Error(`没有按钮：${text}`); all.at(-1)!.click();
});
const column = (group: string) => [...host.querySelectorAll(`[data-drop=${group}] .job-open b`)].map(b => b.textContent);
const menuOf = (company: string) => click(`[aria-label="${company} 的更多操作"].dots`);
async function type(selector: string, value: string) {
  await act(async () => {
    const el = $<HTMLInputElement>(selector);
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}
async function open(jobs: Job[], hash = '#jobs') {
  await writeJobs(jobs); window.history.replaceState(null, '', hash);
  await act(async () => root.render(<App engineFactory={() => engine} />));
}
async function drag(id: string, group: string) {
  const fire = async (el: HTMLElement, name: string) => act(async () => {
    const event = new Event(name, { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer: { setData: () => {}, effectAllowed: '' } });
    el.dispatchEvent(event); await new Promise(done => setTimeout(done, 5));
  });
  const card = [...host.querySelectorAll<HTMLElement>('.job')].find(el => el.textContent?.includes(`${id} 公司`))!;
  await fire(card, 'dragstart'); await fire($(`[data-drop=${group}]`), 'dragover'); await fire($(`[data-drop=${group}]`), 'drop');
}

beforeEach(() => {
  fakeBrowser.reset(); vi.clearAllMocks();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('四列', () => {
  it('分列、个数、进度文字、没有匹配度写「—」、不显示城市', async () => {
    const at = new Date(Date.now() - 22 * 864e5).toISOString();
    await open([job('甲'), job('乙', { group: 'submitted', groupChangedAt: at, match: matchFixture() }), job('丙', { group: 'interviewing' }), job('丁', { group: 'ended', endReason: 'offer' })]);
    expect([...host.querySelectorAll('.col header')].map(h => h.textContent)).toEqual(['待投递1', '已投递1', '面试中1', '已结束1']);
    expect([...host.querySelectorAll('.job-open em')].map(e => e.textContent)).toEqual(['未开始—', '已投第 23 天75', '未添加面经—', '拿到 offer—']);
    expect(host.querySelectorAll('.late')).toHaveLength(1);
  });
  it('搜索公司和岗位、写明显示几个、能清除；没有匹配度的排最后', async () => {
    const low = matchFixture({ dimensions: matchFixture().dimensions.map(d => ({ ...d, score: 30 })) });
    await open([job('无分', { createdAt: '2026-11-25T00:00:00Z' }), job('低分', { match: low }), job('高分', { match: matchFixture(), createdAt: '2026-11-01T00:00:00Z' })]);
    expect(column('todo')).toEqual(['无分 公司', '低分 公司', '高分 公司']);
    await type('[aria-label="岗位排序"]', 'score');
    expect(column('todo')).toEqual(['高分 公司', '低分 公司', '无分 公司']);
    await type('[aria-label="岗位排序"]', 'waiting');
    expect(column('todo')).toEqual(['高分 公司', '低分 公司', '无分 公司']);
    await type('[aria-label="搜索岗位"]', '低分 岗');
    expect(column('todo')).toEqual(['低分 公司']);
    expect($('.bar .end').textContent).toContain('显示 1 个，共 3 个');
    expect($('[data-drop=ended] .empty').textContent).toBe('无符合条件的岗位');
    await press('清除搜索'); expect(column('todo')).toHaveLength(3);
  });
  it('一个岗位都没有时给下一步；别处新收的自动出现', async () => {
    await open([]);
    expect(host.textContent).toContain('收进第一个岗位');
    await act(async () => writeJobs([job('新收')]));
    expect(column('todo')).toEqual(['新收 公司']);
    await press('继续下一步'); expect(window.location.hash).toBe('#tailor/%E6%96%B0%E6%94%B6');
  });
});

describe('今日待办', () => {
  it('从「…」添加、移出，移出能撤销；不改岗位', async () => {
    const item = (text: string) => act(async () => [...host.querySelectorAll<HTMLElement>('[role=menuitem]')].find(b => b.textContent === text)!.click());
    const listed = async () => (await readTodos())?.manual.map(one => one.jobId);
    const before = [job('甲'), job('乙')]; await open(before);
    await menuOf('甲 公司'); await item('添加到今日待办'); expect($('.toast').textContent).toContain('「甲 公司」已添加到今日待办');
    await menuOf('乙 公司'); await item('添加到今日待办'); expect(await listed()).toEqual(['乙', '甲']);
    await menuOf('甲 公司'); await item('移出今日待办'); expect(await listed()).toEqual(['乙']);
    await press('撤销'); expect(await listed()).toEqual(['乙', '甲']);
    expect(await readJobs()).toEqual(before);
  });
});

describe('换列', () => {
  it('拖到别的列，能撤销；撤销只还原进度，这中间改的别的内容还在', async () => {
    const before = job('甲'); await open([before]);
    await drag('甲', 'submitted');
    expect(column('submitted')).toEqual(['甲 公司']); expect((await readJobs())[0]).toMatchObject({ group: 'submitted', stage: 'collected' });
    expect($('.toast').textContent).toContain('甲 公司 已移至「已投递」');
    await act(async () => updateJobs(['甲'], latest => ({ ...latest, role: '改过的岗位' })));
    await press('撤销');
    expect((await readJobs())[0]).toEqual({ ...before, role: '改过的岗位' });
  });
  it('拖到「已结束」先选原因，取消就留在原处；同一列里放下什么都不变', async () => {
    const before = [job('甲')]; await open(before);
    await drag('甲', 'todo'); expect(host.querySelector('.toast')).toBeNull();
    await drag('甲', 'ended'); expect($('dialog').textContent).toContain('选择结束原因');
    await press('取消'); expect(await readJobs()).toEqual(before); expect(column('todo')).toHaveLength(1);
    await drag('甲', 'ended'); await press('没通过');
    expect((await readJobs())[0]).toMatchObject({ group: 'ended', endReason: 'rejected' });
    await press('更改结束原因'); await press('拿到 offer');
    expect((await readJobs())[0]).toMatchObject({ group: 'ended', endReason: 'offer' });
  });
  it('只用菜单也能换；菜单里没有现在这一列；Esc 关掉后焦点回到「…」', async () => {
    await open([job('甲')]); await menuOf('甲 公司');
    expect([...host.querySelectorAll('[role=menuitem]')].map(b => b.textContent)).toEqual(['编辑岗位信息', '添加到今日待办', '已投递', '面试中', '已结束', '删除岗位']);
    await act(async () => { $('[role=menu]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(host.querySelector('[role=menu]')).toBeNull(); expect(document.activeElement).toBe($('.dots'));
    await menuOf('甲 公司'); await act(async () => [...host.querySelectorAll<HTMLElement>('[role=menuitem]')].find(b => b.textContent === '面试中')!.click());
    expect(column('interviewing')).toEqual(['甲 公司']);
  });
});

describe('删除和编辑', () => {
  it('删除后撤销：岗位、专用简历文件、面经、题库原样回来，顺序不变，这中间新收的也在', async () => {
    const file = await saveResumeFile(new File(['虚构的简历文件内容'], 'resume.pdf'));
    const full = job('乙', {
      resumeFile: file, group: 'interviewing', match: matchFixture(), progress: { resume: 'done', applyOpenedAt: '2026-11-21T00:00:00Z' },
      interviewNotes: [{ id: sourceId.interviewNote('乙', 'n'), kind: 'interview_note', lang: 'zh', text: '问了缓存怎么失效。' }],
      interviewPack: { jobId: '乙', lang: 'zh', createdAt: '2026-11-22T00:00:00Z', questions: [], noteIds: [] } as unknown as Job['interviewPack'],
    });
    const before = [job('甲'), full, job('丙')]; const bytes = await readResumeFile(file.id);
    await open(before, '#job/%E4%B9%99');
    await menuOf('乙 公司'); await press('删除岗位');
    expect((await readJobs()).map(j => j.id)).toEqual(['甲', '丙']); expect(await readResumeFile(file.id)).toBeNull();
    expect(window.location.hash).toBe('#jobs');
    await act(async () => writeJobs([...await readJobs(), job('丁')]));
    await press('撤销');
    expect(await readJobs()).toEqual([...before, job('丁')]);
    expect(await readResumeFile(file.id)).toBe(bytes);
  });
  it('不撤销的话，5 秒后提示收起，文件不留在本机', async () => {
    const file = await saveResumeFile(new File(['虚构'], 'a.pdf'));
    await open([job('甲', { resumeFile: file })]);
    vi.useFakeTimers();
    try {
      await menuOf('甲 公司'); await press('删除岗位');
      await act(async () => vi.advanceTimersByTimeAsync(5100));
    } finally { vi.useRealTimers(); }
    expect(host.querySelector('.toast')).toBeNull();
    expect(Object.keys(await fakeBrowser.storage.local.get())).not.toContain(resumeFileKey(file.id).slice('local:'.length));
  });
  it('编辑公司、岗位、语言、投递链接；链接不对不保存；只改动过的项', async () => {
    await open([job('甲')]); await menuOf('甲 公司'); await press('编辑岗位信息');
    await act(async () => updateJobs(['甲'], latest => ({ ...latest, company: '别处改的公司' })));
    await type('dialog label:nth-of-type(2) input', '新岗位名'); await type('dialog select', 'en'); await type('dialog [type=url]', 'javascript:alert(1)');
    await press('保存'); expect($('dialog [role=alert]').textContent).toContain('http');
    await type('dialog [type=url]', 'https://example.com/apply'); await press('保存');
    expect((await readJobs())[0]).toMatchObject({ company: '别处改的公司', role: '新岗位名', lang: 'en', jd: { lang: 'en' }, applyUrl: 'https://example.com/apply' });
    expect(host.querySelector('dialog')).toBeNull();
  });
});

describe('撤销和焦点的边角', () => {
  const texts = () => [...host.querySelectorAll('.toast span')].map(t => t.textContent);
  const undo = (text: string) => act(async () => [...host.querySelectorAll('.toast')].find(t => t.textContent?.includes(text))!.querySelector('button')!.click());
  it('删掉以后 5 秒内再移动别的岗位、改资料，删除的「撤销」还在', async () => {
    await open([job('甲'), job('乙')]);
    await menuOf('甲 公司'); await press('删除岗位'); await drag('乙', 'submitted');
    await menuOf('乙 公司'); await press('编辑岗位信息'); await press('保存');
    expect(texts()).toEqual(['已删除「甲 公司」', '乙 公司 已移至「已投递」', '岗位信息已保存']);
    await undo('已删除'); expect((await readJobs()).map(j => j.id)).toEqual(['甲', '乙']);
    expect((await readJobs())[1]?.group).toBe('submitted');
  });
  it('撤销存不进去时，再给一次「撤销」，内容不丢', async () => {
    await open([job('甲')]); await menuOf('甲 公司'); await press('删除岗位');
    const set = vi.spyOn(fakeBrowser.storage.local, 'set').mockRejectedValueOnce(new Error('满了'));
    await press('撤销'); expect(texts()).toEqual(['撤销失败，请重试。']); set.mockRestore();
    await press('撤销'); expect(await readJobs()).toEqual([job('甲')]);
  });
  it('移动以后进度又在别处变了：撤销不盖掉新的', async () => {
    await open([job('甲')]); await drag('甲', 'submitted');
    await act(async () => updateJobs(['甲'], latest => ({ ...latest, group: 'interviewing', groupChangedAt: '2099-01-01T00:00:00Z' })));
    await undo('已移至'); expect((await readJobs())[0]?.group).toBe('interviewing'); expect(texts()).toEqual(['投递进度已在别处更新，未撤销。']);
  });
  it('标记为已投递：详情不跳到别的岗位，能撤销', async () => {
    const before = [job('甲', { createdAt: '2026-11-25T00:00:00Z', stage: 'applying', progress: { resume: 'done', applyOpenedAt: '2026-11-21T00:00:00Z' } }), job('乙')];
    await open(before); await press('标记为已投递');
    expect($('.det h2').textContent).toBe('甲 公司'); expect((await readJobs())[0]?.progress?.formDoneAt).toBeTruthy();
    await undo('已移至'); expect(await readJobs()).toEqual(before);
  });
  it('用菜单移走、删掉后，焦点落在卡片上而不是丢掉', async () => {
    await open([job('甲', { createdAt: '2026-11-25T00:00:00Z' }), job('乙')]);
    await menuOf('甲 公司'); await act(async () => [...host.querySelectorAll<HTMLElement>('[role=menuitem]')].find(b => b.textContent === '面试中')!.click());
    expect(document.activeElement?.closest('.job')?.textContent).toContain('甲 公司'); expect(document.activeElement?.closest('.col')?.getAttribute('data-drop')).toBe('interviewing');
    await open([job('丙', { createdAt: '2026-11-25T00:00:00Z' }), job('乙')]);
    await menuOf('丙 公司'); await press('删除岗位');
    expect(document.activeElement?.closest('.job')?.textContent).toContain('乙 公司');
  });
  it('生成匹配度时删掉再撤销：生成好的补回来，不重新花钱', async () => {
    await writeSettings({ apiKey: 'fixture-only' }); await writeProfile(eng);
    let finish!: (value: Awaited<ReturnType<EngineApi['buildMatch']>>) => void;
    engine.buildMatch.mockImplementationOnce(() => new Promise(done => { finish = done; }));
    await open([job('甲')]); await press('生成匹配度'); await menuOf('甲 公司'); await press('删除岗位');
    await act(async () => { finish({ company: '', role: '', summary: matchFixture() }); await new Promise(done => setTimeout(done, 5)); });
    expect(await readJobs()).toEqual([]); await press('撤销');
    expect((await readJobs())[0]?.match).toMatchObject({ version: 2 }); expect(engine.buildMatch).toHaveBeenCalledTimes(1);
  });
  it('公司名还空着也能先存投递链接；存不进去写在弹窗里；点弹窗空白处不关', async () => {
    await open([job('甲', { company: '', role: '' })]); await menuOf('公司名待填写'); await press('编辑岗位信息');
    await act(async () => $('dialog').click()); expect(host.querySelector('dialog')).not.toBeNull();
    await type('dialog [type=url]', 'https://example.com/apply');
    const set = vi.spyOn(fakeBrowser.storage.local, 'set').mockRejectedValueOnce(new Error('满了'));
    await press('保存'); expect($('dialog [role=alert]').textContent).toBe('保存失败，请重试。'); set.mockRestore();
    await press('保存'); expect((await readJobs())[0]?.applyUrl).toBe('https://example.com/apply');
  });
});

describe('详情', () => {
  it('匹配度、四项分、分析、岗位描述、五步；同公司点了按公司搜', async () => {
    await open([job('甲', { company: '纸杉科技', match: matchFixture({ createdAt: '2026-11-20T12:00:00' }), stage: 'applying', progress: { resume: 'skipped', applyOpenedAt: '2026-11-21T12:00:00' } }), job('乙', { company: '纸杉科技 ' }), job('丙')], '#job/%E7%94%B2');
    expect($('.det .m').textContent).toBe('75'); expect(host.querySelectorAll('.det [role=meter]')).toHaveLength(4);
    expect([...host.querySelectorAll('.st li.ok')].map(li => li.textContent)).toEqual(['匹配，已完成11/20', '改简历，已完成已跳过修改', '去投递，已完成11/21打开投递页']);
    await press('查看分析'); const { overview, strengths, gaps, advice } = matchFixture(); const text = $('dialog .analysis').textContent!;
    // 建议最先看到，总评放最后
    expect([advice, strengths[0]!, gaps[0]!, overview].map(part => text.indexOf(part))).toEqual([...[advice, strengths[0]!, gaps[0]!, overview].map(part => text.indexOf(part))].sort((a, b) => a - b));
    expect(text).toContain(advice); expect(text).toContain(overview);
    // 同一个弹窗里切到岗位描述，不用关掉再开
    await press('岗位描述'); expect($('dialog').getAttribute('aria-label')).toBe('岗位描述'); expect($('dialog').textContent).toContain('甲 的岗位描述全文'); expect(host.querySelector('dialog .analysis')).toBeNull();
    await press('匹配分析'); expect(host.querySelector('dialog .analysis')).not.toBeNull(); await click('dialog [aria-label="关闭"]'); expect(host.querySelector('dialog')).toBeNull();
    await press('岗位描述'); expect($('dialog').textContent).toContain('甲 的岗位描述全文'); await click('dialog [aria-label="关闭"]');
    await press('同公司 2 个岗位'); expect(column('todo')).toHaveLength(2);
  });
  it('没有匹配度：岗位描述照样能看，没有切换', async () => {
    await open([job('甲')], '#job/甲');
    await press('岗位描述'); expect($('dialog').textContent).toContain('甲 的岗位描述全文'); expect(host.querySelector('dialog .seg')).toBeNull();
  });
  it('打开投递页：优先用投递链接，记下标签页和时间；再点「标记为已投递」进已投递', async () => {
    const create = vi.spyOn(browser.tabs, 'create').mockResolvedValue({ id: 7 } as never);
    await open([job('甲', { applyUrl: 'https://example.com/apply', stage: 'applying', progress: { resume: 'done' } })]);
    await press('继续下一步');
    expect(create).toHaveBeenCalledWith({ url: 'https://example.com/apply' }); expect(await readApplyTabs()).toEqual({ 甲: 7 });
    expect((await readJobs())[0]?.progress?.applyOpenedAt).toBeTruthy();
    await press('标记为已投递'); expect(column('submitted')).toEqual(['甲 公司']);
  });
  it.each([undefined, 'javascript:alert(1)'])('没有能用的投递链接：不打开，给「填写投递链接」（%s）', async url => {
    const create = vi.spyOn(browser.tabs, 'create');
    await open([job('甲', { jd: { id: sourceId.jd('甲'), kind: 'jd', lang: 'zh', text: '岗位', url }, stage: 'applying', progress: { resume: 'done' } })]);
    await press('继续下一步'); expect(create).not.toHaveBeenCalled(); expect($('.det [role=alert]').textContent).toMatch(/投递链接/);
    await press('填写投递链接'); expect($('dialog').textContent).toContain('编辑岗位信息');
  });
  it('相关经历分低：改简历前先提醒，取消不动', async () => {
    const match = matchFixture({ dimensions: matchFixture().dimensions.map(d => d.dimension === 'experience' ? { ...d, score: 30 } : d) });
    await writeProfile(eng); await open([job('甲', { match })]);
    await press('继续下一步'); await press('先不投'); expect((await readJobs())[0]?.stage).toBe('collected'); expect(window.location.hash).toBe('#jobs');
    await press('继续下一步'); await press('继续投递'); expect(window.location.hash).toContain('#tailor/');
  });
  it('岗位描述要另一种语言的简历：提醒并能改，不重新生成', async () => {
    await open([job('甲', { match: matchFixture({ langRequirement: { lang: 'en', quote: '请投递英文简历' } }) })]);
    expect($('.remind').textContent).toContain('请投递英文简历'); await press('改用英文简历');
    expect((await readJobs())[0]).toMatchObject({ lang: 'en', jd: { lang: 'en' } }); expect(host.querySelector('.remind')).toBeNull(); expect(engine.buildMatch).not.toHaveBeenCalled();
  });
  it('生成匹配度：没有 key 不调用；连点只调用一次；失败能重试；切走再回来还在生成', async () => {
    await open([job('甲')]);
    await press('生成匹配度'); expect(engine.buildMatch).not.toHaveBeenCalled(); expect($('.det').textContent).toContain('填写 API key');
    await act(async () => root.unmount()); root = createRoot(host);
    await writeSettings({ apiKey: 'fixture-only' }); await writeProfile(eng);
    engine.buildMatch.mockRejectedValueOnce(new Error('网络断开，请重试。'));
    await open([job('甲')]); await press('生成匹配度'); expect($('.det [role=alert]').textContent).toBe('网络断开，请重试。');
    let finish!: (value: Awaited<ReturnType<EngineApi['buildMatch']>>) => void;
    engine.buildMatch.mockClear(); engine.buildMatch.mockImplementationOnce(() => new Promise(done => { finish = done; }));
    const retry = [...host.querySelectorAll('button')].find(b => b.textContent === '重试')!;
    await act(async () => { retry.click(); retry.click(); });
    expect(engine.buildMatch).toHaveBeenCalledTimes(1);
    await click('.nav [aria-label="新岗位"]'); await click('.nav [aria-label="我的投递"]');
    expect($('.nomatch .btn').textContent).toBe('正在生成匹配度…');
    await act(async () => { finish({ company: '模型写的', role: '模型写的', summary: matchFixture() }); await new Promise(done => setTimeout(done, 5)); });
    expect((await readJobs())[0]).toMatchObject({ company: '甲 公司', match: { version: 2 } }); expect($('.det .m').textContent).toBe('75');
  });
  it('打开的岗位在别处被删掉：说明已不存在，别的岗位照常', async () => {
    await open([job('甲'), job('乙')], '#job/%E7%94%B2');
    await act(async () => writeJobs([job('乙')]));
    expect($('.det').textContent).toContain('这个岗位已不存在'); expect(column('todo')).toEqual(['乙 公司']);
  });
});
