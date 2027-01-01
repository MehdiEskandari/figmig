import type { SelectionColorRowSnapshot } from '../../features/selection-colors/presentation-types';

export function SelectionColorSwatch({ row }: { row: SelectionColorRowSnapshot }) {
  return row.binding === 'style' && !row.fallback
    ? <span className="design-selection-color-style-swatch" role="img" aria-label={row.label} style={{ background: row.swatch.background }} />
    : <span className="design-selection-color-swatch" aria-hidden="true" style={{ background: row.swatch.background, opacity: row.swatch.opacity }} />;
}

export function SelectionColorSelectIcon() {
  return <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12m0 1a7 7 0 1 0 0-14 7 7 0 0 0 0 14m0-4a3 3 0 1 0 0-6 3 3 0 0 0 0 6m0 1a4 4 0 1 0 0-8 4 4 0 0 0 0 8m1-4a1 1 0 1 1-2 0 1 1 0 0 1 2 0" clipRule="evenodd" /></svg>;
}
