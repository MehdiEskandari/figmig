import {PaintEditorIcon} from '../../../paint-editor/components/atoms/PaintEditorIcon';
import {VariableDefinitionIcon} from '../../../variable-definition-editor/components/atoms/VariableDefinitionIcon';
import {VariablesManagerRenameField} from '../atoms/VariablesManagerRenameField';
import {VariablesManagerValue} from '../atoms/VariablesManagerValue';
import type {VariablesManagerState,VariablesManagerCommand,VariablesManagerContextMenu} from '../../store';
import {finishVariablesManagerRename} from '../../rename-focus';

export function VariablesManagerTable({state,store,current,command,openContext}:{state:VariablesManagerState;store():VariablesManagerState;current():boolean;
  command(value:VariablesManagerCommand,anchor?:HTMLElement):void;openContext(kind:VariablesManagerContextMenu['kind'],id:string,x:number,y:number):void}) {
  const snapshot=state.snapshot!;
  if(!snapshot.rows.length)return <div className="design-variables-empty">{snapshot.emptyMessage}</div>;
  const collection=snapshot.collection!;
  return <table className="design-variables-table"><colgroup><col className="design-variables-name-col"/>
    {snapshot.modes.map(mode=><col key={mode.id} data-design-variables-mode-col={mode.id} style={{width:store().width(collection.id,mode.id)}}/>)}
    <col className="design-variables-row-end-col"/></colgroup><thead><tr><th className="design-variables-name-column">Name</th>
      {snapshot.modes.map((mode,index)=>{
        const rename=state.rename?.kind==='mode'&&state.rename.id===mode.id?state.rename:null;
        return <th key={mode.id} className={`design-variables-mode-column${state.draggingModeId===mode.id?' is-drag-source':''}${state.dropModeId===mode.id?state.dropAfter?' is-drop-after':' is-drop-before':''}`}
          tabIndex={rename?-1:0} aria-haspopup="menu" aria-expanded={state.contextMenu?.kind==='mode'&&state.contextMenu.id===mode.id}
          draggable={!!mode.id&&collection.modesEditable&&snapshot.modes.length>1&&!rename} data-design-variables-mode-header={mode.id} data-design-variables-mode-index={index}
          onContextMenu={event=>{event.preventDefault();if(current()&&mode.id)openContext('mode',mode.id,event.clientX,event.clientY);}}
          onDoubleClick={()=>{if(current())store().beginRename('mode',mode.id);}}
          onKeyDown={event=>{if(!current()||event.target!==event.currentTarget||!mode.id)return;
            if(['Enter',' ','ContextMenu'].includes(event.key)||event.key==='F10'&&event.shiftKey){event.preventDefault();const rect=event.currentTarget.getBoundingClientRect();openContext('mode',mode.id,rect.left,rect.bottom);}
          }} onDragStart={event=>{
            if(!current()||event.target instanceof Element&&event.target.closest('[data-design-variables-mode-resize],[data-design-variables-mode-name]')||!store().beginDrag(mode.id)){event.preventDefault();return;}
            event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/x-figmig-variable-mode',mode.id);
          }} onDragOver={event=>{if(!current()||!store().draggingModeId||store().draggingModeId===mode.id)return;event.preventDefault();event.dataTransfer.dropEffect='move';
            const rect=event.currentTarget.getBoundingClientRect();store().dropOn(mode.id,event.clientX>=rect.left+rect.width/2);
          }} onDragLeave={event=>{if(current()&&!event.currentTarget.contains(event.relatedTarget as Node|null))store().dropOn('');}}
          onDrop={event=>{if(!current()||!store().draggingModeId)return;event.preventDefault();event.stopPropagation();store().endDrag(true);}}
          onDragEnd={()=>store().endDrag()}>
          {rename?<VariablesManagerRenameField rename={rename} current={current} draft={(...args)=>store().draftRename(...args)} finish={finishVariablesManagerRename} cancel={()=>store().cancelRename()}/>:<span>{mode.name}</span>}
          {mode.isDefault&&<span className="design-variables-default-mode">Default</span>}
          <span className={`design-variables-mode-resize${state.resizing?.modeId===mode.id?' is-resizing':''}`} role="separator" tabIndex={mode.id?0:-1} aria-label={`Resize ${mode.name||'mode'} column`}
            aria-orientation="vertical" aria-valuemin={160} aria-valuemax={520} aria-valuenow={store().width(collection.id,mode.id)} draggable={false}
            data-design-variables-mode-resize={mode.id} data-design-variables-mode-resize-collection={collection.id}
            onPointerDown={event=>{if(!current()||event.button!==0||!mode.id)return;event.preventDefault();event.stopPropagation();if(store().beginResize(mode.id,event.clientX))event.currentTarget.setPointerCapture(event.pointerId);}}
            onPointerMove={event=>{if(event.currentTarget.hasPointerCapture(event.pointerId))store().resize(event.clientX);}}
            onPointerUp={event=>{if(event.currentTarget.hasPointerCapture(event.pointerId)){store().endResize();event.currentTarget.releasePointerCapture(event.pointerId);}}}
            onPointerCancel={()=>store().endResize(true)} onLostPointerCapture={()=>{if(store().resizing)store().endResize(true);}}
            onKeyDown={event=>{if(!current()||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();event.stopPropagation();
              if(!store().beginResize(mode.id,0))return;const width=store().width(collection.id,mode.id),next=event.key==='Home'?160:event.key==='End'?520:width+(event.key==='ArrowLeft'?-1:1)*(event.shiftKey?10:1);
              store().resize(next-width);store().endResize();}}/>
        </th>;
      })}<th className="design-variables-mode-add-column"><button type="button" aria-label="New variable mode" data-design-variables-add-mode="true"
        disabled={!collection.modesEditable||snapshot.modes.length>=40} onClick={()=>command({kind:'create-mode'})}><PaintEditorIcon name="plus"/></button></th>
    </tr></thead><tbody>{snapshot.rows.map(row=>row.kind==='group'?<tr key={row.key} className="design-variables-table-group-row" data-design-variables-table-group={row.path}>
      <td colSpan={snapshot.modes.length+2}><span>{row.prefix}{row.prefix?' / ':''}</span><strong>{row.name}</strong></td></tr>:
      <tr key={row.key} className={row.editing?'is-selected':''} data-design-variable-row={row.id}
        onDoubleClick={event=>{if(!(event.target instanceof Element&&event.target.closest('button')))command({kind:'edit-variable',id:row.id});}}
        onContextMenu={event=>{event.preventDefault();if(current())openContext('variable',row.id,event.clientX,event.clientY);}}>
        <td className="design-variables-name-cell"><span className="design-variables-row-token" title={row.type||'Variable'}><VariableDefinitionIcon name={row.icon}/></span>
          <span className="design-variables-row-name" title={row.fullName}>{row.name}</span></td>
        {row.values.map((value,index)=><td key={snapshot.modes[index]?.id??index}><VariablesManagerValue value={value}/></td>)}
        <td className="design-variables-row-end"><button type="button" aria-label={`Edit ${row.fullName}`} aria-haspopup="dialog" aria-expanded={row.editing}
          data-design-variable-edit={row.id} onClick={event=>command({kind:'edit-variable',id:row.id},event.currentTarget)}><PaintEditorIcon name="variableEditSliders"/></button></td>
      </tr>)}</tbody></table>;
}
