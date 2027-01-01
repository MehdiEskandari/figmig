import type { InspectorFillHeaderSnapshot, InspectorPaintCallbacks, InspectorPaintRowUi } from '../../../inspector-fill/presentation-types';
import { InspectorPaintRow } from '../../../../components/molecules/InspectorPaintRow';
import { InspectorFillHeader, isolateInspectorPaintButtonKey } from '../../../../components/molecules/InspectorFillHeader';
import { InspectorPaintIcon } from '../../../../components/atoms/InspectorPaintSwatch';
import type { StrokeChoiceId, StrokeCommand, StrokeSnapshot, StrokeUi } from '../../types';
import type { StrokeEdit } from '../../store';
import { StrokeField } from '../atoms/StrokeField';
import type { StrokeFieldCallbacks } from '../atoms/StrokeField';
import { StrokeChoice } from '../atoms/StrokeChoice';
import { StrokeIcon } from '../atoms/StrokeIcon';

/** One section organism; the scoped host owns gestures and floating controls. */
export function InspectorStroke({ snapshot, header, ui, edit, fields, paints, paintUi, command, changeUi }: {
  snapshot: StrokeSnapshot | null; header: InspectorFillHeaderSnapshot | null; ui: StrokeUi; edit: StrokeEdit | null;
  fields: StrokeFieldCallbacks; paints: InspectorPaintCallbacks; paintUi?: Readonly<Record<number, InspectorPaintRowUi>>;
  command(command: StrokeCommand): void; changeUi(patch: Partial<StrokeUi>): void;
}) {
  if (!snapshot?.visible) return null;
  const open = snapshot.disclosure?.fixedOpen || (ui.open ?? snapshot.disclosure?.defaultOpen ?? true);
  const changeMenu = (menu: StrokeChoiceId | null) => changeUi({ menu });
  const weight = snapshot.fields.find(field => field.id === 'strokeWeight');
  const align = snapshot.choices.find(choice => choice.id === 'set-stroke-align');
  const heading = <h2 className="design-section-heading"><span className="design-section-title">{snapshot.title}</span></h2>;
  return <section className="design-section" data-design-section="stroke" data-inspector-stroke="true" data-open={String(open)}>
    <div className="design-section-toggle">
      {snapshot.disclosure?.fixedOpen ? <div className="design-section-toggle-button">{heading}</div> :
        <button className="design-section-toggle-button" type="button" aria-expanded={open} aria-controls="design-section-body-stroke"
          data-design-readonly-allowed="true" onKeyDown={isolateInspectorPaintButtonKey} onClick={() => changeUi({ open: !open })}>
          <span className="design-section-leading-caret" aria-hidden="true"><InspectorPaintIcon name="caretDown" /></span>{heading}
        </button>}
      <span className="design-section-trailing">{header && <InspectorFillHeader header={header} collection="strokes" callbacks={paints} />}</span>
    </div>
    <div className="design-section-body" id="design-section-body-stroke"><div className="design-stroke-panel">
      <div className="design-fill">{snapshot.emptyLabel && <div className="design-paint-empty">{snapshot.emptyLabel}</div>}
        {snapshot.rows.map(row => <InspectorPaintRow key={`${row.collection}:${row.sourceIndex}`} row={row} ui={paintUi?.[row.sourceIndex]} callbacks={paints} />)}
      </div>
      {weight && <div className="design-stroke-controls-row">
        {align && <div className="design-stroke-labeled-control"><span className="design-stroke-control-label">Position</span>
          <StrokeChoice choice={align} command={command} menu={ui.menu} changeMenu={changeMenu} compact active={!ui.settingsOpen} />
        </div>}
        <div className="design-stroke-labeled-control"><span className="design-stroke-control-label">Weight</span>
          <StrokeField field={weight} edit={edit} callbacks={fields} compact />
        </div>
        {snapshot.settings && <button className={`design-stroke-icon-button${ui.settingsOpen ? ' is-open' : ''}`} type="button" aria-label="Stroke settings"
          title="Advanced stroke settings" aria-haspopup="dialog" aria-expanded={ui.settingsOpen} data-design-readonly-allowed="true"
          onKeyDown={isolateInspectorPaintButtonKey} disabled={!snapshot.settings.enabled} onClick={() => changeUi({ settingsOpen: !ui.settingsOpen, menu: null })}>
          <StrokeIcon name="strokeAdvanced" />
        </button>}
        {snapshot.individual && <StrokeChoice choice={snapshot.individual} command={command} menu={ui.menu} changeMenu={changeMenu} iconOnly active={!ui.settingsOpen} />}
      </div>}
      {snapshot.fields.length > 1 && <div className="design-stroke-side-fields">{snapshot.fields.filter(field => field.id !== 'strokeWeight').map(field =>
        <StrokeField key={field.id} field={field} edit={edit} callbacks={fields} compact />)}</div>}
      {snapshot.endpoints && <div className={snapshot.endpoints.controls.length === 1 ? 'design-stroke-active-endpoint-row' : 'design-stroke-endpoints-row'}>
        {snapshot.endpoints.controls.map(choice => <StrokeChoice key={choice.id} choice={choice} command={command} menu={ui.menu} changeMenu={changeMenu} compact active={!ui.settingsOpen} />)}
        {snapshot.endpoints.swap && <button className="design-stroke-icon-button" type="button" aria-label="Swap start and end points" disabled={!snapshot.endpoints.enabled}
          onKeyDown={isolateInspectorPaintButtonKey} onClick={() => command({ kind: 'swap-endpoints' })}><StrokeIcon name="strokeSwapEndpoints" /></button>}
      </div>}
    </div></div>
  </section>;
}
