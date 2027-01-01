import {CROP_PRESETS,DRAW_PRESETS,QUICK_ACTIONS,TOOL_GROUPS} from './catalog';
import type {ActionCategory,QuickToolbarSnapshot,ToolbarCommand,ToolbarContext,ToolbarMenu,ToolbarMenus} from './types';
export const sameToolbarDocument=(left:ToolbarContext,right:ToolbarContext)=>left.scopeKey===right.scopeKey&&left.pageId===right.pageId;
export const sameToolbarOwner=(left:ToolbarContext,right:ToolbarContext)=>sameToolbarDocument(left,right)&&left.ownerKey===right.ownerKey;
export const emptyToolbarMenus=():ToolbarMenus=>({toolbar:'',draw:'',vectorMore:false,imageMore:false,crop:false,cropSubmenu:''});
export const toolbarModifiers=(event:{altKey?:boolean;shiftKey?:boolean;ctrlKey?:boolean;metaKey?:boolean})=>({altKey:event.altKey===true,shiftKey:event.shiftKey===true,ctrlKey:event.ctrlKey===true,metaKey:event.metaKey===true});
export function visibleQuickActions(query:string,category:ActionCategory) {const needle=query.trim().toLowerCase();return QUICK_ACTIONS.filter(item=>(category==='all'||item.category===category)&&(!needle||`${item.label}${item.shortcut}${item.chip}`.toLowerCase().includes(needle)));}
export function toolbarRovingIndex(count:number,index:number,key:string) {if(!count)return -1;if(key==='Home')return 0;if(key==='End')return count-1;return key==='ArrowUp'||key==='ArrowLeft'?(index<0?count-1:(index-1+count)%count):(index<0?0:(index+1)%count);}
export function toolbarMenuAllowed(snapshot:QuickToolbarSnapshot,menu:ToolbarMenu) {return !menu||!snapshot.readonly&&snapshot.mode!=='handoff'&&!(snapshot.vector.visible&&!snapshot.vector.coexist)&&(menu==='actions'||TOOL_GROUPS.some(group=>group.menu===menu));}
export function toolbarCommandAllowed(snapshot:QuickToolbarSnapshot,command:ToolbarCommand):boolean {
 switch(command.kind){
  case 'mode':return !snapshot.readonly||command.mode==='design'||command.mode==='handoff';
  case 'request-edit':return snapshot.editAccess.visible&&!snapshot.editAccess.pending&&!snapshot.editAccess.busy;
  case 'copy-colors':return snapshot.mode==='handoff'&&snapshot.copyColorsEnabled;
  case 'group':return TOOL_GROUPS.some(group=>group.key===command.group&&group.items.some(item=>item.id===command.value))&&(!snapshot.readonly&&snapshot.mode!=='handoff'||command.group==='move'&&['move','hand'].includes(command.value));
  case 'tool':return command.tool==='comment'||!snapshot.readonly&&snapshot.mode!=='handoff';
  case 'action':return toolbarMenuAllowed(snapshot,'actions')&&QUICK_ACTIONS.some(item=>!item.plugin&&item.id===command.id)&&snapshot.actions[command.id]!==false;
  case 'plugin':return toolbarMenuAllowed(snapshot,'actions')&&QUICK_ACTIONS.some(item=>item.plugin&&item.id===command.id);
  case 'draw-tool':return !snapshot.readonly&&snapshot.mode!=='handoff';
  case 'draw-size':case 'draw-color':case 'draw-close':return !snapshot.readonly&&snapshot.draw.visible;
  case 'draw-preset':return !snapshot.readonly&&snapshot.draw.visible&&snapshot.draw.tool===command.tool&&(command.tool==='brush'?DRAW_PRESETS.brushes:DRAW_PRESETS.pencils).some(item=>item.id===command.id);
  case 'vector-tool':case 'vector-more':return !snapshot.readonly&&snapshot.vector.visible;
  case 'image-action':return !snapshot.readonly&&snapshot.image.visible&&!snapshot.image.mode&&(!snapshot.image.video||command.action==='crop');
  case 'image-more':return !snapshot.readonly&&snapshot.image.visible&&!snapshot.image.mode&&!snapshot.image.video;
  case 'image-secondary':return !snapshot.readonly&&snapshot.image.visible&&(command.action==='cancel'?!!snapshot.image.mode:command.action==='erase'||command.action==='isolate'?snapshot.image.mode==='select-area'&&snapshot.image.areaSelected:snapshot.image.mode==='crop');
  case 'crop-preset':return !snapshot.readonly&&snapshot.image.visible&&snapshot.image.mode==='crop'&&CROP_PRESETS.some(item=>item.value===command.value&&!('submenu' in item)||'submenu' in item&&item.submenu.some(child=>child.value===command.value));
 }
}
/** Own activation before native canvas shortcuts; modifiers remain available outside menus. */
export function stopToolbarButtonActivation(event:{key:string;altKey?:boolean;ctrlKey?:boolean;metaKey?:boolean;stopPropagation():void}) {if(!event.ctrlKey&&!event.metaKey&&['Enter',' '].includes(event.key)){event.stopPropagation();return true;}return false;}
export function handleToolbarActionsKeydown(event:{key:string;nativeEvent?:{isComposing?:boolean};isComposing?:boolean;preventDefault():void;stopPropagation():void},target:{kind:'tab'|'search'|'row'|'other';id:string},actions:{activeId:string;close(restore:boolean):void;category(value:ActionCategory):void;move(key:string,fromSearch:boolean):void;activate(id:string):void}) {
 event.stopPropagation();if(event.nativeEvent?.isComposing??event.isComposing)return false;
 if(event.key==='Escape'){event.preventDefault();actions.close(true);return true;}
 if(event.key==='Tab'){actions.close(false);return true;}
 if(target.kind==='tab'){if(event.key==='ArrowLeft'||event.key==='ArrowRight'){const tabs:ActionCategory[]=['all','assets','plugins'];event.preventDefault();actions.category(tabs[toolbarRovingIndex(tabs.length,tabs.indexOf(target.id as ActionCategory),event.key)]!);return true;}return false;}
 const search=target.kind==='search',row=target.kind==='row';
 if((event.key==='Enter'||event.key===' '&&!search)&&(search||row)){event.preventDefault();actions.activate(row?target.id:actions.activeId);return true;}
 if((search?['ArrowUp','ArrowDown']:['ArrowUp','ArrowDown','Home','End']).includes(event.key)&&(search||row)){event.preventDefault();actions.move(event.key,search);return true;}
 return false;
}
