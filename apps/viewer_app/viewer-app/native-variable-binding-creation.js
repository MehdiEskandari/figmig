import {createVariableDefinition, variableDefinitionStateSignature} from '../data/variable-lifecycle.js';

let ownerSequence=0;
const scopeFields=['scopeKey','pageId','generation','selectionKey','editable'];
const signature=record=>JSON.stringify(record);
const typeNames={COLOR:'Color',FLOAT:'Number',STRING:'String',BOOLEAN:'Boolean',TIMING:'Timing',EASING:'Easing'};

/** Pending bindings and complete target/catalog records stay private. UI receives
 * only a presentation receipt and primitive form choices. */
export function createNativeVariableBindingCreation(ports) {
  const identity=++ownerSequence;
  let active=null,sequence=0,writing=false;
  const catalogVersion=()=>ports.version();
  const scopeCurrent=offer=>{
    if(!offer || active!==offer || offer.retired)return false;
    const now=ports.context(offer.pending);
    if(!now.available || !scopeFields.every(key=>now[key]===offer.scope[key])){offer.retired=true;return false;}
    return true;
  };
  const targetsCurrent=offer=>offer.targets.every(target=>{
    const now=ports.readTarget(target.owner,target.id);
    return now?.record===target.record && now.version===target.version && signature(now.record)===target.signature;
  });
  function observe() {
    const offer=active;
    if(!scopeCurrent(offer))return null;
    if(!targetsCurrent(offer)){offer.retired=true;return null;}
    if(!writing && offer.version!==catalogVersion()){offer.version=catalogVersion();offer.revision++;}
    return offer;
  }
  const context=()=>{const offer=observe();return offer?{token:offer.token,revision:offer.revision,available:true,editable:offer.scope.editable}:
    {token:'',revision:-1,available:false,editable:false};};
  function close(restoreFocus=true) {
    const offer=active;active=null;if(offer)offer.retired=true;
    ports.disconnect(engine);
    if(offer)ports.closed?.();
    if(offer&&restoreFocus)ports.restoreFocus(offer.anchor,()=>{
      const now=ports.context(offer.pending);
      return !active && sequence===offer.sequence && now.available
        && scopeFields.every(key=>now[key]===offer.scope[key]) && targetsCurrent(offer);
    },offer.pending);
  }
  function validate(offer,draft) {
    if(!draft || typeof draft.name!=='string' || typeof draft.value!=='string' || draft.name.length>4096 || draft.value.length>4096
      || typeof draft.collectionId!=='string')return 'invalid-form';
    const name=draft.name.trim(),collection=ports.collections().find(record=>record.id===draft.collectionId);
    if(!collection)return 'collection-unavailable';
    if(!name)return 'invalid-name';
    if(ports.variables().some(record=>record.collectionId===collection.id && String(record.name||'').trim().toLowerCase()===name.toLowerCase()))return 'duplicate-name';
    return '';
  }
  function create(draft,operation) {
    const offer=observe();
    if(writing || !offer?.scope.editable || operation?.isCurrent?.()!==true)return false;
    const invalid=validate(offer,draft);if(invalid){ports.hint(invalid);return false;}
    if(ports.prepare()===false || operation.isCurrent()!==true || active!==offer)return false;
    const version=catalogVersion(),collection=ports.collections().find(record=>record.id===draft.collectionId);
    if(!collection || validate(offer,draft))return false;
    const seed=ports.bindingValue(offer.pending.resolvedType,draft.value);
    const result=createVariableDefinition(ports.definitions(),collection.id,{id:ports.nextVariableId(),name:draft.name.trim(),
      resolvedType:offer.pending.resolvedType,isPublishable:true,scopes:offer.pending.scopes,
      values:collection.modes.map(mode=>({modeId:mode.id,value:structuredClone(seed)}))});
    if(!result.variable || result.reason){ports.hint(result.reason||'create-failed');return false;}
    const current=()=>scopeCurrent(offer)&&targetsCurrent(offer)&&catalogVersion()===version
      &&ports.collections().some(record=>record===collection);
    if(!current())return false;
    writing=true;
    try {
      if(ports.commit(result,'create variable',current)!==true)return false;
      if(!scopeCurrent(offer)||!targetsCurrent(offer)
        ||variableDefinitionStateSignature(ports.definitions())!==variableDefinitionStateSignature(result.state))return false;
      offer.version=catalogVersion();
      const boundVersion=offer.version;let planned=null;
      const bindingCurrent=()=>scopeCurrent(offer)&&targetsCurrent(offer)&&catalogVersion()===boundVersion
        &&(!planned||planned.every(change=>{
          const now=ports.readTarget(change.owner,change.id);
          return now?.record===change.before && now.version===change.version && signature(now.record)===change.beforeSignature;
        }));
      const guard={isCurrent:bindingCurrent,
        willWrite(changes) {
          if(!bindingCurrent() || !Array.isArray(changes) || !changes.length)return false;
          const next=changes.map(change=>{
            const now=ports.readTarget(change.owner,change.id);
            return now?.record===change.previousRecord?{owner:change.owner,id:change.id,before:now.record,version:now.version,
              beforeSignature:signature(now.record),afterSignature:signature(change.record)}:null;
          });
          if(next.some(change=>!change))return false;
          planned=next;return true;
        },
        acknowledge(changes) {
          if(!scopeCurrent(offer)||catalogVersion()!==boundVersion||!planned||changes.length!==planned.length)return false;
          if(planned.some(change=>signature(ports.readTarget(change.owner,change.id)?.record)!==change.afterSignature))return false;
          const targets=ports.captureTargets(offer.pending);
          if(!targets?.length)return false;
          offer.targets=targets.map(target=>({...target,signature:signature(target.record)}));planned=null;return true;
        },
      };
      if(!guard.isCurrent())return false;
      // Creation and binding intentionally retain the two native history steps.
      ports.bind(offer.pending,ports.readVariable(result.variable.id)||result.variable,guard);
      if(active===offer)close(false);
      return true;
    } finally {writing=false;ports.publish();}
  }
  const engine=Object.freeze({context,
    read() {
      const offer=observe();if(!offer)return null;
      return {name:offer.name,value:offer.value,collectionId:offer.collectionId,type:offer.pending.resolvedType,
        collections:ports.collections().map(collection=>({id:collection.id,label:String(collection.name||'Variables')})),position:ports.position(offer.position)};
    },
    validate(draft) {const offer=observe();return offer?validate(offer,draft):'unavailable';},create,
    close(restoreFocus=true,operation) {if(operation?.isCurrent?.()!==true)return false;close(restoreFocus);return true;},
  });
  return Object.freeze({engine,
    open(pending,anchor=null) {
      const requested=String(pending?.resolvedType||'').trim().toUpperCase(),resolvedType=requested==='NUMBER'?'FLOAT':requested;
      if(!Object.hasOwn(typeNames,resolvedType))return false;
      const scope=ports.context(pending),targets=ports.captureTargets(pending),collection=ports.preferredCollection();
      if(!scope.available||!scope.editable||!targets?.length||!collection||!ports.collections().includes(collection)){if(!collection)ports.hint('no-collection');return false;}
      const serial=++sequence;close(false);
      const now=ports.context(pending);
      if(active||sequence!==serial||!now.available||!scopeFields.every(key=>now[key]===scope[key]))return false;
      active={pending:structuredClone({...pending,resolvedType}),scope,targets:targets.map(target=>({...target,signature:signature(target.record)})),
        token:`variable-binding-create:${identity}:${serial}`,sequence:serial,revision:0,version:catalogVersion(),retired:false,anchor,
        collectionId:collection.id,name:ports.nextName(collection.id,String(pending.suggestedName||'').trim()||typeNames[resolvedType]),
        value:String(pending.sourceValue??''),position:ports.place(anchor)};
      if(!observe()){close(false);return false;}
      ports.opened?.();ports.connect(engine);ports.publish();return !!observe();
    },
    current:()=>!!observe(),matches:(styleId,scopeKey)=>{const offer=observe();return !!offer&&offer.pending.styleId===styleId&&offer.pending.definitionScopeKey===scopeKey;},
    reconcile(){if(writing)return;if(active&&!observe())close(false);else if(active)ports.publish();},
    close,dispose(){close(false);sequence++;},
  });
}
