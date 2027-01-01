import type { InspectorFillSnapshot, InspectorPaintCallbacks, InspectorPaintRowUi } from '../../features/inspector-fill/presentation-types';
import { InspectorFillHeader, isolateInspectorPaintButtonKey } from '../molecules/InspectorFillHeader';
import { InspectorPaintRow } from '../molecules/InspectorPaintRow';
import { InspectorPaintIcon } from '../atoms/InspectorPaintSwatch';

export interface InspectorFillSectionProps {
  readonly snapshot: InspectorFillSnapshot;
  readonly callbacks: InspectorPaintCallbacks;
  readonly open?: boolean;
  readonly rowUi?: Readonly<Record<number, InspectorPaintRowUi>>;
  readonly bodyId?: string;
}
/** Unmounted presentation only. Its future scoped owner supplies drafts and
 * disclosure; shared picker/autocomplete portals mount outside this section. */
export function InspectorFillSection({ snapshot, callbacks, open, rowUi = {}, bodyId = 'design-section-body-fill' }: InspectorFillSectionProps) {
  if (!snapshot.visible || !snapshot.disclosure) return null;
  const disclosure = snapshot.disclosure;
  const expanded = !disclosure.forceClosed && (disclosure.fixedOpen || (open ?? disclosure.defaultOpen));
  const Heading = disclosure.semanticHeading ? 'h2' : 'span';
  const heading = <Heading className="design-section-heading"><span className="design-section-title">{snapshot.title}</span></Heading>;
  const style = snapshot.style, exported = snapshot.exportVisibility;
  return <section className={`design-section${snapshot.kind === 'style' ? ' design-effects-section--consumed-style design-fill-section--consumed-style' : snapshot.kind === 'mixed' ? ' design-fill-section--mixed' : ''}`}
    data-design-section="fill" data-inspector-fill="react" data-open={String(expanded)}>
    <div className="design-section-toggle">
      {disclosure.fixedOpen ? <div className="design-section-toggle-button">{heading}</div> :
        <button className="design-section-toggle-button" type="button" data-inspector-fill-action="disclosure"
          data-design-readonly-allowed={!disclosure.forceClosed || undefined}
          aria-expanded={expanded} aria-controls={bodyId} onKeyDown={isolateInspectorPaintButtonKey}
          onClick={event => { if (!disclosure.forceClosed) callbacks.command({ kind: 'disclosure', open: !expanded }, event); }}>
          <span className="design-section-leading-caret" aria-hidden="true"><InspectorPaintIcon name="caretDown" /></span>{heading}
        </button>}
      <span className="design-section-trailing">{snapshot.header && <InspectorFillHeader header={snapshot.header} callbacks={callbacks} />}</span>
    </div>
    <div className="design-section-body" id={bodyId}>
      {snapshot.kind === 'mixed' ? <div className="design-typography-mixed-helper">{snapshot.replacementText}</div> : style ?
        <div className="design-effect-consumed-style-row design-fill-consumed-style-row">
          <button className={`design-effect-consumed-style-title design-fill-consumed-style-title${style.libraryOpen ? ' is-open' : ''}`} type="button"
            title={style.name} aria-label={style.name} data-inspector-fill-action="open-library" aria-haspopup="dialog" aria-expanded={style.libraryOpen}
            data-design-readonly-allowed={style.openLibrary || undefined}
            disabled={!style.openLibrary} onKeyDown={isolateInspectorPaintButtonKey}
            onClick={event => { if (style.openLibrary) callbacks.command({ kind: 'open-library', collection: 'fills' }, event); }}>
            <span className="design-fill-consumed-style-swatch" style={{ background: style.background }} aria-hidden="true" />
            <span className="design-effect-consumed-style-name">{style.name}</span>
          </button>
          <button className="design-effect-consumed-style-action design-effect-consumed-style-remove" type="button" title="Remove" aria-label="Remove"
            data-inspector-fill-action="remove-style" disabled={!style.remove} onKeyDown={isolateInspectorPaintButtonKey}
            onClick={event => { if (style.remove) callbacks.command({ kind: 'remove-style', collection: 'fills' }, event); }}><InspectorPaintIcon name="minus" /></button>
        </div> : <div className="design-fill">
          {snapshot.rows.map(row => <InspectorPaintRow key={`${row.collection}:${row.sourceIndex}`} row={row} ui={rowUi[row.sourceIndex]} callbacks={callbacks} />)}
          {exported && <label className="design-fill-export-visibility" title={exported.title}>
            <input className="design-fill-export-visibility-input" type="checkbox" aria-label={exported.label} data-inspector-fill-action="export-visibility"
              checked={exported.checked} disabled={!exported.enabled} onKeyDown={isolateInspectorPaintButtonKey}
              onChange={event => { if (exported.enabled) callbacks.command({ kind: 'export-visibility', checked: event.currentTarget.checked }); }} />
            <span className={`design-fill-export-visibility-control${exported.checked ? ' is-checked' : ''}`} aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M5.00012 8.5L7.5 11L11.5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </span><span className="design-fill-export-visibility-label">{exported.label}</span>
          </label>}
        </div>}
    </div>
  </section>;
}
