import { MATCH_DIMENSION_LABELS, sortDimensions, type DimensionScore } from '../contracts';

/** 匹配度的四项分数，一项一条 */
export const Dims = ({ dimensions }: { dimensions: DimensionScore[] }) => <div className="dm">{sortDimensions(dimensions).map(({ dimension, score }) => {
  const label = MATCH_DIMENSION_LABELS[dimension].zh;
  return [<span key={dimension}>{label}</span>,
    <i key={`${dimension}-bar`} role="meter" aria-label={label} aria-valuenow={score} aria-valuemin={0} aria-valuemax={100}><b style={{ width: `${score}%` }} /></i>,
    <em key={`${dimension}-score`} className="n">{score}</em>];
})}</div>;
