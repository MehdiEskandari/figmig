import {createStore} from 'zustand/vanilla';

export interface VariablesManagerScope {readonly token:string;readonly revision:number;readonly available:boolean;readonly editable:boolean}
export interface VariablesManagerOperation {isCurrent():boolean}
export type VariablesManagerIcon = 'variableColor'|'variableNumber'|'checkboxMixed'|'typeVariableStyle';
export interface VariablesManagerCollection {readonly id:string;readonly key:string;readonly name:string;readonly count:number;readonly editable:boolean}
export interface VariablesManagerMode {readonly id:string;readonly name:string;readonly isDefault:boolean}
export interface VariablesManagerCell {readonly kind:'alias'|'color'|'value';readonly text:string;readonly color:string;readonly icon:VariablesManagerIcon}
export type VariablesManagerRow = Readonly<{kind:'group';key:string;path:string;prefix:string;name:string}>
  | Readonly<{kind:'variable';key:string;id:string;name:string;fullName:string;type:string;icon:VariablesManagerIcon;editable:boolean;editing:boolean;values:readonly VariablesManagerCell[]}>;
export interface VariablesManagerSnapshot {
  readonly fileName:string;readonly collections:readonly VariablesManagerCollection[];
  readonly collection:(VariablesManagerCollection & {readonly modesEditable:boolean})|null;
  readonly summary:Readonly<{collections:number;variables:number}>;
  readonly groups:readonly Readonly<{path:string;name:string;depth:number;count:number}>[];readonly groupPath:string;
  readonly modes:readonly VariablesManagerMode[];readonly rows:readonly VariablesManagerRow[];readonly emptyMessage:string;
  readonly hasClipboard:boolean;readonly importing:boolean;readonly pendingType:string;
}
export interface VariablesManagerPreferences {collectionKey:string;collectionScope:'LOCAL'|'ALL';sorted:boolean;groupPath:string;search:string;typeFilter:'ALL'|'COLOR'|'NUMBER'|'STRING'|'BOOLEAN'}
export type VariablesManagerCommand = {kind:'close'|'create-collection'|'delete-collection'|'export-collection'|'paste-variable'}
  | {kind:'rename-collection';id:string;value:string} | {kind:'create-variable';type:string}
  | {kind:'edit-variable'|'copy-variable'|'duplicate-variable'|'delete-variable'|'group-variable';id:string}
  | {kind:'create-mode';modeId?:string} | {kind:'rename-mode';modeId:string;value:string}
  | {kind:'delete-mode'|'import-mode'|'export-mode';modeId:string} | {kind:'reorder-mode';modeId:string;index:number};
