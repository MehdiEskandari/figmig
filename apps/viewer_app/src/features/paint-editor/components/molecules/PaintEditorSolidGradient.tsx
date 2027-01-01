import {Fragment, type CSSProperties} from 'react';
import type { PaintEditorControl, PaintEditorType } from '../../engine-types';
import type { PaintEditorComponentProps, PaintEditorPosition } from '../types';
import { PaintButton, PaintInput, menuKey } from '../atoms/PaintEditorControls';
import { PaintEditorIcon } from '../atoms/PaintEditorIcon';

export function colorFieldControl(key: string, model: string): PaintEditorControl | null {
  const fields = { hex: 'hex', css: 'css', opacity: 'opacity', r: 'red', g: 'green', b: model === 'hsb' ? 'brightness' : 'blue', h: 'hue', s: 'saturation', l: 'lightness' } as const;
  const field = fields[key as keyof typeof fields];return field ? { kind: 'field', field } : null;
}
export function PaintEditorColorFields({snapshot, callbacks, edit}: PaintEditorComponentProps) {
  const {model} = snapshot.color;
  return <div className="design-color-picker-format-row">
    <PaintButton className="design-fill-picker-select" role="combobox" aria-label="Color format" aria-haspopup="listbox" aria-expanded={model.open} data-paint-editor-model={model.value} enabled={model.enabled}
      onKeyDown={menuKey(callbacks, 'model')} onClick={() => callbacks.updateUi({modelMenuOpen: !model.open})}>
      <span>{model.label}</span><PaintEditorIcon name="caretDown" />
    </PaintButton>
    {model.open && <div className="design-color-model-menu" role="listbox" aria-label="Color format" onKeyDown={menuKey(callbacks, 'model')}>
      {model.options.map(option => <PaintButton key={option.value} className={`design-color-model-option${option.selected ? ' is-active' : ''}`} role="option" aria-selected={option.selected} enabled={option.enabled}
        onClick={() => callbacks.updateUi({model: option.value as typeof model.value, modelMenuOpen: false})}>
        <span className={`design-color-model-check${option.selected?' is-visible':''}`}><PaintEditorIcon name="checkSmall" /></span><span>{option.label}</span>
      </PaintButton>)}
    </div>}
    <div className={`design-fill-picker-inputs design-fill-picker-inputs--${model.value}`}>
      {model.fields.map(field => {
        const control = colorFieldControl(field.key, model.value);if (!control) return null;
        const input = <PaintInput control={control} value={field.value} label={field.label} enabled={field.enabled} callbacks={callbacks} edit={edit}
          data-paint-editor-field={field.key} data-paint-editor-nested-gradient={snapshot.variant.nestedGradientStop||undefined} role={field.role === 'spinbutton' ? 'spinbutton' : undefined} className={field.key === 'opacity' ? 'design-fill-picker-opacity' : `design-fill-picker-input${field.key === 'css' ? ' design-fill-picker-input--css' : field.key !== 'hex' ? ' design-fill-picker-input--num' : ''}`} />;
        return field.key === 'opacity' ? <div key={field.key} className="design-fill-picker-opacity-wrap">{input}<span className="design-fill-picker-opacity-suffix" aria-hidden="true">%</span></div> : <Fragment key={field.key}>{input}</Fragment>;
      })}
    </div>
  </div>;
}
export function PaintEditorSolid(props: PaintEditorComponentProps) {
  const {snapshot, callbacks} = props;const {color} = snapshot;if (!color.visible) return null;
  return <>
    <div className="design-color-spectrum-wrap"><div className="design-color-spectrum" data-paint-editor-control="spectrum" style={{'--spectrum-hue':color.spectrum.hueColor} as CSSProperties}
      onPointerDown={event => { if (color.spectrum.enabled && callbacks.pointer({kind:'spectrum'},event)) event.preventDefault(); }}>
      <span className="design-color-spectrum-reticle" style={{left:color.spectrum.x,top:color.spectrum.y,background:color.spectrum.thumbColor}} />
    </div></div>
    <div className="design-color-picker-controls">
      <PaintButton className="design-fill-picker-dropper" title="Sample color" aria-label="Sample color" icon="paintDropper" enabled={color.eyedropper} onClick={() => callbacks.request({kind:'eyedropper'})} />
      <div className="design-color-picker-sliders">{(['hue','alpha'] as const).map(kind => {
        const slider=color[kind];return <div key={kind} className={`design-color-slider design-color-slider--${kind}`} data-paint-editor-control={kind} role="slider" tabIndex={slider.enabled ? 0 : -1}
          aria-label={kind === 'hue' ? 'Hue' : 'Opacity'} aria-disabled={!slider.enabled} aria-orientation="horizontal" aria-valuemin={slider.min} aria-valuemax={slider.max} aria-valuenow={slider.value} aria-valuetext={String(slider.value)}
          style={kind === 'alpha' ? {'--alpha-rgb':color.alpha.rgb} as CSSProperties : undefined}
          onPointerDown={event => { if(slider.enabled && callbacks.pointer({kind},event)) event.preventDefault(); }}
          onKeyDown={event => { event.stopPropagation();if(slider.enabled && !event.nativeEvent.isComposing && callbacks.sliderKey({kind},event)) event.preventDefault(); }}>
          <span className="design-color-slider-thumb" style={{'--slider-value':slider.fraction,'--thumb-color':kind === 'hue' ? color.spectrum.hueColor : color.thumbColor} as CSSProperties} />
        </div>;
      })}</div>
    </div><PaintEditorColorFields {...props} />
  </>;
}
export function PaintEditorGradient({snapshot, callbacks, edit, idPrefix='paint-editor',position}:PaintEditorComponentProps & {idPrefix?:string;position?:PaintEditorPosition}) {
  const gradient=snapshot.gradient;if(!gradient)return null;const menuId=`${idPrefix}-gradient-types`;
  return <div className="design-color-picker-nested-panel design-color-picker-gradient-panel" style={{'--gradient-panel-height':`${snapshot.metrics.gradientPanelHeight}px`,'--gradient-stops-list-height':`${snapshot.metrics.gradientStopsListHeight}px`} as CSSProperties}>
    <div className="design-color-picker-panel-row">
      <PaintButton className="design-fill-picker-select design-fill-picker-select--wide design-color-picker-gradient-type" role="listbox" aria-label="Paint type" aria-haspopup="listbox" aria-expanded={gradient.typeMenuOpen} aria-controls={menuId} aria-owns={menuId} aria-activedescendant={gradient.typeMenuOpen?`${menuId}-${gradient.type.toLowerCase()}`:undefined}
        enabled={snapshot.interactive} onKeyDown={menuKey(callbacks,'gradient-type')} onClick={() => callbacks.updateUi({gradientTypeMenuOpen:!gradient.typeMenuOpen})}>
        <span className="design-color-picker-gradient-type-field"><span>{gradient.types.find(option=>option.selected)?.label || gradient.type}</span><PaintEditorIcon name="caretDown" /></span>
      </PaintButton>
      <div className="design-color-picker-mini-actions">
      <PaintButton className="design-fill-picker-head-action" title="Flip gradient" aria-label="Flip gradient" icon="gradientFlip" enabled={gradient.reverse} onClick={()=>callbacks.command({kind:'gradient-reverse'})}/>
      <PaintButton className="design-fill-picker-head-action" title="Rotate gradient" aria-label="Rotate gradient" icon="gradientRotate" enabled={gradient.rotate} onClick={()=>callbacks.command({kind:'gradient-rotate'})}/>
      </div>
    </div>
      <div style={position?{left:position.left+16,top:position.top+85}:undefined} id={menuId} className={`design-color-picker-gradient-type-menu${gradient.typeMenuOpen?' is-open':''}`} hidden={!gradient.typeMenuOpen} role="listbox" aria-label="Paint type" onKeyDown={menuKey(callbacks,'gradient-type')}>
        {gradient.types.map(option=><PaintButton key={option.value} id={`${menuId}-${option.value.toLowerCase()}`} aria-label={option.label} className={`design-color-picker-gradient-type-option${option.selected?' is-active':''}`} role="option" aria-selected={option.selected} enabled={option.enabled} tabIndex={option.selected?0:-1}
          onClick={()=>callbacks.command({kind:'paint-type',value:option.value as PaintEditorType})}>{option.selected?<PaintEditorIcon name="checkMenu" />:<span/>}<span>{option.label}</span></PaintButton>)}
      </div>
    <div className="design-color-picker-gradient-preview" style={{background:gradient.preview}} onPointerDown={event=>{if(event.target===event.currentTarget&&gradient.add&&callbacks.gradientStrip(event))event.preventDefault();}}>
      {gradient.stops.map(stop=><div key={stop.index} className={`design-color-picker-gradient-stop${stop.selected?' is-active':''}`} data-paint-editor-control={`gradient-stop:${stop.index}`} aria-hidden="true"
        style={{left:`${stop.position*100}%`,'--stop-color':stop.color} as CSSProperties} onPointerDown={event=>{if(stop.editable&&callbacks.pointer({kind:'gradient-stop',stopIndex:stop.index},event))event.preventDefault();}}>
        <span className="design-color-picker-gradient-stop-chit"/><span className="design-color-picker-gradient-stop-arrow"/>
      </div>)}
    </div>
    <div className="design-color-picker-stops-head"><span>Stops</span><PaintButton className="design-fill-picker-head-action" aria-label="Add gradient stop" title="Add stop" icon="plus" enabled={gradient.add} onClick={()=>callbacks.command({kind:'gradient-add'})}/></div>
    <div className="design-color-picker-stops-list">{gradient.stops.map(stop=><div key={stop.index} className={`design-color-picker-stop-row${stop.selected?' is-active':''}`} data-paint-editor-stop={stop.index} onClick={event=>{if(snapshot.interactive&&!(event.target as Element).closest('input, button'))callbacks.command({kind:'gradient-select',stopIndex:stop.index});}}>
      <PaintInput className="design-fill-picker-input design-fill-picker-input--compact" control={{kind:'gradient-field',stopIndex:stop.index,field:'position'}} value={stop.positionLabel} label="Gradient stop position" enabled={stop.editable} callbacks={callbacks} edit={edit} onPointerDown={event=>{if(stop.editable)callbacks.pointer({kind:'gradient-field',stopIndex:stop.index,field:'position'},event);}}/>
      <PaintButton className={`design-color-picker-stop-swatch${stop.nestedOpen?' is-active':''}`} aria-label={`Solid color hex: ${stop.hex}`} style={{background:stop.color}} enabled={snapshot.interactive} aria-haspopup="dialog" aria-expanded={stop.nestedOpen}
        onClick={()=>callbacks.updateUi({gradientStopColorOpen:stop.nestedOpen?null:stop.index})}/>
      <PaintInput className="design-fill-picker-input design-fill-picker-input--hex" role="combobox" aria-autocomplete="list" aria-expanded={false} data-paint-editor-gradient-field="color" control={{kind:'gradient-field',stopIndex:stop.index,field:'color'}} value={stop.hex} label="Gradient Stop Color" enabled={stop.editable} callbacks={callbacks} edit={edit}/>
      <PaintInput className="design-fill-picker-input design-fill-picker-input--compact" data-paint-editor-gradient-field="opacity" control={{kind:'gradient-field',stopIndex:stop.index,field:'opacity'}} value={stop.opacityLabel} label="Opacity" enabled={stop.editable} callbacks={callbacks} edit={edit}/><span className="design-fill-picker-opacity-suffix" aria-hidden="true"
        onPointerDown={event=>{if(stop.editable&&callbacks.pointer({kind:'gradient-field',stopIndex:stop.index,field:'opacity'},event))event.preventDefault();}}>%</span>
      {stop.remove&&<PaintButton className="design-fill-picker-head-action" aria-label="Delete gradient stop" title="Delete gradient stop" icon="minus" onClick={()=>callbacks.command({kind:'gradient-remove',stopIndex:stop.index})}/>}
    </div>)}</div>
  </div>;
}
