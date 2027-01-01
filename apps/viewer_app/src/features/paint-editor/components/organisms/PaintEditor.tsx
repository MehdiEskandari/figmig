import {Fragment, type CSSProperties } from 'react';
import type { PaintEditorType } from '../../engine-types';
import type { PaintEditorUi } from '../../presentation-types';
import type { PaintEditorComponentProps, PaintEditorProps, PaintEditorPosition } from '../types';
import { PaintButton, menuKey } from '../atoms/PaintEditorControls';
import { PaintEditorIcon, type PaintEditorIconName } from '../atoms/PaintEditorIcon';
import { PaintEditorSolid, PaintEditorGradient } from '../molecules/PaintEditorSolidGradient';
import { PaintEditorMedia, PaintEditorPattern } from '../molecules/PaintEditorMediaPattern';
import { PaintEditorLibraries, PaintEditorSwatches } from './PaintEditorLibraries';

export function PaintEditorContrast({snapshot,callbacks,position}:PaintEditorComponentProps & {readonly position?:PaintEditorPosition}) {
  const contrast=snapshot.contrast;if(!contrast.visible||!contrast.open)return null;
  const overlay=(left:number,top:number,width:number,height:number):CSSProperties|undefined=>position?{
    position:'fixed',left:`clamp(12px, ${position.left+left}px, calc(100vw - ${width+12}px))`,
    top:`clamp(12px, ${position.top+top}px, calc(100vh - ${height+12}px))`,
  }:undefined;
  return <div className="design-color-picker-contrast-panel" role="group" aria-label="Color Contrast Menu">
    <PaintButton className="design-color-picker-contrast-info" aria-label={`Color contrast ratio: ${contrast.ratioLabel}:1. View details`} aria-haspopup="dialog" aria-expanded={contrast.detailsOpen} enabled={snapshot.interactive}
      onClick={()=>callbacks.updateUi({contrastDetailsOpen:!contrast.detailsOpen})}>
      <svg className="design-color-picker-contrast-preview" width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="7" fill={contrast.background}/><path d="M7 0C3.134 0 0 3.134 0 7a3.5 3.5 0 0 1 7 0 3.5 3.5 0 0 0 7 0c0-3.866-3.134-7-7-7" fill={contrast.foreground}/><circle cx="7" cy="7" r="6.5" stroke="black" strokeOpacity="0.15"/></svg>
      <span className="design-color-picker-contrast-value"><span>{contrast.ratioLabel}</span><span className="design-color-picker-contrast-comparison">{'\u2009:\u20091'}</span></span>
    </PaintButton>
    <div className="design-color-picker-contrast-actions">
      <PaintButton className="design-color-picker-contrast-standard" aria-label={`${contrast.level} Contrast standard ${contrast.pass?'met.':'not met. Autocorrect color contrast if available.'}`} aria-disabled={!contrast.autocorrect} enabled={contrast.autocorrect} onClick={()=>callbacks.command({kind:'contrast-autocorrect'})}>
        {contrast.pass?<PaintEditorIcon name="checkSmall"/>:<svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M13 8a5 5 0 0 1-8.164 3.871l7.035-7.035A4.98 4.98 0 0 1 13 8m-8.871 3.164a5 5 0 0 1 7.036-7.036zM14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0" clipRule="evenodd"/></svg>}<span>{contrast.level}</span>
      </PaintButton>
      <PaintButton className={`design-fill-picker-mode-button design-color-picker-contrast-settings${contrast.settingsOpen?' is-active':''}`} title="Contrast settings" aria-label="Contrast settings" aria-haspopup="dialog" aria-expanded={contrast.settingsOpen} enabled={snapshot.interactive} onKeyDown={menuKey(callbacks,'contrast-settings')} onClick={()=>callbacks.updateUi({contrastSettingsOpen:!contrast.settingsOpen})}>
        <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8.5 18a.5.5 0 0 0 .5-.5v-1.55a2.5 2.5 0 0 0 0-4.9V6.5a.5.5 0 0 0-1 0v4.55a2.501 2.501 0 0 0 0 4.9v1.55a.5.5 0 0 0 .5.5m7 0a.5.5 0 0 0 .5-.5v-4.55a2.501 2.501 0 0 0 0-4.9V6.5a.5.5 0 0 0-1 0v1.55a2.5 2.5 0 0 0 0 4.9v4.55a.5.5 0 0 0 .5.5m0-6a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3m-7 3a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3"/></svg>
      </PaintButton>
    </div>
    {contrast.detailsOpen&&<div className="design-color-picker-contrast-details" role="dialog" aria-label="Contrast colors" style={overlay(-176,81,180,80)}>{(['Foreground','Background'] as const).map(label=><div key={label} className="design-color-picker-contrast-details-row"><span>{label}</span><span className="design-color-picker-contrast-detail-value"><i style={{'--contrast-detail-color':label==='Foreground'?contrast.foreground:contrast.background} as CSSProperties}/><b>{label==='Foreground'?contrast.foregroundHex:contrast.backgroundHex}</b></span></div>)}</div>}
    {contrast.settingsOpen&&<div className="design-color-picker-contrast-settings-menu" role="menu" aria-label="Contrast settings" style={overlay(120,122,200,225)} onKeyDown={menuKey(callbacks,'contrast-settings')}>
      {(['categories','levels'] as const).map((key,index)=><Fragment key={key}>{index>0&&<div className="design-color-picker-contrast-settings-separator" role="separator"/>}<div className="design-color-picker-contrast-settings-heading" role="menuitemcheckbox" aria-checked={false} aria-disabled="true">{index?'Level':'Category'}</div>
        {contrast[key].map(option=><PaintButton key={option.value} className={`design-color-picker-contrast-settings-option${!option.enabled?' is-disabled':''}`} role="menuitemcheckbox" aria-checked={option.selected} aria-disabled={!option.enabled} enabled={option.enabled}
          onClick={()=>callbacks.updateUi(index?{contrastLevel:option.value as PaintEditorUi['contrastLevel']}:{contrastCategory:option.value as PaintEditorUi['contrastCategory']})}><span className={`design-color-picker-contrast-settings-check${option.selected?' is-visible':''}`}>{option.enabled&&<PaintEditorIcon name="checkSmall"/>}</span><span>{option.label.replace(' : ','\u2009:\u2009')}</span></PaintButton>)}
      </Fragment>)}
    </div>}
  </div>;
}
export function PaintEditor({snapshot,callbacks,position,nested,idPrefix='paint-editor',edit,descriptionTooltip}:PaintEditorProps) {
  const props={snapshot,callbacks,edit,descriptionTooltip};
  return <div className={`design-color-picker-popover${snapshot.variant.nestedGradientStop?' design-color-picker-popover--gradient-stop':''}${snapshot.tab==='libraries'&&snapshot.libraries.query.trim()?' is-library-searching':''}${snapshot.variant.className?` ${snapshot.variant.className}`:''}`} role="dialog" aria-label="Color picker" tabIndex={-1} data-paint-editor-root="true" data-paint-editor-collection={snapshot.target.collection}
    style={{left:position.left,top:position.top,width:snapshot.metrics.width,minWidth:snapshot.metrics.width,maxWidth:snapshot.metrics.width,height:Math.min(snapshot.metrics.height,position.availableHeight),maxHeight:position.availableHeight,'--gradient-panel-height':`${snapshot.metrics.gradientPanelHeight}px`,'--gradient-stops-list-height':`${snapshot.metrics.gradientStopsListHeight}px`} as CSSProperties}
    onKeyDown={event=>{event.stopPropagation();if(!event.nativeEvent.isComposing&&callbacks.key(event))event.preventDefault();}}>
    <div className="design-color-picker-head" onPointerDown={event=>{if(!(event.target as Element).closest('button,input,select,textarea,a')&&callbacks.drag(event))event.preventDefault();}}>
      <div className="design-fill-picker-tabs" role="tablist" aria-label="Color picker tabs">{snapshot.tabs.map(tab=><PaintButton key={tab.value} className={`design-fill-picker-tab${tab.selected?' is-active':''}`} role="tab" aria-selected={tab.selected} enabled={tab.enabled} onClick={()=>callbacks.selectTab(tab.value as 'custom'|'libraries')}>{tab.label}</PaintButton>)}</div>
      <div className="design-fill-picker-head-actions">{snapshot.create.visible&&<PaintButton className="design-fill-picker-head-action" title="New style or variable" aria-label="New style or variable" icon="plus" enabled={snapshot.create.enabled} onClick={()=>callbacks.surface('create-definition')}/>}<PaintButton className="design-fill-picker-head-action" aria-label="Close" title="Close" icon="close" onClick={callbacks.close}/></div>
    </div>
    {snapshot.paintType.visible&&<><div className="design-color-picker-mode-row">
      <div className="design-fill-type-group" role="radiogroup" aria-label="Paint type">{snapshot.paintType.options.map(option=><PaintButton key={option.value} className={`design-fill-type-button${option.selected?' is-active':''}`} role="radio" title={option.label} aria-label={option.label} aria-checked={option.selected} aria-disabled={!option.enabled} enabled={option.enabled} icon={option.icon as PaintEditorIconName} onClick={()=>callbacks.command({kind:'paint-type',value:option.value as PaintEditorType})}/>)}</div>
      <div className="design-color-picker-mode-actions">{snapshot.blend.visible&&<PaintButton className={`design-fill-picker-mode-button${snapshot.blend.open?' is-active':''}`} title="Blend mode" aria-label="Blend mode" aria-haspopup="menu" aria-expanded={snapshot.blend.open} icon="appearanceBlendMode" enabled={snapshot.interactive} onKeyDown={menuKey(callbacks,'blend')} onClick={()=>callbacks.updateUi({blendMenuOpen:!snapshot.blend.open})}/>}
        {snapshot.contrast.visible&&<PaintButton className={`design-fill-picker-mode-button${snapshot.contrast.open?' is-active':''}`} title="Check color contrast" aria-label="Check color contrast" aria-haspopup="dialog" aria-expanded={snapshot.contrast.open} icon="paintContrast" enabled={snapshot.interactive} onClick={()=>callbacks.updateUi({contrastOpen:!snapshot.contrast.open})}/>}
      </div>
      {snapshot.blend.visible&&snapshot.blend.open&&<div className="design-color-picker-mode-popover" role="menu" aria-label="Blend mode" style={{'--design-color-picker-blend-menu-max-height':`${Math.max(120,position.availableHeight-72)}px`} as CSSProperties} onKeyDown={menuKey(callbacks,'blend')}>
        {snapshot.blend.groups.map((group,index)=><div key={index} className={`design-color-picker-mode-popover-group${index===snapshot.blend.groups.length-1?' is-last':''}`} role="none">{group.map(option=><PaintButton key={option.value} className={`design-color-picker-mode-popover-row${option.selected?' is-active':''}`} role="menuitemcheckbox" aria-checked={option.selected} tabIndex={option.selected?0:-1} enabled={option.enabled} onClick={()=>callbacks.command({kind:'blend',value:option.value})}><span className="design-color-picker-mode-popover-label"><span className={`design-color-picker-mode-popover-check${option.selected?' is-visible':''}`}><PaintEditorIcon name="checkSmall"/></span><span>{option.label}</span></span></PaintButton>)}</div>)}<div className="design-color-picker-mode-popover-scroll-arrow" aria-hidden="true"><PaintEditorIcon name="caretDown"/></div>
      </div>}
    </div><PaintEditorContrast {...props} position={position}/></>}
    {snapshot.body==='libraries'?<PaintEditorLibraries {...props} idPrefix={idPrefix}/>:<div className="design-color-picker-body"><PaintEditorSolid {...props}/><PaintEditorGradient {...props} idPrefix={idPrefix} position={position}/><PaintEditorPattern {...props}/><PaintEditorMedia {...props}/><PaintEditorSwatches {...props} idPrefix={idPrefix}/></div>}
    {nested}
  </div>;
}