export interface VariablesManagerRename {readonly kind:'collection'|'mode';readonly id:string;readonly value:string;readonly invalid:boolean;readonly composing:boolean}
export interface VariablesManagerResult {ok:boolean;collectionKey?:string;collectionId?:string;rename?:Omit<VariablesManagerRename,'invalid'|'composing'>;groupPath?:string}
export interface VariablesManagerEngine {
  context():VariablesManagerScope;read(options:VariablesManagerPreferences):VariablesManagerSnapshot|null;
  validRename(kind:'collection'|'mode',id:string,value:string):boolean;
  command(command:VariablesManagerCommand,operation:VariablesManagerOperation,anchor?:HTMLElement|null):VariablesManagerResult;
  closeChild():void;close():void;
}
export type VariablesManagerMenu = 'collection-options'|'collection-actions'|'type-filter'|'create-variable'|null;
export interface VariablesManagerContextMenu {readonly kind:'mode'|'variable';readonly id:string;readonly left:number;readonly top:number}
export interface VariablesManagerState extends VariablesManagerPreferences {
  scope:VariablesManagerScope|null;snapshot:VariablesManagerSnapshot|null;expanded:boolean;sidebarOpen:boolean;menu:VariablesManagerMenu;
  contextMenu:VariablesManagerContextMenu|null;rename:VariablesManagerRename|null;selectedCollectionId:string;columnWidths:Readonly<Record<string,number>>;
  draggingModeId:string;dropModeId:string;dropAfter:boolean;resizing:Readonly<{modeId:string;collectionId:string;startX:number;startWidth:number}>|null;
  connect(engine:VariablesManagerEngine,options?:{collectionKey?:string;expanded?:boolean}):void;disconnect(expected?:VariablesManagerEngine):void;publish():void;
  change(change:Partial<VariablesManagerPreferences & {expanded:boolean;sidebarOpen:boolean}>):boolean;
  toggleMenu(menu:Exclude<VariablesManagerMenu,null>):void;openContext(menu:VariablesManagerContextMenu):void;closeMenus():void;
  beginRename(kind:'collection'|'mode',id:string):void;draftRename(value:string,composing?:boolean):void;finishRename(keepInvalid?:boolean):boolean;cancelRename():void;
  command(command:VariablesManagerCommand,anchor?:HTMLElement|null):boolean;close(restoreDraft?:boolean):void;
  width(collectionId:string,modeId:string):number;beginResize(modeId:string,x:number):boolean;resize(x:number):void;endResize(cancel?:boolean):void;
  beginDrag(modeId:string):boolean;dropOn(modeId:string,after?:boolean):void;endDrag(commit?:boolean):boolean;
}
export const variableModeWidthKey=(collectionId:string,modeId:string)=>JSON.stringify([collectionId,modeId]);
const defaults:VariablesManagerPreferences={collectionKey:'',collectionScope:'LOCAL',sorted:false,groupPath:'',search:'',typeFilter:'ALL'};

