import type {CSSProperties,MouseEvent,PointerEvent} from 'react';
import type {DevModeUiProps,DevReadyRow,DevModeCommand} from '../../features/dev-mode/types';
import {LayersGlyph} from '../atoms/LayersGlyph';
import {DevIcon} from '../atoms/DevIcon';
import {useDevCommandGesture} from '../atoms/DevActionButton';
export function DevReadyTreeRow({row,snapshot,actions,pending}:{readonly row:DevReadyRow}&Pick<DevModeUiProps,'snapshot'|'actions'|'pending'>){
  const command=(event?:MouseEvent<HTMLButtonElement>|PointerEvent<HTMLButtonElement>):DevModeCommand=>({kind:'ready-select',id:row.id,additive:!!(event?.metaKey||event?.ctrlKey),range:!!event?.shiftKey});
  const contextCommand=(event:MouseEvent<HTMLButtonElement>|PointerEvent<HTMLButtonElement>):DevModeCommand=>({kind:'ready-context-menu',id:row.id,x:event.clientX,y:event.clientY});
  const disabled=pending||!snapshot.context.available;
  const gesture=useDevCommandGesture(actions,command(),snapshot.version,disabled);
  return <button className={`dev-ready-row ${row.selected?'is-selected':''}`} type="button" data-node-id={row.id} disabled={disabled} style={{'--dev-ready-depth':row.depth} as CSSProperties}
    onPointerDown={event=>{if(event.button===0)gesture.begin(command(event));else if(event.button===2)gesture.begin(contextCommand(event));}}
    onPointerCancel={gesture.cancel}
    onClick={event=>{event.stopPropagation();void gesture.run(event.detail>0,command(event));}}
    onContextMenu={event=>{event.preventDefault();event.stopPropagation();void gesture.run(event.button===2,contextCommand(event));}}>
    <span className={`dev-ready-row-chevron ${row.hasChildren?'':'is-empty'}`} aria-hidden="true">{row.hasChildren?<DevIcon name="ready-chevron"/>:null}</span><span className={`dev-ready-row-icon ${row.iconClass}`} aria-hidden="true"><LayersGlyph glyph={row.glyph}/></span><span className="dev-ready-row-name">{row.name}</span>{row.status?<span className="dev-ready-row-status" data-status={row.status}>{row.status==='completed'?'Completed':'Ready'}</span>:null}
  </button>;
}
