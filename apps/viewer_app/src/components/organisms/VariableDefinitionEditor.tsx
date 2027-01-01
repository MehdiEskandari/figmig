import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { PaintEditorIcon } from '../../features/paint-editor/components/atoms/PaintEditorIcon';
import { variableDefinitionEditorStore, type VariableDefinitionCommand } from '../../features/variable-definition-editor/store';
import { VariableDefinitionField, type VariableFieldCallbacks } from '../../features/variable-definition-editor/components/atoms/VariableDefinitionField';
import { VariableDefinitionModeValue } from '../../features/variable-definition-editor/components/molecules/VariableDefinitionModeValue';
import { VariableDefinitionAliasPicker } from '../../features/variable-definition-editor/components/molecules/VariableDefinitionAliasPicker';

export function VariableDefinitionEditor() {
  const state=useStore(variableDefinitionEditorStore),root=useRef<HTMLDivElement>(null),token=state.scope?.token;
  useLayoutEffect(()=>{
    if(!token||!state.snapshot)return;
    root.current?.querySelector<HTMLElement>('[data-design-variable-editor]')?.focus({preventScroll:true});
    const resize=()=>variableDefinitionEditorStore.getState().publish();window.addEventListener('resize',resize);
    return()=>window.removeEventListener('resize',resize);
  },[token]);
  useLayoutEffect(()=>{
    if(state.aliasModeId)root.current?.querySelector<HTMLInputElement>('[data-design-variable-editor-alias-search]')?.focus({preventScroll:true});
  },[token,state.aliasModeId]);
  if(!state.snapshot||!state.position)return null;
  const snapshot=state.snapshot,store=()=>variableDefinitionEditorStore.getState();
  const current=()=>{const scope=store().scope;return scope?.available===true&&scope.token===token&&scope.revision===state.scope?.revision;};
  const closeAlias=()=>{
    const modeId=store().aliasModeId;store().closeAlias();
    root.current?.querySelector<HTMLButtonElement>(`[data-design-variable-editor-alias-open][data-design-variable-editor-mode-id="${CSS.escape(modeId)}"]`)?.focus({preventScroll:true});
  };
  const callbacks:VariableFieldCallbacks={current,draft:(...args)=>store().draft(...args),finish:keep=>store().finish(keep),cancel:()=>store().cancel(),
    escape:()=>{if(store().aliasModeId)closeAlias();else store().close();}};
  const command=(value:VariableDefinitionCommand)=>{if(current())store().command(value);};
  const aliasCommand=(value:VariableDefinitionCommand)=>{if(!current())return;const accepted=store().command(value);if(accepted&&store().scope?.token===token)closeAlias();};
  const showCode=state.codeExpanded||snapshot.hasCodeSyntax;
  const field=(kind:'name'|'description')=><VariableDefinitionField control={{kind}} label={kind==='name'?'Name':'Description'} value={snapshot[kind]} editable={snapshot.editable}
    multiline={kind==='description'} placeholder={kind==='name'?'Used in design properties':'How to use this variable'} edit={state.edit} callbacks={callbacks}
    attributes={{[`data-design-variable-editor-${kind}`]:snapshot.id}}/>;
  return createPortal(<div className="design-flyout-root" ref={root} data-variable-definition-editor-owner="react" data-readonly-allowed="true"
    onPointerDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()} onKeyDown={event=>{
      event.stopPropagation();if(!current()||event.nativeEvent.isComposing)return;
      if(event.key==='Escape'){event.preventDefault();store().cancel();callbacks.escape();}
    }}>
    <div className="design-variable-editor" style={{...state.position,pointerEvents:'auto'}} role="dialog" aria-labelledby="design-variable-editor-title" tabIndex={-1} data-design-variable-editor="true">
      <h2 className="design-variable-editor-sr-only" id="design-variable-editor-title">Edit variable</h2>
      <header className="design-variable-editor-head"><div className="design-variable-editor-tabs" role="tablist" aria-label="Edit variable" onKeyDown={event=>{
        if(!current()||!snapshot.scopes.length||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
        event.preventDefault();const next=event.key==='Home'?'details':event.key==='End'?'scope':state.tab==='details'?'scope':'details';
        store().setTab(next);event.currentTarget.querySelector<HTMLButtonElement>(`[data-design-variable-editor-tab="${next}"]`)?.focus();
      }}>
        {(['details','scope'] as const).filter(tab=>tab==='details'||snapshot.scopes.length).map(tab=><button key={tab} id={`design-variable-editor-${tab}-tab`} type="button" role="tab"
          aria-selected={state.tab===tab} aria-controls={`design-variable-editor-${tab}`} tabIndex={state.tab===tab?0:-1} data-design-variable-editor-tab={tab}
          onClick={()=>{if(current())store().setTab(tab);}}>{tab==='details'?'Details':'Scope'}</button>)}
      </div><button className="design-variable-editor-close" type="button" aria-label="Close" data-design-variable-editor-close="true" onClick={()=>command({kind:'close'})}><PaintEditorIcon name="close"/></button></header>
      <div className="design-variable-editor-scroll">{state.tab==='scope'?<div className="design-variable-editor-panel design-variable-editor-scope" role="tabpanel" id="design-variable-editor-scope" aria-labelledby="design-variable-editor-scope-tab">
        <section className="design-variable-editor-section"><h3>{snapshot.scopeHeading}</h3><div className="design-variable-editor-scope-list">
          {snapshot.scopes.map(option=><label key={option.value} className={`design-variable-editor-scope-row${option.indent?' is-indented':''}`}>
            <input type="checkbox" value={option.value} checked={option.checked} disabled={!snapshot.editable} data-design-variable-editor-scope={snapshot.id}
              onChange={event=>command({kind:'scope',value:option.value,checked:event.currentTarget.checked})}/><span>{option.label}</span></label>)}
        </div></section></div>:<div className="design-variable-editor-panel" role="tabpanel" id="design-variable-editor-details" aria-labelledby="design-variable-editor-details-tab">
        <section className="design-variable-editor-section design-variable-editor-identity"><label className="design-variable-editor-field"><span>Name</span>{field('name')}</label>
          <label className="design-variable-editor-field"><span>Description</span>{field('description')}</label></section>
        <fieldset className="design-variable-editor-section design-variable-editor-values"><legend>Values</legend>{snapshot.modes.map(mode=><div key={mode.id} className="design-variable-editor-field design-variable-editor-mode">
          <span>{mode.name}</span><div className="design-variable-editor-mode-value"><VariableDefinitionModeValue variableId={snapshot.id} mode={mode} aliasOpen={state.aliasModeId===mode.id}
            edit={state.edit} callbacks={callbacks} command={command} toggleAlias={id=>store().toggleAlias(id)}/></div></div>)}</fieldset>
        <section className="design-variable-editor-section design-variable-editor-code"><div className="design-variable-editor-code-head"><span>Code syntax</span><button type="button"
          aria-label={showCode?'Hide empty code syntax fields':'Add code syntax'} aria-expanded={showCode} data-design-variable-editor-code-toggle="true"
          onClick={()=>{if(current())store().toggleCode();}}><PaintEditorIcon name={showCode?'minus':'plus'}/></button></div>
          {showCode&&<div className="design-variable-editor-code-list">{snapshot.codeSyntax.map(code=><label key={code.platform} className="design-variable-editor-field design-variable-editor-code-row"><span>{code.label}</span>
            <VariableDefinitionField control={{kind:'code',platform:code.platform}} label={`${code.label} code syntax`} value={code.value} editable={snapshot.editable} edit={state.edit} callbacks={callbacks}
              placeholder="Optional name" attributes={{'data-design-variable-editor-code-syntax':snapshot.id,'data-design-variable-editor-code-platform':code.platform}}/></label>)}</div>}
        </section><section className="design-variable-editor-section design-variable-editor-publish"><label><input type="checkbox" checked={snapshot.hiddenFromPublishing}
          disabled={!snapshot.editable} data-design-variable-editor-publish={snapshot.id} onChange={event=>command({kind:'publish',hidden:event.currentTarget.checked})}/><span>Hide from publishing</span></label></section>
      </div>}</div>
      {snapshot.aliases&&<VariableDefinitionAliasPicker aliases={snapshot.aliases} search={state.aliasSearch} changeSearch={value=>store().searchAlias(value)} close={closeAlias} current={current}
        choose={id=>aliasCommand({kind:'alias',modeId:snapshot.aliases!.modeId,id})} direct={()=>aliasCommand({kind:'direct',modeId:snapshot.aliases!.modeId})}/>}
    </div>
  </div>,document.body);
}