export function createVariablesManagerStore(report:(error:unknown)=>void=error=>console.warn('Variables manager operation failed',error)) {
  let engine:VariablesManagerEngine|null=null,generation=0,reading=false,writing=false;
  let renameOperation:VariablesManagerOperation|null=null,resizeOperation:VariablesManagerOperation|null=null,dragOperation:VariablesManagerOperation|null=null;
  const store=createStore<VariablesManagerState>((set,get)=>{
    const current=(owner:VariablesManagerEngine,scope:VariablesManagerScope,epoch=generation)=>{
      const now=owner.context();return owner===engine&&epoch===generation&&now.available&&now.token===scope.token&&now.revision===scope.revision&&now.editable===scope.editable;
    };
    const operation=(owner:VariablesManagerEngine,scope:VariablesManagerScope)=>{const epoch=generation;return{isCurrent:()=>current(owner,scope,epoch)};};
    const displayed=()=>{const owner=engine,scope=get().scope;return owner&&scope&&current(owner,scope)?{owner,scope,epoch:generation}:null;};
    const transition=(change:()=>void)=>{
      if(writing||reading)return false;const captured=displayed();if(!captured){get().cancelRename();get().publish();return false;}
      get().finishRename();if(captured.owner!==engine||captured.epoch!==generation)return false;
      const next=displayed();if(!next)return false;get().cancelRename();get().endResize(true);get().endDrag();change();get().publish();return true;
    };
    return {...defaults,scope:null,snapshot:null,expanded:true,sidebarOpen:true,menu:null,contextMenu:null,rename:null,selectedCollectionId:'',columnWidths:{},
      draggingModeId:'',dropModeId:'',dropAfter:false,resizing:null,
      connect(owner,options={}){get().disconnect();engine=owner;generation++;set({groupPath:'',...(options.collectionKey!==undefined?{collectionKey:options.collectionKey}:{}),
        ...(options.expanded!==undefined?{expanded:options.expanded}:{})});get().publish();},
      disconnect(expected){if(expected&&engine!==expected)return;generation++;engine=null;renameOperation=null;resizeOperation=null;dragOperation=null;
        set({scope:null,snapshot:null,menu:null,contextMenu:null,rename:null,draggingModeId:'',dropModeId:'',resizing:null});},
      publish(){
        if(writing||reading||!engine)return;const owner=engine,epoch=generation;reading=true;
        try {
          const scope=owner.context(),snapshot=scope.available?owner.read(get()):null;
          if(owner!==engine||epoch!==generation)return;
          if(!scope.available||!snapshot){renameOperation=null;resizeOperation=null;dragOperation=null;set({scope,snapshot:null,rename:null,menu:null,contextMenu:null,resizing:null,draggingModeId:'',dropModeId:''});return;}
          if(!current(owner,scope,epoch))return;
          const stale=get().scope?.token!==scope.token||get().scope?.revision!==scope.revision;
          if(get().rename&&!renameOperation?.isCurrent()){renameOperation=null;set({rename:null});}
          if(get().resizing&&!resizeOperation?.isCurrent()){resizeOperation=null;set({resizing:null});}
          if(get().draggingModeId&&!dragOperation?.isCurrent()){dragOperation=null;set({draggingModeId:'',dropModeId:''});}
          set({scope,snapshot,collectionKey:snapshot.collection?.key||'',selectedCollectionId:snapshot.collection?.id||'',groupPath:snapshot.groupPath,
            ...(stale?{menu:null,contextMenu:null}:{})});
        }catch(error){report(error);if(owner===engine&&epoch===generation)get().disconnect();}finally{reading=false;}
      },
      change(change){return transition(()=>{
        const collectionChanged=change.collectionKey!==undefined||change.collectionScope!==undefined;
        if(collectionChanged)engine?.closeChild();set({...change,...(collectionChanged?{groupPath:''}:{}),menu:null,contextMenu:null});
      });},
      toggleMenu(menu){transition(()=>set({menu:get().menu===menu?null:menu,contextMenu:null}));},
      openContext(menu){transition(()=>{
        const snapshot=get().snapshot,valid=menu.kind==='mode'?snapshot?.modes.some(mode=>mode.id===menu.id):snapshot?.rows.some(row=>row.kind==='variable'&&row.id===menu.id);
        if(valid&&Number.isFinite(menu.left)&&Number.isFinite(menu.top)){engine?.closeChild();set({contextMenu:menu,menu:null});}
      });},
      closeMenus(){set({menu:null,contextMenu:null});},
      beginRename(kind,id){transition(()=>{
        const captured=displayed(),snapshot=get().snapshot;if(!captured||!snapshot?.collection?.editable)return;
        const value=kind==='collection'&&snapshot.collection.id===id?snapshot.collection.name:kind==='mode'&&snapshot.collection.modesEditable?snapshot.modes.find(mode=>mode.id===id)?.name:undefined;
        if(value===undefined)return;renameOperation=operation(captured.owner,captured.scope);set({rename:{kind,id,value,invalid:false,composing:false},menu:null,contextMenu:null});
      });},
      draftRename(value,composing=false){
        if(writing||reading||value.length>4096)return;const captured=displayed(),rename=get().rename;
        if(!captured||!rename||!renameOperation?.isCurrent()){get().cancelRename();get().publish();return;}
        set({rename:{...rename,value,composing,invalid:!composing&&!captured.owner.validRename(rename.kind,rename.id,value)}});
      },
      finishRename(keepInvalid=false){
        const owner=engine,rename=get().rename,op=renameOperation;
        if(writing||reading||!owner||!rename||rename.composing)return false;
        if(!op?.isCurrent()){get().cancelRename();get().publish();return false;}
        if(!owner.validRename(rename.kind,rename.id,rename.value)){if(!keepInvalid)get().cancelRename();return false;}
        writing=true;renameOperation=null;set({rename:null});
        try{return owner.command(rename.kind==='collection'?{kind:'rename-collection',id:rename.id,value:rename.value}:{kind:'rename-mode',modeId:rename.id,value:rename.value},op).ok;}
        catch(error){report(error);return false;}finally{writing=false;get().publish();}
      },
      cancelRename(){renameOperation=null;set({rename:null});},
      command(command,anchor=null){
        if(writing||reading)return false;if(command.kind==='close'){get().close();return true;}
        const before=displayed();if(!before){get().cancelRename();get().publish();return false;}
        get().finishRename();if(before.owner!==engine||before.epoch!==generation)return false;
        const captured=displayed();if(!captured)return false;get().closeMenus();get().endResize(true);get().endDrag();writing=true;
        try {
          const result=captured.owner.command(command,operation(captured.owner,captured.scope),anchor);
          if(engine!==captured.owner||generation!==captured.epoch||!result.ok)return false;
          set({...((result.collectionKey!==undefined)?{collectionKey:result.collectionKey,selectedCollectionId:result.collectionId||'',groupPath:''}:{}),
            ...((result.groupPath!==undefined)?{groupPath:result.groupPath}:{})});
          if(result.rename){const scope=captured.owner.context();if(scope.available&&current(captured.owner,scope,captured.epoch)){
            renameOperation=operation(captured.owner,scope);set({rename:{...result.rename,invalid:false,composing:false}});
          }}return true;
        }catch(error){report(error);return false;}finally{writing=false;get().publish();}
      },
      close(restoreDraft=true){
        if(writing||reading)return;const owner=engine,epoch=generation;if(restoreDraft)get().finishRename();else get().cancelRename();
        if(owner!==engine||epoch!==generation)return;owner?.close();if(owner===engine&&epoch===generation)get().disconnect();
      },
      width(collectionId,modeId){return get().columnWidths[variableModeWidthKey(collectionId,modeId)]??200;},
      beginResize(modeId,x){
        const captured=displayed(),snapshot=get().snapshot;if(!captured||!snapshot?.collection||!snapshot.modes.some(mode=>mode.id===modeId)||!Number.isFinite(x))return false;
        get().endResize();resizeOperation=operation(captured.owner,captured.scope);set({resizing:{modeId,collectionId:snapshot.collection.id,startX:x,startWidth:get().width(snapshot.collection.id,modeId)},menu:null,contextMenu:null});return true;
      },
      resize(x){const resize=get().resizing;if(!resize||!resizeOperation?.isCurrent()||!Number.isFinite(x)){get().endResize(true);return;}
        set({columnWidths:{...get().columnWidths,[variableModeWidthKey(resize.collectionId,resize.modeId)]:Math.round(Math.min(520,Math.max(160,resize.startWidth+x-resize.startX)))}});
      },
      endResize(cancel=false){const resize=get().resizing;resizeOperation=null;if(cancel&&resize)set({columnWidths:{...get().columnWidths,[variableModeWidthKey(resize.collectionId,resize.modeId)]:resize.startWidth}});set({resizing:null});},
      beginDrag(modeId){const captured=displayed(),snapshot=get().snapshot;if(!captured||!snapshot?.collection?.modesEditable||snapshot.modes.length<2||!snapshot.modes.some(mode=>mode.id===modeId))return false;
        get().cancelRename();dragOperation=operation(captured.owner,captured.scope);set({draggingModeId:modeId,dropModeId:'',menu:null,contextMenu:null});return true;
      },
      dropOn(modeId,after=false){if(get().draggingModeId&&dragOperation?.isCurrent()){
        if(!modeId)set({dropModeId:'',dropAfter:false});else if(get().snapshot?.modes.some(mode=>mode.id===modeId))set({dropModeId:modeId,dropAfter:after});
      }},
      endDrag(commit=false){const id=get().draggingModeId,target=get().dropModeId,after=get().dropAfter,op=dragOperation;dragOperation=null;set({draggingModeId:'',dropModeId:'',dropAfter:false});
        if(!commit||!id||!target||id===target||!op?.isCurrent())return false;
        const modes=get().snapshot?.modes||[],source=modes.findIndex(mode=>mode.id===id),targetIndex=modes.findIndex(mode=>mode.id===target);
        let index=targetIndex+(after?1:0);if(source>=0&&source<index)index--;index=Math.max(0,Math.min(index,modes.length-1));
        return source>=0&&targetIndex>=0&&get().command({kind:'reorder-mode',modeId:id,index});
      },
    };
  });return store;
}
export const variablesManagerStore=createVariablesManagerStore();
