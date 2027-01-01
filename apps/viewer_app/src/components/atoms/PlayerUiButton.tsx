import type {ButtonHTMLAttributes} from 'react';
import type {PlayerActions,PlayerUiCommand} from '../../features/prototype-player/types';

export function PlayerUiButton({command,version,actions,children,...attributes}:
  Omit<ButtonHTMLAttributes<HTMLButtonElement>,'onClick'> &
  {readonly command:PlayerUiCommand;readonly version:number;readonly actions:PlayerActions}){
  return <button {...attributes} type="button" onClick={event=>{event.stopPropagation();actions.changeUi(command,version);}}>{children}</button>;
}
