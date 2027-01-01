import type { CSSProperties } from 'react';
import type { PaintEditorCommand, PaintEditorControl } from '../../engine-types';
import type { PaintEditorComponentProps } from '../types';
import { PaintButton, PaintInput, menuKey } from '../atoms/PaintEditorControls';
import { PaintEditorIcon } from '../atoms/PaintEditorIcon';

export function PaintEditorMedia({snapshot,callbacks,edit}:PaintEditorComponentProps) {
  const media=snapshot.media;if(!media)return null;const video=media.kind==='VIDEO';const label=video?'Video scale mode':'Image scale mode';
  // The native scalar port emits a filter declaration, never an arbitrary style object.
  const filter=media.filterStyle.match(/(?:^|;)\s*filter\s*:\s*([^;]+)/)?.[1];
  return <div className={`design-color-picker-nested-panel design-color-picker-media-panel${video?' is-video':''}`}>
    <div className="design-color-picker-media-settings-row">
      <label className="design-color-picker-sr-only">{label}</label>
      <PaintButton className="design-color-picker-media-scale-select" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={media.scaleMenuOpen} enabled={snapshot.interactive}
        onKeyDown={menuKey(callbacks,'media-scale')} onClick={()=>callbacks.updateUi({mediaScaleMenuOpen:!media.scaleMenuOpen})}><span>{media.scaleLabel}</span><PaintEditorIcon name="caretDown"/></PaintButton>
      {media.tileScale.visible&&<PaintInput className="design-fill-picker-input" control={{kind:'field',field:'scale'}} value={`${media.tileScale.value}%`} label="Tile scale" enabled={media.tileScale.enabled} callbacks={callbacks} edit={edit} style={{width:64,height:24}}/>}
      <PaintButton className="design-color-picker-media-rotate" aria-label="Rotate 90º" title="Rotate 90º" icon="rotate90Right" enabled={media.rotate} onClick={()=>callbacks.command({kind:'media-rotate'})}/>
      {media.scaleMenuOpen&&<div className="design-color-picker-media-scale-menu" role="listbox" aria-label={label} onKeyDown={menuKey(callbacks,'media-scale')}>
        {media.scaleOptions.map(option=><PaintButton key={option.value} className={`design-color-picker-media-scale-option${option.selected?' is-active':''}`} role="option" aria-selected={option.selected} tabIndex={option.selected?0:-1} enabled={option.enabled}
          onClick={()=>callbacks.command({kind:'media-mode',value:option.value as Extract<PaintEditorCommand,{kind:'media-mode'}>['value']})}>{option.selected?<PaintEditorIcon name="checkSmall"/>:<span/>}<span>{option.label}</span></PaintButton>)}
      </div>}
    </div>
    <div className={`design-color-picker-media-preview${media.assetUrl?' has-media':''}`}>
      {!video&&media.assetUrl&&<img className="design-color-picker-media-preview-image" src={media.assetUrl} alt="" draggable={false} style={{filter,transform:media.rotation?`rotate(${media.rotation}deg)`:undefined}}/>}
      {video&&(media.videoUrl?<video className="design-color-picker-media-preview-video" src={media.videoUrl} poster={media.assetUrl||undefined} controls playsInline preload="metadata" aria-label={media.mediaName||'Video preview'}/>:media.assetUrl?<img className="design-color-picker-media-preview-image" src={media.assetUrl} alt="" draggable={false}/>:<span className="design-color-picker-media-video-icon" aria-hidden="true"><PaintEditorIcon name="paintVideo"/></span>)}
      {!video&&<div className="design-color-picker-media-preview-overlay"><div className="design-color-picker-media-actions">
        <PaintButton className="design-color-picker-upload-button" enabled={media.upload} onClick={()=>callbacks.surface('upload-image')}>{media.uploadLabel}<span className="design-color-picker-sr-only">Current selection has a fill</span></PaintButton>
        <PaintButton className="design-color-picker-make-button" enabled={media.makeImage} data-paint-editor-capability={media.makeImageAction} onClick={()=>callbacks.command({kind:'make-image'})}>Make an image</PaintButton>
      </div></div>}
    </div>
    {video?<div className="design-color-picker-video-actions"><PaintButton className="design-color-picker-upload-button" enabled={media.upload} onClick={()=>callbacks.surface('upload-video')}>{media.uploadLabel}</PaintButton>{media.mediaName&&<span className="design-color-picker-video-name" title={media.mediaName}>{media.mediaName}</span>}</div>:<div className="design-color-picker-media-adjustments">
      {media.adjustments.map(adjustment=>{const control:PaintEditorControl={kind:'media-adjustment',field:adjustment.key};return <label key={adjustment.key} className="design-color-picker-media-adjust-row"><span className="design-color-picker-media-adjust-label">{adjustment.label}</span><span className="design-color-picker-media-slider-wrap">
        <input className="design-color-picker-media-slider" type="range" min={adjustment.min} max={adjustment.max} step={adjustment.step} value={adjustment.value} disabled={!adjustment.enabled} aria-label={adjustment.label} data-paint-editor-control={`media-adjustment:${adjustment.key}`}
          onFocus={event=>{if(adjustment.enabled)callbacks.field(control,{kind:'focus',event});}}
          onBlur={event=>{if(adjustment.enabled)callbacks.field(control,{kind:'blur',event});}}
          onChange={event=>{if(adjustment.enabled)callbacks.field(control,{kind:'input',value:event.currentTarget.value,composing:false});}}
          onPointerDown={event=>{if(adjustment.enabled&&callbacks.pointer(control,event))event.preventDefault();}}
          onKeyDown={event=>{event.stopPropagation();if(adjustment.enabled&&!event.nativeEvent.isComposing&&callbacks.sliderKey(control,event))event.preventDefault();}}/>
      </span></label>;})}
    </div>}
  </div>;
}
export function PaintEditorPattern({snapshot,callbacks,edit}:PaintEditorComponentProps) {
  const pattern=snapshot.pattern;if(!pattern)return null;
  return <div className="design-color-picker-nested-panel design-color-picker-pattern-panel" data-paint-editor-renderer-supported={pattern.rendererSupported}>
    <div className={`design-color-picker-pattern-source${pattern.assetUrl?' has-pattern-source':''}`} style={{'--pattern-color':pattern.color,backgroundImage:pattern.assetUrl?`url(${JSON.stringify(pattern.assetUrl)})`:undefined} as CSSProperties}>
      <div className="design-color-picker-pattern-source-overlay"><PaintButton className={`design-color-picker-pattern-source-button${pattern.sourcePicking?' is-active':''}`} enabled={pattern.sourceEnabled} aria-pressed={pattern.sourcePicking} onClick={()=>callbacks.command({kind:'pattern-pick-source'})}><span className="design-color-picker-pattern-source-icon" aria-hidden="true"/><span>Select source…</span></PaintButton></div>
    </div>
    <div className="design-color-picker-pattern-row"><span className="design-color-picker-pattern-label">Tile type</span><div className="design-color-picker-pattern-segmented" role="radiogroup" aria-label="Tile type">
      {pattern.tileTypes.map(option=><PaintButton key={option.value} className={`design-color-picker-pattern-segment${option.selected?' is-active':''}`} role="radio" aria-checked={option.selected} title={option.label} aria-label={option.label} enabled={option.enabled} onClick={()=>callbacks.command({kind:'pattern-setting',field:'tile-type',value:option.value})}><span className={`design-color-picker-pattern-tile-icon design-color-picker-pattern-tile-icon--${option.value.toLowerCase()}`} aria-hidden="true"/><span className="design-color-picker-pattern-hidden-text">{option.label}</span></PaintButton>)}
    </div></div>
    {pattern.fields.map(field=>{if(!['scale','spacing-x','spacing-y'].includes(field.key))return null;const key=field.key as 'scale'|'spacing-x'|'spacing-y';return <label key={key} className={`design-color-picker-pattern-row${key==='spacing-y'?' design-color-picker-pattern-row--sub':''}`}>
      <span className="design-color-picker-pattern-label" aria-hidden={key==='spacing-y'||undefined}>{key==='scale'?'Scale':key==='spacing-x'?'Spacing':''}</span><span className="design-color-picker-pattern-field">
        {key==='scale'?<span className="design-color-picker-pattern-field-icon" aria-hidden="true"><PaintEditorIcon name="lockAspectRatio"/></span>:<span className="design-color-picker-pattern-field-prefix" aria-hidden="true">{key==='spacing-x'?'X':'Y'}</span>}
        <PaintInput className="design-fill-picker-input" control={{kind:'pattern-field',field:key}} value={field.value} label={field.label} enabled={field.enabled} callbacks={callbacks} edit={edit}/>
      </span></label>;})}
    <div className="design-color-picker-pattern-row design-color-picker-pattern-row--alignment"><span className="design-color-picker-pattern-label">Alignment</span><div className="design-color-picker-pattern-anchor" role="radiogroup" aria-label="Anchor point">
      {pattern.anchors.map(option=><PaintButton key={option.value} className={`design-color-picker-pattern-anchor-button${option.selected?' is-active':''}`} role="radio" aria-checked={option.selected} title={option.label} aria-label={option.label} enabled={option.enabled} onClick={()=>callbacks.command({kind:'pattern-setting',field:'anchor',value:option.value})}><span>{option.label}</span></PaintButton>)}
    </div></div>
  </div>;
}
