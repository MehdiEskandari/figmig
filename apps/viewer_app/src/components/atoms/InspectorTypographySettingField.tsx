import { useTypographyControls } from '../../features/inspector-typography/context';
import { useStore } from 'zustand';
import { sameTypographyScope } from '../../features/inspector-typography/store';
import type { TypographySettingsField } from '../../features/inspector-typography/types';

/** Advanced fields share the core captured preview/history lifecycle. */
export function InspectorTypographySettingField({ field, label, className = 'design-type-settings-field' }: { field: TypographySettingsField; label: string; className?: string }) {
  const { store: inspectorTypographyStore } = useTypographyControls();
  const edit = useStore(inspectorTypographyStore, state => state.edit), scope = useStore(inspectorTypographyStore, state => state.scope),
    sequence = useStore(inspectorTypographyStore, state => state.settings?.sequence);
  const active = edit?.property === field.property ? edit : null;
  const current = () => { const state = inspectorTypographyStore.getState(); return sameTypographyScope(scope, state.scope) && state.settings?.sequence === sequence; };
  return <input type="text" className={className} aria-label={label} data-inspector-typography-setting-field={field.property}
    disabled={!scope?.editable || field.disabled} value={active?.draft ?? field.editorValue} placeholder={field.mixed ? 'Mixed' : undefined} aria-invalid={active?.invalid || undefined}
    autoComplete="off" spellCheck={false} onFocus={() => { if (current()) inspectorTypographyStore.getState().beginEdit(field.property); }}
    onChange={event => {
      const state = inspectorTypographyStore.getState();
      if (!sameTypographyScope(scope, state.scope) || state.settings?.sequence !== sequence) return;
      if (state.beginEdit(field.property)) state.setDraft(event.currentTarget.value, state.edit?.composing);
    }} onCompositionStart={() => { if (current()) inspectorTypographyStore.getState().setComposing(true); }}
    onCompositionEnd={event => { if (current()) inspectorTypographyStore.getState().setDraft(event.currentTarget.value, false); }}
    onBlur={() => { const state = inspectorTypographyStore.getState();
      if (sameTypographyScope(scope, state.scope) && state.settings?.sequence === sequence && !state.settingsBlurDeferred && state.edit?.property === field.property) state.finishEdit(); }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      const state = inspectorTypographyStore.getState();
      if (!current()) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (state.step(field.property, event.key, event.shiftKey)) { event.preventDefault(); event.stopPropagation(); }
      else if (['Enter', 'Escape'].includes(event.key)) {
        event.preventDefault(); event.stopPropagation();
        if (event.key === 'Escape') state.cancelEdit(); else state.finishEdit();
        event.currentTarget.blur();
      }
    }} />;
}

export function InspectorTypographySettingRange({ field, label, min, max, step, className }: { field: TypographySettingsField; label: string; min: number; max: number; step: number; className: string }) {
  const { store: inspectorTypographyStore } = useTypographyControls();
  const scope = useStore(inspectorTypographyStore, state => state.scope), sequence = useStore(inspectorTypographyStore, state => state.settings?.sequence);
  const current = () => { const state = inspectorTypographyStore.getState(); return sameTypographyScope(scope, state.scope) && state.settings?.sequence === sequence; };
  return <input type="range" className={className} aria-label={label} aria-valuetext={field.mixed ? 'Mixed' : undefined} min={min} max={max} step={step} value={field.disabled ? min : Math.min(max, Math.max(min, field.value ?? min))}
    disabled={!scope?.editable || field.disabled} data-inspector-typography-setting-range={field.property}
    onPointerDown={event => { if (event.button === 0 && current()) inspectorTypographyStore.getState().beginEdit(field.property); }}
    onChange={event => {
      const state = inspectorTypographyStore.getState();
      if (!current()) return;
      if (state.beginEdit(field.property)) state.setDraft(event.currentTarget.value);
    }} onPointerUp={() => { if (current()) inspectorTypographyStore.getState().finishEdit(); }}
    onPointerCancel={() => { if (current()) inspectorTypographyStore.getState().cancelInteractions(); }}
    onBlur={() => { if (current() && !inspectorTypographyStore.getState().settingsBlurDeferred) inspectorTypographyStore.getState().finishEdit(); }}
    onKeyDown={event => {
      if (event.key === 'Escape' && current() && inspectorTypographyStore.getState().edit?.property === field.property) {
        event.preventDefault(); event.stopPropagation(); inspectorTypographyStore.getState().cancelEdit();
      } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) event.stopPropagation();
    }}
    onKeyUp={() => { if (current()) inspectorTypographyStore.getState().finishEdit(); }} />;
}
