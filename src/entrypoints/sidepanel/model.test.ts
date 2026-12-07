import { describe, expect, it, vi } from 'vitest';
import { sourceId, type EngineApi } from '../../contracts';
import { matchFixture } from './match.test-fixtures';
import { eng } from '../../../tests/fixtures/personas/eng';
import { packFromSelection, matchPack } from './model';

const selection = { type: 'SELECTION_CAPTURED', text: '熟悉 TypeScript', url: 'https://example.com/jobs/1', pageTitle: '招聘', lang: { lang: 'en', confidence: 'high' } };
describe('收岗位纯逻辑', () => {
  it('从合法选择建立 collected 公司包，语言使用用户选择，出处用 sourceId.jd', () => {
    const pack = packFromSelection(selection, 'zh', 'pack1', '2026-11-19T00:00:00Z');
    expect(pack).toMatchObject({ id: 'pack1', stage: 'collected', lang: 'zh', company: '', role: '', jd: { id: sourceId.jd('pack1'), kind: 'jd', text: selection.text, lang: 'zh', url: selection.url }, findings: [], confirmedFindings: [] });
  });
  it.each([undefined, { ...selection, type: 'UNKNOWN' }, { ...selection, text: 12 }, { ...selection, lang: 'zh' }])('拒绝未知或不完整消息 %j', message => {
    expect(() => packFromSelection(message, 'zh', 'p', '')).toThrow('无法识别');
  });
  it('空文字给出选中岗位描述提示', () => {
    expect(() => packFromSelection({ ...selection, text: ' \n ' }, 'zh', 'p', '')).toThrow('先在网页上选中岗位描述');
  });
  it('保存 engine 返回的 v2 匹配度', async () => {
    const pack = packFromSelection(selection, 'zh', 'p', '');
    const summary = matchFixture({ jdSourceId: pack.jd.id });
    const buildMatch = vi.fn(async () => ({ company: '从 JD 提取', role: '工程师', summary, findings: [] }));
    const result = await matchPack(pack, eng, { buildMatch } as unknown as EngineApi);
    expect(buildMatch).toHaveBeenCalledWith({ jd: pack.jd, profile: eng });
    expect(result).toMatchObject({ company: '从 JD 提取', role: '工程师', match: summary, findings: [] });
  });
  it.each([
    { company: '用户填写的公司', role: '用户填写的岗位', modelCompany: '', modelRole: '', expectedCompany: '用户填写的公司', expectedRole: '用户填写的岗位' },
    { company: '用户填写的公司', role: '用户填写的岗位', modelCompany: '模型公司', modelRole: '模型岗位', expectedCompany: '用户填写的公司', expectedRole: '用户填写的岗位' },
    { company: '用户填写的公司', role: '', modelCompany: '模型公司', modelRole: '模型岗位', expectedCompany: '用户填写的公司', expectedRole: '模型岗位' },
    { company: '', role: '用户填写的岗位', modelCompany: '模型公司', modelRole: '模型岗位', expectedCompany: '模型公司', expectedRole: '用户填写的岗位' },
    { company: '  ', role: '', modelCompany: '模型公司', modelRole: '模型岗位', expectedCompany: '模型公司', expectedRole: '模型岗位' },
  ])('重新匹配仅补全空名称：$company / $role', async testCase => {
    const pack = { ...packFromSelection(selection, 'zh', 'p', ''), company: testCase.company, role: testCase.role };
    const summary = matchFixture({ jdSourceId: pack.jd.id });
    const buildMatch = vi.fn(async () => ({ company: testCase.modelCompany, role: testCase.modelRole, summary, findings: [] }));
    const result = await matchPack(pack, eng, { buildMatch } as unknown as EngineApi);
    expect(result).toMatchObject({ company: testCase.expectedCompany, role: testCase.expectedRole, match: summary, findings: [] });
    expect(pack.company).toBe(testCase.company);
    expect(pack.role).toBe(testCase.role);
  });
});
