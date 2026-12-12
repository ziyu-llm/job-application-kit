import { describe, expect, it } from 'vitest';
import { textLang } from '../../src/contracts';
import { detectSelectionLang } from '../../src/page';

const MIXED = '岗位职责\n开发 TypeScript Kubernetes PostgreSQL 服务\n任职要求\n熟悉 Elasticsearch Prometheus Grafana';

describe('文字是中文还是英文', () => {
  it('中文岗位描述里夹着长的英文技术名：从「新岗位」收、从网页收都是中文', () => {
    expect(textLang(MIXED)).toBe('zh');
    expect(detectSelectionLang(MIXED, {} as Document).lang).toBe('zh');
  });
  it('英文里夹一两个汉字、什么字都没有：英文', () => {
    expect(textLang('We are hiring an engineer in Shanghai 上海 to build reliable data systems for our team')).toBe('en');
    expect(textLang(' 123 ')).toBe('en');
  });
});
