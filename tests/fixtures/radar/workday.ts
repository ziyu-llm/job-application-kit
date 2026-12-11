// Workday 招聘接口（POST /wday/cxs/<tenant>/<site>/jobs）返回的样子，照 2026-12-10 在插件里实测的回复做的。
// 字段名、facet 结构、「Posted N Days Ago」写法和真回复一样；岗位名、岗位号、facet id、数量全是编的。
// 接口返回里只有岗位信息，没有招聘人等个人信息。

export interface FakePosting { title: string; externalPath: string; locationsText: string; postedOn: string; bulletFields: string[] }

let n = 0;
export const posting = (title: string, locationsText: string, postedOn: string): FakePosting => {
  const id = `JR9${String(++n).padStart(6, '0')}`;
  const city = locationsText.replace(/[^A-Za-z]+/g, '-');
  return { title, externalPath: `/job/${city}/${title.replace(/[^A-Za-z]+/g, '-')}_${id}`, locationsText, postedOn, bulletFields: [id] };
};

const value = (descriptor: string, id: string, count: number) => ({ descriptor, id, count });

/** 像 NVIDIA：按国家筛（locationHierarchy1），员工类型里实习单独一项，但岗位本身也标 Full time */
export const nvidiaLike = {
  discovery: {
    total: 2400,
    jobPostings: [posting('Fixture Engineer', 'US, CA, Santa Clara', 'Posted Today')],
    facets: [
      { facetParameter: 'workerSubType', descriptor: 'Worker Sub Type', values: [
        value('Regular Employee', 'sub-regular', 1200), value('Intern (Fixed Term)', 'sub-intern', 300),
        value('New College Graduate', 'sub-ncg', 80), value('Management', 'sub-mgmt', 60), value('Regular Employee (Fixed Term)', 'sub-regular-fixed', 9),
      ] },
      { facetParameter: 'locationMainGroup', values: [
        { facetParameter: 'locationHierarchy1', descriptor: 'Locations', values: [
          value('United States', 'loc-us', 1500), value('China', 'loc-cn', 230), value('Taiwan', 'loc-tw', 120), value('Hong Kong', 'loc-hk', 3),
        ] },
      ] },
    ],
    userAuthenticated: false,
  },
  /** 按中国 + 留下的员工类型筛完，按发布时间从新到旧。真接口一页 20 条，这里每页只放几条代表；total 照真的写大一些，才会往后翻 */
  pages: [
    [
      posting('Deep Learning Compiler Engineer', 'China, Shanghai', 'Posted Today'),
      posting('AI Solutions Architect - New College Grad 2027', 'China, Beijing', 'Posted Yesterday'),
      posting('Senior Director, Fixture Software', 'China, Shanghai', 'Posted 2 Days Ago'),
      posting('GPU Performance Intern - 2027', 'China, Shenzhen', 'Posted 3 Days Ago'),
    ],
    [
      posting('LLM Inference Engineer', '2 Locations', 'Posted 6 Days Ago'),
      posting('Developer Relations Manager', 'China, Remote', 'Posted 14 Days Ago'),
      posting('Head of Fixture Partnerships', 'China, Beijing', 'Posted 9 Days Ago'),
      posting('System Software Engineer', 'China, Shanghai', 'Posted 15 Days Ago'),
    ],
    [
      posting('Never Requested Engineer', 'China, Shanghai', 'Posted 30+ Days Ago'),
    ],
  ],
  total: 45,
};

/** 像 Intel：没有国家这一项，只有地点（PRC, 城市 / Virtual China） */
export const intelLike = {
  discovery: {
    total: 900,
    jobPostings: [posting('Fixture Engineer', 'US, Oregon, Hillsboro', 'Posted Today')],
    facets: [
      { facetParameter: 'workerSubType', descriptor: 'Worker Sub Type', values: [
        value('Regular', 'i-regular', 700), value('Student / Intern (Fixed Term)', 'i-student', 90), value('Intel Contract Employee (Fixed Term)', 'i-contract', 10),
      ] },
      { facetParameter: 'locationMainGroup', values: [
        { facetParameter: 'locations', descriptor: 'Locations', values: [
          value('PRC, Shanghai', 'i-sh', 30), value('Taiwan, Hsinchu', 'i-hc', 20), value('PRC, Chengdu', 'i-cd', 10),
          value('Virtual China', 'i-vc', 2), value('Malaysia, Penang', 'i-pg', 40),
        ] },
      ] },
    ],
    userAuthenticated: false,
  },
  pages: [
    [
      posting('AI Software Engineer', 'PRC, Shanghai', 'Posted Today'),
      posting('Vice President, Fixture Sales', 'PRC, Shanghai', 'Posted Today'),
      posting('Substrate Quality Engineer', 'Virtual China', 'Posted 2 Days Ago'),
      posting('Cloud Solutions Engineer', 'Taiwan, Hsinchu', 'Posted 3 Days Ago'),
      posting('Compiler Engineer', 'PRC, Chengdu', 'Posted 30+ Days Ago'),
    ],
  ],
  total: 5,
};
