import type { CSSProperties, RefObject, PointerEventHandler } from 'react';
import type { StoreApi } from 'zustand';
import type { GuidesState } from '../../features/inspector-guides/store';
import type { GuideField, GuideMenu, GuideRow } from '../../features/inspector-guides/types';
import { InspectorGuideField } from '../atoms/InspectorGuideField';
import { InspectorGuideIcon } from '../atoms/InspectorGuideIcon';

export function InspectorGuideSettings({ store, token, row, index, style, dialogRef, open, close, color, drag }:
  { store: StoreApi<GuidesState>; token: string; row: GuideRow; index: number; style: CSSProperties; dialogRef: RefObject<HTMLDivElement | null>;
    open(menu: GuideMenu, element: HTMLElement): void; close(): void; color(element: HTMLElement): void;
    drag: { onPointerDown: PointerEventHandler<HTMLDivElement>; onPointerMove: PointerEventHandler<HTMLDivElement>;
      onPointerUp: PointerEventHandler<HTMLDivElement>; onPointerCancel: PointerEventHandler<HTMLDivElement>; onLostPointerCapture: PointerEventHandler<HTMLDivElement> } }) {
  const axis = row.type !== 'GRID', label = row.type === 'ROWS' ? 'Rows' : row.type === 'COLUMNS' ? 'Columns' : 'Grid';
  const spacing = row.alignment === 'STRETCH' ? 'Margin' : 'Offset';
  const alignment = row.alignment === 'MIN' ? row.type === 'ROWS' ? 'Top' : 'Left' : row.alignment === 'MAX' ? row.type === 'ROWS' ? 'Bottom' : 'Right' : row.alignment === 'CENTER' ? 'Center' : 'Stretch';
  const field = (name: GuideField, label: string, disabled = false, variable = true) => <InspectorGuideField key={name}
    store={store} token={token} row={row} index={index} field={name} label={`Layout guide ${label.toLowerCase()}`} disabled={disabled} variable={variable}
    openVariable={element => open({ kind: 'variables', index, field: name, parent: true }, element)} />;
  return <div ref={dialogRef} className="design-flyout-popover design-dialog-popover design-layout-guide-settings-popover" style={style}
    role="dialog" aria-label="Layout guide settings" data-layout-guide-popover={`layout-guide-settings-${index}`} data-design-readonly-allowed="true">
    <div className="design-popover-header" data-layout-guide-drag-handle={`layout-guide-settings-${index}`} {...drag}><h3 className="design-popover-title">
      <button className="design-layout-guide-settings-control design-layout-guide-settings-type" type="button" role="combobox" aria-haspopup="listbox"
        aria-expanded={store.getState().menu?.kind === 'type'} data-design-menu-trigger={`layout-guide-settings-type-${index}`} aria-label="Layout guide type"
        onClick={event => open({ kind: 'type', index, parent: true }, event.currentTarget)}><span className="design-layout-guide-type-label">{label}</span><span className="design-layout-guide-type-caret"><InspectorGuideIcon name="caretDown" /></span></button>
    </h3><button className="design-layout-guide-settings-close" type="button" aria-label="Close" title="Close" data-design-layout-guide-settings-close="true" onClick={close}><InspectorGuideIcon name="close" /></button></div>
    <div className="design-popover-body">
      <div className="design-layout-guide-settings-row"><span className="design-layout-guide-settings-label">{axis ? 'Count' : 'Size'}</span>{axis ? field('count', 'count', false, false) : field('size', 'size')}</div>
      <div className="design-layout-guide-settings-row"><span className="design-layout-guide-settings-label">Color</span><div className="design-layout-guide-settings-color-grid"><div className="design-layout-guide-settings-color-value">
        <button className="design-layout-guide-color-button" type="button" aria-label={`Solid color hex: ${row.hex}`} data-design-layout-guide-color-open={index} aria-haspopup="dialog" data-design-readonly-allowed="true"
          onClick={event => color(event.currentTarget)}><span className="design-layout-guide-settings-swatch" style={{ background: row.color }} /></button>{field('hex', 'color hex', false, false)}{field('opacity', 'opacity', false, false)}
      </div></div></div>
      {axis && <>
        <div className="design-layout-guide-settings-row"><span className="design-layout-guide-settings-label">Type</span><button className="design-layout-guide-settings-control design-layout-guide-settings-type" type="button" role="combobox" aria-haspopup="listbox"
          aria-expanded={store.getState().menu?.kind === 'alignment'} data-design-menu-trigger={`layout-guide-settings-stripe-type-${index}`} aria-label="Layout guide stripe type" onClick={event => open({ kind: 'alignment', index, parent: true }, event.currentTarget)}>
          <span className="design-layout-guide-type-label">{alignment}</span><span className="design-layout-guide-type-caret"><InspectorGuideIcon name="caretDown" /></span></button></div>
        <div className="design-layout-guide-settings-row"><span className="design-layout-guide-settings-label">{row.type === 'ROWS' ? 'Height' : 'Width'}</span>{field('size', row.type === 'ROWS' ? 'height' : 'width', row.alignment === 'STRETCH')}</div>
        <div className="design-layout-guide-settings-row"><span className="design-layout-guide-settings-label">{spacing}</span>{field('margin', spacing)}</div>
        <div className="design-layout-guide-settings-row"><span className="design-layout-guide-settings-label">Gutter</span>{field('gutter', 'gutter')}</div>
      </>}
    </div>
  </div>;
}
