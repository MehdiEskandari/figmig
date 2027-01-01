import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import type { StrokeField as FieldSnapshot, StrokeFieldId } from '../../types';
import type { StrokeEdit } from '../../store';
import { StrokeIcon, type StrokeIconName } from './StrokeIcon';
const sideIcons: Partial<Record<StrokeFieldId, StrokeIconName>> = {
  strokeTopWeight: 'TOP', strokeRightWeight: 'RIGHT', strokeBottomWeight: 'BOTTOM', strokeLeftWeight: 'LEFT',
};

export type StrokeFieldEvent =
  | Readonly<{ kind: 'focus' | 'blur' }>
  | Readonly<{ kind: 'input' | 'composition-start' | 'composition-end'; value: string; composing?: boolean }>
  | Readonly<{ kind: 'key'; event: KeyboardEvent<HTMLInputElement> }>;
export interface StrokeFieldCallbacks {
  field(id: StrokeFieldId, event: StrokeFieldEvent): boolean | void;
  scrub(id: StrokeFieldId, event: PointerEvent<HTMLElement>): boolean;
}
/** Controlled scalar input. The scoped controller decides commit/cancel, numeric
 * parsing and pointer ownership; this atom never computes a document value. */
export function StrokeField({ field, edit, callbacks, compact = false, appearance, leading }: {
  compact?: boolean; field: FieldSnapshot; edit: StrokeEdit | null; callbacks: StrokeFieldCallbacks;
  appearance?: 'pencil-dash' | 'scatter'; leading?: ReactNode;
}) {
  const ownedEdit = edit?.field === field.id ? edit : null;
  const input = <input type="text" className={appearance ? undefined : compact ? 'design-stroke-react-input' : 'design-stroke-settings-text-field'}
      role={appearance === 'pencil-dash' && field.id === 'dashPattern' ? 'spinbutton' : undefined}
      aria-label={field.label} readOnly={!field.enabled}
      autoComplete="off" spellCheck={false} placeholder={field.mixed ? 'Mixed' : field.placeholder}
      value={ownedEdit?.draft ?? field.draft} aria-invalid={ownedEdit?.valid === false || undefined}
      onFocus={() => { if (field.enabled) callbacks.field(field.id, { kind: 'focus' }); }}
      onBlur={() => { if (field.enabled) callbacks.field(field.id, { kind: 'blur' }); }}
      onChange={event => { if (field.enabled) callbacks.field(field.id, { kind: 'input', value: event.currentTarget.value, composing: ownedEdit?.composing || (event.nativeEvent as InputEvent).isComposing }); }}
      onCompositionStart={event => { if (field.enabled) callbacks.field(field.id, { kind: 'composition-start', value: event.currentTarget.value }); }}
      onCompositionEnd={event => { if (field.enabled) callbacks.field(field.id, { kind: 'composition-end', value: event.currentTarget.value }); }}
      onKeyDown={event => {
        event.stopPropagation();
        if (!field.enabled || ownedEdit?.composing || event.nativeEvent.isComposing) return;
        if (callbacks.field(field.id, { kind: 'key', event }) === true) event.preventDefault();
      }} />;
  if (appearance) return <div className="design-stroke-settings-row" data-inspector-stroke-field={field.id}>
    <span>{field.label}</span>
    <label title={field.label} className={appearance === 'scatter' ? 'design-stroke-settings-scatter-field'
      : `design-stroke-settings-pencil-dash-field${field.id === 'dashPattern' ? ' is-custom' : ''}`}>
      {leading && <span className="design-stroke-settings-scatter-icon">{leading}</span>}{input}
    </label>
  </div>;
  return <label className={compact ? `design-field design-field--stroke-${field.id === 'strokeWeight' ? 'weight' : 'side-weight'} design-stroke-react-field` : 'design-stroke-settings-row'} data-inspector-stroke-field={field.id}>
    <span className={field.scrubbable ? 'is-scrubbable' : undefined} onPointerDown={event => {
      if (field.scrubbable && event.button === 0 && callbacks.scrub(field.id, event)) { event.preventDefault();event.stopPropagation(); }
    }}>{compact ? <StrokeIcon name={sideIcons[field.id] || 'strokeWeightField'} /> : field.label}</span>
    {input}
  </label>;
}
