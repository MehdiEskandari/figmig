import type {ButtonHTMLAttributes,ReactNode} from 'react';
import type {PlayerCommand,PlayerUiCommand,PlayerUiProps} from '../../features/prototype-player/types';
import {PlayerActionButton} from '../atoms/PlayerActionButton';
import {PlayerUiButton} from '../atoms/PlayerUiButton';
import {PlayerIcon,type PlayerIconName} from '../atoms/PlayerIcon';

export interface PrototypePlayerMenuItemProps extends PlayerUiProps {
  readonly itemKey:string;readonly label:ReactNode;readonly command?:PlayerCommand;readonly uiCommand?:PlayerUiCommand;
  readonly checked?:boolean;readonly plain?:boolean;readonly advanced?:boolean;readonly separated?:boolean;
  readonly first?:boolean;readonly leading?:PlayerIconName;readonly trailing?:ReactNode;readonly labelId?:string;
  readonly attributes?:ButtonHTMLAttributes<HTMLButtonElement> & Record<string,unknown>;
  readonly disabled?:boolean;
}
export function PrototypePlayerMenuItem({snapshot,ui,actions,pending,itemKey,label,command,uiCommand,checked,plain=false,advanced=false,separated=false,first=false,leading,trailing,labelId,attributes={},disabled=false}:PrototypePlayerMenuItemProps){
  const className=advanced?`prototype-playback-advanced-item${separated?' prototype-playback-advanced-item--separated':''}`:
    `prototype-playback-options-item${plain?' prototype-playback-options-item--plain':''}${separated?' prototype-playback-options-item--separated':''}`;
  const common={className,role:checked===undefined?'menuitem':'menuitemcheckbox','aria-checked':checked,
    tabIndex:ui.rovingKey?ui.rovingKey===itemKey?0:-1:first?0:-1,'data-player-menu-key':itemKey,...attributes};
  const content=<>{!plain&&<span className="prototype-playback-options-check" aria-hidden="true"><PlayerIcon name="check"/></span>}
    {leading&&<span className="prototype-playback-options-lead" aria-hidden="true"><PlayerIcon name={leading}/></span>}
    {advanced?<span>{label}</span>:<span className="prototype-playback-options-label" id={labelId}>{label}</span>}{trailing}</>;
  if(command)return <PlayerActionButton {...common} actions={actions} version={snapshot.version} command={command}
    disabled={disabled||pending||!snapshot.context.available}>{content}</PlayerActionButton>;
  return <PlayerUiButton {...common} actions={actions} version={snapshot.version} command={uiCommand??{kind:'close-transient'}}
    disabled={disabled||!snapshot.context.available}>{content}</PlayerUiButton>;
}
