import type { ComponentProps, ReactNode } from 'react';
import type { SelectionColorField, SelectionColorRowSnapshot, SelectionColorRowUi, SelectionColorsCallbacks } from '../../features/selection-colors/presentation-types';
import { SelectionColorSelectIcon, SelectionColorSwatch } from '../atoms/SelectionColorSwatch';
import { InspectorPaintIcon } from '../atoms/InspectorPaintSwatch';
import { isolateInspectorPaintButtonKey } from './InspectorFillHeader';

/** Scalar presentation only. Every event carries the render's exact row key;
 * the scoped owner validates its displayed receipt before any native capture. */
export function SelectionColorRow({ row, ui = {}, callbacks }: { row: SelectionColorRowSnapshot; ui?: SelectionColorRowUi; callbacks: SelectionColorsCallbacks }) {
  const field = (name: SelectionColorField, enabled: boolean): ComponentProps<'input'> => ({
    type: 'text', readOnly: !enabled, autoComplete: 'off', spellCheck: false,
    'aria-invalid': ui.invalid === name,
    onFocus: event => { if (enabled) callbacks.field(row.key, name, { kind: 'focus', event }); },
    onBlur: event => { if (enabled) callbacks.field(row.key, name, { kind: 'blur', event }); },
    onChange: event => { if (enabled) callbacks.field(row.key, name, { kind: 'input', value: event.currentTarget.value,
      composing: ui.composing === name || (event.nativeEvent as InputEvent).isComposing === true }); },
    onCompositionStart: event => { if (enabled) callbacks.field(row.key, name, { kind: 'composition-start', value: event.currentTarget.value, event }); },
    onCompositionEnd: event => { if (enabled) callbacks.field(row.key, name, { kind: 'composition-end', value: event.currentTarget.value, event }); },
    onKeyDown: event => {
      event.stopPropagation();
      if (!enabled || event.nativeEvent.isComposing || ui.composing === name) return;
      if (callbacks.field(row.key, name, { kind: 'key', event }) === true) event.preventDefault();
    },
  });
  const picker = (className: string, children: ReactNode, ariaLabel = row.ariaLabel) =>
    <button type="button" className={className} data-inspector-selection-colors-action="picker" data-selection-color-picker aria-label={ariaLabel}
      aria-haspopup="dialog" aria-expanded={row.active} disabled={!row.controls.picker} onKeyDown={isolateInspectorPaintButtonKey}
      onClick={event => { if (row.controls.picker) callbacks.command(row.key, 'picker', event); }}>{children}</button>;
  if (row.fallback) return <button className="design-selection-color-row" type="button" aria-label={row.ariaLabel}
    data-color-variable-id={row.variableId || undefined} data-color-style-id={row.styleId || undefined}
    onKeyDown={isolateInspectorPaintButtonKey}>
    <span className="design-selection-color-row-main"><SelectionColorSwatch row={row} /><span className="design-selection-color-label" title={row.title}>{row.label}</span></span>
  </button>;
  return <div className={`design-selection-color-usage-row${row.binding === 'style' ? ' design-selection-color-style-row' : ''}${row.active ? ' is-active' : ''}`}
    data-selection-color-key={row.key} data-inspector-selection-colors-row={row.id}>
    {row.binding ? picker(row.binding === 'style' ? 'design-selection-color-style' : 'design-selection-color-variable', <>
      <SelectionColorSwatch row={row} /><span className={row.binding === 'style' ? 'design-selection-color-style-name' : 'design-selection-color-variable-name'} title={row.label}>{row.label}</span>
    </>) : <div className="design-selection-color-value">
      {picker('design-selection-color-picker-trigger', <SelectionColorSwatch row={row} />)}
      {row.hex.present ? <input {...field('hex', row.hex.enabled)} aria-label="Color" value={ui.hexDraft ?? row.hex.value} data-inspector-selection-colors-field="hex" data-selection-color-input="hex" />
        : picker('design-selection-color-gradient-label', row.label)}
      {row.opacity.present && <label className="design-selection-color-usage-opacity">
        <input {...field('opacity', row.opacity.enabled)} aria-label="Selection color opacity" value={ui.opacityDraft ?? row.opacity.value} data-inspector-selection-colors-field="opacity" data-selection-color-input="opacity" /><span>%</span>
      </label>}
    </div>}
    {row.binding ? <button className="design-selection-color-binding" type="button" aria-label={`Detach ${row.binding}`} title={`Detach ${row.binding}`}
      data-inspector-selection-colors-action="detach" disabled={!row.controls.detach} onKeyDown={isolateInspectorPaintButtonKey}
      onClick={event => { if (row.controls.detach) callbacks.command(row.key, 'detach', event); }}><InspectorPaintIcon name="detach" /></button>
      : <button className="design-selection-color-binding" type="button" aria-label="Style" title="Style" aria-haspopup="dialog" aria-expanded={row.libraryOpen}
        data-inspector-selection-colors-action="library" disabled={!row.controls.library} onKeyDown={isolateInspectorPaintButtonKey}
        onClick={event => { if (row.controls.library) callbacks.command(row.key, 'library', event); }}><InspectorPaintIcon name="fillStylesVariables" /></button>}
    <button className="design-selection-color-select" type="button" aria-label={row.selectLabel} title={row.selectLabel}
      data-inspector-selection-colors-action="select" data-selection-color-select disabled={!row.controls.select} onKeyDown={isolateInspectorPaintButtonKey}
      onClick={event => { if (row.controls.select) callbacks.command(row.key, 'select', event); }}><SelectionColorSelectIcon /></button>
  </div>;
}
