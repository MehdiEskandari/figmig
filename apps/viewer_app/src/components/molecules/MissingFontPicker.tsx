import { useStore } from 'zustand';
import { missingFontsStore as store } from '../../features/missing-fonts/store';
import { filteredReplacementFonts } from '../../features/missing-fonts/policy';
import { MissingFontIcon } from '../atoms/MissingFontIcon';
export function MissingFontPicker() {
  const state=useStore(store),picker=state.picker;if(!picker)return null;
  const options=filteredReplacementFonts(state.snapshot.replacements,picker.groupId,picker.query),selection=state.pending.get(picker.styleId);
  return <div className="missing-fonts-picker" data-missing-font-picker="" style={picker.position?{left:picker.position.left,top:picker.position.top}:undefined} onKeyDown={event=>{
    if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)&&(!(event.target instanceof HTMLInputElement)||event.key.startsWith('Arrow'))){event.preventDefault();state.navigateOptions(event.key);}
  }}><div className="missing-fonts-picker-header"><div className="missing-fonts-picker-title">Fonts</div><button className="missing-fonts-close-button" type="button" data-action="close-missing-font-picker" aria-label="Close" onClick={state.closePicker}><MissingFontIcon name="close"/></button></div>
    <div className="missing-fonts-picker-body"><div className="missing-fonts-picker-search"><span className="missing-fonts-picker-search-icon" aria-hidden="true"><MissingFontIcon name="search"/></span><label className="inspector-visually-hidden" htmlFor="missing-font-picker-search">Search fonts</label><input id="missing-font-picker-search" className="missing-fonts-picker-search-input" data-missing-font-picker-search="" type="search" placeholder="Search fonts" autoComplete="off" spellCheck={false} value={picker.query} onChange={event=>state.setQuery(event.target.value)}/>
      {picker.query&&<button className="missing-fonts-picker-search-clear" type="button" data-action="clear-missing-font-picker-query" aria-label="Clear search" onClick={state.clearQuery}><MissingFontIcon name="clear"/></button>}
    </div><div className="missing-fonts-picker-filter-row"><div className="missing-fonts-picker-filter-label">Font set</div><button className="missing-fonts-picker-filter" type="button" aria-disabled="true"><span>All fonts</span><span aria-hidden="true"><MissingFontIcon name="down"/></span></button></div>
    <div className="missing-fonts-picker-results">{options.length.toLocaleString()} results found</div><div className="missing-fonts-picker-list" role="listbox" aria-label="Available fonts">
      {options.length?options.map((option,index)=>{const selected=selection?.replacementFamily===option.family;return <button key={option.id} className={`missing-fonts-picker-option${selected?' is-selected':''}`} type="button" role="option" aria-selected={selected} data-missing-font-picker-option={option.family} data-missing-font-option-id={option.id} tabIndex={picker.focusedId===option.id||!picker.focusedId&&index===0?0:-1} onFocus={()=>state.focusOption(option.id)} onClick={()=>state.chooseFont(option.id)}><span className="missing-fonts-picker-option-check" aria-hidden="true"><MissingFontIcon name="check"/></span><span className="missing-fonts-picker-option-label" style={{fontFamily:option.previewFamily}}>{option.family}</span></button>;}):<div className="missing-fonts-picker-empty">No fonts match &quot;{picker.query}&quot;.</div>}
    </div></div>
  </div>;
}
