import type { CSSProperties } from 'react';
import type { PageStyleRow } from '../../features/inspector-page/catalog-types';
import { InspectorAppearanceIcon } from './InspectorAppearanceIcon';
import { isolateInspectorButtonKey } from '../../features/inspector-frame/policy';

/** Static geometry carried over from the native Page catalog. */
export function InspectorPageStyleIcon({ row, expanded, toggle }: {
  row: PageStyleRow; expanded: boolean; toggle(): void;
}) {
  if (row.folderKey) return <button className={`design-page-style-leading design-page-style-leading--chevron${expanded ? ' is-expanded' : ''}`}
    type="button" aria-label="Toggle folder" aria-expanded={expanded} data-design-page-style-toggle={row.folderKey}
    onKeyDown={isolateInspectorButtonKey} onClick={event => { event.stopPropagation();toggle(); }}><InspectorAppearanceIcon name="caretRight" /></button>;
  if (row.kind === 'text') return <span className="design-page-style-leading design-page-style-leading--text" aria-hidden="true">T</span>;
  if (row.kind === 'effect') return <span className="design-page-style-leading design-page-style-leading--standard design-page-style-leading--effect" aria-hidden="true">
    <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="var(--fpl-icon-color, var(--color-icon, currentColor))" d="M16.204 6.01A2 2 0 0 1 18 8v8l-.01.204a2 2 0 0 1-1.786 1.785L16 18H8l-.204-.01a2 2 0 0 1-1.785-1.786L6 16V8a2 2 0 0 1 1.796-1.99L8 6h8zM8 7a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1z" />
      <path fill="var(--fpl-icon-color-3, var(--color-icon-tertiary, rgba(255, 255, 255, 0.34)))" d={row.effectKind === 'bottom'
        ? 'M18 19a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-3a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2z'
        : 'M19 6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-3a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2z'} />
    </svg>
  </span>;
  if (row.kind === 'grid') return <span className="design-page-style-leading design-page-style-leading--standard design-page-style-leading--grid" aria-hidden="true">
    <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="var(--fpl-icon-color, var(--color-icon, currentColor))" fillRule="evenodd" d="M7.5 6a.5.5 0 0 1 .5.5V7h3v-.5a.5.5 0 0 1 1 0V7h3v-.5a.5.5 0 0 1 1 0V7h.5a.5.5 0 0 1 0 1H16v7h.5a.5.5 0 0 1 0 1H16v.5a.5.5 0 0 1-1 0V16h-3v.5a.5.5 0 0 1-1 0V16H8v.5a.5.5 0 0 1-1 0V16h-.5a.5.5 0 0 1 0-1H7V8h-.5a.5.5 0 0 1 0-1H7v-.5a.5.5 0 0 1 .5-.5m.5 9h3V8H8zm4 0h3V8h-3z" clipRule="evenodd" /></svg>
  </span>;
  return <span className="design-page-style-leading design-page-style-leading--color" style={{ '--style-swatch': row.swatch || '#ff5c87' } as CSSProperties} aria-hidden="true" />;
}
