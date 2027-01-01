import {useLayoutEffect,useRef} from 'react';
import type {VariablesManagerRename} from '../../store';

export function VariablesManagerRenameField({rename,current,draft,finish,cancel}:{rename:VariablesManagerRename;current():boolean;
  draft(value:string,composing?:boolean):void;finish(keepInvalid?:boolean):boolean;cancel():void}) {
  const input=useRef<HTMLInputElement>(null);
  useLayoutEffect(()=>{input.current?.focus({preventScroll:true});input.current?.select();},[rename.kind,rename.id]);
  return <input ref={input} className={rename.kind==='collection'?'design-variables-collection-rename-input':'design-variables-mode-name-input'}
    type="text" aria-label={rename.kind==='collection'?'Collection name':'Mode name'} value={rename.value} aria-invalid={rename.invalid||undefined}
    {...rename.kind==='collection'?{'data-design-variable-collection-rename-input':rename.id}:{'data-design-variables-mode-name':rename.id}}
    autoComplete="off" spellCheck={false} maxLength={4096} onChange={event=>{if(current())draft(event.currentTarget.value,event.nativeEvent instanceof InputEvent&&event.nativeEvent.isComposing);}}
    onCompositionStart={event=>{if(current())draft(event.currentTarget.value,true);}} onCompositionEnd={event=>{if(current())draft(event.currentTarget.value,false);}}
    onKeyDown={event=>{event.stopPropagation();if(!current()||event.nativeEvent.isComposing)return;
      if(event.key==='Enter'){event.preventDefault();finish(true);}else if(event.key==='Escape'){event.preventDefault();cancel();}
    }} onBlur={()=>{if(current())finish();}}/>;
}
