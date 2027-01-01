import type { CSSProperties } from 'react';
import type { PaintDefinitionProps } from '../types';
import { PaintButton } from '../../atoms/PaintEditorControls';
import { PaintEditorIcon } from '../../atoms/PaintEditorIcon';
import { PaintNestedIcon } from '../atoms/PaintNestedIcon';
import { PaintNestedField, nestedMenuKey, nestedSurfaceKey } from '../atoms/PaintNestedField';
import { PaintDefinitionRows } from '../molecules/PaintDefinitionRows';

export function PaintDefinitionForm({ snapshot, callbacks, position, edit, edits }: PaintDefinitionProps) {
  const style=snapshot.tab==='style';
  return <section className={`design-style-variable-create-dialog${style?' is-style':` is-variable${snapshot.collections.length?'':' has-no-collections'}`}`} role="dialog" aria-label="Variable and style creation" tabIndex={-1}
    data-paint-nested-definition="true" style={{left:position.left,top:position.top,'--style-create-extra-height':`${position.extraHeight}px`} as CSSProperties} onKeyDown={nestedSurfaceKey(callbacks,'definition')}>
    <h2 className="design-color-picker-sr-only">Variable and style creation</h2>
    <header className="design-style-variable-create-head"><div className="design-style-variable-create-tabs" role="tablist" aria-label="Variable and style creation">
      {(['style','variable'] as const).map(tab=><PaintButton key={tab} role="tab" aria-selected={snapshot.tab===tab} className={snapshot.tab===tab?'is-active':''} enabled={snapshot.editable} onClick={()=>callbacks.command({kind:'definition-tab',tab})}><span aria-hidden="true">{tab==='style'?'Style':'Variable'}</span><span>{tab==='style'?'Style':'Variable'}</span></PaintButton>)}
    </div><PaintButton className="design-style-variable-create-close" aria-label="Close" icon="close" onClick={()=>callbacks.command({kind:'definition-close'})}/></header>
    {style?<div className="design-style-variable-create-style-form">
      <div className="design-style-variable-create-preview" style={{background:snapshot.preview}}/>
      <div className="design-style-variable-create-style-fields">
        <label><span>Name</span><PaintNestedField control={{kind:'definition-metadata',field:'name'}} value={snapshot.name} label="Name" placeholder="New color style" enabled={snapshot.editable} callbacks={callbacks} edit={edit} edits={edits}/></label>
        <label><span>Description</span><PaintNestedField control={{kind:'definition-metadata',field:'description'}} value={snapshot.description} label="Description" placeholder="What's it for?" multiline enabled={snapshot.editable} callbacks={callbacks} edit={edit} edits={edits}/></label>
      </div>
      <div className="design-style-variable-create-properties-head"><h3>Properties</h3><PaintButton aria-label="Add fill" icon="plus" enabled={snapshot.editable} onClick={()=>callbacks.command({kind:'definition-add'})}/></div>
      <PaintDefinitionRows rows={snapshot.rows} callbacks={callbacks} edit={edit} edits={edits}/>
      <footer className="design-style-variable-create-footer"><PaintButton enabled={snapshot.editable} onClick={()=>callbacks.command({kind:'definition-submit'})}>{snapshot.submitLabel}</PaintButton></footer>
    </div>:<div className="design-style-variable-create-variable-form"><div className="design-style-variable-create-variable-rows">
      {snapshot.collections.length>0&&<label><span>Collection</span><PaintButton role="combobox" aria-label="Collection" aria-haspopup="listbox" aria-expanded={snapshot.collectionMenuOpen} enabled={snapshot.editable} onKeyDown={nestedMenuKey(callbacks,'definition-collection')} onClick={()=>callbacks.command({kind:'definition-collection-toggle'})}><span>{snapshot.collectionLabel}</span><PaintEditorIcon name="caretDown"/></PaintButton></label>}
      <label><span>Name</span><PaintNestedField control={{kind:'definition-metadata',field:'name'}} value={snapshot.name} label="Name" enabled={snapshot.editable} callbacks={callbacks} edit={edit} edits={edits}/></label>
      <label><span>Value</span><span className="design-style-variable-create-value">
        {snapshot.alias.shown?<><PaintButton className="design-style-variable-create-alias" aria-label={snapshot.alias.label} onClick={()=>callbacks.command({kind:'alias-open',tab:'libraries'})}><i style={{'--style-create-color':snapshot.alias.color} as CSSProperties}/><span>{snapshot.alias.label}</span></PaintButton><PaintButton className="design-style-variable-create-detach" aria-label="Detach alias" enabled={snapshot.editable} onClick={()=>callbacks.command({kind:'alias-detach'})}><PaintNestedIcon name="variableDetach"/></PaintButton></>
          :<span className="design-style-variable-create-direct"><PaintButton aria-label={`Solid color hex: ${snapshot.direct.hex}`} onClick={()=>callbacks.command({kind:'alias-open',tab:'custom'})}><i style={{'--style-create-color':snapshot.direct.color} as CSSProperties}/></PaintButton><PaintNestedField control={{kind:'definition-value',field:'color'}} value={snapshot.direct.hex} label="Color" enabled={snapshot.editable} callbacks={callbacks} edit={edit} edits={edits}/><label className="design-style-variable-create-value-opacity"><PaintNestedField control={{kind:'definition-value',field:'opacity'}} value={snapshot.direct.opacityLabel} label="Opacity" enabled={snapshot.editable} callbacks={callbacks} edit={edit} edits={edits}/><span>%</span></label></span>}
      </span></label>
    </div>
      {snapshot.collectionMenuOpen&&<div className="design-style-variable-create-collection-menu" role="listbox" aria-label="Collection" onKeyDown={nestedMenuKey(callbacks,'definition-collection')}>
        {snapshot.collections.map(option=><PaintButton key={option.id} role="option" aria-selected={option.selected} enabled={option.enabled} onClick={()=>callbacks.command({kind:'definition-collection',id:option.id})}><span className={`design-style-variable-create-check${option.selected?' is-visible':''}`}><PaintEditorIcon name="checkSmall"/></span><span>{option.label}</span></PaintButton>)}
      </div>}
      <footer className="design-style-variable-create-footer"><PaintButton enabled={snapshot.editable} onClick={()=>callbacks.command({kind:'definition-submit'})}>{snapshot.submitLabel}</PaintButton></footer>
    </div>}
  </section>;
}
