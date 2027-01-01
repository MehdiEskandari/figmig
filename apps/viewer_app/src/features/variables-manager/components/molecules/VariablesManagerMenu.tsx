import {useLayoutEffect,useRef,type ReactNode,type CSSProperties} from 'react';

export function VariablesManagerMenu({className,label,style,attributes,close,children}:{className:string;label:string;style?:CSSProperties;
  attributes?:Record<string,string>;close():void;children:ReactNode}) {
  const root=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{root.current?.querySelector<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)')?.focus({preventScroll:true});},[]);
  return <div ref={root} className={className} style={style} role="menu" aria-label={label} {...attributes} onKeyDown={event=>{
    if(event.nativeEvent.isComposing)return;
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();return;}
    if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
    event.preventDefault();event.stopPropagation();const buttons=Array.from(root.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)')||[]);
    const current=buttons.indexOf(document.activeElement as HTMLButtonElement),index=event.key==='Home'?0:event.key==='End'?buttons.length-1:
      (current+(event.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length;buttons[index]?.focus({preventScroll:true});
  }}>{children}</div>;
}
