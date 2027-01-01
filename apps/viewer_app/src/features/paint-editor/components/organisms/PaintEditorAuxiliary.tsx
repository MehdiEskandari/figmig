import type { PaintEditorComponentProps, PaintEditorPosition } from '../types';
import { PaintButton } from '../atoms/PaintEditorControls';
import { ShaderGallery, ShaderUpgrade, type ShaderGalleryCallbacks } from './ShaderGallery';

/** Adjacent picker carriers receive positions from the scoped DOM host. They do
 * not acquire another focus, document listener, or coordinate state owner. */
export function PaintEditorShader({snapshot,callbacks,position}:PaintEditorComponentProps&{position:PaintEditorPosition}) {
  return <ShaderGallery shader={snapshot.shader} interactive={snapshot.interactive} effect={snapshot.target.collection==='effects'} position={position} callbacks={shaderCallbacks(callbacks,'shaderOpen')}/>;
}
function shaderCallbacks(callbacks:PaintEditorComponentProps['callbacks'],close:'shaderOpen'|'shaderUpgradeOpen'):ShaderGalleryCallbacks {
  return {query:value=>callbacks.updateUi({shaderSearch:value}),preset:id=>callbacks.command({kind:'shader-preset',id}),
    action:action=>callbacks.command({kind:'shader-action',action}),close:()=>callbacks.updateUi({[close]:false}),key:event=>callbacks.key(event)};
}
export function PaintEditorShaderUpgrade({snapshot,callbacks}:PaintEditorComponentProps) {
  return <ShaderUpgrade open={snapshot.shader.upgradeOpen} interactive={snapshot.interactive} callbacks={shaderCallbacks(callbacks,'shaderUpgradeOpen')}/>;
}
export function PaintEditorProviderViewer({snapshot,callbacks,position}:PaintEditorComponentProps&{position:PaintEditorPosition}) {
  const viewer=snapshot.nested.providerViewer;if(!viewer)return null;
  return <section className={`design-provider-fill-style-viewer${viewer.description?' has-description':''}`} role="dialog" aria-label="View color style" tabIndex={-1} style={{left:position.left,top:position.top,height:Math.min(viewer.height,position.availableHeight)}}
    onKeyDown={event=>{event.stopPropagation();if(!event.nativeEvent.isComposing&&callbacks.key(event))event.preventDefault();}}>
    <header><h2>View color style</h2><PaintButton aria-label="Close" icon="close" onClick={()=>callbacks.updateUi({providerStyleViewerId:''})}/></header>
    <div className="design-provider-fill-style-viewer-preview" role="img"><span className={`design-provider-fill-style-viewer-preview-shell${viewer.missingImageResource?' is-missing-resource':''}`}>{viewer.missingImageResource?<span className="design-provider-fill-style-viewer-missing-icon" aria-hidden="true">?</span>:<span className="design-provider-fill-style-viewer-preview-paint" style={{background:viewer.preview}}/>}</span></div>
    <div className="design-provider-fill-style-viewer-name"><span>Name</span><strong title={viewer.name}>{viewer.name}</strong></div>{viewer.description&&<div className="design-provider-fill-style-viewer-description"><span>Description</span><strong title={viewer.description}>{viewer.description}</strong></div>}
    <div className="design-provider-fill-style-viewer-properties"><h2>Properties</h2><PaintButton aria-label="Add fill" icon="plus" data-paint-editor-inert="true"/></div>
    <div className="design-provider-fill-style-viewer-rows" role="grid">{viewer.rows.map((row,index)=><div key={index} className="design-provider-fill-style-viewer-row" role="row">
      <span className="design-provider-fill-style-viewer-grabber" aria-hidden="true"/>
      {row.unresolvedVariable?<PaintButton className="design-provider-fill-style-viewer-variable" aria-label={`Color Variable with value #${row.hex} · ${row.opacityLabel}%`} data-paint-editor-inert="true"><i style={{background:`#${row.hex}`}}/><span>Color Variable</span></PaintButton>
        :row.type==='IMAGE'?<div className="design-provider-fill-style-viewer-value design-provider-fill-style-viewer-value--image"><PaintButton aria-label="Image" data-paint-editor-inert="true"><span>Image</span></PaintButton><label><input type="text" value={row.opacityLabel} aria-label="%" readOnly/><span>%</span></label></div>
        :<div className="design-provider-fill-style-viewer-value"><PaintButton className="design-provider-fill-style-viewer-chit" aria-label={`Solid color hex: ${row.hex}`} data-paint-editor-inert="true"><i style={{background:`#${row.hex}`}}/></PaintButton><label className="design-provider-fill-style-viewer-color"><span>Color</span><input type="text" role="combobox" aria-label="Color" value={row.hex} readOnly/></label><label className="design-provider-fill-style-viewer-opacity"><input type="text" aria-label="%" value={row.opacityLabel} readOnly/><span>%</span></label></div>}
      <PaintButton className="design-provider-fill-style-viewer-action" aria-label="Toggle visibility" role="checkbox" aria-checked={row.visible} data-paint-editor-inert="true" icon={row.visible?'paintEye':'paintEyeDisabled'}/><PaintButton className="design-provider-fill-style-viewer-action" aria-label="Remove" icon="minus" data-paint-editor-inert="true"/>
    </div>)}</div>
  </section>;
}
