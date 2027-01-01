import type { KeyboardEvent } from 'react';
import { variableControlKey, type VariableDefinitionControl, type VariableDefinitionEdit } from '../../store';

export interface VariableFieldCallbacks {
  draft(control:VariableDefinitionControl,value:string,composing?:boolean):void;
  finish(retainInvalid?:boolean):boolean;cancel():void;escape():void;current():boolean;
}
export function VariableDefinitionField({control,value,label,editable,edit,callbacks,multiline=false,className,placeholder,attributes={}}:{
  control:VariableDefinitionControl;value:string;label:string;editable:boolean;edit:VariableDefinitionEdit|null;callbacks:VariableFieldCallbacks;
  multiline?:boolean;className?:string;placeholder?:string;attributes?:Record<`data-${string}`,string>;
}) {
  const active=edit&&variableControlKey(edit.control)===variableControlKey(control)?edit:null;
  const props={...attributes,className,placeholder,'aria-label':label,'aria-invalid':active?.invalid||undefined,
    'data-variable-definition-field':variableControlKey(control),autoComplete:'off',spellCheck:false,readOnly:!editable,value:active?.draft??value,
    onChange:(event:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
      if(editable&&callbacks.current())callbacks.draft(control,event.currentTarget.value,active?.composing===true||(event.nativeEvent as InputEvent).isComposing===true);
    },
    onBlur:()=>{if(editable&&callbacks.current()&&active)callbacks.finish();},
    onCompositionStart:(event:React.CompositionEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
      if(editable&&callbacks.current())callbacks.draft(control,event.currentTarget.value,true);
    },
    onCompositionEnd:(event:React.CompositionEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
      if(editable&&callbacks.current())callbacks.draft(control,event.currentTarget.value,false);
    },
    onKeyDown:(event:KeyboardEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
      event.stopPropagation();if(!callbacks.current()||active?.composing||event.nativeEvent.isComposing)return;
      if(event.key==='Escape'){event.preventDefault();callbacks.cancel();callbacks.escape();}
      else if(event.key==='Enter'&&!multiline){event.preventDefault();if(editable)callbacks.finish(true);}
    },
  };
  return multiline?<textarea {...props}/>:<input type="text" {...props}/>;
}
