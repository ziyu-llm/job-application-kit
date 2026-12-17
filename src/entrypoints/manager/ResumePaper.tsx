import { Fragment, type ReactNode } from 'react';
import './cv.css';
import { descriptionLines, FIELD_KEYS, FIELD_SECTION_LABELS, fieldSegments, withoutBullet, type ChangeSpot, type DescriptionLine, type Lang, type Profile, type ProfileField } from '../../contracts';

export const RESUME_SECTIONS = Object.keys(FIELD_SECTION_LABELS) as ProfileField['section'][];
export const LONG_FIELDS = new Set(['description', 'courses', 'skills', 'note', 'summary']);
export const SECTION_FIELD_ROWS: Record<ProfileField['section'], readonly (readonly string[])[]> = {
  basic: [['name', 'city'], ['phone', 'email'], ['github', 'website']],
  education: [['school', 'major'], ['degree', 'gpa'], ['start', 'end', 'location'], ['courses'], ['note']],
  experience: [['company', 'title'], ['start', 'end', 'location'], ['description']],
  project: [['name', 'role'], ['start', 'end'], ['link'], ['description']],
  skill: [['skills']], award: [['award']], intro: [['summary']], language: [['name', 'level'], ['score']], link: [['name', 'url']],
};

const AWARD_KEYS: readonly string[] = FIELD_KEYS.award;
export function resumeEntries(profile: Profile, lang: Lang) {
  const visible = profile.fields.filter(field => field.lang === lang || field.lang === 'shared');
  return RESUME_SECTIONS.flatMap(section => {
    const indexes = section === 'award' ? (visible.some(field => field.section === section) ? [0] : [])
      : [...new Set(visible.filter(field => field.section === section).map(field => field.index))].sort((left, right) => left - right);
    return indexes.map(index => {
      const keys = SECTION_FIELD_ROWS[section].flat();
      const fields = visible.filter(field => field.section === section && (section === 'award' || field.index === index))
        .sort((left, right) => section === 'award' ? left.index - right.index || AWARD_KEYS.indexOf(left.key) - AWARD_KEYS.indexOf(right.key) : keys.indexOf(left.key) - keys.indexOf(right.key) || left.index - right.index);
      const value = (key: string) => fields.find(field => field.key === key)?.value ?? '';
      const title = section === 'basic' ? value('name') || FIELD_SECTION_LABELS.basic
        : section === 'education' ? [value('school'), value('degree')].filter(Boolean).join('，') || `教育经历 ${index + 1}`
        : section === 'experience' ? value('company') || `实习经历 ${index + 1}`
        : section === 'project' ? value('name') || `项目经历 ${index + 1}`
        : section === 'language' ? value('name') || value('score') || '语言'
        : section === 'link' ? value('name') || value('url') || '链接'
        : section === 'award' ? `${FIELD_SECTION_LABELS.award} · ${new Set(fields.map(field => field.index)).size} 条` : FIELD_SECTION_LABELS[section];
      return { key: `${section}.${index}`, section, index, title, fields };
    });
  });
}

export type ResumeEntry = ReturnType<typeof resumeEntries>[number];

export function ResumeSections({ entries, renderEntry, renderHeading }: {
  entries: ResumeEntry[];
  renderEntry: (entry: ResumeEntry) => ReactNode;
  renderHeading?: (section: ResumeEntry['section']) => ReactNode;
}) {
  return RESUME_SECTIONS.map(section => {
    const items = entries.filter(item => item.section === section);
    if (!items.length) return null;
    return <section key={section} className={`resume-section resume-${section}`}>
      {section !== 'basic' && <h2>{renderHeading?.(section) ?? FIELD_SECTION_LABELS[section]}</h2>}
      {items.map(item => <Fragment key={item.key}>{renderEntry(item)}</Fragment>)}
    </section>;
  });
}

export function ResumeEntryContent({ entry, renderField = field => <ResumeFieldContent field={field} /> }: {
  entry: ResumeEntry; renderField?: (field: ProfileField) => ReactNode;
}) {
  const titleKey = ({ basic: 'name', education: 'school', experience: 'company', project: 'name', skill: '', award: '', intro: '', language: 'name', link: 'name' })[entry.section];
  const name = entry.fields.find(field => field.key === titleKey && field.value.trim());
  const dates = entry.fields.filter(field => (field.key === 'start' || field.key === 'end') && field.value.trim());
  const details = entry.fields.filter(field => field.key !== titleKey && !dates.includes(field) && field.value.trim());
  const inline = details.filter(field => !LONG_FIELDS.has(field.key) && field.section !== 'award');
  const blocks = details.filter(field => LONG_FIELDS.has(field.key) || field.key === 'award');
  // 颁发单位、时间跟在自己那一项奖后面
  const beside = (award: ProfileField) => award.key === 'award' ? details.filter(field => field.index === award.index && (field.key === 'issuer' || field.key === 'date')) : [];
  return <>
    {(titleKey || dates.length > 0) && <span className="resume-entry-head">
      <strong>{name ? renderField(name) : entry.title}</strong>
      {dates.length > 0 && <span className="resume-dates">{dates.map((field, index) => <Fragment key={field.id}>{index > 0 && ' – '}{renderField(field)}</Fragment>)}</span>}
    </span>}
    {inline.length > 0 && <span className="resume-inline">{inline.map(field => <span key={field.id}>{field.key === 'gpa' ? '绩点 ' : ''}{renderField(field)}</span>)}</span>}
    {blocks.map(field => <span key={field.id} className="resume-prose">{field.key === 'courses' && <small>课程　</small>}{renderField(field)}{beside(field).map(more => <Fragment key={more.id}>，{renderField(more)}</Fragment>)}</span>)}
    {!titleKey && inline.length === 0 && blocks.length === 0 && <span>{entry.title}</span>}
  </>;
}

export function ResumeFieldContent({ field, spots = [], renderChange }: {
  field: ProfileField; spots?: readonly ChangeSpot[]; renderChange?: (id: string, original: string) => ReactNode;
}) {
  function content(start: number, end: number, description: boolean) {
    return fieldSegments(field.value.slice(start, end), spots.filter(spot => spot.start >= start && spot.end <= end)
      .map(spot => ({ ...spot, start: spot.start - start, end: spot.end - start }))).map((segment, index) => {
      if (segment.changeId && renderChange) return <Fragment key={segment.changeId}>{renderChange(segment.changeId, segment.text)}</Fragment>;
      const text = description ? segment.text.split('\n').map((line, index) => index ? withoutBullet(line) : line).join('\n') : segment.text;
      return <Fragment key={index}>{text}</Fragment>;
    });
  }

  if (field.key !== 'description' && field.key !== 'note') return <>{content(0, field.value.length, false)}</>;
  const groups: [DescriptionLine, ...DescriptionLine[]][] = [];
  for (const line of descriptionLines(field.value)) {
    const group = groups.at(-1);
    const previous = group?.at(-1);
    // 跨行修订合成一条，保留第一行的列表样式。
    if (previous && spots.some(spot => spot.start < line.start && spot.end > previous.end)) previous.end = line.end;
    else if (line.bullet && group && previous?.bullet) group.push(line);
    else groups.push([line]);
  }
  return <span className="resume-description">{groups.map(group => {
    const first = group[0];
    if (!first.bullet) return <span className="resume-paragraph" key={first.start}>{content(first.start, first.end, true)}</span>;
    return <span className="resume-bullets" role="list" key={first.start}>
      {group.map(line => <span role="listitem" key={line.start}>{content(line.start, line.end, true)}</span>)}
    </span>;
  })}</span>;
}
