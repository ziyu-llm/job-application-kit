// 用户自己写的开放题：网申框怎么对上主题、语言和题目。
import { describe, expect, it } from 'vitest';
import { suggestFill, thoughtLabel, type FocusedField, type Profile, type ProfileThought } from '../../src/contracts';

const thought = (id: string, topic: ProfileThought['topic'], lang: 'zh' | 'en' = 'zh', title = ''): ProfileThought => ({ id, topic, lang, title, text: `虚构答案 ${id}` });
const thoughts = [
  thought('self', 'self_evaluation'), thought('self-en', 'self_evaluation', 'en'), thought('why', 'why_ai', 'zh', '为什么做 AI'),
  thought('career', 'career_direction'), thought('strength', 'strength'), thought('hard', 'other', 'zh', '请描述一次你克服困难的经历'),
];
const profile: Profile = { resumes: {}, fields: [], deepNotes: [], thoughts };
const field = (label: string, tag: FocusedField['tag'] = 'textarea'): FocusedField => ({ fieldToken: 't', url: '', label, placeholder: '', name: '', tag, inputType: null, maxLength: null, options: null });
const ids = (label: string, lang: 'zh' | 'en' = 'zh', tag?: FocusedField['tag']) => suggestFill(field(label, tag), { profile, lang }).map(c => c.refId);

describe('开放题对框', () => {
  it.each([
    ['自我评价', 'self'], ['自我评价（200 字以内）', 'self'], ['请做一下自我介绍', 'self'], ['求职动机', 'why'], ['你为什么选择 AI 行业？', 'why'],
    ['未来 3 年的职业规划', 'career'], ['你的个人优势是什么？', 'strength'], ['请描述一次你克服困难的经历。', 'hard'],
  ])('「%s」→ %s', (label, id) => expect(ids(label)).toEqual([id]));
  it('英文投递用英文答案；没有英文版就拿中文的并标出来', () => {
    expect(ids('Tell us about yourself', 'en')).toEqual(['self-en']);
    expect(suggestFill(field('What are your career goals?'), { profile, lang: 'en' })).toMatchObject([{ refId: 'career', otherLang: 'zh' }]);
  });
  it('无关的框和下拉框不推荐', () => {
    for (const label of ['姓名', '其他', '其他说明', '项目描述', 'Email', '']) expect(ids(label)).toEqual([]);
    expect(ids('自我评价', 'zh', 'select')).toEqual([]);
  });
  it('题目写在输入框的提示里、标签只是「补充问题」，也认得出来', () => {
    expect(suggestFill({ ...field('补充问题'), placeholder: '请描述一次你克服困难的经历' }, { profile, lang: 'zh' }).map(c => c.refId)).toEqual(['hard']);
  });
  it('没写答案的不推荐', () => {
    expect(suggestFill(field('自我评价'), { profile: { ...profile, thoughts: [{ ...thoughts[0]!, text: ' ' }] }, lang: 'zh' })).toEqual([]);
  });
  it('名字：旧标题保留，「其他」用题目', () => {
    expect(thoughts.map(thoughtLabel)).toEqual(['自我评价', '自我评价', '求职动机 · 为什么做 AI', '职业规划', '个人优势', '请描述一次你克服困难的经历']);
  });
});
