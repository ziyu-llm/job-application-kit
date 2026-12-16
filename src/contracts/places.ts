// 自动填写用的地点、区号、来源对照表。管理页的下拉选项也从这里来，存的是中文，填进英文表时换成对应的英文。

/** 国家和地区：第一个是管理页上显示的，后面是网申表里见过的写法 */
const COUNTRIES: readonly (readonly [label: string, dial: string, ...names: string[]])[] = [
  ['中国大陆', '86', '中国', 'china', 'mainland china', 'china mainland', "people's republic of china", 'prc', 'cn', 'chn', "people's republic of china"],
  ['中国香港', '852', '香港', 'hong kong', 'hong kong sar', 'hong kong sar china', 'hong kong, china', 'china, hong kong'],
  ['中国澳门', '853', '澳门', 'macau', 'macao', 'macao sar china'],
  ['中国台湾', '886', '台湾', 'taiwan', 'taiwan, china'],
  ['美国', '1', 'united states', 'united states of america', 'usa', 'us', 'u.s.', 'u.s.a.'],
  ['加拿大', '1', 'canada'],
  ['英国', '44', 'united kingdom', 'uk', 'great britain'],
  ['新加坡', '65', 'singapore'],
  ['日本', '81', 'japan'],
  ['韩国', '82', 'south korea', 'korea, republic of', 'republic of korea'],
  ['澳大利亚', '61', 'australia'],
  ['德国', '49', 'germany'],
  ['法国', '33', 'france'],
  ['荷兰', '31', 'netherlands'],
  ['瑞士', '41', 'switzerland'],
  ['爱尔兰', '353', 'ireland'],
];
export const COUNTRY_OPTIONS: readonly string[] = COUNTRIES.map(([label]) => label);
const tidy = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();
/** 认出是哪个国家，返回管理页上的写法；认不出返回 null */
export function countryOf(text: string): string | null {
  const t = tidy(text);
  return COUNTRIES.find(([label, , ...names]) => label === t || names.includes(t))?.[0] ?? null;
}
export const countryEnglish = (label: string) => { const row = COUNTRIES.find(([l]) => l === label); const name = row?.slice(2).find((n) => /^[a-z ]+$/.test(n)); return name ? name.replace(/\b[a-z]/g, (c) => c.toUpperCase()) : null; };

