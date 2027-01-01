import type { CSSProperties } from 'react';
import type { StoreApi } from 'zustand';
import type { PencilState } from '../../store';
import type { PencilPaintRow as Row } from '../../types';
import { PencilField } from '../atoms/PencilField';
import { PaintEditorIcon } from '../../../paint-editor/components/atoms/PaintEditorIcon';

export function PencilPaintRow({ row, multi, editable, store, token }: { row: Row; multi: boolean; editable: boolean; store: StoreApi<PencilState>; token: string }) {
  const variable = !!row.variableName, style = { '--design-pencil-color': row.color } as CSSProperties;
  const variableLabel = `Color Variable ${row.variableName} with value #${row.compactHex} · ${row.opacity}%`;
  const label = variable ? `${variableLabel}${row.boundOpen ? ' Detach variable' : ''}`
    : `Solid color hex: ${row.hex} Color ${row.hex} Opacity${multi ? ' Toggle visibility Remove' : ''}`;
  return <div className={`design-pencil-color-row${multi ? ' is-multi-paint' : ''}${variable ? ' is-variable-paint' : ''}${row.visible ? '' : ' is-hidden'}${row.active ? ' is-active' : ''}`}
    role="row" aria-label={label} aria-selected={row.active || undefined} data-design-pencil-paint-row={row.index}>
    {multi && <span className="design-pencil-paint-grabber" aria-hidden="true"><svg width="16" height="32" viewBox="0 0 16 32"><path fill="currentColor" fillRule="evenodd" d="M5 12.5h6v1H5zm0 3h6v1H5zm0 3h6v1H5z" /></svg></span>}
    <div className={`design-pencil-color-grid-row${variable ? ' is-variable-paint' : ''}`} role="gridcell" aria-label={label}>
      {variable ? <>
        <button type="button" className="design-pencil-variable-value" aria-label={variableLabel} title={row.variableName}
          aria-describedby={`design-pencil-variable-hint-${row.index}`} aria-haspopup="dialog" aria-expanded={row.boundOpen} disabled={!editable}
          data-design-pencil-bound-variable-open={row.index} data-design-menu-trigger="paint-apply-styles-strokes" data-design-paint-editor-open="true"
          onClick={event => store.getState().openPicker(token, { kind: 'variable', index: row.index }, event.currentTarget)}>
          <span className="design-pencil-variable-chit" style={style} aria-hidden="true" /><span className="design-pencil-variable-name">{row.variableLabel}</span>
        </button><span id={`design-pencil-variable-hint-${row.index}`} className="inspector-visually-hidden">Click to edit color variable</span>
        <button type="button" className="design-pencil-variable-detach" aria-label="Detach variable" title="Detach variable" disabled={!editable}
          onClick={event => { if (store.getState().command(token, { kind: 'detach', index: row.index })) store.getState().openPicker(token, { kind: 'detached', index: row.index }, event.currentTarget); }}>
          <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8.111 11.648a.5.5 0 0 1 .708.707l-1.232 1.232a2 2 0 0 0 2.828 2.828l1.232-1.232a.5.5 0 0 1 .707.707l-1.232 1.232A3 3 0 0 1 6.88 12.88zM6.147 6.147a.5.5 0 0 1 .629-.065l.078.065 11 11 .064.078a.5.5 0 0 1-.693.693l-.078-.064-11-11-.065-.078a.5.5 0 0 1 .065-.63m6.844.627a3 3 0 0 1 4.238 4.237l-.107.111-1.232 1.233a.5.5 0 0 1-.707-.707l1.232-1.233.138-.151a2.002 2.002 0 0 0-2.815-2.815l-.15.138-1.233 1.232a.5.5 0 0 1-.707-.707L12.88 6.88z" /></svg>
        </button>
      </> : <>
        <button type="button" className="design-pencil-color-swatch" aria-label={`Solid color hex: ${row.hex}`} title={`#${row.hex}`}
          aria-haspopup="dialog" aria-expanded={row.active} style={style} disabled={!editable}
          data-design-pencil-color-open="true" data-design-pencil-paint-index={row.index} data-design-paint-editor-open="true" data-design-collection="designPencilStrokes" data-design-index={row.index}
          onClick={event => store.getState().openPicker(token, { kind: 'color', index: row.index }, event.currentTarget)} />
        <label className="design-pencil-color-field"><span>Color</span><PencilField store={store} token={token} target={{ kind: 'paint', field: 'hex', index: row.index }}
          value={row.hex} label="Color" enabled={editable} hex /></label>
        <label className="design-pencil-opacity-field" aria-label="Opacity"><PencilField store={store} token={token} target={{ kind: 'paint', field: 'opacity', index: row.index }}
          value={row.opacity} label="Opacity" enabled={editable} /><span>%</span></label>
      </>}
    </div>
    {multi && <>
      <button type="button" className={`design-pencil-paint-action${row.visible ? '' : ' is-off'}`} role="checkbox" aria-checked={row.visible}
        data-design-pencil-paint-visibility={row.index}
        aria-label={row.visible ? 'Toggle visibility' : 'Show stroke'} title={row.visible ? 'Toggle visibility' : 'Show stroke'} disabled={!editable}
        onClick={() => store.getState().command(token, { kind: 'visibility', index: row.index })}>{row.visible ? <svg width="16" height="16" fill="none" viewBox="0 0 16 16" data-fpl-icon-size="16" aria-hidden="true"><path fill="var(--fpl-icon-color, var(--color-icon, currentColor))" fillRule="evenodd" clipRule="evenodd" d="M3.035 8.07 3.01 8l.026-.07q.064-.155.235-.412a5.6 5.6 0 0 1 1.053-1.121C5.257 5.627 6.54 5 8 5s2.743.628 3.677 1.397c.465.383.821.783 1.053 1.121.116.17.191.31.235.413L12.99 8l-.026.07q-.064.155-.235.412a5.6 5.6 0 0 1-1.053 1.121C10.743 10.373 9.46 11 8 11s-2.743-.628-3.677-1.397A5.6 5.6 0 0 1 3.27 8.482a2.5 2.5 0 0 1-.235-.413M2 8c0-1 2.5-4 6-4s6 3 6 4-2.5 4-6 4-6-3-6-4m6 1a1 1 0 1 0 0-2 1 1 0 0 0 0 2" /></svg> : <PaintEditorIcon name="paintEyeDisabled" />}</button>
      <button type="button" className="design-pencil-paint-action" aria-label="Remove" title="Remove" disabled={!editable}
        data-design-pencil-paint-remove={row.index}
        onClick={() => store.getState().command(token, { kind: 'remove', index: row.index })}><PaintEditorIcon name="minus" /></button>
    </>}
  </div>;
}
