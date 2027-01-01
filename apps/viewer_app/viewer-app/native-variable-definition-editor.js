import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';
import { variableManagerValueForMode, variableManagerValueRecord, variableManagerScopeOptionsForType, variableManagerScopesAfterToggle } from './variable-manager-model.js';
import {
  renameVariableDefinition, setVariableDescriptionDefinition, setVariablePublishabilityDefinition,
  setVariableScopesDefinition, setVariableModeValueDefinition, setVariableCodeSyntaxDefinition,
  defaultVariableModeValueDefinition,
} from '../data/variable-lifecycle.js';

let editorSequence = 0;
const platforms = [['WEB','Web'],['ANDROID','Android'],['iOS','iOS']];
const typeOf = record => String(record?.resolvedType || record?.type || '').trim().toUpperCase();
const iconOf = record => typeOf(record)==='COLOR'?'variableColor':['FLOAT','NUMBER'].includes(typeOf(record))?'variableNumber':typeOf(record)==='BOOLEAN'?'checkboxMixed':'typeVariableStyle';
const modeExists = (collection,id) => typeof id==='string' && !!id && collection?.modes?.some(mode=>mode.id===id);
const localWritable = (record,collection) => !!record && !!collection && record.remote!==true && record.catalogOnly!==true
  && collection.remote!==true && collection.catalogOnly!==true && record.isSoftDeleted!==true && collection.isSoftDeleted!==true;

/** Only descriptors leave this module. Full definitions, alias dependencies,
 * source versions and mutation proposals remain in the native owner. */
export function variableDefinitionEditorPresentation(record, collection, ports, editable, aliasModeId='') {
  const type=typeOf(record), scopes=variableManagerScopeOptionsForType(type,record.scopes,
    {implicitAll:!Object.hasOwn(record,'scopes')});
  const modes=(collection?.modes?.length?collection.modes:[{id:'',name:'Value'}]).map(mode=>{
    const value=variableManagerValueRecord(variableManagerValueForMode(record,mode.id));
    const alias= value.aliasId ? ports.readVariable(value.aliasId) : null;
    const aliasCollection=alias?ports.readCollection(alias.collectionId):null;
    const aliasColor=alias?variableManagerValueRecord(variableManagerValueForMode(alias,aliasCollection?.modes?.[0]?.id || '')).color:'';
    const kind=type==='COLOR'?'color':type==='BOOLEAN'?'boolean':['FLOAT','NUMBER','TIMING'].includes(type)?'number':'string';
    return {id:mode.id,name:String(mode.name || 'Value'),kind,editable:editable&&!!mode.id,
      value:kind==='number'?(value.kind==='number'?ports.formatNumber(value.value):''):
        kind==='color'?(value.color || 'rgba(255, 255, 255, 1)'):kind==='boolean'?(value.kind==='boolean'&&value.value===true?'true':'false'):
          value.kind==='string'?String(value.value || ''):'',
      alias:value.aliasId?{id:value.aliasId,label:alias?String(alias.name || 'Variable'):value.aliasId,icon:iconOf(alias || record),color:aliasColor}:null};
  });
  let aliases=null;
  if(modeExists(collection,aliasModeId)) {
    const currentId=variableManagerValueRecord(variableManagerValueForMode(record,aliasModeId)).aliasId;
    const definitions=ports.definitions();
    aliases={modeId:aliasModeId,currentId,options:ports.variables().filter(candidate=>candidate.id!==record.id
      && candidate.isSoftDeleted!==true && ports.readCollection(candidate.collectionId)?.isSoftDeleted!==true && typeOf(candidate)===type)
      .map(candidate=>{
        const reason=setVariableModeValueDefinition(definitions,record.id,aliasModeId,{type:'VARIABLE_ALIAS',id:candidate.id}).reason || '';
        return {id:candidate.id,label:String(candidate.name || 'Variable'),collection:String(ports.readCollection(candidate.collectionId)?.name || ''),
          reason,disabled:!editable || !!reason};
      })};
  }
  return {id:record.id,name:String(record.name || 'Variable'),description:String(record.description || ''),editable,type,
    modes,scopes:scopes.map(option=>({value:option.value,label:option.label,checked:option.checked,indent:!!option.indent})),
    scopeHeading:type==='COLOR'?'Color scope':['FLOAT','NUMBER'].includes(type)?'Number scope':'String scope',
    codeSyntax:platforms.map(([platform,label])=>({platform,label,value:String(record.codeSyntax?.[platform] || '')})),
    hasCodeSyntax:!!record.codeSyntax&&Object.keys(record.codeSyntax).length>0,hiddenFromPublishing:record.isPublishable===false,aliases};
}

