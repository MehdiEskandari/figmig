import {useLayoutEffect,useRef,type AnchorHTMLAttributes,type ButtonHTMLAttributes} from 'react';
import type {PlayerUiActions} from '../../features/prototype-player/types';
import {preparePlayerCommandKeyboard,registerPlayerCommandGesture} from '../../features/prototype-player/gesture-intent';

/** Holds the exact initiating command and presentation version through blur or
 * a native publication. A rejected pointer intent has no fresh click fallback. */
export function usePlayerCommandGesture<C>(actions:PlayerUiActions<C>,command:C,version:number,disabled:boolean) {
  const held=useRef<{receipt:string|null;command:C;version:number;actions:PlayerUiActions<C>}|null>(null);
  const cancel=()=>{const opening=held.current;held.current=null;if(opening?.receipt)opening.actions.cancel(opening.receipt);};
  useLayoutEffect(()=>cancel,[]);
  return {
    begin(){cancel();held.current={receipt:disabled?null:actions.begin(command,version),command,version,actions};},
    cancel,
    run(pointer:boolean):Promise<boolean>{
      const opening=held.current;held.current=null;
      if(disabled){if(opening?.receipt)opening.actions.cancel(opening.receipt);return Promise.resolve(false);}
      if(opening)return opening.receipt?opening.actions.run(opening.command,opening.version,opening.receipt):Promise.resolve(false);
      return pointer?Promise.resolve(false):actions.run(command,version);
    },
  };
}

export interface PlayerActionButtonProps<C> extends Omit<ButtonHTMLAttributes<HTMLButtonElement>,'onClick'|'onPointerDown'|'onPointerCancel'> {
  readonly command:C;readonly version:number;readonly actions:PlayerUiActions<C>;
}
export function PlayerActionButton<C>({command,version,actions,disabled=false,children,onKeyDown,...attributes}:PlayerActionButtonProps<C>){
  const gesture=usePlayerCommandGesture(actions,command,version,disabled);
  const element=useRef<HTMLButtonElement|null>(null);
  useLayoutEffect(()=>element.current?registerPlayerCommandGesture(element.current,gesture.cancel):undefined,[gesture.cancel]);
  return <button {...attributes} ref={element} type="button" disabled={disabled}
    onPointerDown={event=>{if(event.button===0)gesture.begin();}}
    onPointerCancel={gesture.cancel}
    onKeyDown={event=>{if(['Enter',' '].includes(event.key)&&!event.nativeEvent.isComposing&&event.keyCode!==229){if(element.current){if(!preparePlayerCommandKeyboard(element.current))event.preventDefault();}else gesture.cancel();}onKeyDown?.(event);}}
    onClick={event=>{event.stopPropagation();void gesture.run(event.detail>0);}}>{children}</button>;
}

/** Semantic links keep real href/target metadata but native activation owns
 * their exact action; preventing default avoids a second browser dispatch. */
export function PlayerActionLink<C>({command,version,actions,disabled=false,children,onKeyDown,...attributes}:
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>,'onClick'|'onPointerDown'|'onPointerCancel'> &
  {readonly command:C;readonly version:number;readonly actions:PlayerUiActions<C>;readonly disabled?:boolean}){
  const gesture=usePlayerCommandGesture(actions,command,version,disabled);
  const element=useRef<HTMLAnchorElement|null>(null);
  useLayoutEffect(()=>element.current?registerPlayerCommandGesture(element.current,gesture.cancel):undefined,[gesture.cancel]);
  return <a {...attributes} ref={element} aria-disabled={disabled||undefined}
    onPointerDown={event=>{if(event.button===0)gesture.begin();}}
    onPointerCancel={gesture.cancel}
    onKeyDown={event=>{if(['Enter',' '].includes(event.key)&&!event.nativeEvent.isComposing&&event.keyCode!==229){if(element.current){if(!preparePlayerCommandKeyboard(element.current))event.preventDefault();}else gesture.cancel();}onKeyDown?.(event);}}
    onClick={event=>{event.preventDefault();event.stopPropagation();void gesture.run(event.detail>0);}}>{children}</a>;
}
