import type { KeyboardEvent } from 'react';
import type { InspectorFillHeaderSnapshot, InspectorPaintCallbacks, InspectorPaintCollection } from '../../features/inspector-fill/presentation-types';
import { InspectorPaintIcon } from '../atoms/InspectorPaintSwatch';

/** Keep native button activation, while preventing the canvas from also acting. */
export function isolateInspectorPaintButtonKey(event: KeyboardEvent<HTMLElement>) {
  if (!event.nativeEvent.isComposing && !event.metaKey && !event.ctrlKey && (event.key === 'Enter' || event.key === ' ')) event.stopPropagation();
}
export function InspectorFillHeader({ header, collection = 'fills', callbacks }: {
  header: InspectorFillHeaderSnapshot; collection?: InspectorPaintCollection; callbacks: InspectorPaintCallbacks;
}) {
  return <span className="design-section-actions"><span className="design-fill-header-icons">
    <button className={`design-fill-header-action${header.libraryOpen ? ' is-open' : ''}`} type="button"
      title={header.applyLabel === 'Style' ? 'Style' : 'Apply styles and variables'} aria-label={header.applyLabel}
      data-inspector-fill-action="open-library" aria-haspopup="dialog" aria-expanded={header.libraryOpen}
      data-design-readonly-allowed={header.openLibrary || undefined}
      disabled={!header.openLibrary} onKeyDown={isolateInspectorPaintButtonKey}
      onClick={event => { if (header.openLibrary) callbacks.command({ kind: 'open-library', collection }, event); }}>
      <InspectorPaintIcon name="fillStylesVariables" />
    </button>
    <button className="design-fill-header-action" type="button" title={header.addLabel} aria-label={header.addLabel}
      data-inspector-fill-action="add" disabled={!header.add} onKeyDown={isolateInspectorPaintButtonKey}
      onClick={event => { if (header.add) callbacks.command({ kind: 'add', collection, mode: header.addMode }, event); }}>
      <InspectorPaintIcon name="plus" />
    </button>
  </span></span>;
}
