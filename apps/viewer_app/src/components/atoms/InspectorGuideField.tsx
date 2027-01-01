import { useRef } from 'react';
import type { StoreApi } from 'zustand';
import type { GuidesState } from '../../features/inspector-guides/store';
import type { GuideField, GuideRow } from '../../features/inspector-guides/types';
import { InspectorGuideIcon } from './InspectorGuideIcon';

export function InspectorGuideField({ store, token, row, index, field, label, disabled = false, variable = true, openVariable }:
  { store: StoreApi<GuidesState>; token: string; row: GuideRow; index: number; field: GuideField; label: string; disabled?: boolean; variable?: boolean;
    openVariable?: (element: HTMLElement) => void }) {
  const input = useRef<HTMLInputElement>(null), drag = useRef<{ pointer: number; id: number; x: number; value: number } | null>(null);
  const current = store.getState(), edit = current.edit?.target.index === index && current.edit.target.field === field ? current.edit : null;
  const value = disabled ? '' : edit?.draft ?? row.fields[field].value;
  const begin = () => store.getState().begin(token, { index, field });
  const terminal = (reason: 'enter' | 'blur' | 'cancel') => {
    const held = store.getState().edit;
    if (held?.target.index === index && held.target.field === field) return store.getState().finish(token, held.id, reason);
    return true;
  };
  const control = <input ref={input} className={`design-layout-guide-settings-input${field === 'hex' ? ' design-layout-guide-settings-hex-input' : ''}`}
    type="text" value={value} aria-label={label} aria-invalid={edit?.invalid || undefined} disabled={disabled || !current.snapshot?.editable}
    placeholder={disabled ? 'Auto' : undefined} data-design-layout-guide-field={field} data-design-index={index}
    onFocus={begin} onChange={event => { const id = begin();if (id !== null) store.getState().input(token, id, event.target.value); }}
    onBlur={() => terminal('blur')} onCompositionStart={() => { const id = begin();if (id !== null) store.getState().input(token, id, input.current?.value || '', true); }}
    onCompositionEnd={event => { const id = begin();if (id !== null) store.getState().input(token, id, event.currentTarget.value); }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'Escape' && !store.getState().edit) return;
      if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault();event.stopPropagation();terminal(event.key === 'Enter' ? 'enter' : 'cancel');return; }
      if (field !== 'hex' && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault();const id = begin();if (id === null) return;
        const value = Number(store.getState().edit?.draft), base = Number.isFinite(value) ? value : row.fields[field].numeric || 0;
        store.getState().input(token, id, String(base + (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 10 : 1)));
      }
    }} />;
  if (field === 'hex') return control;
  if (field === 'opacity') return <label className="design-layout-guide-settings-opacity" aria-label="Opacity">{control}<span className="design-layout-guide-settings-opacity-suffix">%</span></label>;
  return <label className={`design-layout-guide-settings-scrub${disabled ? ' is-disabled' : ''}`} aria-label={label}>
    <span className="design-layout-guide-settings-scrub-handle" data-design-layout-guide-scrub={field} data-design-index={index} aria-hidden="true"
      onPointerDown={event => {
        if (disabled || !current.snapshot?.editable || event.button !== 0) return;
        event.preventDefault();event.stopPropagation();const id = begin(), value = row.fields[field].numeric;
        if (id === null || value === null) return;
        drag.current = { pointer: event.pointerId, id, x: event.clientX, value };event.currentTarget.setPointerCapture(event.pointerId);
      }} onPointerMove={event => {
        const held = drag.current;if (held?.pointer !== event.pointerId || store.getState().token !== token) return;
        store.getState().input(token, held.id, String(held.value + Math.round(event.clientX - held.x) * (event.shiftKey ? 10 : 1)));
      }} onPointerUp={event => {
        if (drag.current?.pointer !== event.pointerId) return;const held = drag.current;drag.current = null;
        store.getState().finish(token, held.id, 'enter');event.currentTarget.releasePointerCapture(event.pointerId);
      }} onPointerCancel={() => { drag.current = null;terminal('cancel'); }} onLostPointerCapture={() => { if (drag.current) { drag.current = null;terminal('cancel'); } }} />
    {control}
    {variable && <button className={`design-layout-guide-settings-variable-button${current.menu?.kind === 'variables' && current.menu.index === index && current.menu.field === field ? ' is-open' : ''}`}
      type="button" title="Apply variable" aria-label={`${label} variable menu`} disabled={disabled}
      data-design-readonly-allowed="true" data-design-menu-trigger={`layout-guide-field-menu-${index}-${field}`}
      onClick={event => openVariable?.(event.currentTarget)}><InspectorGuideIcon name="layoutGuideVariable" /></button>}
  </label>;
}
