import { useStore } from 'zustand';
import type { MissingFontGroup, MissingFontStyle } from '../../features/missing-fonts/types';
import { missingFontsStore as store } from '../../features/missing-fonts/store';
import { fontPickerPosition } from '../../features/missing-fonts/policy';
import { MissingFontIcon } from '../atoms/MissingFontIcon';
function SampleButton({group,style}:{group:MissingFontGroup;style?:MissingFontStyle}) {
  const nodeId=style?.sampleNodeId||group.sampleNodeId,count=style?.count??group.count;
  return <button className="missing-fonts-icon-button" type="button" data-missing-font-sample={nodeId} data-missing-font-family={group.family} data-missing-font-style={style?.name} data-missing-font-count={count} aria-label={`Select ${count.toLocaleString()} items using this font`} onClick={()=>store.getState().sample(group.id,style?.id)}><MissingFontIcon name="sample"/></button>;
}
export function MissingFontFamily({group}:{group:MissingFontGroup}) {
  const state=useStore(store),expanded=state.expanded.has(group.id);
  return <li className="missing-fonts-list-item"><fieldset className="missing-fonts-fieldset" aria-label="Show font styles for this missing font">
    <div className="missing-fonts-family-top-row"><button className="missing-fonts-family-button" type="button" data-missing-font-toggle={group.id} aria-expanded={expanded} aria-label={`Missing font: ${group.family}`} onClick={()=>state.toggleGroup(group.id)}><MissingFontIcon name="chevron" className="missing-fonts-chevron"/><span className="missing-fonts-family-name">{group.family}</span></button><SampleButton group={group}/></div>
    {expanded&&<div className="missing-fonts-style-list">{group.styles.map(style=>{const pending=state.pending.get(style.id);return <div className="missing-fonts-style-row" key={style.id}>
      <span className="missing-fonts-style-name">{style.name}</span><span className="missing-fonts-arrow" aria-hidden="true"><MissingFontIcon name="arrow"/></span>
      <div className="missing-fonts-style-controls"><button className={`missing-fonts-picker-trigger${pending?'':' is-placeholder'}`} type="button" data-missing-font-picker-trigger="true" data-missing-font-picker-family={group.family} data-missing-font-picker-style={style.name} data-missing-font-style-id={style.id} aria-label={`Select replacement for ${group.family} ${style.name}`} aria-haspopup="listbox" aria-expanded={state.picker?.styleId===style.id} onClick={event=>{const shell=event.currentTarget.closest('[data-missing-fonts-shell]');state.openPicker(group.id,style.id,shell?fontPickerPosition(event.currentTarget.getBoundingClientRect(),shell.getBoundingClientRect()):null);}}>
        <span className="missing-fonts-picker-trigger-label">{pending?.replacementFamily||'Select font'}</span><span className="missing-fonts-picker-trigger-chevron" aria-hidden="true"><MissingFontIcon name="down"/></span>
      </button><div className="missing-fonts-style-select" aria-disabled="true"><span className="missing-fonts-style-select-label">{pending?.replacementStyle||'Regular'}</span><span className="missing-fonts-style-select-chevron" aria-hidden="true"><MissingFontIcon name="down"/></span></div><SampleButton group={group} style={style}/></div>
    </div>;})}</div>}
  </fieldset></li>;
}
