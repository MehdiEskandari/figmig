import type { PaintLocalStyleProps } from '../types';
import { PaintButton } from '../../atoms/PaintEditorControls';
import { PaintNestedIcon } from '../atoms/PaintNestedIcon';
import { PaintNestedField, nestedSurfaceKey, nestedCheckboxKey } from '../atoms/PaintNestedField';

export function PaintLocalStyleEditor({ snapshot, callbacks, position, edit, idPrefix='paint-local-style' }: PaintLocalStyleProps) {
  const titleId=`${idPrefix}-properties`;
  return <div className="design-text-style-editor design-color-style-editor" role="dialog" aria-label="Edit color style" data-paint-nested-local-style={snapshot.styleId}
    style={{left:position.left,top:position.top,height:Math.min(snapshot.height,position.availableHeight)}} onKeyDown={nestedSurfaceKey(callbacks,'local-style')}>
    <header className="design-text-style-editor-head"><h2>Edit color style</h2><div className="design-text-style-editor-head-actions">
      <PaintButton aria-label="Delete style" title="Delete style" icon="minus" enabled={snapshot.editable} onClick={()=>callbacks.command({kind:'style-delete'})}/>
      <PaintButton aria-label="Close" title="Close" icon="close" onClick={()=>callbacks.command({kind:'style-close'})}/>
    </div></header>
    <div className="design-color-style-editor-preview" role="img"><span style={{background:snapshot.preview}}/></div>
    <div className="design-text-style-editor-meta">
      <label><span>Name</span><PaintNestedField control={{kind:'style-metadata',field:'name'}} value={snapshot.name} placeholder="New color style" label="Name" enabled={snapshot.editable} callbacks={callbacks} edit={edit}/></label>
      <label><span>Description</span><PaintNestedField control={{kind:'style-metadata',field:'description'}} value={snapshot.description} multiline rows={1} placeholder="What's it for?" label="Description" enabled={snapshot.editable} callbacks={callbacks} edit={edit}/></label>
    </div>
    <section className="design-color-style-editor-properties" aria-labelledby={titleId}><div className="design-color-style-editor-properties-head"><h2 id={titleId}>Properties</h2><PaintButton aria-label="Add fill" title="Add fill" icon="plus" enabled={snapshot.editable} onClick={()=>callbacks.command({kind:'style-add'})}/></div>
      <div className="design-color-style-editor-list" role="grid" aria-label="Color properties">{snapshot.rows.length?snapshot.rows.map(row=><div key={row.sourceIndex} className={`design-color-style-editor-row${row.visible?'':' is-hidden'}`} role="row" data-paint-nested-row={row.sourceIndex}>
        <span className="design-color-style-editor-swatch" style={{background:row.preview}}/>
        {row.solid?<label className="design-color-style-editor-color"><span>Color</span><PaintNestedField control={{kind:'style-paint',sourceIndex:row.sourceIndex,field:'color'}} role="combobox" value={row.hex} label="Color" enabled={row.editable} callbacks={callbacks} edit={edit}/></label>:<span className="design-color-style-editor-kind">{row.kindLabel}</span>}
        <label className="design-color-style-editor-opacity"><PaintNestedField control={{kind:'style-paint',sourceIndex:row.sourceIndex,field:'opacity'}} value={row.opacityLabel} label="%" enabled={row.editable} callbacks={callbacks} edit={edit}/><span>%</span></label>
        <label className="design-color-style-editor-visibility" title={row.visible?'Hide fill':'Show fill'}><input type="checkbox" aria-label="Toggle visibility" checked={row.visible} disabled={!row.editable}
          onKeyDown={nestedCheckboxKey(callbacks,'local-style')} onChange={event=>{if(row.editable)callbacks.command({kind:'style-toggle',sourceIndex:row.sourceIndex,visible:event.currentTarget.checked});}}/><span aria-hidden="true"><PaintNestedIcon name={row.visible?'eye':'eyeDisabled'}/></span></label>
        <PaintButton aria-label="Remove" title="Remove" icon="minus" enabled={row.editable} onClick={()=>callbacks.command({kind:'style-remove',sourceIndex:row.sourceIndex})}/>
      </div>):<div className="design-color-style-editor-empty">No fills</div>}</div>
    </section>
  </div>;
}
