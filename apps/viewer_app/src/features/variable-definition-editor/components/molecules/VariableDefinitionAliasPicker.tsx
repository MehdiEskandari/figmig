import { PaintEditorIcon } from '../../../paint-editor/components/atoms/PaintEditorIcon';
import type { VariableDefinitionSnapshot } from '../../store';

export function VariableDefinitionAliasPicker({aliases,search,changeSearch,close,choose,direct,current}:{
  aliases:NonNullable<VariableDefinitionSnapshot['aliases']>;search:string;changeSearch(value:string):void;close():void;
  choose(id:string):void;direct():void;current():boolean;
}) {
  const query=search.trim().toLowerCase(),options=aliases.options.filter(option=>!query||`${option.label} ${option.collection}`.toLowerCase().includes(query));
  return <div className="design-variable-editor-alias-picker" data-design-variable-editor-alias-picker="true">
    <div className="design-variable-editor-alias-head"><label><PaintEditorIcon name="search"/><input type="text" value={search} placeholder="Search variables"
      aria-label="Search variable aliases" data-design-variable-editor-alias-search="true" autoComplete="off" spellCheck={false}
      onChange={event=>{if(current())changeSearch(event.currentTarget.value);}}
      onKeyDown={event=>{
        if(event.nativeEvent.isComposing)return;
        if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(current())close();}
        else if(event.key==='ArrowDown'){event.preventDefault();event.currentTarget.closest('.design-variable-editor-alias-picker')?.querySelector<HTMLButtonElement>('[role="option"]:not(:disabled)')?.focus();}
      }}/></label><button type="button" aria-label="Close alias picker" data-design-variable-editor-alias-close="true" onClick={()=>{if(current())close();}}><PaintEditorIcon name="close"/></button></div>
    <div role="listbox" aria-label="Choose variable alias" onKeyDown={event=>{
      if(event.nativeEvent.isComposing||!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
      event.preventDefault();event.stopPropagation();const buttons=[...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)')];
      const index=buttons.indexOf(document.activeElement as HTMLButtonElement),next=event.key==='Home'?0:event.key==='End'?buttons.length-1:
        (index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;buttons[next]?.focus();
    }}>
      {aliases.currentId&&<button className="design-variable-editor-alias-direct" type="button" role="option" aria-selected={false}
        data-design-variable-editor-alias-direct="true" onClick={()=>{if(current())direct();}}>Use direct value</button>}
      <div className="design-variable-editor-alias-list">{options.map(option=><button key={option.id} type="button" role="option" aria-selected={aliases.currentId===option.id}
        disabled={option.disabled} aria-disabled={option.disabled||undefined} title={option.reason||undefined} data-design-variable-editor-alias-option={option.id}
        onClick={()=>{if(current())choose(option.id);}}><span>{option.label}</span><small>{option.collection}</small></button>)}
        {!options.length&&<div className="design-variable-editor-alias-empty">No compatible variables</div>}</div>
    </div>
  </div>;
}
