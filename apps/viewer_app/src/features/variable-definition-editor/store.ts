import { createStore } from 'zustand/vanilla';

export type VariableDefinitionControl = {kind:'name'|'description'} | {kind:'code';platform:'WEB'|'ANDROID'|'iOS'} | {kind:'value';modeId:string};
export type VariableDefinitionCommand = {kind:'close'} | {kind:'publish';hidden:boolean} | {kind:'scope';value:string;checked:boolean}
  | {kind:'boolean';modeId:string;value:boolean} | {kind:'alias';modeId:string;id:string} | {kind:'direct';modeId:string};
export interface VariableDefinitionScope {readonly token:string;readonly revision:number;readonly available:boolean;readonly editable:boolean}
export interface VariableDefinitionOperation {isCurrent():boolean}
export interface VariableDefinitionPosition {readonly left:number;readonly top:number}
export interface VariableDefinitionMode {
  readonly id:string;readonly name:string;readonly kind:'number'|'string'|'boolean'|'color';readonly value:string;readonly editable:boolean;
  readonly alias:Readonly<{id:string;label:string;icon:'variableColor'|'variableNumber'|'checkboxMixed'|'typeVariableStyle';color:string}>|null;
}
export interface VariableDefinitionSnapshot {
  readonly id:string;readonly name:string;readonly description:string;readonly editable:boolean;readonly type:string;
  readonly modes:readonly VariableDefinitionMode[];
  readonly scopes:readonly Readonly<{value:string;label:string;checked:boolean;indent:boolean}>[];readonly scopeHeading:string;
  readonly codeSyntax:readonly Readonly<{platform:'WEB'|'ANDROID'|'iOS';label:string;value:string}>[];
  readonly hasCodeSyntax:boolean;readonly hiddenFromPublishing:boolean;
  readonly aliases:Readonly<{modeId:string;currentId:string;options:readonly Readonly<{id:string;label:string;collection:string;reason:string;disabled:boolean}>[]}>|null;
}
export interface VariableDefinitionEngine {
  context():VariableDefinitionScope;
  read(aliasModeId?:string):Readonly<{snapshot:VariableDefinitionSnapshot;position:VariableDefinitionPosition}>|null;
  parse(control:VariableDefinitionControl,value:string):string|null;
  field(control:VariableDefinitionControl,value:string,operation:VariableDefinitionOperation):boolean;
  command(command:VariableDefinitionCommand,operation:VariableDefinitionOperation):boolean;
  close(restoreFocus?:boolean):void;
}
export interface VariableDefinitionEdit {readonly control:VariableDefinitionControl;readonly draft:string;readonly invalid:boolean;readonly composing:boolean}
export interface VariableDefinitionState {
  scope:VariableDefinitionScope|null;snapshot:VariableDefinitionSnapshot|null;position:VariableDefinitionPosition|null;edit:VariableDefinitionEdit|null;
  tab:'details'|'scope';aliasModeId:string;aliasSearch:string;codeExpanded:boolean;
  connect(engine:VariableDefinitionEngine):void;disconnect(expected?:VariableDefinitionEngine):void;publish():void;
  draft(control:VariableDefinitionControl,value:string,composing?:boolean):void;finish(retainInvalid?:boolean):boolean;cancel():void;
  command(command:VariableDefinitionCommand):boolean;close(restoreFocus?:boolean):void;
  setTab(tab:'details'|'scope'):void;toggleAlias(modeId:string):void;searchAlias(value:string):void;closeAlias():void;toggleCode():void;
}
export const variableControlKey=(control:VariableDefinitionControl)=>control.kind==='value'?`value:${control.modeId}`:control.kind==='code'?`code:${control.platform}`:control.kind;

/** Zustand owns the dialog, focusable drafts and presentation only. The engine
 * connection and captured edit receipts are private, never document state. */
