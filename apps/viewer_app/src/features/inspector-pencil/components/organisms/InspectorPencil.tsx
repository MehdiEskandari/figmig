import type { StoreApi } from 'zustand';
import type { PencilState } from '../../store';
import { PencilField } from '../atoms/PencilField';
import { PencilCapIcon } from '../atoms/PencilCapIcon';
import { PencilPaintRow } from '../molecules/PencilPaintRow';
import { PaintEditorIcon } from '../../../paint-editor/components/atoms/PaintEditorIcon';
import { StrokeIcon } from '../../../inspector-stroke/components/atoms/StrokeIcon';

export function InspectorPencil({ store, state }: { store: StoreApi<PencilState>; state: PencilState }) {
  const { snapshot, token } = state;if (!snapshot?.visible || !token) return null;
  return <>
    <section className="design-pencil-tool-section" aria-labelledby="design-pencil-stroke-title" data-editor-inspector-pencil="react">
      <div className="design-pencil-tool-title-row"><h2 id="design-pencil-stroke-title">Stroke</h2><div className="design-pencil-tool-title-actions">
        <button type="button" className={snapshot.libraryOpen ? 'is-open' : undefined} aria-label="Stroke, Apply styles and variables" title="Apply styles and variables"
          aria-haspopup="dialog" aria-expanded={snapshot.libraryOpen} disabled={!snapshot.editable}
          data-design-pencil-styles="true" data-design-menu-trigger="paint-apply-styles-strokes"
          onClick={event => store.getState().openPicker(token, { kind: 'libraries', index: 0 }, event.currentTarget)}><svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M8.5 10a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3m0 1a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5m7-1a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3m0 1a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5M14 15.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0m-1 0a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0M8.5 17a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3m0 1a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5" clipRule="evenodd" /></svg></button>
        <button type="button" aria-label="Add" title="Add" disabled={!snapshot.editable} onClick={() => store.getState().command(token, { kind: 'add' })}><PaintEditorIcon name="plus" /></button>
      </div></div>
      <div className="design-pencil-tool-controls"><div className="design-pencil-paint-grid" role="grid">
        {snapshot.rows.map(row => <PencilPaintRow key={row.index} row={row} multi={snapshot.rows.length > 1} editable={snapshot.editable} store={store} token={token} />)}
      </div><div className="design-pencil-stroke-row">
        <label className="design-pencil-weight-field" aria-label="Stroke weight"><span aria-hidden="true"><StrokeIcon name="strokeWeightField" /></span>
          <PencilField store={store} token={token} target={{ kind: 'setting', field: 'strokeWeight' }} value={snapshot.weight.draft} label="Stroke weight" enabled={snapshot.weight.enabled} /></label>
        <div className="design-pencil-cap-field" role="radiogroup" aria-label="End points"><span className="inspector-visually-hidden">End points</span>
          {([['NONE', 'No end cap'], ['SQUARE', 'End cap square'], ['ROUND', 'End cap round']] as const).map(([value, label]) =>
            <button key={value} type="button" role="radio" aria-label={label} aria-checked={snapshot.cap === value} disabled={!snapshot.editable}
              className={`design-pencil-cap-button${snapshot.cap === value ? ' is-active' : ''}`} onClick={() => store.getState().command(token, { kind: 'cap', value })}><PencilCapIcon cap={value} /></button>)}
        </div>
        <button type="button" className={`design-pencil-advanced-button${state.ui.settingsOpen ? ' is-open' : ''}`} aria-label="Advanced stroke settings" title="Advanced stroke settings"
          aria-haspopup="dialog" aria-expanded={state.ui.settingsOpen} onClick={() => store.getState().changeUi(token, { settingsOpen: !state.ui.settingsOpen, menu: null })}>
          <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M7 11.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0m6 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0m4.5 1.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3" clipRule="evenodd" /></svg>
        </button>
      </div></div>
    </section>
    {!state.tipHidden && <section className="design-pencil-tool-tip">
      <div className="design-pencil-tool-tip-title"><span>Hold Shift to draw straight lines</span><button type="button" aria-label="Close" title="Close" onClick={() => store.getState().dismissTip(token)}><PaintEditorIcon name="close" /></button></div>
      <div className="design-pencil-tool-tip-copy"><span className="design-pencil-tool-shift-icon" aria-hidden="true"><svg width="32" height="32" viewBox="0 0 32 32"><path fill="currentColor" fillOpacity=".8" fillRule="evenodd" d="M10 9h12c.552 0 1 .448 1 1v12c0 .552-.448 1-1 1H10c-.552 0-1-.448-1-1V10c0-.552.448-1 1-1m-2 1c0-1.105.895-2 2-2h12c1.105 0 2 .895 2 2v12c0 1.105-.895 2-2 2H10c-1.105 0-2-.895-2-2zm6 7h-3l.833-1 3.516-4.219L16 11l.65.781L20.168 16 21 17h-3v3h-4zm0-1h-.865L16 12.562 18.865 16H17v3h-2v-3z" /></svg></span><span>Now vertical, horizontal, and diagonal lines are a breeze.</span></div>
    </section>}
  </>;
}
