const equalContext=(a,b)=>a.scopeKey===b.scopeKey&&a.pageId===b.pageId&&a.selectionKey===b.selectionKey
  &&a.available===b.available&&a.editable===b.editable&&a.headerActive===b.headerActive&&a.maskActive===b.maskActive;
const sameCommand=(a,b)=>a?.kind===b.kind&&(b.kind==='action'?a.action===b.action:b.kind==='menu'?a.menu===b.menu:
  b.kind==='boolean'?a.operation===b.operation&&!!a.set===!!b.set:b.kind==='mask-type'?a.value===b.value:true);
function controls(snapshot){const h=snapshot?.header;return h?[...(h.titleMenu?[h.titleMenu]:[]),...h.controls,...(h.maskRow?[h.maskRow]:[]),...(h.variable?[h.variable.open,h.variable.detach]:[])]:[];}
function flatten(items){return items.flatMap(item=>item.kind==='group'?flatten(item.children):[item]);}
/** The engine owns only scoped routing. Every write enters the existing native command. */
export function createSelectionHeaderNativeAdapter(d){
  const current=expected=>expected.available&&equalContext(expected,d.context());
  const permitted=(command,snapshot)=>{
    const buttons=flatten(controls(snapshot));
    if(buttons.some(button=>button.enabled&&sameCommand(button.command,command)))return true;
    if(command.kind==='mask-type')return !!snapshot?.mask?.options.some(option=>option.value===command.value);
    if(command.kind==='boolean'&&command.set)return !!snapshot?.boolean?.options.some(option=>option.value===command.operation);
    if(command.kind==='boolean-release')return !!snapshot?.boolean;
    return buttons.some(button=>button.enabled&&button.menu==='boolean-operations')
      &&(command.kind==='flatten'||command.kind==='boolean'&&['UNION','SUBTRACT','INTERSECT','EXCLUDE'].includes(command.operation));
  };
  const mutable=command=>!(command.kind==='menu'||command.kind==='action'&&['select-matching-layers','open-selection-actions','toggle-component-variant-multi-edit'].includes(command.action));
  return Object.freeze({
    context:d.context,read:d.read,focusCanvas:d.focusCanvas,
    openMenu(kind,rect,expected){
      if(!current(expected))return null;
      const snapshot=d.read();
      if(kind==='mask-type'?!snapshot?.mask:!flatten(controls(snapshot)).some(button=>button.enabled&&button.menu===kind))return null;
      if(!current(expected))return null;
      d.closeNativeMenus();
      return current(expected)?d.menuLayout(kind,rect,snapshot):null;
    },
    persistBooleanDisclosure(open,expected){if(current(expected)&&d.read()?.boolean)d.persistBooleanDisclosure(open);},
    run(command,expected,operation,anchor){
      if(!current(expected)||!operation.isCurrent()||mutable(command)&&!expected.editable)return false;
      const snapshot=d.read();if(!permitted(command,snapshot)||!current(expected)||!operation.isCurrent())return false;
      const node=d.node();
      if(command.kind==='menu'){
        if(!anchor?.isConnected)return false;
        return d.openExternalMenu(command.menu,anchor)!==false;
      }
      if(command.kind==='action'){
        if(command.action==='open-selection-actions'&&!anchor?.isConnected)return false;
        return d.action(command.action,node,anchor,operation)!==false;
      }
      if(command.kind==='mask-type')return d.maskType(command.value)!==false;
      if(command.kind==='boolean')return d.booleanOperation(node,command.operation,!!command.set)!==false;
      if(command.kind==='boolean-release')return d.releaseBoolean()!==false;
      if(command.kind==='flatten')return d.flatten(node,operation);
      return false;
    },
  });
}