export function createVariableDefinitionEditorStore(report:(error:unknown)=>void=error=>console.warn('Variable definition operation failed',error)) {
  let engine:VariableDefinitionEngine|null=null,generation=0,editOperation:VariableDefinitionOperation|null=null,writing=false,reading=false;
  const store=createStore<VariableDefinitionState>((set,get)=>{
    const current=(owner:VariableDefinitionEngine,scope:VariableDefinitionScope,epoch=generation)=>{
      const now=owner.context();return engine===owner&&generation===epoch&&now.available&&now.token===scope.token
        &&now.revision===scope.revision&&now.editable===scope.editable;
    };
    const operation=(owner:VariableDefinitionEngine,scope:VariableDefinitionScope)=>{const epoch=generation;return {isCurrent:()=>current(owner,scope,epoch)};};
    const transition=(change:()=>void)=>{
      if(writing||reading)return;const owner=engine,scope=get().scope,epoch=generation;
      if(!owner||!scope||!current(owner,scope,epoch)){get().cancel();get().publish();return;}
      get().finish();
      if(owner!==engine||epoch!==generation)return;get().cancel();change();
    };
    return {scope:null,snapshot:null,position:null,edit:null,tab:'details',aliasModeId:'',aliasSearch:'',codeExpanded:false,
      connect(owner){get().disconnect();engine=owner;generation++;get().publish();},
      disconnect(expected){if(expected&&engine!==expected)return;generation++;engine=null;editOperation=null;set({scope:null,snapshot:null,position:null,edit:null,tab:'details',aliasModeId:'',aliasSearch:'',codeExpanded:false});},
      publish(){
        if(writing||reading||!engine)return;const owner=engine,epoch=generation;reading=true;
        try {
          const scope=owner.context(),view=scope.available?owner.read(get().aliasModeId):null;
          if(owner!==engine||epoch!==generation)return;
          if(!view||!scope.available){editOperation=null;set({scope,snapshot:null,position:null,edit:null,aliasModeId:'',aliasSearch:''});return;}
          if(!current(owner,scope,epoch))return;
          if(get().edit&&(!scope.editable||!editOperation?.isCurrent())){editOperation=null;set({edit:null});}
          const reset=get().scope?.token!==scope.token;
          set({scope,snapshot:view.snapshot,position:view.position,...(reset?{tab:'details' as const,aliasModeId:'',aliasSearch:'',codeExpanded:false}:{}),
            ...(!view.snapshot.scopes.length?{tab:'details' as const}:{}),...(!view.snapshot.aliases?{aliasModeId:'',aliasSearch:''}:{})});
        }catch(error){report(error);if(owner===engine&&epoch===generation)get().disconnect();}
        finally{reading=false;}
      },
      draft(control,value,composing=false){
        const owner=engine,scope=get().scope;
        if(writing||reading||!owner||!scope?.editable||!scope.available||value.length>4096)return;
        if(!current(owner,scope)){get().cancel();get().publish();return;}
        if(variableControlKey(get().edit?.control||{kind:'name'})!==variableControlKey(control)||!get().edit){
          const epoch=generation;get().finish();if(owner!==engine||epoch!==generation)return;
          const next=get().scope;
          if(!next?.available||!next.editable||!current(owner,next,epoch)){get().cancel();get().publish();return;}
          editOperation=operation(owner,next);
        }
        if(!editOperation?.isCurrent()){get().cancel();return;}
        set({edit:{control,draft:value,composing,invalid:!composing&&owner.parse(control,value)===null}});
      },
      finish(retainInvalid=false){
        const owner=engine,edit=get().edit,op=editOperation;
        if(writing||reading||!owner||!edit||edit.composing)return false;
        if(!op?.isCurrent()){get().cancel();return false;}
        if(owner.parse(edit.control,edit.draft)===null){if(!retainInvalid)get().cancel();return false;}
        writing=true;editOperation=null;set({edit:null});
        try{return owner.field(edit.control,edit.draft,op);}
        catch(error){report(error);return false;}
        finally{writing=false;get().publish();}
      },
      cancel(){editOperation=null;set({edit:null});},
      command(command){
        if(writing||reading)return false;const owner=engine,displayed=get().scope,epoch=generation;
        if(!owner)return false;
        if(command.kind!=='close'&&(!displayed||!current(owner,displayed,epoch))){get().cancel();get().publish();return false;}
        get().finish();
        if(!owner||engine!==owner||epoch!==generation)return false;
        if(command.kind==='close'){get().close();return true;}
        const scope=get().scope;
        if(!scope?.available||!current(owner,scope,epoch)){get().cancel();get().publish();return false;}
        if(!scope.editable)return false;get().cancel();writing=true;
        try{return owner.command(command,operation(owner,scope));}
        catch(error){report(error);return false;}
        finally{writing=false;get().publish();}
      },
      close(restoreFocus=true){if(writing||reading)return;const owner=engine,epoch=generation;get().finish();
        if(owner!==engine||epoch!==generation)return;owner?.close(restoreFocus);if(owner===engine&&epoch===generation)get().disconnect();},
      setTab(tab){transition(()=>{if(tab==='scope'&&!get().snapshot?.scopes.length)return;set({tab,aliasModeId:'',aliasSearch:''});});},
      toggleAlias(modeId){transition(()=>{
        if(!get().snapshot?.editable||!get().snapshot?.modes.some(mode=>mode.id===modeId&&mode.editable))return;
        set({aliasModeId:get().aliasModeId===modeId?'':modeId,aliasSearch:''});get().publish();
      });},
      searchAlias(value){if(get().aliasModeId&&value.length<=4096)set({aliasSearch:value});},
      closeAlias(){set({aliasModeId:'',aliasSearch:''});get().publish();},
      toggleCode(){transition(()=>set({codeExpanded:!get().codeExpanded}));},
    };
  });return store;
}
export const variableDefinitionEditorStore=createVariableDefinitionEditorStore();