/** One private source lifetime per independent definition dialog. An observed
 * actor/Page/manager/permission transition permanently retires that lifetime. */
export function createNativeVariableDefinitionEditor(ports) {
  const identity=++editorSequence;
  let active=null,sequence=0,writing=false;
  const source=()=>ports.version();
  function baseCurrent(offer) {
    if(!offer || active!==offer || offer.retired)return false;
    const now=ports.context();
    const valid=now.available===true && ['scopeKey','pageId','generation','managerEpoch','editable'].every(key=>now[key]===offer.scope[key])
      && (!offer.sourceCurrent || offer.sourceCurrent()===true);
    if(!valid)offer.retired=true;
    return valid;
  }
  function observe() {
    const offer=active;if(!baseCurrent(offer))return null;
    if(writing)return offer;
    const record=ports.readVariable(offer.id),collection=record?ports.readCollection(record.collectionId):null;
    if(!record || record.isSoftDeleted===true || collection?.isSoftDeleted===true || !collection&&offer.collection){offer.retired=true;return null;}
    const version=source(),editable=offer.scope.editable&&localWritable(record,collection);
    if(offer.record!==record || offer.collection!==collection || offer.version!==version || offer.editable!==editable) {
      offer.record=record;offer.collection=collection;offer.version=version;offer.editable=editable;offer.revision++;
    }
    return offer;
  }
  const context=()=>{const offer=observe();return offer?{token:offer.token,revision:offer.revision,editable:offer.editable,available:true}:
    {token:'',revision:-1,editable:false,available:false};};
  function proposal(offer,control,value) {
    const record=offer.record,definitions=ports.definitions();
    if(control?.kind==='name')return {result:renameVariableDefinition(definitions,record.id,value),label:'rename variable'};
    if(control?.kind==='description')return {result:setVariableDescriptionDefinition(definitions,record.id,value),label:'edit variable description'};
    if(control?.kind==='code' && platforms.some(([platform])=>platform===control.platform))
      return {result:setVariableCodeSyntaxDefinition(definitions,record.id,control.platform,value),label:'change variable code syntax'};
    if(control?.kind==='value' && modeExists(offer.collection,control.modeId))
      return {result:setVariableModeValueDefinition(definitions,record.id,control.modeId,value),label:'change variable value'};
    return null;
  }
  function parse(control,raw) {
    const offer=observe();if(!offer || !offer.editable || typeof raw!=='string' || raw.length>4096)return null;
    let value=raw;
    if(control?.kind==='value') {
      if(!modeExists(offer.collection,control.modeId))return null;
      const type=typeOf(offer.record);
      if(['FLOAT','NUMBER','TIMING'].includes(type)) {
        if(/px|°|%/i.test(raw))return null;
        const number=parseInspectorNumericExpression(raw);if(number===null)return null;
        value={numberValue:number};
      } else if(type==='COLOR') {
        const color=ports.parseColor(raw);if(color===null)return null;value={color};
      } else if(type==='BOOLEAN')return null;
      else value={stringValue:raw};
    }
    const candidate=proposal(offer,control,value);
    return candidate?.result.variable && !candidate.result.reason ? {raw,value} : null;
  }
  const isCurrent=operation=>!!operation?.isCurrent?.() && !!observe() && !writing;
  function perform(make,operation) {
    const offer=observe();if(!offer?.editable || !isCurrent(operation))return false;
    if(ports.prepare?.()===false || !isCurrent(operation) || active!==offer)return false;
    const version=source(),record=ports.readVariable(offer.id);
    if(record!==offer.record || version!==offer.version || !localWritable(record,ports.readCollection(record.collectionId)))return false;
    const candidate=make(offer);
    if(!candidate?.result.variable || candidate.result.reason || !isCurrent(operation))return false;
    writing=true;
    try {
      const current=()=>baseCurrent(offer) && source()===version && ports.readVariable(offer.id)===record
        && localWritable(record,ports.readCollection(record.collectionId));
      if(!current())return false;
      const accepted=ports.commit(candidate.result,candidate.label,current);
      if(!baseCurrent(offer))return false;
      offer.record=ports.readVariable(offer.id);offer.collection=ports.readCollection(offer.record?.collectionId);
      offer.version=source();offer.revision++;
      return accepted===true;
    } finally {writing=false;ports.publish();}
  }
  function close(restoreFocus=true) {
    const offer=active;active=null;if(offer)offer.retired=true;
    ports.disconnect(engine);
    if(offer)ports.closed?.();
    if(offer&&restoreFocus)ports.restoreFocus(offer.anchor,offer.id,()=>{
      const now=ports.context();return !active && sequence===offer.sequence && now.available
        && ['scopeKey','pageId','generation','managerEpoch'].every(key=>now[key]===offer.scope[key]);
    });
  }
  const engine=Object.freeze({
    context,
    read(aliasModeId='') {const offer=observe();return offer?{snapshot:variableDefinitionEditorPresentation(offer.record,offer.collection,ports,offer.editable,aliasModeId),position:ports.position(offer.position)}:null;},
    parse: (control,raw)=>parse(control,raw)===null?null:raw,
    field(control,raw,operation) {const parsed=parse(control,raw);return parsed?perform(offer=>proposal(offer,control,parsed.value),operation):false;},
    command(command,operation) {
      if(command?.kind==='close'){if(!isCurrent(operation))return false;close();return true;}
      return perform(offer=>{
        const definitions=ports.definitions(),record=offer.record;
        if(command?.kind==='publish' && typeof command.hidden==='boolean')return {
          result:setVariablePublishabilityDefinition(definitions,record.id,!command.hidden),label:command.hidden?'hide variable from publishing':'show variable when publishing'};
        if(command?.kind==='scope' && typeof command.checked==='boolean'
          && variableManagerScopeOptionsForType(typeOf(record),record.scopes,{implicitAll:!Object.hasOwn(record,'scopes')}).some(option=>option.value===command.value))return {
          result:setVariableScopesDefinition(definitions,record.id,variableManagerScopesAfterToggle(record.scopes,typeOf(record),command.value,command.checked,{implicitAll:!Object.hasOwn(record,'scopes')})),label:'change variable scope'};
        if(!modeExists(offer.collection,command?.modeId))return null;
        let value;
        if(command?.kind==='boolean' && typeOf(record)==='BOOLEAN' && typeof command.value==='boolean')value={boolValue:command.value};
        else if(command?.kind==='alias' && typeof command.id==='string' && command.id && ports.readVariable(command.id))value={type:'VARIABLE_ALIAS',id:command.id};
        else if(command?.kind==='direct')value=defaultVariableModeValueDefinition(typeOf(record));
        else return null;
        return {result:setVariableModeValueDefinition(definitions,record.id,command.modeId,value),label:command.kind==='boolean'?'change variable value':command.kind==='direct'?'detach variable alias':'change variable alias'};
      },operation);
    },close,
  });
  return Object.freeze({engine,
    open(record,anchor=null,options={}) {
      const scope=ports.context(),guarded=typeof options.beforeRender==='function';
      if(!scope.available || !record || record.isSoftDeleted===true || ports.readVariable(record.id)!==record
        || ports.readCollection(record.collectionId)?.isSoftDeleted===true || anchor && anchor.isConnected!==true
        || guarded && (typeof options.isCurrent!=='function' || typeof options.scopeCurrent!=='function'
          || options.expectedVariable!==record || options.isCurrent()!==true || options.scopeCurrent()!==true))return false;
      const serial=++sequence;close(false);
      const now=ports.context();
      if(active || sequence!==serial || !now.available
        || !['scopeKey','pageId','generation','managerEpoch','editable'].every(key=>now[key]===scope[key])
        || ports.readVariable(record.id)!==record)return false;
      const collection=ports.readCollection(record.collectionId);
      const offer={id:record.id,anchor,scope,sequence:serial,token:`variable-definition:${identity}:${serial}`,revision:0,
        record,collection,version:source(),editable:scope.editable&&localWritable(record,collection),
        position:ports.place(anchor),sourceCurrent:guarded?options.scopeCurrent:null,retired:false};
      active=offer;
      const receipt=Object.freeze({isCurrent:()=>!!observe()&&active===offer,close:()=>{if(active===offer)close(false);}});
      if(guarded) {
        let accepted=false;try {accepted=options.beforeRender(receipt)===true;}
        catch(error){if(active===offer)close(false);throw error;}
        if(!accepted || !receipt.isCurrent()){if(active===offer)close(false);return false;}
      }
      ports.connect(engine);ports.publish();
      const valid=receipt.isCurrent()&&(!guarded||options.isCurrent()===true);
      if(!valid&&active===offer)close(false);
      return valid?guarded?receipt:true:false;
    },
    id:()=>observe()?.id || '',current:()=>!!observe(),
    reconcile(){if(writing)return;if(active&&!observe())close(false);else ports.publish();},
    close,dispose(){close(false);sequence++;},
  });
}
