import type { CSSProperties } from 'react';
import type { PaintDefinitionRow } from '../../../nested-presentation-types';
import type { PaintNestedCommonProps } from '../types';
import { PaintButton } from '../../atoms/PaintEditorControls';
import { PaintEditorIcon } from '../../atoms/PaintEditorIcon';
import { PaintNestedField, nestedCheckboxKey } from '../atoms/PaintNestedField';

export function PaintDefinitionRows({ rows, callbacks, edit, edits }: PaintNestedCommonProps & { rows: readonly PaintDefinitionRow[] }) {
  return <div className="design-style-variable-create-paints">{rows.map(row => <div key={row.sourceIndex} className="design-style-variable-create-paint-row" data-paint-nested-row={row.sourceIndex}>
    <div className="design-style-variable-create-paint">
      <PaintButton className="design-style-variable-create-paint-swatch" aria-label={`Solid color hex: ${row.hex}`} onClick={() => callbacks.command({kind:'definition-paint-open',sourceIndex:row.sourceIndex})}>
        <span className="design-style-variable-create-swatch" style={{'--style-create-color':row.preview} as CSSProperties}/>
      </PaintButton>
      {row.colorInput ? <PaintNestedField control={{kind:'definition-paint',sourceIndex:row.sourceIndex,field:'color'}} value={row.hex} label="Color" enabled={row.editable} callbacks={callbacks} edit={edit} edits={edits}/>
        : <PaintButton className="design-style-variable-create-paint-label" onClick={() => callbacks.command({kind:'definition-paint-open',sourceIndex:row.sourceIndex})}>{row.label}</PaintButton>}
      <label className="design-style-variable-create-paint-opacity"><PaintNestedField control={{kind:'definition-paint',sourceIndex:row.sourceIndex,field:'opacity'}} value={row.opacityLabel} label="Opacity" enabled={row.editable} callbacks={callbacks} edit={edit} edits={edits}/><span>%</span></label>
    </div>
    <label className="design-style-variable-create-visibility" aria-label="Toggle visibility"><input type="checkbox" checked={row.visible} disabled={!row.editable} onKeyDown={nestedCheckboxKey(callbacks,'definition')} onChange={event=>{if(row.editable)callbacks.command({kind:'definition-toggle',sourceIndex:row.sourceIndex,visible:event.currentTarget.checked});}}/><PaintEditorIcon name={row.visible?'paintEye':'paintEyeDisabled'}/></label>
    <PaintButton className="design-style-variable-create-remove" aria-label="Remove" icon="minus" enabled={row.editable} onClick={()=>callbacks.command({kind:'definition-remove',sourceIndex:row.sourceIndex})}/>
  </div>)}</div>;
}
