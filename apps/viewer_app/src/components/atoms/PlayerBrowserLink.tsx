import type {AnchorHTMLAttributes,MouseEvent} from 'react';
import type {PlayerActions,PlayerHrefIntent} from '../../features/prototype-player/types';

export interface PlayerBrowserLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>,'href'|'onClick'|'onAuxClick'> {
  readonly intent:PlayerHrefIntent;
  readonly version:number;
  readonly actions:Pick<PlayerActions,'allowHref'|'changeUi'>;
}

/** Native Chrome yields for ordinary a[href]; semantic action links have their
 * own explicit native activation. The synchronous exact-view href guard owns
 * routing permission. Closing transient UI is optional browser-link cleanup. */
export function PlayerBrowserLink({intent,version,actions,children,...attributes}:PlayerBrowserLinkProps){
  const activate=(event:MouseEvent<HTMLAnchorElement>)=>{
    event.stopPropagation();
    if(event.defaultPrevented)return;
    let allowed=false;
    if(intent.href){try{allowed=actions.allowHref(intent,version)===true;}catch{}}
    if(!allowed){event.preventDefault();return;}
    // Native href defaults include keyboard, modifiers and middle-click. A
    // pending optional menu close must not replace the already checked grant.
    try{actions.changeUi({kind:'close-transient'},version);}catch{}
  };
  return <a {...attributes} href={intent.href||undefined} onClick={activate} onAuxClick={activate}>{children}</a>;
}
