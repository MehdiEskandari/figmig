import { numericScrubSpeedMultiplier, scrubStep } from '../../../viewer-app/numeric-scrub-utils.js';
import type { InspectorFillSnapshot, InspectorPaintField, InspectorPaintTarget } from './presentation-types';
import type { InspectorFillNativeCommand } from './engine-types';
export const sameFillTarget=(a:InspectorPaintTarget,b:InspectorPaintTarget)=>a.collection===b.collection&&a.sourceIndex===b.sourceIndex;
export const fillRow=(snapshot:InspectorFillSnapshot|null,target:InspectorPaintTarget)=>snapshot?.rows.find(row=>sameFillTarget(row,target));
export function fillFieldAllowed(snapshot:InspectorFillSnapshot|null,target:InspectorPaintTarget,field:InspectorPaintField,scrub=false){
  const row=fillRow(snapshot,target);return !!row&&(field==='hex'?row.hex.present&&row.hex.enabled:row.opacity.present&&row.opacity.mode==='input'&&row.opacity.enabled&&(!scrub||row.opacity.scrubbable));
}
export function fillCommandAllowed(snapshot:InspectorFillSnapshot|null,command:InspectorFillNativeCommand,collection:'fills'|'strokes'='fills'){
  if(!snapshot?.visible)return false;
  if(command.kind==='export-visibility')return snapshot.exportVisibility?.enabled===true;
  if(command.kind==='add')return snapshot.header?.add===true&&command.collection===collection&&command.mode===snapshot.header.addMode;
  if(command.kind==='open-library')return command.collection===collection&&(snapshot.header?.openLibrary===true||snapshot.style?.openLibrary===true);
  if(command.kind==='remove-style')return command.collection===collection&&snapshot.style?.remove===true;
  if(!('target'in command))return false;
  const row=fillRow(snapshot,command.target);if(!row)return false;
  switch(command.kind){
    case 'open-editor':return row.controls.openEditor;
    case 'toggle-visibility':return row.controls.toggleVisibility;
    case 'remove':return row.controls.remove;
    case 'detach-variable':return row.controls.detachVariable;
    case 'reorder':return row.controls.reorder&&command.target.collection===collection&&Number.isInteger(command.toSourceIndex)&&command.toSourceIndex>=0&&command.toSourceIndex<snapshot.rows.length;
    case 'bind-variable':return row.hex.enabled&&!!command.variableId;
  }
}
/** UI display-order mapping only; storage mutation/remapping remains native. */
export function fillDropIndex(display:readonly number[],from:number,target:number,placement:'before'|'after'){
  if(from===target||!display.includes(from)||!display.includes(target))return null;
  const next=display.filter(index=>index!==from),at=next.indexOf(target);next.splice(at+(placement==='after'?1:0),0,from);
  const index=next.reverse().indexOf(from);return index===from?null:index;
}
export function fillKeyboardDestination(display:readonly number[],from:number,key:string){
  const current=display.indexOf(from),next=key==='Home'?0:key==='End'?display.length-1:current+(key==='ArrowUp'?-1:key==='ArrowDown'?1:0);
  return current<0||next<0||next>=display.length||next===current?null:fillDropIndex(display,from,display[next]!,next<current?'before':'after');
}
export interface FillScrubMotion {readonly delta:number;readonly weighted:number;readonly speed:number;readonly active:boolean;readonly value:number;}
export function advanceFillScrub(previous:FillScrubMotion,movement:number,initial:number,step:number,modifiers:{shiftKey?:boolean;altKey?:boolean}):FillScrubMotion{
  const speed=numericScrubSpeedMultiplier(movement),delta=previous.delta+movement,weighted=previous.weighted+movement*speed;
  return {delta,weighted,speed,active:previous.active||Math.abs(delta)>=3,value:Math.max(0,Math.min(1,initial+weighted*scrubStep(modifiers,step)))};
}
