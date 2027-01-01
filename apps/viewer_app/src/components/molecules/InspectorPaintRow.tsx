import type { InspectorPaintField, InspectorPaintRowProps, InspectorPaintTarget } from '../../features/inspector-fill/presentation-types';
import type { ComponentProps } from 'react';
import { InspectorPaintIcon, InspectorPaintSwatch } from '../atoms/InspectorPaintSwatch';
import { isolateInspectorPaintButtonKey } from './InspectorFillHeader';

/** A controlled native-shaped row. Pointer leases, parsing, previews and history
 * live behind callbacks; a rendered row never owns a document record or token. */
export function InspectorPaintRow({ row, ui = {}, callbacks }: InspectorPaintRowProps) {
  const target: InspectorPaintTarget = { collection: row.collection, sourceIndex: row.sourceIndex };
  const field = (name: InspectorPaintField, enabled: boolean): ComponentProps<'input'> => ({
    readOnly: !enabled,
    autoComplete: 'off', spellCheck: false,
    onFocus: event => { if (enabled) callbacks.field(target, name, { kind: 'focus', event }); },
    onBlur: event => { if (enabled) callbacks.field(target, name, { kind: 'blur', event }); },
    onChange: event => { if (enabled) callbacks.field(target, name, { kind: 'input', value: event.currentTarget.value, composing: ui.composing === name || (event.nativeEvent as InputEvent).isComposing === true }); },
    onCompositionStart: event => { if (enabled) callbacks.field(target, name, { kind: 'composition-start', value: event.currentTarget.value, event }); },
    onCompositionEnd: event => { if (enabled) callbacks.field(target, name, { kind: 'composition-end', value: event.currentTarget.value, event }); },
    onKeyDown: event => {
      event.stopPropagation();
      if (!enabled || event.nativeEvent.isComposing || ui.composing === name) return;
      if (callbacks.field(target, name, { kind: 'key', event }) === true) event.preventDefault();
    },
  });
  const opacity = !row.opacity.present ? null : row.opacity.mode === 'picker' ?
    <button className="design-fill-opacity-scrub" type="button" title={`Edit ${row.collection === 'strokes' ? 'stroke' : 'fill'} opacity for every selected layer`}
      aria-label={row.opacity.ariaLabel} aria-haspopup="dialog" aria-expanded={row.active}
      data-inspector-fill-action="opacity-picker" data-design-readonly-allowed={row.opacity.enabled || undefined} disabled={!row.opacity.enabled} onKeyDown={isolateInspectorPaintButtonKey}
      onClick={event => { if (row.opacity.enabled) callbacks.command({ kind: 'open-editor', target }, event); }}>
      <span className="design-fill-opacity-value">{row.opacity.label}</span><span className="design-fill-opacity-percent" aria-hidden="true">%</span>
    </button> :
    <label className={`design-fill-opacity-scrub${row.opacity.scrubbable ? ' is-scrubbable' : ''}`} title="Opacity" aria-label="Opacity"
      data-inspector-fill-scrub="opacity" onPointerDown={event => {
        if (!row.opacity.scrubbable || event.button !== 0 || (event.target as Element).closest('input')) return;
        if (callbacks.scrub(target, event)) { event.preventDefault();event.stopPropagation(); }
      }}>
      <input {...field('opacity', row.opacity.enabled)} className="design-fill-opacity-input" type="text" aria-label={row.opacity.ariaLabel}
        data-inspector-fill-field="opacity" value={ui.opacityDraft ?? row.opacity.label} />
      <span className="design-fill-opacity-handle" aria-hidden="true"><span className="design-fill-opacity-percent">%</span></span>
    </label>;
  const valueClass = ['design-fill-value-button', row.carrier === 'media' ? 'is-image-fill' : row.carrier === 'gradient' ? 'is-gradient-fill' : 'is-color-fill', row.carrier === 'variable' ? 'has-variable' : '', row.active ? 'is-active' : ''].filter(Boolean).join(' ');
  return <div className={['design-fill-row', !row.visible ? 'is-hidden' : '', row.active ? 'is-active' : '', row.controls.reorderVisible ? 'is-reorderable' : '', row.binding?.detachVisible ? 'is-variable-paint' : '', ui.dragging ? 'is-fill-drag-source' : '', ui.dropPlacement ? `is-drop-target is-drop-${ui.dropPlacement}` : ''].filter(Boolean).join(' ')}
    data-inspector-fill-row={row.collection} data-inspector-fill-index={row.sourceIndex}>
    {row.controls.reorderVisible && <div className={`design-fill-row-grabber${ui.dragging ? ' is-dragging' : ''}`} data-inspector-fill-reorder="true"
      aria-label="Drag to reorder fill" role="button" tabIndex={row.controls.reorder ? 0 : -1} aria-disabled={!row.controls.reorder}
      onPointerDown={event => { if (row.controls.reorder && event.button === 0 && callbacks.reorder(target, event)) { event.preventDefault();event.stopPropagation(); } }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
        if (row.controls.reorder && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
          event.stopPropagation();if (callbacks.reorder(target, event)) event.preventDefault();
        } else isolateInspectorPaintButtonKey(event);
      }}><span className="design-fill-row-grabber-icon" aria-hidden="true"><InspectorPaintIcon name="grabber" /></span></div>}
    {row.carrier === 'solid' ? <div className={valueClass}>
      <button className="design-fill-swatch-button" type="button" style={{ background: row.preview.background }}
        data-inspector-fill-action="open-editor" aria-haspopup="dialog" aria-expanded={row.active} aria-label={row.valueAriaLabel} title={row.title}
        data-design-readonly-allowed={row.controls.openEditor || undefined} disabled={!row.controls.openEditor} onKeyDown={isolateInspectorPaintButtonKey}
        onClick={event => { if (row.controls.openEditor) callbacks.command({ kind: 'open-editor', target }, event); }}><InspectorPaintSwatch row={row} /></button>
      {row.hex.present && <input {...field('hex', row.hex.enabled)} className="design-fill-value-hex" type="text" role="combobox" aria-label="Color"
        aria-autocomplete="list" aria-haspopup="listbox" aria-expanded={row.autocompleteOpen}
        aria-controls={ui.autocompleteId} aria-activedescendant={row.autocompleteOpen ? ui.activeOptionId : undefined}
        data-inspector-fill-field="hex" value={ui.hexDraft ?? row.hex.value} />}
      {row.opacity.placement === 'inline' && opacity}
    </div> : <button className={valueClass} type="button" data-inspector-fill-action="open-editor" aria-haspopup="dialog" aria-expanded={row.active}
      aria-label={row.valueAriaLabel} title={row.title} data-design-readonly-allowed={row.controls.openEditor || undefined} disabled={!row.controls.openEditor} onKeyDown={isolateInspectorPaintButtonKey}
      onClick={event => { if (row.controls.openEditor) callbacks.command({ kind: 'open-editor', target }, event); }}>
      <InspectorPaintSwatch row={row} />
      <span className={row.carrier === 'variable' ? 'design-fill-value-variable' : 'design-fill-value-type'} title={row.carrier === 'variable' ? row.binding?.label : undefined}>{row.valueLabel}</span>
    </button>}
    {row.binding?.detachVisible && <button className="design-fill-variable-detach" type="button" title="Detach variable" aria-label="Detach variable"
      data-inspector-fill-action="detach-variable" disabled={!row.controls.detachVariable} onKeyDown={isolateInspectorPaintButtonKey}
      onClick={event => { if (row.controls.detachVariable) callbacks.command({ kind: 'detach-variable', target }, event); }}><InspectorPaintIcon name="detach" /></button>}
    {row.opacity.placement === 'trailing' && opacity}
    <button className={`design-fill-action${row.visible ? '' : ' is-off'}`} type="button" title="Toggle visibility" aria-label="Toggle visibility" role="checkbox" aria-checked={row.visible}
      data-inspector-fill-action="toggle-visibility" disabled={!row.controls.toggleVisibility} onKeyDown={isolateInspectorPaintButtonKey}
      onClick={event => { if (row.controls.toggleVisibility) callbacks.command({ kind: 'toggle-visibility', target }, event); }}><InspectorPaintIcon name={row.visible ? 'paintEye' : 'paintEyeDisabled'} /></button>
    <button className="design-fill-action" type="button" title="Remove" aria-label="Remove" data-inspector-fill-action="remove" disabled={!row.controls.remove}
      onKeyDown={isolateInspectorPaintButtonKey} onClick={event => { if (row.controls.remove) callbacks.command({ kind: 'remove', target }, event); }}><InspectorPaintIcon name="minus" /></button>
  </div>;
}
