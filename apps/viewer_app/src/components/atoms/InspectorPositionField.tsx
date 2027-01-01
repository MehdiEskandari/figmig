import { useRef } from 'react';
import { useStore } from 'zustand';
import { inspectorPositionStore } from '../../features/inspector-position/store';
import { samePositionScope } from '../../features/inspector-position/policy';
import type { PositionField } from '../../features/inspector-position/types';
import { InspectorPositionIcon } from './InspectorPositionIcon';

export function InspectorPositionField({
  field,
  vector = false,
}: {
  field: PositionField;
  vector?: boolean;
}) {
  const edit = useStore(inspectorPositionStore, (state) => state.edit),
    scrub = useStore(inspectorPositionStore, (state) => state.scrub),
    scope = useStore(inspectorPositionStore, (state) => state.scope);
  const gesture = useRef<{ x: number; dragged: boolean } | null>(null);
  const editing = edit?.property === field.property ? edit : null,
    enabled = field.editable && scope?.editable === true,
    rotation = field.property === 'rotation',
    radius = field.property === 'cornerRadius';
  const label = radius
    ? 'Corner radius'
    : rotation
      ? 'Rotation'
      : `${field.property.toUpperCase()}-position`;
  const input = (
    <input
      className={`design-inline-editor${rotation ? ' design-inline-editor--spinbutton' : ''}`}
      type="text"
      value={editing?.draft ?? field.editorValue}
      data-inspector-position-field={field.property}
      aria-label={label}
      role="spinbutton"
      aria-valuenow={field.value ?? undefined}
      aria-valuetext={field.display}
      aria-invalid={editing?.invalid || undefined}
      autoComplete="off"
      size={1}
      spellCheck={false}
      disabled={!vector && !enabled}
      readOnly={vector && !enabled}
      aria-disabled={!enabled || undefined}
      tabIndex={vector ? undefined : enabled ? 0 : -1}
      onFocus={() => inspectorPositionStore.getState().beginEdit(field.property)}
      onChange={(event) => {
        const state = inspectorPositionStore.getState();
        if (state.beginEdit(field.property))
          state.setDraft(event.currentTarget.value, state.edit?.composing);
      }}
      onCompositionStart={() => inspectorPositionStore.getState().setComposing(true)}
      onCompositionEnd={(event) =>
        inspectorPositionStore.getState().setDraft(event.currentTarget.value, false)
      }
      onBlur={() => {
        const state = inspectorPositionStore.getState();
        if (scope && state.scope && samePositionScope(scope, state.scope)
          && state.edit?.property === field.property) state.finishEdit();
      }}
      onKeyDown={(event) => {
        const state = inspectorPositionStore.getState();
        if (event.nativeEvent.isComposing) return;
        const key = event.key.toLowerCase();
        if ((event.metaKey || event.ctrlKey) && !event.altKey && (key === 'z' || key === 'y')) {
          if (state.history(key === 'y' || event.shiftKey ? 'redo' : 'undo')) {
            event.preventDefault();
            event.stopPropagation();
          }
          return;
        }
        if (event.metaKey || event.ctrlKey) return;
        if (state.step(field.property, event.key, event.shiftKey)) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          state.finishEdit(event.key === 'Escape');
          if (radius || (event.key === 'Escape' && !rotation)) event.currentTarget.blur();
          else event.currentTarget.select();
        }
      }}
    />
  );
  const icon = radius ? (
    <InspectorPositionIcon name="appearanceCornerRadius" />
  ) : rotation ? (
    <InspectorPositionIcon name="rotationAngle" />
  ) : (
    field.property.toUpperCase()
  );
  return (
    <label
      className={`design-field design-position-field design-position-field--${field.property}${radius ? '' : ' design-field--persistent-editor design-position-field--persistent-editor'}${editing && !scrub ? ' is-inline-editing' : ''}`}
    >
      <div
        className="design-input"
        data-tooltip={radius ? undefined : label}
        title={radius ? 'Drag to adjust. Shift = coarse, Alt = fine.' : undefined}
        data-inspector-position-scrub={radius ? 'cornerRadius' : undefined}
        onPointerDown={
          radius
            ? (event) => {
                gesture.current = null;
                if (event.button !== 0) return;
                if (
                  inspectorPositionStore
                    .getState()
                    .beginScrub(field.property, event.pointerId, event.clientX, event.clientY)
                ) {
                  gesture.current = { x: event.clientX, dragged: false };
                  event.preventDefault();
                  event.stopPropagation();
                }
              }
            : undefined
        }
        onPointerMove={
          radius
            ? (event) => {
                if (gesture.current && Math.abs(event.clientX - gesture.current.x) >= 3)
                  gesture.current.dragged = true;
              }
            : undefined
        }
        onClick={
          radius
            ? (event) => {
                event.preventDefault();
                event.stopPropagation();
                const wasDragged = gesture.current?.dragged;
                gesture.current = null;
                if (!wasDragged && enabled)
                  inspectorPositionStore.getState().beginEdit(field.property, true);
              }
            : undefined
        }
      >
        <span
          aria-hidden="true"
          className={`design-position-field-prefix ${rotation || radius ? 'design-position-field-icon' : 'design-position-field-prefix--label'}${!radius && enabled && field.scrubbable ? ' is-scrubbable' : ''}${scrub?.property === field.property && scrub.active ? ' is-active' : ''}`}
          onPointerDown={
            !radius
              ? (event) => {
                  if (event.button !== 0) return;
                  if (
                    inspectorPositionStore
                      .getState()
                      .beginScrub(field.property, event.pointerId, event.clientX, event.clientY)
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }
                }
              : undefined
          }
          onLostPointerCapture={
            !radius
              ? (event) => inspectorPositionStore.getState().finishScrub(event.pointerId, true)
              : undefined
          }
        >
          {icon}
        </span>
        {radius ? <strong>{field.display}</strong> : input}
      </div>
      {radius && input}
    </label>
  );
}
