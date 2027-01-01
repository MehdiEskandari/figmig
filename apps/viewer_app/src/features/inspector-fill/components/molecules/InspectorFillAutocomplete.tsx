import type { InspectorFillAutocomplete as Catalog } from '../../engine-types';
import type { InspectorFillDomView } from '../../dom-controller';
export function InspectorFillAutocomplete({catalog,active,position,onChoose,prefix='inspector-fill'}:{catalog:Catalog;active:number;position:NonNullable<InspectorFillDomView['autocomplete']>;onChoose(index:number):void;prefix?:string}){
  const options=[catalog.formatted,...catalog.variables];
  return <section className="design-fill-hex-autocomplete" style={{...position,pointerEvents:'auto'}} aria-label="Color variables" data-inspector-fill-autocomplete="true">
    <div className="design-fill-hex-autocomplete-list" id={`${prefix}-autocomplete-listbox`} role="listbox">
      {options.map((option,index)=><span key={'id'in option?String(option.id):'formatted'} style={{display:'contents'}}>
        {index===1&&<div className="design-fill-hex-autocomplete-separator" role="separator"/>}
        <button className={`design-fill-hex-autocomplete-option${index===0?' is-formatted':''}${active===index?' is-active':''}`} type="button" role="option" id={`${prefix}-option-${index}`} aria-selected={active===index} disabled={'enabled'in option&&!option.enabled}
          onPointerDown={event=>event.preventDefault()} onClick={()=>onChoose(index)} onKeyDown={event=>{event.stopPropagation();}}>
          <span className="design-fill-hex-autocomplete-painted-row"><span className="design-fill-hex-autocomplete-swatch" style={{background:option.color}}/><span className="design-fill-hex-autocomplete-label" title={option.label}>{option.label}</span></span>
        </button>
      </span>)}
    </div>
  </section>;
}
