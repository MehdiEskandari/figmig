import type { PageMenu, PageSnapshot } from '../../features/inspector-page/types';
import { InspectorPaintIcon } from '../atoms/InspectorPaintSwatch';
import { isolateInspectorButtonKey } from '../../features/inspector-frame/policy';

export function InspectorPageModeRows({ snapshot, menu, open, remove }: {
  snapshot: PageSnapshot; menu: PageMenu | null; open(collectionId: string, anchor: HTMLElement): void; remove(collectionId: string): void;
}) {
  if (!snapshot.rows.length) return null;
  return <div className="design-appearance-variable-mode-rows design-page-variable-mode-rows">
    {snapshot.rows.map(row => <fieldset key={row.collectionId} className="design-appearance-variable-mode-row design-page-variable-mode-row">
      <span className="design-appearance-variable-mode-label" data-testid="variableModeEntry" title={row.name}>{row.name}</span>
      <button className="design-appearance-variable-mode-select" type="button" role="combobox" title={row.label} aria-label={row.label || 'Variable mode'}
        aria-haspopup="listbox" aria-expanded={menu?.kind === 'modes' && menu.collectionId === row.collectionId}
        data-design-menu-trigger={`page-variable-mode:${row.collectionId}`} data-design-menu-source="page-variable-row" data-design-variable-set-id={row.collectionId}
        onKeyDown={isolateInspectorButtonKey} onClick={event => { event.stopPropagation();open(row.collectionId, event.currentTarget); }}>
        <span>{row.label}</span><InspectorPaintIcon name="caretDown" />
      </button>
      <button className="design-appearance-variable-mode-remove" type="button" aria-label="Remove" title="Remove"
        data-design-page-variable-remove={row.collectionId} disabled={!snapshot.editable} onKeyDown={isolateInspectorButtonKey}
        onClick={event => { event.stopPropagation();remove(row.collectionId); }}><InspectorPaintIcon name="minus" /></button>
    </fieldset>)}
  </div>;
}
