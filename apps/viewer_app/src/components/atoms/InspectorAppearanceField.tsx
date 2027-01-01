import { useStore } from 'zustand';
import type { AppearanceField, AppearanceVariableProperty } from '../../features/inspector-appearance/types';
import { inspectorAppearanceStore } from '../../features/inspector-appearance/store';
import { handleAppearanceFieldKey, isolateAppearanceButtonKey } from '../../features/inspector-appearance/interactions';
import { InspectorAppearanceIcon } from './InspectorAppearanceIcon';
export function InspectorAppearanceNumericInput({ field, className = 'design-inline-editor' }: { field: AppearanceField; className?: string }) {
  const edit = useStore(inspectorAppearanceStore, state => state.edit?.target === field.target ? state.edit : null);
  const enabled = useStore(inspectorAppearanceStore, state => state.scope?.editable === true);
  return <input className={className} type="text" value={edit?.draft ?? field.editorValue} aria-label={field.label}
    autoComplete="off" spellCheck={false} placeholder={field.placeholder || undefined} disabled={!enabled || !field.editable}
    data-inspector-appearance-focus={`field:${field.target}`}
    onFocus={() => inspectorAppearanceStore.getState().beginEdit(field.target)}
    onChange={event => inspectorAppearanceStore.getState().setDraft(event.currentTarget.value)}
    onCompositionStart={() => inspectorAppearanceStore.getState().setComposing(true)}
    onCompositionEnd={event => inspectorAppearanceStore.getState().setDraft(event.currentTarget.value, false)}
    onBlur={() => { if (inspectorAppearanceStore.getState().edit?.target === field.target) inspectorAppearanceStore.getState().finishEdit(); }}
    onKeyDown={event => handleAppearanceFieldKey(event, field.target, inspectorAppearanceStore.getState())} />;
}
export function InspectorAppearanceField({ field }: { field: AppearanceField }) {
  const enabled = useStore(inspectorAppearanceStore, state => state.scope?.editable === true);
  const suffix = field.row === 'corners' ? 'corner' : field.target === 'count' ? 'count' : field.target === 'starRatio' ? 'star-ratio' : field.target === 'opacity' ? 'opacity' : 'corner-radius';
  const className = `design-field design-field--persistent-editor design-appearance-field design-appearance-field--persistent-editor design-appearance-field--${suffix}${!field.editable ? ' is-disabled' : ''}`;
  if (field.binding) {
    const property = field.target as AppearanceVariableProperty;
    return <div className={`${className} design-appearance-field--bound-variable`}>
      <div className="design-input" title={field.binding.name}>
        <span className="design-appearance-field-icon" aria-hidden="true"><InspectorAppearanceIcon name={field.icon} /></span>
        <button className="design-appearance-bound-variable-trigger" type="button" title={field.binding.name} aria-label={`${field.label}: ${field.binding.name}`}
          disabled={!enabled} onKeyDown={isolateAppearanceButtonKey}
          onClick={() => inspectorAppearanceStore.getState().execute({ kind: 'open-variable-source', property, variableId: field.binding!.id })}>{field.binding.leaf}</button>
        <button className="design-appearance-bound-variable-detach" type="button" title="Detach variable" aria-label="Detach variable"
          disabled={!enabled || !field.binding.detachable} onKeyDown={isolateAppearanceButtonKey}
          onClick={() => inspectorAppearanceStore.getState().execute({ kind: 'detach-variable', property })}><InspectorAppearanceIcon name="minus" /></button>
      </div>
    </div>;
  }
  return <label className={className} aria-disabled={!enabled || !field.editable || undefined}>
    <div className="design-input" title={field.scrubbable ? `Drag to adjust, or ${field.manualEditOnValue ? 'click the value' : 'click'} to type. Shift = coarse, Alt = fine.` : 'Click to edit'}>
      <span className={`design-appearance-field-icon${field.target === 'opacity' ? ' design-appearance-field-icon--opacity' : ''}${field.scrubbable ? ' is-scrubbable' : ''}`}
        aria-hidden="true" style={field.scrubbable && enabled ? { pointerEvents: 'auto', touchAction: 'none' } : undefined} data-inspector-appearance-scrub={field.target}
        onPointerDown={event => {
          if (event.button !== 0 || !field.scrubbable || !inspectorAppearanceStore.getState().beginScrub(field.target, event.pointerId, event.clientX, event.clientY)) return;
          event.preventDefault();event.stopPropagation();event.currentTarget.setPointerCapture(event.pointerId);
        }}><InspectorAppearanceIcon name={field.icon} /></span>
      <InspectorAppearanceNumericInput field={field} />
    </div>
  </label>;
}
