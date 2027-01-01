import { useLayoutEffect, useRef, useState } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import type { ExportState } from '../../features/inspector-export/store';
import type { ExportSetting, ExportTarget } from '../../features/inspector-export/types';
import { exportConstraintShortcutMenuId } from '../../features/inspector-export/keyboard';

/** This mounted carrier can finish only the gesture it began. Pointer handles
 * and focused-input ancestry stay outside the serializable feature state. */
export function InspectorExportField({ store, token, index, setting, editable, suffix = false, options }: {
  store: StoreApi<ExportState>; token: string; index: number; setting: ExportSetting;
  editable: boolean; suffix?: boolean; options?: (element: HTMLElement) => void;
}) {
  const input = useRef<HTMLInputElement>(null), session = useRef<number | null>(null);
  const pointer = useRef<{ id: number; start: number; moved: boolean; session: number; element: HTMLElement } | null>(null);
  const [editing, setEditing] = useState(suffix), enabled = editable && (suffix || setting.scalable);
  const target: ExportTarget = { index, field: suffix ? 'suffix' : 'constraintValue' };
  const edit = store.getState().edit;
  const owned = edit?.id === session.current && edit.target.index === index && edit.target.field === target.field ? edit : null;
  function begin() {
    if (!enabled || store.getState().token !== token) return null;
    if (session.current !== null && store.getState().edit?.id === session.current) return session.current;
    session.current = store.getState().begin(token, target);return session.current;
  }
  function finish(reason: 'enter' | 'blur' | 'escape' | 'cancel' | 'pointer') {
    const id = session.current;if (id === null) return false;
    const accepted = store.getState().finish(token, id, reason);
    if (store.getState().edit?.id !== id) session.current = null;return accepted;
  }
  useLayoutEffect(() => {
    if (editing && !suffix && !pointer.current) { input.current?.focus({ preventScroll: true });input.current?.select(); }
  }, [editing, suffix]);
  useLayoutEffect(() => () => {
    const id = session.current;if (id !== null && store.getState().edit?.id === id) store.getState().finish(token, id, 'cancel');
    session.current = null;pointer.current = null;
  }, [store, token, index, suffix]);
  useLayoutEffect(() => {
    const win = input.current?.ownerDocument.defaultView;if (!win || suffix) return;
    const escape = (event: globalThis.KeyboardEvent) => {
      const held = pointer.current;
      if (!held || event.key !== 'Escape' || event.isComposing || store.getState().token !== token || store.getState().edit?.id !== held.session) return;
      event.preventDefault();event.stopImmediatePropagation();pointer.current = null;finish('cancel');
      if (held.element.hasPointerCapture(held.id)) held.element.releasePointerCapture(held.id);
    };
    win.addEventListener('keydown', escape, true);return () => win.removeEventListener('keydown', escape, true);
  }, [store, token, index, suffix]);
  const control = <input ref={input} id={suffix ? `design-export-suffix-${index}` : undefined}
    className={suffix ? 'design-popover-field-input' : 'design-inline-editor'} type="text" role={suffix ? undefined : 'spinbutton'}
    aria-label={suffix ? 'Suffix' : 'Export constraints for content scale or width/height dimensions'}
    aria-valuetext={suffix ? undefined : setting.constraintLabel} aria-valuenow={suffix ? undefined : setting.constraintValue}
    aria-autocomplete={suffix ? undefined : 'list'} aria-description={suffix ? undefined : 'Press Command + Down to open options menu'}
    aria-invalid={owned?.invalid || undefined} autoComplete="off" spellCheck={false} disabled={!enabled}
    placeholder={suffix ? 'None' : undefined} value={owned?.draft ?? (suffix ? setting.suffix : setting.numberLabel)}
    data-design-export-setting-field={suffix ? 'suffix' : undefined} data-design-index={index}
    onFocus={() => { setEditing(true);begin(); }} onBlur={() => { finish('blur');if (!suffix) setEditing(false); }}
    onChange={event => { const id = begin();if (id !== null) store.getState().input(token, id, event.currentTarget.value, (event.nativeEvent as InputEvent).isComposing || owned?.composing); }}
    onCompositionStart={event => { const id = begin();if (id !== null) store.getState().input(token, id, event.currentTarget.value, true); }}
    onCompositionEnd={event => { const id = begin();if (id !== null) store.getState().input(token, id, event.currentTarget.value, false); }}
    onKeyDown={event => {
      event.stopPropagation();if (event.nativeEvent.isComposing || owned?.composing) return;
      if (!suffix && exportConstraintShortcutMenuId(event, event.currentTarget)) {
        event.preventDefault();if (session.current === null || finish('blur')) options?.(event.currentTarget);return;
      }
      if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault();finish(event.key === 'Enter' ? 'enter' : 'escape');return; }
      if (!suffix && ['ArrowUp', 'ArrowDown'].includes(event.key) && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();const id = begin();if (id !== null) store.getState().step(token, id, event.key === 'ArrowUp' ? 1 : -1, event.shiftKey);
      }
    }} />;
  if (suffix) return control;
  return <label className={`design-field design-export-constraint-field${editing ? ' is-inline-editing' : ''}`}
    data-design-index={index} aria-disabled={!enabled} tabIndex={enabled ? 0 : -1}
    onKeyDown={event => { if (event.target === event.currentTarget) { event.stopPropagation();if (event.key === 'Enter') { event.preventDefault();if (begin() !== null) setEditing(true); } } }}>
    <div className="design-input" onDoubleClick={event => { event.stopPropagation();if (begin() !== null) setEditing(true); }}
      onPointerDown={event => {
        if (!enabled || event.button !== 0 || editing) return;const id = begin();if (id === null) return;
        event.preventDefault();event.stopPropagation();pointer.current = { id: event.pointerId, start: event.clientX, moved: false, session: id, element: event.currentTarget };
        event.currentTarget.setPointerCapture(event.pointerId);
      }} onPointerMove={event => {
        const held = pointer.current;if (!held || held.id !== event.pointerId) return;
        event.preventDefault();event.stopPropagation();const delta = event.clientX - held.start;
        if (!held.moved && Math.abs(delta) < 3) return;held.moved = true;
        store.getState().scrub(token, held.session, delta, { shift: event.shiftKey, alt: event.altKey });
      }} onPointerUp={event => {
        const held = pointer.current;if (!held || held.id !== event.pointerId) return;
        event.preventDefault();event.stopPropagation();pointer.current = null;
        finish(held.moved ? 'pointer' : 'cancel');event.currentTarget.releasePointerCapture(event.pointerId);
        if (!held.moved && begin() !== null) setEditing(true);
      }} onPointerCancel={event => {
        if (pointer.current?.id !== event.pointerId) return;pointer.current = null;finish('cancel');
      }} onLostPointerCapture={event => {
        if (pointer.current?.id !== event.pointerId) return;pointer.current = null;finish('cancel');
      }}><strong>{setting.constraintLabel}</strong></div>{control}
  </label>;
}
