import { useStore } from 'zustand';
import type { AppearanceSnapshot } from '../../features/inspector-appearance/types';
import { inspectorAppearanceStore } from '../../features/inspector-appearance/store';
import { isolateAppearanceButtonKey } from '../../features/inspector-appearance/interactions';
import { InspectorAppearanceField } from '../atoms/InspectorAppearanceField';
import { InspectorAppearanceIcon } from '../atoms/InspectorAppearanceIcon';
import { InspectorAppearanceButton, InspectorAppearanceMenuTrigger } from '../atoms/InspectorAppearanceButton';
const HEADER = 'design-appearance-header-icon design-appearance-header-button';
export function InspectorAppearanceHeader({ snapshot }: { snapshot: AppearanceSnapshot }) {
  const enabled = useStore(inspectorAppearanceStore, state => state.scope?.editable === true);
  const visibilityOpen = useStore(inspectorAppearanceStore, state => state.ui.menu?.kind === 'visibility-variables');
  const visibility = snapshot.visibility;
  return <span className="design-section-actions"><span className="design-appearance-header-icons">
    {snapshot.applyVariableMode && <InspectorAppearanceMenuTrigger label="Apply variable mode" menu={{ kind: 'variable-mode-main' }} className={`${HEADER} design-appearance-header-trigger`} disabled={!snapshot.variableActionsEnabled}><InspectorAppearanceIcon name="appearanceVariableMode" /></InspectorAppearanceMenuTrigger>}
    {visibility && <span className="design-appearance-visibility-slot"><button type="button" className={`${HEADER}${visibility.visible ? '' : ' is-off'}${visibility.mixed ? ' is-mixed' : ''}${visibility.binding ? ' is-variable-bound' : ''}`}
      title={visibility.title} aria-label={visibility.label} role="checkbox" aria-checked={visibility.checked} disabled={!enabled || !visibility.enabled}
      aria-haspopup={visibility.variablePicker ? 'dialog' : undefined} aria-expanded={visibility.variablePicker ? visibilityOpen : undefined}
      data-inspector-appearance-focus="menu:visibility-variables" onKeyDown={event => {
        isolateAppearanceButtonKey(event);
        if (visibility.variablePicker && (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey)) {
          event.preventDefault();event.stopPropagation();inspectorAppearanceStore.getState().openMenu({ kind: 'visibility-variables' }, event.currentTarget.getBoundingClientRect(), true);
        }
      }} onClick={() => inspectorAppearanceStore.getState().execute({ kind: 'toggle-visibility' })}
      onContextMenu={event => { if (!visibility.variablePicker) return;event.preventDefault();event.stopPropagation();inspectorAppearanceStore.getState().openMenu({ kind: 'visibility-variables' }, event.currentTarget.getBoundingClientRect()); }}><InspectorAppearanceIcon name={visibility.visible ? 'paintEye' : 'paintEyeDisabled'} /></button></span>}
    {snapshot.applyVariableProperty && <InspectorAppearanceButton label="Apply variable/property" icon="appearanceVariableMode" command={{ kind: 'apply-variable-property' }} className={HEADER} disabled={!snapshot.variableActionsEnabled} />}
    {snapshot.blend && (snapshot.blend.header === 'remove'
      ? <InspectorAppearanceButton label="Remove blend mode" icon="appearanceBlendModeRemove" command={{ kind: 'remove-blend' }} className={HEADER} disabled={!snapshot.blend.enabled} />
      : <InspectorAppearanceMenuTrigger label="Apply blend mode" menu={{ kind: 'blend', source: 'header' }} className={`${HEADER} design-appearance-header-trigger`} disabled={!snapshot.blend.enabled}><InspectorAppearanceIcon name="appearanceBlendMode" /></InspectorAppearanceMenuTrigger>)}
  </span></span>;
}
export function InspectorAppearanceBody({ snapshot }: { snapshot: AppearanceSnapshot }) {
  const enabled = useStore(inspectorAppearanceStore, state => state.scope?.editable === true);
  const blendOpen = useStore(inspectorAppearanceStore, state => state.ui.menu?.kind === 'blend' && state.ui.menu.source === 'row');
  const corners = snapshot.fields.filter(field => field.row === 'corners'), count = snapshot.fields.filter(field => field.row === 'count');
  return <div className="design-appearance">
    <div className={`design-appearance-grid${snapshot.individualCorners.open ? ' is-expanded' : ''}`} id="design-appearance-corners">
      <span className="design-appearance-row-label design-appearance-row-label--opacity">Opacity</span>
      <span className="design-appearance-row-label design-appearance-row-label--corner-radius">Corner radius</span>
      {snapshot.fields.filter(field => field.row === 'main').map(field => <InspectorAppearanceField key={field.target} field={field} />)}
      {snapshot.individualCorners.supported ? <button className="design-appearance-icon-button design-appearance-icon-button--individual-corners" type="button" title="Individual corners" aria-label="Individual corners"
        disabled={!enabled || !snapshot.individualCorners.enabled} aria-expanded={snapshot.individualCorners.open} aria-controls="design-appearance-corners" data-inspector-appearance-focus="individual-corners"
        onKeyDown={isolateAppearanceButtonKey} onClick={() => { const state = inspectorAppearanceStore.getState();if (state.changeUi({ individualCornersOpen: !state.ui.individualCornersOpen })) state.requestFocus('individual-corners'); }}><InspectorAppearanceIcon name="appearanceCornerRadius" /></button>
        : <span className="design-appearance-grid-spacer design-appearance-grid-spacer--individual-corners" aria-hidden="true" />}
      {count.length > 0 && <>{count.map(field => <InspectorAppearanceField key={field.target} field={field} />)}{count.length === 1 && <span className="design-appearance-grid-spacer" aria-hidden="true" />}<span className="design-appearance-grid-spacer" aria-hidden="true" /></>}
      {corners.map((field, index) => <span key={field.target} style={{ display: 'contents' }}><InspectorAppearanceField field={field} />{index === 1 && <span className="design-appearance-grid-spacer" aria-hidden="true" />}</span>)}
      {snapshot.smoothing && <InspectorAppearanceMenuTrigger label="Corner smoothing" menu={{ kind: 'smoothing' }} className="design-appearance-icon-button design-appearance-icon-button--corner-smoothing" disabled={!snapshot.smoothing.enabled}><InspectorAppearanceIcon name="appearanceCornerSmoothing" /></InspectorAppearanceMenuTrigger>}
    </div>
    {snapshot.blend?.row && <div className="design-appearance-blend-row">
      <div className="design-appearance-blend-field-container" onClick={event => inspectorAppearanceStore.getState().openMenu({ kind: 'blend', source: 'row' }, event.currentTarget.getBoundingClientRect(), event.detail === 0)}>
        <div className="design-appearance-blend-field-control" role="listbox" tabIndex={enabled && snapshot.blend.enabled ? 0 : -1} aria-label="Blend mode" aria-haspopup="menu" aria-expanded={blendOpen}
          aria-disabled={!enabled || !snapshot.blend.enabled || undefined} style={{ pointerEvents: 'auto' }} data-inspector-appearance-focus="menu:blend:row"
          onKeyDown={event => { if (!event.metaKey && !event.ctrlKey && ['Enter', ' ', 'ArrowDown'].includes(event.key)) {
            event.preventDefault();event.stopPropagation();inspectorAppearanceStore.getState().openMenu({ kind: 'blend', source: 'row' }, event.currentTarget.getBoundingClientRect(), true);
          } }} />
        <div className="design-appearance-blend-field" aria-hidden="true"><span className="design-appearance-blend-field-icon"><InspectorAppearanceIcon name="appearanceBlendMode" /></span><span className="design-appearance-blend-field-value">{snapshot.blend.label}</span><span className="design-appearance-blend-field-caret"><InspectorAppearanceIcon name="caretDown" /></span></div>
      </div>
      <InspectorAppearanceButton label="Remove" icon="minus" command={{ kind: 'remove-blend' }} className="design-appearance-blend-remove" disabled={!snapshot.blend.enabled} />
    </div>}
    {snapshot.modeRows.length > 0 && <div className="design-appearance-variable-mode-rows">{snapshot.modeRows.map(row => <fieldset className="design-appearance-variable-mode-row" key={row.collectionId}>
      <span className="design-appearance-variable-mode-label" title={row.collectionName}>{row.collectionName}</span>
      <InspectorAppearanceMenuTrigger label={row.label} menu={{ kind: 'variable-mode', collectionId: row.collectionId, source: 'row' }} className="design-appearance-variable-mode-select" disabled={!row.enabled}><span>{row.label}</span><InspectorAppearanceIcon name="caretDown" /></InspectorAppearanceMenuTrigger>
      {row.explicit ? <InspectorAppearanceButton label="Remove" icon="minus" command={{ kind: 'variable-mode', collectionId: row.collectionId, modeId: 'INHERIT' }} className="design-appearance-variable-mode-remove" disabled={!row.removable} /> : <span className="design-appearance-variable-mode-remove" aria-hidden="true" />}
    </fieldset>)}</div>}
  </div>;
}
