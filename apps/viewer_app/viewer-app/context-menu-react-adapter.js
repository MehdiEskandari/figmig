const bridgeMethods=['connectEditorContextMenu','openEditorContextMenu','closeEditorContextMenu','publishEditorContextMenu','isEditorContextMenuOpen'];
const icons=new Set(['lock','motionPosition','motionScale','motionRotation','motionOpacity','createSymbol','maskSelection','booleanUnion','booleanSubtract','booleanIntersect','booleanExclude','flatten','editObject']);
const classes=new Set(['context-menu--ready-dev-mode','context-menu--inspector-selection-actions','context-menu--inspector-text-actions','context-menu--canvas-collaboration']);
const text=value=>String(value??'');
const sameScope=(left,right)=>left?.scopeKey===right?.scopeKey&&left?.pageId===right?.pageId&&left?.ownerKey===right?.ownerKey;
/** Native menu generators retain eligibility/actions. Only literal UI metadata crosses. */
export function projectEditorContextMenuItems(values,prefix='root') {
  return Object.freeze((Array.isArray(values)?values:[]).filter(value=>value&&typeof value==='object').map((value,index)=>{
    const key=`${prefix}:${index}`;
    if(value.type==='divider')return Object.freeze({type:'divider',key});
    return Object.freeze({type:'action',key,action:text(value.action),id:text(value.id),label:text(value.label),hint:text(value.hint),targetPageId:text(value.targetPageId),role:value.role==='menuitem'?'menuitem':'menuitemcheckbox',...(typeof value.checked==='boolean'?{checked:value.checked}:{}),ariaLabel:text(value.ariaLabel),ariaKeyshortcuts:text(value.ariaKeyshortcuts),shortcut:Object.freeze((Array.isArray(value.shortcut)?value.shortcut:[]).map(text)),icon:icons.has(value.icon)?value.icon:'',iconSpace:value.iconSpace===true,active:value.active===true,danger:value.danger===true,disabled:value.disabled===true,submenu:value.submenu===true});
  }));
}
export function createEditorContextMenuReactAdapter({getContext,resolveChildren,validateItem,executeItem,onClosed,focusCanvas,onError,editorUi=globalThis.window?.FigmigEditorUI}) {
  if(!editorUi||bridgeMethods.some(name=>typeof editorUi[name]!=='function'))throw new Error('Editor interface could not load. Refresh the page.');
  let sequence=0,active=null;
  const current=expected=>{const context=getContext();return context.available&&sameScope(context,expected);};
  const pathKey=path=>path.map(item=>item.key).join('/');
  function authorized(command,expected) {
    const request=active;
    if(!active||active.id!==command?.requestId||!current(expected)||!sameScope(active.scope,expected)||command.level!==command.path?.length)return false;
    let items=active.items;
    for(let index=0;index<command.path.length;index++){
      const parent=items.find(item=>item.type==='action'&&item.key===command.path[index].key);
      if(!parent||parent.disabled||!parent.submenu||JSON.stringify(parent)!==JSON.stringify(command.path[index]))return false;
      items=active.children.get(pathKey(command.path.slice(0,index+1)))||[];
    }
    const item=items.find(item=>item.type==='action'&&item.key===command.item?.key);
    return !!item&&!item.disabled&&JSON.stringify(item)===JSON.stringify(command.item)&&validateItem(command,expected)===true&&active===request&&current(expected);
  }
  editorUi.connectEditorContextMenu({
    context:getContext,
    children(command,expected){
      if(!authorized(command,expected)||!command.item.submenu||command.level>=2)return [];
      const request=active,path=[...command.path,command.item],key=pathKey(path);
      const items=projectEditorContextMenuItems(resolveChildren(command,expected),key);
      if(active!==request||!current(expected))return [];
      request.children.set(key,items);return items;
    },
    execute(command,context){
      if(!authorized(command,context)||command.item.submenu||!context.isCurrent())return false;
      // executeItem captures candidates/selection needed by native async actions
      // before it returns. The store consumes UI first, then closes this request.
      return executeItem(command,context);
    },
    closed(id){if(active?.id!==id)return;active=null;onClosed?.(id);},
    focusCanvas,failed:onError,
  });
  return Object.freeze({
    openContextMenu(x,y,items,options={}) {
      const context=getContext(),projected=projectEditorContextMenuItems(items),scope=Object.freeze({scopeKey:text(context.scopeKey),pageId:text(context.pageId),ownerKey:text(context.ownerKey)});
      if(!context.available||!projected.length||!Number.isFinite(x)||!Number.isFinite(y)){editorUi.closeEditorContextMenu();return false;}
      const request={id:`context-menu-${++sequence}`,scope,items:projected,x,y,surfaceClass:classes.has(options.surfaceClass)?options.surfaceClass:'',edgeInset:Number.isFinite(options.edgeInset)?Math.max(0,options.edgeInset):12,focusFirstItem:options.focusFirstItem===true,expandedTriggerElement:options.expandedTriggerElement||options.returnFocusElement||null,returnFocusElement:options.returnFocusElement||null,returnFocusTarget:options.returnFocusTarget==='canvas-application'?'canvas-application':''};
      active={id:request.id,scope,items:projected,children:new Map()};
      if(editorUi.openEditorContextMenu(request)===false){if(active?.id===request.id)active=null;return false;}return true;
    },
    closeContextMenu:options=>editorUi.closeEditorContextMenu(options),publishContextMenu:()=>editorUi.publishEditorContextMenu(),isContextMenuOpen:()=>editorUi.isEditorContextMenuOpen(),
  });
}
