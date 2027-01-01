import {useLayoutEffect,useRef,type ButtonHTMLAttributes,type MouseEvent,type PointerEvent} from 'react';
import type {DevModeActions,DevModeCommand} from '../../features/dev-mode/types';

/** Pins this exact initiating command/version before native blur/publication.
 * No rejected/retired pointer intent can be replaced by a fresh click capture. */
export function useDevCommandGesture(actions:DevModeActions,command:DevModeCommand,version:number,disabled:boolean) {
  const active=useRef<{receipt:string|null;command:DevModeCommand;version:number;actions:DevModeActions}|null>(null);
  const cancel=()=>{const held=active.current;active.current=null;if(held?.receipt)held.actions.cancel(held.receipt);};
  useLayoutEffect(()=>cancel,[]);
  return {
    begin(next:DevModeCommand=command){cancel();active.current={command:next,version,actions,receipt:disabled?null:actions.begin(next,version)};},
    cancel,
    run(pointer:boolean,next:DevModeCommand=command):Promise<boolean>{
      const held=active.current;active.current=null;
      if(disabled){if(held?.receipt)held.actions.cancel(held.receipt);return Promise.resolve(false);}
      if(pointer)return held?.receipt?held.actions.run(held.command,held.version,held.receipt):Promise.resolve(false);
      if(held?.receipt)held.actions.cancel(held.receipt);
      return actions.run(next,version);
    },
  };
}

export interface DevActionButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>,'onClick'|'onPointerDown'|'onPointerCancel'> {
  readonly command:DevModeCommand;readonly version:number;readonly actions:DevModeActions;
  readonly commandForEvent?:(event:MouseEvent<HTMLButtonElement>|PointerEvent<HTMLButtonElement>)=>DevModeCommand;
}
export function DevActionButton({command,version,actions,commandForEvent,disabled=false,children,...attributes}:DevActionButtonProps){
  const gesture=useDevCommandGesture(actions,command,version,disabled);
  return <button {...attributes} type="button" disabled={disabled}
    onPointerDown={event=>{if(event.button===0)gesture.begin(commandForEvent?.(event)??command);}}
    onPointerCancel={gesture.cancel}
    onClick={event=>{event.stopPropagation();void gesture.run(event.detail>0,commandForEvent?.(event)??command);}}>{children}</button>;
}
