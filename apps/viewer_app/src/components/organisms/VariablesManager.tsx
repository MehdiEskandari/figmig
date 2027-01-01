import {useLayoutEffect,useRef,type CSSProperties,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {useStore} from 'zustand';
import {PaintEditorIcon} from '../../features/paint-editor/components/atoms/PaintEditorIcon';
import {variablesManagerStore,type VariablesManagerCommand,type VariablesManagerContextMenu} from '../../features/variables-manager/store';
import {VariablesManagerRenameField} from '../../features/variables-manager/components/atoms/VariablesManagerRenameField';
import {VariableCreateIcon,VARIABLE_CREATE_TYPES} from '../../features/variables-manager/components/atoms/VariableCreateIcon';
import {VariablesManagerMenu} from '../../features/variables-manager/components/molecules/VariablesManagerMenu';
import {VariablesManagerTable} from '../../features/variables-manager/components/molecules/VariablesManagerTable';
import {finishVariablesManagerRename} from '../../features/variables-manager/rename-focus';

const filters=[['ALL','All types'],['COLOR','Color'],['NUMBER','Number'],['STRING','String'],['BOOLEAN','Boolean']] as const;
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));

export function VariablesManager() {
  const state=useStore(variablesManagerStore),root=useRef<HTMLDivElement>(null),dialog=useRef<HTMLDivElement>(null),returnFocus=useRef<HTMLElement|null>(null);
  const token=state.scope?.token,store=()=>variablesManagerStore.getState();
  useLayoutEffect(()=>{
    if(!token||!state.snapshot)return;dialog.current?.focus({preventScroll:true});
    const resize=()=>store().publish(),outside=(event:PointerEvent)=>{
      if(event.target instanceof Element&&!event.target.closest('[data-variables-manager-owner="react"],[data-variable-definition-editor-owner="react"]'))store().closeMenus();
    };window.addEventListener('resize',resize);window.addEventListener('pointerdown',outside,true);
    return()=>{window.removeEventListener('resize',resize);window.removeEventListener('pointerdown',outside,true);};
  },[token]);
  if(!state.snapshot||!state.scope?.available)return null;
  const snapshot=state.snapshot,collection=snapshot.collection;
  const current=()=>store().scope?.token===token&&store().scope?.revision===state.scope?.revision&&store().snapshot===snapshot;
  const command=(value:VariablesManagerCommand,anchor?:HTMLElement)=>{if(current())store().command(value,anchor);};
  const closeMenu=()=>{store().closeMenus();if(returnFocus.current?.isConnected)returnFocus.current.focus({preventScroll:true});else dialog.current?.focus({preventScroll:true});};
  const toggleMenu=(menu:NonNullable<typeof state.menu>,anchor:HTMLElement)=>{if(current()){returnFocus.current=anchor;store().toggleMenu(menu);}};
  const openContext=(kind:VariablesManagerContextMenu['kind'],id:string,x:number,y:number)=>{
    if(!current())return;returnFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const width=kind==='mode'?136:192,height=kind==='mode'?259:218;
    store().openContext({kind,id,left:clamp(x,3,Math.max(3,window.innerWidth-width-3)),top:clamp(y,3,Math.max(3,window.innerHeight-height-3))});
  };
  const width=state.expanded?Math.max(320,window.innerWidth-56):Math.min(1200,Math.max(320,window.innerWidth-32));
  const height=state.expanded?window.innerHeight:Math.min(720,Math.max(320,window.innerHeight-32));
  const position={left:state.expanded?56:Math.round((window.innerWidth-width)/2),top:state.expanded?0:Math.round((window.innerHeight-height)/2),width,height,pointerEvents:'auto' as const};
  const change=(value:Parameters<ReturnType<typeof store>['change']>[0])=>{if(current())store().change(value);};
  const menu=(className:string,label:string,children:ReactNode,style?:CSSProperties,attributes?:Record<string,string>)=>
    <VariablesManagerMenu key={label} className={className} label={label} close={closeMenu} style={style} attributes={attributes}>{children}</VariablesManagerMenu>;
  const checked=(value:boolean)=><span className="design-variables-menu-check">{value&&<PaintEditorIcon name="checkSmall"/>}</span>;
  const context=state.contextMenu,modeIndex=context?.kind==='mode'?snapshot.modes.findIndex(mode=>mode.id===context.id):-1;
  const selectedVariable=context?.kind==='variable'?snapshot.rows.find(row=>row.kind==='variable'&&row.id===context.id):null;
  const variableEditable=selectedVariable?.kind==='variable'&&selectedVariable.editable;
  return createPortal(<div className="design-flyout-root" ref={root} data-variables-manager-owner="react" data-readonly-allowed="true"
    onPointerDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()} onContextMenu={event=>event.stopPropagation()}
    onKeyDown={event=>{
      if(event.nativeEvent.isComposing)return;
      if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='z'&&!(event.target instanceof Element&&event.target.closest('input')))return;
      event.stopPropagation();if(!current())return;
      if(event.key==='Escape'){event.preventDefault();if(state.resizing)store().endResize(true);else if(state.draggingModeId)store().endDrag();else if(state.rename)store().cancelRename();
        else if(state.menu||state.contextMenu)closeMenu();else store().close();}
    }}>
    <div ref={dialog} className={`design-flyout-popover design-variables-manager design-variables-manager--${state.expanded?'expanded':'compact'}`}
      style={position} role="dialog" aria-label="Local variables" aria-modal="false" tabIndex={-1}>
      <div className="design-variables-manager-head">
        <div className="design-variables-file-context" title={snapshot.fileName}><span>{snapshot.fileName}</span>
          <button className="design-variables-sidebar-toggle" type="button" aria-label={state.sidebarOpen?'Hide variable groups':'Show variable groups'} aria-pressed={state.sidebarOpen}
            data-design-variables-sidebar-toggle="true" onClick={()=>change({sidebarOpen:!state.sidebarOpen})}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2.5" y="3" width="11" height="10" rx="1" stroke="currentColor"/><path d="M6 3.5v9" stroke="currentColor"/></svg></button></div>
        <div className="design-variables-collection-controls"><button className="design-variables-collection-trigger" type="button" aria-haspopup="menu" aria-expanded={state.menu==='collection-actions'}
          data-design-variables-menu-toggle="collection-actions" title="Collection actions" onClick={event=>toggleMenu('collection-actions',event.currentTarget)}><span>{collection?.name||'Local variables'}</span></button></div>
        <div className="design-variables-manager-head-spacer"/>
        <label className="design-variables-manager-search" aria-label="Search variables"><PaintEditorIcon name="search"/><input type="text" value={state.search} placeholder="Search"
          data-design-variable-search="manager" autoComplete="off" spellCheck={false} maxLength={4096} onChange={event=>change({search:event.currentTarget.value})}/></label>
        <button className="design-variables-filter-trigger" type="button" aria-label={`Filter variables: ${filters.find(([key])=>key===state.typeFilter)?.[1]||'All types'}`} aria-haspopup="menu"
          aria-expanded={state.menu==='type-filter'} data-design-variables-menu-toggle="type-filter" onClick={event=>toggleMenu('type-filter',event.currentTarget)}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 4h10M5 8h6m-4 4h2" stroke="currentColor" strokeLinecap="round"/></svg></button>
        <button className="design-variables-manager-size" type="button" aria-label={state.expanded?'Minimize variables view':'Expand variables view'} title={state.expanded?'Minimize':'Expand'}
          data-design-variables-size-toggle="true" onClick={()=>change({expanded:!state.expanded})}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d={state.expanded?'M3 6h3V3M13 10h-3v3M6 6 3 3m7 7 3 3':'M6 3H3v3M10 13h3v-3M3 3l3 3m7 7-3-3'} stroke="currentColor" strokeLinecap="round" strokeLinejoin="round"/></svg></button>
        <button className="design-variables-manager-close" type="button" aria-label="Close variables" title="Close" data-design-variables-close="true" onClick={()=>command({kind:'close'})}><PaintEditorIcon name="close"/></button>
        {state.menu==='collection-options'&&menu('design-variables-menu design-variables-collection-options','Collections options',<>
          <button type="button" role="menuitemcheckbox" aria-checked={state.collectionScope==='ALL'} data-design-variables-collection-scope="ALL" onClick={()=>change({collectionScope:'ALL'})}>{checked(state.collectionScope==='ALL')}<span>All collections</span></button>
          <button type="button" role="menuitemcheckbox" aria-checked={state.collectionScope==='LOCAL'} data-design-variables-collection-scope="LOCAL" onClick={()=>change({collectionScope:'LOCAL'})}>{checked(state.collectionScope==='LOCAL')}<span>Created in this file</span></button>
          <div className="design-variables-menu-divider" role="separator"/><button type="button" role="menuitem" data-design-variables-sort-collections="true" onClick={()=>change({sorted:true})}>Sort collections A to Z</button></>)}
        {state.menu==='collection-actions'&&menu('design-variables-menu design-variables-collection-actions','Collection actions',<>
          <button type="button" role="menuitem" disabled={!collection?.editable} data-design-variables-collection-action="rename" onClick={()=>{if(current()&&collection)store().beginRename('collection',collection.id);}}>Rename collection</button>
          <button type="button" role="menuitem" disabled={!collection} data-design-variables-collection-action="export" onClick={()=>command({kind:'export-collection'})}>Export modes</button>
          <button type="button" role="menuitem" disabled={!collection?.modesEditable} data-design-variables-collection-action="delete" onClick={()=>command({kind:'delete-collection'})}>Delete collection</button></>)}
        {state.menu==='type-filter'&&menu('design-variables-menu design-variables-type-menu','Variable type filter',<>{filters.map(([value,label])=><button key={value} type="button" role="menuitemradio"
          aria-checked={state.typeFilter===value} data-design-variables-type-filter={value} onClick={()=>change({typeFilter:value})}>{checked(state.typeFilter===value)}<span>{label}</span></button>)}</>)}
      </div>
      <div className={`design-variables-manager-body${state.sidebarOpen?'':' design-variables-manager-body--sidebar-hidden'}`}>
        <div className="design-variables-sidebar" role="navigation" aria-label="Variables navigation">
          <section className="design-variables-collections" role="region" aria-label="Variable collections"><div className="design-variables-collections-head"><span>Collections</span>
            <div className="design-variables-collections-head-actions"><button className="design-variables-collections-options" type="button" aria-label="Collections options" aria-haspopup="menu"
              aria-expanded={state.menu==='collection-options'} data-design-variables-menu-toggle="collection-options" onClick={event=>toggleMenu('collection-options',event.currentTarget)}>
              <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8.5 18a.5.5 0 0 0 .5-.5v-1.55a2.5 2.5 0 0 0 0-4.9V6.5a.5.5 0 0 0-1 0v4.55a2.501 2.501 0 0 0 0 4.9v1.55a.5.5 0 0 0 .5.5m7 0a.5.5 0 0 0 .5-.5v-4.55a2.501 2.501 0 0 0 0-4.9V6.5a.5.5 0 0 0-1 0v1.55a2.5 2.5 0 0 0 0 4.9v4.55a.5.5 0 0 0 .5.5m0-6a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3m-7 3a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3"/></svg></button>
            <button className="design-variables-manager-create-collection" type="button" aria-label="Create collection" disabled={!state.scope.editable} data-design-variables-create-collection="true" onClick={()=>command({kind:'create-collection'})}>
              <svg width="16" height="16" fill="none" viewBox="0 0 16 16" data-fpl-icon-size="16" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M7.5 3a.5.5 0 0 1 .5.5V7h3.5a.5.5 0 0 1 0 1H8v3.5a.5.5 0 0 1-1 0V8H3.5a.5.5 0 0 1 0-1H7V3.5a.5.5 0 0 1 .5-.5" clipRule="evenodd"/></svg></button></div></div>
            <div className="design-variables-collection-list" role="grid">{snapshot.collections.length?snapshot.collections.map(row=><div key={row.key} className={`design-variables-collection-grid-row${collection?.key===row.key?' is-active':''}`} role="row"><div role="gridcell">
              {state.rename?.kind==='collection'&&state.rename.id===row.id?<VariablesManagerRenameField rename={state.rename} current={current} draft={(...args)=>store().draftRename(...args)} finish={finishVariablesManagerRename} cancel={()=>store().cancelRename()}/>:
              <button className={`design-variables-collection-row${collection?.key===row.key?' is-active':''}`} type="button" aria-current={collection?.key===row.key} data-design-variable-collection={row.id} title={row.name}
                onClick={()=>change({collectionKey:row.key})} onDoubleClick={()=>{if(current())store().beginRename('collection',row.id);}}><span className="design-variables-collection-name">{row.name}</span>
                <span className="design-variables-collection-count" aria-label={`${row.count} ${row.count===1?'variable':'variables'}`}>{row.count}</span></button>}</div></div>):<div className="design-variables-menu-empty">No collections</div>}</div>
          </section>
          <section className="design-variables-groups" aria-label="Variable groups"><div className="design-variables-groups-head"><button type="button" aria-expanded="true">Groups</button>
            <button type="button" aria-label="Collapse groups" data-design-variables-sidebar-toggle="true" onClick={()=>change({sidebarOpen:!state.sidebarOpen})}><svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h7M3 8h7M3 11.5h7M12.5 3v3M11 4.5h3M12.5 10v3M11 11.5h3" stroke="currentColor" strokeLinecap="round"/></svg></button></div>
            <button className={`design-variables-group-row design-variables-group-row--all${state.groupPath?'':' is-active'}`} type="button" data-design-variables-group="" aria-pressed={!state.groupPath} onClick={()=>change({groupPath:''})}>
              <span className="design-variables-group-name">All</span><span className="design-variables-group-count">{collection?.count||0}</span></button>
            <div className="design-variables-group-list">{snapshot.groups.length?snapshot.groups.map(group=><button key={group.path} className={`design-variables-group-row${state.groupPath===group.path?' is-active':''}`}
              style={{'--design-variable-group-depth':group.depth} as CSSProperties} type="button" data-design-variables-group={group.path} aria-pressed={state.groupPath===group.path} title={group.path} onClick={()=>change({groupPath:group.path})}>
              <span className="design-variables-group-name">{group.name}</span><span className="design-variables-group-count">{group.count}</span></button>):<div className="design-variables-menu-empty">No groups</div>}</div>
            <div className="design-variables-manager-summary">{snapshot.summary.collections} collections · {snapshot.summary.variables} variables</div>
          </section>
        </div>
        <div className="design-variables-content"><div className="design-variables-table-wrap"><VariablesManagerTable state={state} store={store} current={current} command={command} openContext={openContext}/></div>
          {state.menu==='create-variable'&&menu('design-variables-create-menu','Create variable',<>{VARIABLE_CREATE_TYPES.filter(type=>!snapshot.pendingType||(type.value==='NUMBER'?'FLOAT':type.value)===snapshot.pendingType).map(type=>
            <button key={type.value} type="button" role="menuitem" data-design-variables-create-type={type.value} onClick={()=>command({kind:'create-variable',type:type.value})}><VariableCreateIcon type={type.value}/><span>{type.label}</span></button>)}</>)}
          <button className="design-variables-create-variable" type="button" aria-label="Create variable button" aria-haspopup="menu" aria-expanded={state.menu==='create-variable'} data-design-variables-menu-toggle="create-variable"
            disabled={!collection?.editable||!snapshot.modes.some(mode=>mode.id)} onClick={event=>toggleMenu('create-variable',event.currentTarget)}><PaintEditorIcon name="plus"/> Create variable</button>
        </div>
      </div>
      {context?.kind==='mode'&&modeIndex>=0&&menu('design-variables-mode-context-menu','Mode actions',<>
        <button type="button" role="menuitem" data-design-variables-mode-action="duplicate" disabled={!collection?.modesEditable||snapshot.modes.length>=40} onClick={()=>command({kind:'create-mode',modeId:context.id})}>Duplicate mode</button>
        <button type="button" role="menuitem" data-design-variables-mode-action="rename" disabled={!collection?.modesEditable} onClick={()=>{if(current())store().beginRename('mode',context.id);}}>Rename mode</button><div role="separator"/>
        <button type="button" role="menuitem" data-design-variables-mode-action="set-default" disabled={!collection?.modesEditable||modeIndex<=0} onClick={()=>command({kind:'reorder-mode',modeId:context.id,index:0})}>Set as default</button>
        <button type="button" role="menuitem" data-design-variables-mode-action="move-left" disabled={!collection?.modesEditable||modeIndex<=0} onClick={()=>command({kind:'reorder-mode',modeId:context.id,index:modeIndex-1})}>Move left</button>
        <button type="button" role="menuitem" data-design-variables-mode-action="move-right" disabled={!collection?.modesEditable||modeIndex>=snapshot.modes.length-1} onClick={()=>command({kind:'reorder-mode',modeId:context.id,index:modeIndex+1})}>Move right</button><div role="separator"/>
        <button type="button" role="menuitem" data-design-variables-mode-action="import" disabled={!collection?.modesEditable||snapshot.modes.length>=40||snapshot.importing} onClick={()=>command({kind:'import-mode',modeId:context.id})}>Import mode</button>
        <button type="button" role="menuitem" data-design-variables-mode-action="export" onClick={()=>command({kind:'export-mode',modeId:context.id})}>Export mode</button><div role="separator"/>
        <button type="button" role="menuitem" data-design-variables-mode-action="delete" disabled={!collection?.modesEditable||snapshot.modes.length<=1} onClick={()=>command({kind:'delete-mode',modeId:context.id})}>Delete mode</button>
      </>,{left:context.left,top:context.top},{'data-design-variables-mode-context-menu':context.id})}
      {context?.kind==='variable'&&selectedVariable&&menu('design-variables-variable-context-menu','Variable actions',<>
        <button type="button" role="menuitem" data-design-variables-variable-action="copy" onClick={()=>command({kind:'copy-variable',id:context.id})}>Copy</button>
        <button type="button" role="menuitem" data-design-variables-variable-action="paste" disabled={!snapshot.hasClipboard||!collection?.editable} onClick={()=>command({kind:'paste-variable'})}>Paste</button><div role="separator"/>
        <button type="button" role="menuitem" data-design-variables-variable-action="new-group" disabled={!variableEditable} onClick={()=>command({kind:'group-variable',id:context.id})}>New group with selection</button><div role="separator"/>
        <button type="button" role="menuitem" data-design-variables-variable-action="edit" onClick={()=>command({kind:'edit-variable',id:context.id})}>Edit variable</button>
        <button type="button" role="menuitem" data-design-variables-variable-action="duplicate" disabled={!variableEditable} onClick={()=>command({kind:'duplicate-variable',id:context.id})}>Duplicate variable</button>
        <button className="is-danger" type="button" role="menuitem" data-design-variables-variable-action="delete" disabled={!variableEditable} onClick={()=>command({kind:'delete-variable',id:context.id})}>Delete variable</button>
      </>,{left:context.left,top:context.top},{'data-design-variables-variable-context-menu':context.id})}
    </div>
  </div>,document.body);
}
