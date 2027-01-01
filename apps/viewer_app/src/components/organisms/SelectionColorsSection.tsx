import type { SelectionColorRowUi, SelectionColorsCallbacks, SelectionColorsSnapshot } from '../../features/selection-colors/presentation-types';
import { SelectionColorRow } from '../molecules/SelectionColorRow';
import { SelectionColorsSummary } from '../molecules/SelectionColorsSummary';
import { InspectorPaintIcon } from '../atoms/InspectorPaintSwatch';
import { isolateInspectorPaintButtonKey } from '../molecules/InspectorFillHeader';

export function SelectionColorsSection({ snapshot, callbacks, open, rowUi = {} }: {
  snapshot: SelectionColorsSnapshot; callbacks: SelectionColorsCallbacks; open?: boolean;
  rowUi?: Readonly<Record<string, SelectionColorRowUi>>;
}) {
  const body = <div className={`design-selection-colors-list${snapshot.connector ? ' design-selection-colors-list--editable-opacity' : ''}`}>
    {snapshot.rows.map(row => <SelectionColorRow key={row.id} row={row} ui={rowUi[row.id]} callbacks={callbacks} />)}
  </div>;
  if (snapshot.utility) return <section className="design-inspector-utility-section" data-design-section="selectionColors" data-inspector-selection-colors="react">
    <div className="design-inspector-utility-title-row"><span className="design-inspector-utility-title">{snapshot.title}</span></div>
    <div className="design-inspector-utility-body">{body}</div>
  </section>;
  const disclosure = snapshot.disclosure, expanded = disclosure.fixedOpen || (open ?? disclosure.defaultOpen);
  const Heading = disclosure.semanticHeading ? 'h2' : 'span';
  const heading = <Heading className="design-section-heading"><span className="design-section-title">{snapshot.title}</span></Heading>;
  const summary = <SelectionColorsSummary summary={snapshot.summary} />;
  return <section className={`design-section design-selection-colors-section${snapshot.connector ? ' design-selection-colors-section--connector' : ''}`}
    data-design-section="selectionColors" data-inspector-selection-colors="react" data-open={String(expanded)}>
    <div className="design-section-toggle">
      {disclosure.fixedOpen ? <div className="design-section-toggle-button">{heading}{disclosure.headerActionsInsideToggle && summary}</div>
        : <button className="design-section-toggle-button" type="button" aria-expanded={expanded} aria-controls="design-section-body-selectionColors"
          data-inspector-selection-colors-action="disclosure" data-section-id="selectionColors" onKeyDown={isolateInspectorPaintButtonKey} onClick={() => callbacks.disclose(!expanded)}>
          <span className="design-section-leading-caret" aria-hidden="true"><InspectorPaintIcon name="caretDown" /></span>{heading}{disclosure.headerActionsInsideToggle && summary}
        </button>}
      <span className="design-section-trailing">{!disclosure.headerActionsInsideToggle && summary}</span>
    </div>
    <div className="design-section-body" id="design-section-body-selectionColors">{body}</div>
  </section>;
}