const DIALS = [...new Set([...COUNTRIES.map(([, d]) => d), '91', '971'])].sort((a, b) => b.length - a.length);
const DIAL_CODE = new RegExp(`^\\(?(?:\\+|00)\\s*(${DIALS.join('|')})\\)?[\\s-]*`);
export interface Phone { code: string | null; local: string | null }
/** 拆开区号和号码。写了区号却认不出到哪里为止时，local 是 null */
export function splitPhone(value: string, country: string | null): Phone {
  const text = value.normalize('NFKC').trim(); const found = text.match(DIAL_CODE);
  const rest = found ? text.slice(found[0].length) : text;
  if (/^(\+|00|\(\+)/.test(rest)) return { code: null, local: null };
  const local = rest.replace(/\D/g, '') || null;
  // 13105550100 也可能是美国号码前面带了 1，所以没写区号时要现居中国才算
  return { code: found?.[1] ?? (country === '中国大陆' && local && isChinaMobile(local) ? '86' : null), local };
}
export const isChinaMobile = (local: string) => /^1[3-9]\d{9}$/.test(local);
/** 「China (+86)」「+86」这种选项 */
export function hasDial(option: string, code: string): boolean {
  return new RegExp(`\\+\\s?${code}(?!\\d)`).test(option);
}
export const optionCountry = (option: string) => countryOf(option.replace(/\(?\+[\d\s-]+\)?/g, '').trim());

export const JOB_SOURCE_OPTIONS = ['公司官网', 'LinkedIn', 'BOSS 直聘', '牛客', '实习僧', '小红书', '招聘网站', '朋友或校友', '学校就业中心'] as const;
/** groups：有的表分两层，先选大类再选具体的（Workday），大类叫什么 */
const SOURCES: Record<string, { text: string; zh: string; match: RegExp; groups: RegExp[] }> = {
  公司官网: { text: 'Company Website', zh: '公司官网', match: /website|careers? (site|page|website)|官网/i, groups: [/website|career site|官网/i] },
  LinkedIn: { text: 'LinkedIn', zh: 'LinkedIn', match: /linked\s?in|领英/i, groups: [/social/i, /job ?board/i] },
  'BOSS 直聘': { text: 'BOSS Zhipin', zh: 'BOSS 直聘', match: /boss/i, groups: [/job ?board|招聘(网站|平台)/i] },
  牛客: { text: 'Nowcoder', zh: '牛客', match: /牛客|nowcoder/i, groups: [/job ?board|招聘(网站|平台)/i] },
  实习僧: { text: 'Shixiseng', zh: '实习僧', match: /实习僧|shixiseng/i, groups: [/job ?board|招聘(网站|平台)/i] },
  小红书: { text: 'RedNote', zh: '小红书', match: /小红书|rednote|xiaohongshu/i, groups: [/social|社交/i] },
  招聘网站: { text: 'Job Board', zh: '招聘网站', match: /job ?(board|site)s?|招聘(网站|平台)/i, groups: [] },
  朋友或校友: { text: 'Friend', zh: '朋友或校友', match: /\bfriend|alumni|朋友|校友/i, groups: [/referral|friend/i] },
  学校就业中心: { text: 'University', zh: '学校就业中心', match: /universit|campus|career (center|centre|services)|校园|学校|就业/i, groups: [] },
};
export const jobSource = (value: string) => SOURCES[value] ?? { text: value, zh: value, match: /$^/, groups: [] };
export const WORKED_BEFORE_OPTIONS = ['没有', '有'] as const;
export const TRANSFER_OPTIONS = ['接受', '不接受'] as const;
export const US_WORK_AUTH_OPTIONS = ['有', '没有'] as const;
export const SPONSORSHIP_OPTIONS = ['需要', '不需要'] as const;
export const RELOCATE_OPTIONS = ['愿意', '不愿意'] as const;
/** 外语掌握程度。括号里是欧标等级，有的表用它问（A1～C2） */
export const LANGUAGE_LEVEL_OPTIONS = ['一般（B1）', '良好（B2）', '熟练（C1）', '精通（C2）', '母语'] as const;
// 飞书按场合问（入门、日常会话、商务会话、无障碍沟通、母语），拿不准时往低里对
const LEVELS: [own: RegExp, option: RegExp, occasion: RegExp][] = [
  [/^一般/, /^(一般|基础|入门|初级)|^B1/i, /^日常(会话|沟通|交流)/], [/^良好/, /^(良好|中级)|^B2/i, /^日常(会话|沟通|交流)/], [/^熟练/, /^(熟练|流利|高级)|^C1/i, /^商务(会话|沟通|交流)/],
  [/^精通/, /^精通|^C2/i, /^无障碍/], [/^母语/, /母语|native/i, /母语|native/i],
];
/** 选项里哪些算这个程度。options 里按场合问时用场合那套说法 */
export function languageLevel(value: string, options: readonly string[]): string[] {
  const row = LEVELS.find(([own]) => own.test(value)); if (!row) return [];
  const byOccasion = options.some((o) => /^(日常|商务)(会话|沟通|交流)/.test(o.trim()));
  return options.filter((o) => row[byOccasion ? 2 : 1].test(o.trim()));
}

const bareCity = (s: string) => s.trim().replace(/(市|地区|自治州|盟)$/, '');
/** 「江苏南通」「江苏省南通市」「南通市」→ 省和市。只写了城市又不在大城市表里的，认不出省，返回 null */
export function splitChinaPlace(text: string): { province: string; city: string } | null {
  const t = text.normalize('NFKC').replace(/^中国/, '').replace(/[\s,，·\-/]+/g, '');
  const row = PROVINCES.find(([zh]) => t.startsWith(zh));
  if (row) {
    const rest = bareCity(t.slice(row[0].length).replace(/^(省|市|(壮族|回族|维吾尔)?自治区)/, '').replace(/^(.{2,}?市).*$/, '$1'));
    return { province: row[0], city: rest || (/^(北京|上海|天津|重庆)$/.test(row[0]) ? row[0] : '') };
  }
  const city = bareCity(t); const of = CHINA_CITIES[city];
  return of ? { province: provinceOf(of)![0], city } : null;
}
/** 同一个城市的两种写法：「深圳」「深圳市」「广东·深圳市」 */
export const sameChinaCity = (a: string, b: string) => { const last = (s: string) => bareCity(s.normalize('NFKC').split(/[·\-/\s,，]+/).filter(Boolean).at(-1) ?? ''); return !!last(a) && last(a) === last(b); };

const PROVINCES: readonly (readonly [zh: string, en: string, ...others: string[]])[] = [
  ['北京', 'beijing'], ['上海', 'shanghai'], ['天津', 'tianjin'], ['重庆', 'chongqing'], ['河北', 'hebei'], ['山西', 'shanxi'], ['辽宁', 'liaoning'], ['吉林', 'jilin'], ['黑龙江', 'heilongjiang'],
  ['江苏', 'jiangsu'], ['浙江', 'zhejiang'], ['安徽', 'anhui'], ['福建', 'fujian'], ['江西', 'jiangxi'], ['山东', 'shandong'], ['河南', 'henan'], ['湖北', 'hubei'], ['湖南', 'hunan'], ['广东', 'guangdong'], ['海南', 'hainan'],
  ['四川', 'sichuan'], ['贵州', 'guizhou'], ['云南', 'yunnan'], ['陕西', 'shaanxi'], ['甘肃', 'gansu'], ['青海', 'qinghai'], ['内蒙古', 'inner mongolia', 'nei mongol'], ['广西', 'guangxi'], ['西藏', 'tibet', 'xizang'], ['宁夏', 'ningxia'], ['新疆', 'xinjiang'],
];
/** 认出是中国哪个省，返回 [中文, 英文]；认不出返回 null */
export function provinceOf(text: string): readonly [string, string] | null {
  const t = tidy(text).replace(/(壮族|回族|维吾尔)?自治区$|省$|市$| (province|municipality|shi|sheng)$/g, '');
  const row = PROVINCES.find((names) => names.includes(t));
  return row ? [row[0], row[1].replace(/\b[a-z]/g, (c) => c.toUpperCase())] : null;
}
/** 只写城市名也不会认错的中国大城市，和它在哪个省。重名的（苏州 / 宿州都是 Suzhou）不放进来 */
export const CHINA_CITIES: Readonly<Record<string, string>> = {
  beijing: 'beijing', shanghai: 'shanghai', tianjin: 'tianjin', chongqing: 'chongqing', guangzhou: 'guangdong', shenzhen: 'guangdong', hangzhou: 'zhejiang', ningbo: 'zhejiang', nanjing: 'jiangsu', chengdu: 'sichuan', wuhan: 'hubei',
  "xi'an": 'shaanxi', xian: 'shaanxi', qingdao: 'shandong', dalian: 'liaoning', shenyang: 'liaoning', xiamen: 'fujian', changsha: 'hunan', hefei: 'anhui', zhengzhou: 'henan', harbin: 'heilongjiang',
  北京: 'beijing', 上海: 'shanghai', 天津: 'tianjin', 重庆: 'chongqing', 广州: 'guangdong', 深圳: 'guangdong', 杭州: 'zhejiang', 宁波: 'zhejiang', 南京: 'jiangsu', 苏州: 'jiangsu', 成都: 'sichuan', 武汉: 'hubei', 西安: 'shaanxi', 青岛: 'shandong', 大连: 'liaoning', 沈阳: 'liaoning', 厦门: 'fujian', 长沙: 'hunan', 合肥: 'anhui', 郑州: 'henan', 哈尔滨: 'heilongjiang',
};

const DOUBLE_SURNAMES = /^(欧阳|司马|上官|诸葛|东方|皇甫|尉迟|公孙|慕容|令狐|司徒|夏侯|端木|南宫|长孙|宇文|轩辕)/;
/** 中文姓名拆成姓和名。不是 2～4 个汉字就不拆 */
export function splitChineseName(name: string): { family: string; given: string } | null {
  const n = name.trim(); if (!/^[\u4e00-\u9fff]{2,4}$/.test(n)) return null;
  const long = DOUBLE_SURNAMES.test(n) && n.length > 2; // 四个字又不是复姓的多半是父母双姓，分不清，不拆
  if (n.length === 4 && !long) return null;
  return long ? { family: n.slice(0, 2), given: n.slice(2) } : { family: n[0]!, given: n.slice(1) };
}
