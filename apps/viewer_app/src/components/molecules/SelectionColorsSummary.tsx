import type { SelectionColorsSnapshot } from '../../features/selection-colors/presentation-types';

export function SelectionColorsSummary({ summary }: { summary: SelectionColorsSnapshot['summary'] }) {
  if (!summary) return null;
  return <span className="design-selection-colors-summary" title={summary.title ?? undefined}>
    {summary.backgrounds.map((background, index) => <span key={index} className="design-selection-colors-summary-swatch" style={{ background }} />)}
    {summary.moreCount > 0 && <span className="design-selection-colors-summary-more">+{summary.moreCount}</span>}
  </span>;
}
