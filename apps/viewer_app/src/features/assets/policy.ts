import type { AssetDetails,AssetItem,AssetsContext,AssetsProjection,AssetsSelection,ComponentBrowserRow } from './types';
const strings=(values:readonly string[])=>Object.freeze(values.map(String));
export const ASSETS_DRAG_MIME='application/x-figmig-component';
export const sameValue=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function copyAssetItem(value:AssetItem):AssetItem {
  return Object.freeze({id:String(value.id),kind:value.kind,name:String(value.name),pageName:String(value.pageName),entryVersion:String(value.entryVersion),sourceId:String(value.sourceId),sourceVersion:String(value.sourceVersion),canInsert:value.canInsert===true,variantCount:Math.max(0,Number(value.variantCount)||0),properties:strings(value.properties)});
}
export function copyAssetDetails(value:AssetDetails):AssetDetails {return Object.freeze({...copyAssetItem(value),description:String(value.description)});}
export function copyAssetsProjection(value:AssetsProjection,previous?:AssetsProjection):AssetsProjection {
  const retain=<T>(next:T,old:T|undefined):T=>old!==undefined&&sameValue(next,old)?old:next;
  const rowsById=new Map(previous?.sections.flatMap(section=>section.rows.map(row=>[row.id,row] as const))||[]);
  const results=Object.freeze(value.results.map(item=>retain(copyAssetItem(item),previous?.results.find(old=>old.id===item.id))));
  const libraries=Object.freeze(value.libraries.map(library=>retain(Object.freeze({key:String(library.key),name:String(library.name),components:Number(library.components)||0,art:library.art,nodeId:String(library.nodeId)}),previous?.libraries.find(old=>old.key===library.key))));
  const sections=Object.freeze(value.sections.map(section=>{
    const rows=Object.freeze(section.rows.map(row=>retain(Object.freeze({...copyAssetItem(row),parentSetId:String(row.parentSetId),expanded:row.expanded===true,summary:String(row.summary),chips:strings(row.chips)}),rowsById.get(row.id))));
    return retain(Object.freeze({label:String(section.label),count:section.count,rows}),previous?.sections.find(old=>old.label===section.label));
  }));
  return retain(Object.freeze({validSetIds:strings(value.validSetIds),libraries:retain(libraries,previous?.libraries),results:retain(results,previous?.results),sections:retain(sections,previous?.sections),localCount:value.localCount,variableCount:value.variableCount,familyCount:value.familyCount,variantCount:value.variantCount,totalComponents:value.totalComponents}),previous);
}
export function copyAssetsContext(value:AssetsContext):AssetsContext {return Object.freeze({scopeKey:String(value.scopeKey),pageId:String(value.pageId),mode:value.mode,componentQuery:String(value.componentQuery),catalogRevision:value.catalogRevision,editable:value.editable===true});}
export function copyAssetsSelection(value:AssetsSelection):AssetsSelection {return Object.freeze({selectedId:String(value.selectedId),parentSetId:String(value.parentSetId),ancestorIds:strings(value.ancestorIds),revealId:String(value.revealId||'')});}
export function assetKeyboardAction(event:{key:string;isComposing?:boolean;metaKey?:boolean;ctrlKey?:boolean;altKey?:boolean}) {
  if(event.isComposing)return '';
  if(event.key==='Enter'&&(event.metaKey||event.ctrlKey)&&!event.altKey)return 'details';
  if((event.key==='Enter'||event.key===' ')&&!event.metaKey&&!event.ctrlKey)return event.altKey?'swap':'insert';
  return '';
}
export function componentKeyboardAction(event:{key:string;isComposing?:boolean;metaKey?:boolean;ctrlKey?:boolean;altKey?:boolean;shiftKey?:boolean}) {
  if(event.isComposing||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return '';
  return ({Enter:'enter',ArrowRight:'enter',ArrowLeft:'parent',ArrowUp:'previous',ArrowDown:'next',Home:'first',End:'last'} as Record<string,string>)[event.key]||'';
}
export function componentNavigation(rows:readonly ComponentBrowserRow[],id:string,action:string):{type:'expand'|'collapse'|'select';id:string}|null {
  const index=rows.findIndex(row=>row.id===id),row=rows[index];if(!row)return null;
  if(action==='enter')return row.kind==='set'&&row.variantCount ? !row.expanded?{type:'expand',id}:rows[index+1]?.parentSetId===id?{type:'select',id:rows[index+1]!.id}:null : null;
  if(action==='parent')return row.kind==='set'&&row.expanded?{type:'collapse',id}:row.parentSetId?{type:'select',id:row.parentSetId}:null;
  const target=action==='first'?rows[0]:action==='last'?rows.at(-1):action==='previous'?rows[Math.max(index-1,0)]:action==='next'?rows[Math.min(index+1,rows.length-1)]:null;
  return target?{type:'select',id:target.id}:null;
}
export function trapAssetsDialogTab(event:{key:string;shiftKey:boolean;preventDefault():void},root:HTMLElement) {
  if(event.key!=='Tab')return false;
  const controls=[...root.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),[tabindex="0"]')].filter(node=>!node.hidden&&node.getClientRects().length>0);
  const index=controls.indexOf(root.ownerDocument.activeElement as HTMLElement),next=event.shiftKey?(index<=0?controls.at(-1):controls[index-1]):(index<0||index===controls.length-1?controls[0]:controls[index+1]);
  event.preventDefault();(next||root).focus();return true;
}
export function handleAssetResultKeydown(event:{key:string;isComposing?:boolean;metaKey?:boolean;ctrlKey?:boolean;altKey?:boolean;nativeEvent?:{isComposing?:boolean};preventDefault():void;stopPropagation():void},actions:{details():void;insert(swap:boolean):void}) {
  const action=assetKeyboardAction({key:event.key,metaKey:event.metaKey,ctrlKey:event.ctrlKey,altKey:event.altKey,isComposing:event.nativeEvent?.isComposing??event.isComposing});if(!action)return false;
  event.preventDefault();event.stopPropagation();if(action==='details')actions.details();else actions.insert(action==='swap');return true;
}

/** Keep native button activation while fencing the canvas Enter/Space handler. */
export function isolateAssetsButtonActivation(event:{key:string;isComposing?:boolean;metaKey?:boolean;ctrlKey?:boolean;nativeEvent?:{isComposing?:boolean};stopPropagation():void},isButton:boolean) {
  if(!isButton||(event.nativeEvent?.isComposing??event.isComposing)||event.metaKey||event.ctrlKey||!['Enter',' '].includes(event.key))return false;
  event.stopPropagation();return true;
}

/** Allow the browser to capture and initialize a native drag before removing its overlay hit target. */
export function scheduleAssetsDetailsDragPassthrough(session:number,actions:{requestFrame(callback:()=>void):number;cancelFrame(id:number):void;isCurrent(session:number):boolean;activate(session:number):void}) {
  let canceled=false,frame=actions.requestFrame(()=>{
    if(canceled||!actions.isCurrent(session))return;
    frame=actions.requestFrame(()=>{if(!canceled&&actions.isCurrent(session))actions.activate(session);});
  });
  return ()=>{canceled=true;actions.cancelFrame(frame);};
}
