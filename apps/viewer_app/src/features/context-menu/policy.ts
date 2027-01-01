import type { EditorContextMenuAction,EditorContextMenuItem,EditorContextMenuPoint,EditorContextMenuRect,EditorContextMenuScope } from './types';
export const menuScopeMatches=(left:EditorContextMenuScope,right:EditorContextMenuScope)=>left.scopeKey===right.scopeKey&&left.pageId===right.pageId&&left.ownerKey===right.ownerKey;
export function copyEditorContextMenuItems(items:readonly EditorContextMenuItem[]):readonly EditorContextMenuItem[] {
  return Object.freeze(items.map(item=>item.type==='divider'?Object.freeze({type:'divider' as const,key:String(item.key)}):Object.freeze({type:'action' as const,key:String(item.key),action:String(item.action),id:String(item.id),label:String(item.label),hint:String(item.hint),targetPageId:String(item.targetPageId),role:item.role,checked:typeof item.checked==='boolean'?item.checked:undefined,ariaLabel:String(item.ariaLabel),ariaKeyshortcuts:String(item.ariaKeyshortcuts),shortcut:Object.freeze(item.shortcut.map(String)),icon:item.icon,iconSpace:item.iconSpace===true,active:item.active===true,danger:item.danger===true,disabled:item.disabled===true,submenu:item.submenu===true})));
}
export function contextMenuRovingKey(items:readonly EditorContextMenuItem[],currentKey:string,key:string):string {
  const enabled=items.filter((item):item is EditorContextMenuAction=>item.type==='action'&&!item.disabled),index=enabled.findIndex(item=>item.key===currentKey);if(!enabled.length)return '';
  const next=key==='Home'?0:key==='End'?enabled.length-1:key==='ArrowUp'?(index<0?enabled.length-1:(index-1+enabled.length)%enabled.length):(index<0?0:(index+1)%enabled.length);
  return enabled[next]?.key||'';
}
const bounded=(point:number,size:number,viewport:number,inset:number)=>Math.max(inset,Math.min(point,viewport-size-inset));
export function editorContextMenuPosition({level,point,anchor,width,height,viewportWidth,viewportHeight,edgeInset=12}:{level:number;point:EditorContextMenuPoint;anchor?:EditorContextMenuRect|null;width:number;height:number;viewportWidth:number;viewportHeight:number;edgeInset?:number}):EditorContextMenuPoint {
  const inset=level===0?Math.max(0,edgeInset):12;
  let x=level&&anchor?anchor.right+12:point.x,y=level&&anchor?Math.max(12,anchor.top-8):point.y;
  x=bounded(x,width,viewportWidth,inset);y=bounded(y,height,viewportHeight,inset);
  // Retain the current native tall left-menu offset and post-clamp submenu
  // overflow check. This migration does not change its placement algorithm.
  if(level===0&&point.x<360&&height>650){x=bounded(point.x+10,width,viewportWidth,12);y=bounded(point.y-304,height,viewportHeight,12);}
  if(level&&anchor&&x+width>viewportWidth-12)x=bounded(anchor.left-width-12,width,viewportWidth,12);
  return {x,y};
}
export function shouldRestoreContextActionFocus(action:string,level:number,returnTarget:string) {
  return level===0?action!=='send-to-figma-make'&&(action==='flatten-selection'||returnTarget==='canvas-application'&&action!=='edit-inspector-object'):level===1&&action==='select-context-layer';
}
export const menuModifiers=(event:{shiftKey?:boolean;altKey?:boolean;metaKey?:boolean;ctrlKey?:boolean})=>({shiftKey:event.shiftKey===true,altKey:event.altKey===true,metaKey:event.metaKey===true,ctrlKey:event.ctrlKey===true});
/** Own the menu's keyboard while leaving composition and native Tab movement intact. */
export function handleEditorContextMenuKeydown(event:{key:string;isComposing?:boolean;nativeEvent?:{isComposing?:boolean};preventDefault():void;stopPropagation():void},level:number,submenu:boolean,actions:{close(restore:boolean):void;back(container:boolean):void;move(key:string):void;enter():void;activate():void}) {
  event.stopPropagation();
  if(event.nativeEvent?.isComposing??event.isComposing)return false;
  if(event.key==='Tab'){actions.close(false);return true;}
  if(event.key==='Escape'){event.preventDefault();if(level===2)actions.back(true);else actions.close(true);return true;}
  if(['ArrowUp','ArrowDown','Home','End'].includes(event.key)){event.preventDefault();actions.move(event.key);return true;}
  if(event.key==='ArrowLeft'&&level>0){event.preventDefault();actions.back(false);return true;}
  if(event.key==='ArrowRight'&&submenu){event.preventDefault();actions.enter();return true;}
  if(event.key==='Enter'||event.key===' '){event.preventDefault();if(submenu)actions.enter();else actions.activate();return true;}
  return false;
}
