// Apple 招聘页（jobs.apple.com/zh-cn/search）的样子，照 2026-12-10 实测的网页做的：
// 网页里 `window.__staticRouterHydrationData = JSON.parse("…")` 嵌着一段 JSON，loaderData.search 里有 searchResults、totalRecords。
// 字段名、团队代码（学生岗是 STDNT）、发布时间（GMT）写法和真网页一样；岗位名、岗位号、摘要全是编的。

let n = 0;
/** 一个岗位。daysAgo 按 2026-12-10 往前推，发布时间写成当天中午 GMT */
export const appleResult = (title: string, daysAgo: number, opts: { team?: string; location?: string; summary?: string } = {}) => {
  const id = `9${String(++n).padStart(8, '0')}`;
  const day = new Date(Date.UTC(2026, 11, 10 - daysAgo, 12));
  return {
    id: `PIPE-${id}`,
    positionId: id,
    postingTitle: title,
    transformedPostingTitle: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'role',
    postDateInGMT: day.toISOString(),
    postingDate: `${day.getUTCFullYear()}年${day.getUTCMonth() + 1}月${day.getUTCDate()}日`,
    jobSummary: opts.summary ?? `虚构摘要：${title} 这个岗位负责的事情（编的）。`,
    team: { teamName: opts.team === 'STDNT' ? '学生' : '虚构团队', teamID: `teamsAndSubTeams-${opts.team ?? 'SFTWR'}`, teamCode: opts.team ?? 'SFTWR' },
    locations: [{ postLocationId: 'postLocation-FIXTURE', city: '', countryName: 'China', name: opts.location ?? '上海', level: 1 }],
    isMultiLocation: false,
    type: 'REQ',
  };
};
export type AppleResult = ReturnType<typeof appleResult>;

/** 一页网页：真网页约 300KB，这里只留嵌 JSON 的那一行和前后几个标签 */
export function appleSearchHtml(results: AppleResult[], totalRecords: number): string {
  const data = { loaderData: { root: {}, search: { searchResults: results, totalRecords, sort: 'newest', page: 1, queryParams: { location: 'china-CHNC', sort: 'newest' } } } };
  return `<!DOCTYPE html><html><head><title>Apple 招聘</title></head><body><div id="root"></div>
<script>window.__staticRouterHydrationData = JSON.parse(${JSON.stringify(JSON.stringify(data))});</script></body></html>`;
}

/** 按最新发布排：第 1 页都在 14 天内；第 2 页后半已经超过 14 天；第 3 页不该被请求 */
export const applePages: AppleResult[][] = [
  [
    appleResult('Machine Learning Engineer, Fixture Platform', 0, { summary: '虚构摘要：为虚构平台搭建机器学习服务，和产品团队一起把模型用到用户面前。' }),
    appleResult('CN-高级经理', 0, { team: 'APPST', location: '中国内地' }),
    appleResult('CN-经理', 1, { team: 'APPST', location: '中国内地' }),
    appleResult('产品经理 - 虚构应用', 1),
    appleResult('项目经理（虚构供应链）', 2, { location: '上海都会区' }),
    appleResult('Fixture Hardware Engineer Intern - Shanghai', 2, { team: 'STDNT' }),
    appleResult('Battery Fixture Engineer', 3, { team: 'STDNT' }),
    appleResult('CN-Store Leader', 3, { team: 'APPST', location: '中国内地' }),
  ],
  [
    appleResult('Software Engineer, Fixture Data', 9, { location: '北京' }),
    appleResult('Senior Product Manager, Fixture Store', 14),
    appleResult('Mac Fixture Design Engineer', 15, { location: '成都' }),
    appleResult('Materials Fixture Program Manager', 20),
  ],
  [
    appleResult('Never Requested Engineer', 30),
  ],
];
/** 真网页的总数（中国大陆约 660 个），翻页靠它判断还有没有下一页 */
export const APPLE_TOTAL = 660;

/**
 * 岗位详情页（jobs.apple.com/zh-cn/details/<positionId>/<标题>）：网页里同样嵌一段 JSON，在 loaderData.jobDetails.jobsData，
 * 字段名照 2026-12-10 实测的网页：jobSummary、description（职责）、minimumQualifications、preferredQualifications，都是用换行分条的纯文字。
 * 内容全是编的。
 */
export function appleDetailHtml(result: AppleResult): string {
  const jobsData = {
    positionId: result.positionId,
    postingTitle: result.postingTitle,
    jobSummary: result.jobSummary,
    description: `虚构职责：搭建 ${result.postingTitle} 用到的服务 \n和产品团队一起上线新功能 `,
    minimumQualifications: '虚构最低要求：计算机或相关专业本科及以上\n熟悉一门编程语言',
    preferredQualifications: '虚构加分项：做过机器学习相关的项目\n能用英文沟通',
    postDateInGMT: result.postDateInGMT,
  };
  const data = { loaderData: { root: {}, jobDetails: { jobsData, requestUrl: '' } } };
  return `<!DOCTYPE html><html><head><title>${result.postingTitle}</title></head><body><div id="root"></div>
<script>window.__staticRouterHydrationData = JSON.parse(${JSON.stringify(JSON.stringify(data))});</script></body></html>`;
}
