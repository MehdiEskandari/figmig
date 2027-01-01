import type { ComponentProps, KeyboardEvent, ReactNode } from 'react';
import type { PaintEditorControl } from '../../engine-types';
import type { PaintEditorCallbacks, PaintEditorDraft, PaintEditorMenu } from '../types';
import { PaintEditorIcon } from './PaintEditorIcon';
import type { PaintEditorIconName } from './PaintEditorIcon';

export function paintControlKey(control: PaintEditorControl): string {
  switch (control.kind) {
    case 'field': case 'gradient': case 'media-adjustment': case 'pattern-field': return `${control.kind}:${control.field}`;
    case 'gradient-field': return `${control.kind}:${control.stopIndex}:${control.field}`;
    case 'gradient-stop': return `${control.kind}:${control.stopIndex}`;
    default: return control.kind;
  }
}
export function isolatePaintButtonKey(event: KeyboardEvent<HTMLElement>) {
  if (!event.nativeEvent.isComposing && !event.ctrlKey && !event.metaKey && ['Enter', ' '].includes(event.key)) event.stopPropagation();
}
export function PaintButton({ enabled = true, icon, children, onClick, ...props }: Omit<ComponentProps<'button'>, 'disabled'> & { enabled?: boolean; icon?: PaintEditorIconName; children?: ReactNode }) {
  return <button {...props} type="button" disabled={!enabled} onKeyDown={props.onKeyDown || isolatePaintButtonKey}
    onClick={event => { if (enabled) onClick?.(event); }}>{icon && <PaintEditorIcon name={icon} />}{children}</button>;
}
export function PaintInput({ control, value, label, enabled, callbacks, edit, ...props }: Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'onKeyDown' | 'onBlur' | 'onFocus'> & {
  control: PaintEditorControl; value: string; label: string; enabled: boolean; callbacks: PaintEditorCallbacks; edit?: PaintEditorDraft | null;
}) {
  const current = edit && paintControlKey(edit.control) === paintControlKey(control) ? edit : null;
  return <input {...props} type={props.type || 'text'} aria-label={label} readOnly={!enabled} autoComplete="off" spellCheck={false}
    value={current?.draft ?? value} aria-invalid={current?.invalid || undefined} data-paint-editor-control={paintControlKey(control)}
    onFocus={event => { if (enabled) callbacks.field(control, { kind: 'focus', event }); }}
    onBlur={event => { if (enabled) callbacks.field(control, { kind: 'blur', event }); }}
    onChange={event => { if (enabled) callbacks.field(control, { kind: 'input', value: event.currentTarget.value, composing: current?.composing === true || (event.nativeEvent as InputEvent).isComposing === true }); }}
    onCompositionStart={event => { if (enabled) callbacks.field(control, { kind: 'composition-start', event, value: event.currentTarget.value }); }}
    onCompositionEnd={event => { if (enabled) callbacks.field(control, { kind: 'composition-end', event, value: event.currentTarget.value }); }}
    onKeyDown={event => {
      event.stopPropagation();if (!enabled || current?.composing || event.nativeEvent.isComposing) return;
      if (callbacks.field(control, { kind: 'key', event }) === true) event.preventDefault();
    }} />;
}
export function menuKey(callbacks: PaintEditorCallbacks, menu: PaintEditorMenu) {
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) return;
    event.stopPropagation();if (callbacks.menuKey(menu, event)) event.preventDefault();
  };
}

export function paintSearchKey(callbacks: PaintEditorCallbacks) {
  return (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (!event.nativeEvent.isComposing && (event.key === 'Escape' || event.key === 'Tab') && callbacks.key(event)) event.preventDefault();
  };
}
