import type { ComponentProps, KeyboardEvent } from 'react';
import type { PaintNestedCallbacks, PaintNestedControl, PaintNestedEdit, PaintNestedSurface } from '../types';

export function nestedControlKey(control: PaintNestedControl): string {
  if (control.kind === 'alias-search') return control.kind;
  return `${control.kind}:${'sourceIndex' in control ? `${control.sourceIndex}:` : ''}${control.field}`;
}
export function PaintNestedField({ control, value, label, enabled, callbacks, edit, edits, multiline = false, ...rest }: {
  control: PaintNestedControl; value: string; label: string; enabled: boolean;
  callbacks: PaintNestedCallbacks; edit?: PaintNestedEdit | null; edits?: readonly PaintNestedEdit[]; multiline?: boolean;
  className?: string; placeholder?: string; role?: ComponentProps<'input'>['role']; rows?: number;
}) {
  const current = edits?.find(candidate => nestedControlKey(candidate.control) === nestedControlKey(control))
    ?? (edit && nestedControlKey(edit.control) === nestedControlKey(control) ? edit : null);
  const props = {
    ...rest, 'aria-label': label, 'aria-invalid': current?.invalid || undefined,
    'data-paint-nested-field': nestedControlKey(control), autoComplete: 'off', spellCheck: false,
    readOnly: !enabled, value: current?.draft ?? value,
    onFocus: (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => { if (enabled) callbacks.field(control, { kind: 'focus', event }); },
    onBlur: (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => { if (enabled) callbacks.field(control, { kind: 'blur', event }); },
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (enabled) callbacks.field(control, { kind: 'input', value: event.currentTarget.value,
        composing: current?.composing === true || (event.nativeEvent as InputEvent).isComposing === true });
    },
    onCompositionStart: (event: React.CompositionEvent<HTMLInputElement | HTMLTextAreaElement>) => { if (enabled) callbacks.field(control, { kind: 'composition-start', value: event.currentTarget.value, event }); },
    onCompositionEnd: (event: React.CompositionEvent<HTMLInputElement | HTMLTextAreaElement>) => { if (enabled) callbacks.field(control, { kind: 'composition-end', value: event.currentTarget.value, event }); },
    onKeyDown: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      event.stopPropagation();
      if (current?.composing || event.nativeEvent.isComposing) return;
      if (!enabled) {
        const surface = control.kind.startsWith('style-') ? 'local-style' : control.kind === 'alias-search' ? 'alias' : 'definition';
        if (['Escape', 'Tab'].includes(event.key) && callbacks.key(surface, event)) event.preventDefault();
        return;
      }
      if (callbacks.field(control, { kind: 'key', event }) === true) event.preventDefault();
    },
  };
  return multiline ? <textarea {...props} /> : <input {...props} type="text" />;
}
export function nestedSurfaceKey(callbacks: PaintNestedCallbacks, surface: PaintNestedSurface) {
  return (event: KeyboardEvent<HTMLElement>) => {
    event.stopPropagation();
    if (!event.nativeEvent.isComposing && callbacks.key(surface, event)) event.preventDefault();
  };
}
export function nestedMenuKey(callbacks: PaintNestedCallbacks, menu: 'definition-collection' | 'alias-source') {
  return (event: KeyboardEvent<HTMLElement>) => {
    event.stopPropagation();
    if (!event.nativeEvent.isComposing && callbacks.menuKey(menu, event)) event.preventDefault();
  };
}

export function nestedCheckboxKey(callbacks: PaintNestedCallbacks, surface: PaintNestedSurface) {
  return (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    // Space belongs to the native checkbox activation, which emits one change.
    if (!event.nativeEvent.isComposing && event.key !== ' ' && callbacks.key(surface, event)) event.preventDefault();
  };
}
