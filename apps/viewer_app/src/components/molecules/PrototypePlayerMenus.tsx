import type {ReactNode} from 'react';
import type {PlayerScaleMode,PlayerUiProps} from '../../features/prototype-player/types';
import {PlayerIcon} from '../atoms/PlayerIcon';
import {PlayerActionButton} from '../atoms/PlayerActionButton';
import {PrototypePlayerMenuItem as Item} from './PrototypePlayerMenuItem';

function Group({label,separated=false,hidden=false,children}:{readonly label:string;readonly separated?:boolean;readonly hidden?:boolean;readonly children:ReactNode}){
  return <div className={`prototype-playback-options-group${separated?' prototype-playback-options-group--separated':''}`} role="group" aria-label={label} hidden={hidden}>
    <div className="prototype-playback-options-title" role="none">{label}</div>{children}</div>;
}
export function PrototypePlayerMenus(props:PlayerUiProps){
  const {snapshot:s,ui}=props;
  const deviceOpen=s.device.available&&ui.menu==='device'&&!s.options.uiHidden;
  const optionsOpen=ui.menu==='options'&&!s.options.uiHidden;
  const trail=<span className="prototype-playback-options-trail" aria-hidden="true"><PlayerIcon name="submenu"/></span>;
  const deviceScale=(mode:'fit'|'fill'|'actual',label:string)=><Item {...props} itemKey={`device-scale:${mode}`} label={label} checked={s.options.scaleMode===mode}
    command={{kind:'set-scale',mode,showStatus:false}} attributes={{'data-prototype-playback-device-scale-mode':mode}}
    trailing={<span className="prototype-playback-options-trail" data-prototype-playback-device-scale-shortcut={mode} hidden={s.device.nextScaleMode!==mode}>Z</span>}/>;
  const scale=(mode:PlayerScaleMode,label:string,leading:'scale-fill'|'scale-fit'|'scale-width'|'scale-responsive',hidden=false)=><Item {...props} itemKey={`options-scale:${mode}`} label={label}
    checked={s.options.scaleMode===mode} leading={leading} command={{kind:'set-scale',mode,showStatus:false}}
    attributes={{'data-prototype-playback-scale-mode':mode,hidden}} trailing={<span className="prototype-playback-options-trail" data-prototype-playback-scale-shortcut={mode} hidden>Z</span>}/>;
  return <>
    <div className="prototype-playback-device-menu" id="prototype-playback-device-menu" role="menu" aria-label={s.device.label} hidden={!deviceOpen}>
      <Group label="Default device"><Item {...props} itemKey="device-default" first checked label={s.device.defaultLabel} labelId="prototype-playback-device-default-label"
        uiCommand={{kind:'menu',menu:null}} attributes={{'data-prototype-playback-device-default':'true'}}/></Group>
      <Group label="Recommended" separated>{deviceScale('fit','Fit device on screen')}{deviceScale('fill','Zoom device to fill screen')}</Group>
      <Group label="Other scaling options" separated>{deviceScale('actual','Show device at 100%')}</Group>
      <Item {...props} itemKey="device-advanced" plain separated label="Advanced settings" uiCommand={{kind:'advanced',menu:ui.advanced==='device'?null:'device'}}
        attributes={{'data-prototype-playback-device-action':'advanced','aria-haspopup':'menu','aria-expanded':ui.advanced==='device','aria-controls':'prototype-playback-device-advanced-menu'}} trailing={trail}/>
    </div>
    <div className="prototype-playback-device-advanced-menu" id="prototype-playback-device-advanced-menu" role="menu" aria-label="Advanced settings" hidden={!deviceOpen||ui.advanced!=='device'}>
      <Item {...props} itemKey="device-frame" first advanced checked={s.device.frameShown} label="Show device frame" disabled={!s.device.frameAvailable}
        command={{kind:'set-device-frame',shown:!s.device.frameShown}} attributes={{'data-prototype-playback-device-advanced-option':'frame'}}/>
    </div>
    <div className="prototype-playback-options-menu" id="prototype-playback-options-menu" role="menu" aria-label="Options" hidden={!optionsOpen}>
      <Group label="Recommended">
        {scale('fill','Fill screen','scale-fill',true)}
        <Item {...props} itemKey="options-scaling:fixed" first checked={s.options.contentScaling==='fixed'} label="Fixed size" leading="scale-fixed"
          command={{kind:'set-content-scaling',mode:'fixed'}} attributes={{'data-prototype-playback-content-scaling':'fixed'}}/>
        <Item {...props} itemKey="options-scaling:responsive" checked={s.options.contentScaling==='responsive'} label="Responsive" leading="scale-responsive"
          command={{kind:'set-content-scaling',mode:'responsive'}} attributes={{'data-prototype-playback-content-scaling':'responsive'}} trailing={<span className="prototype-playback-options-trail">Z</span>}/>
      </Group>
      <Group label="Other scaling options" separated hidden>{scale('fit','Fit width and height','scale-fit')}{scale('width','Fit width','scale-width')}{scale('responsive','Responsive','scale-responsive')}</Group>
      <Item {...props} itemKey="options-advanced" plain separated label="Advanced settings" uiCommand={{kind:'advanced',menu:ui.advanced==='options'?null:'options'}}
        attributes={{'data-prototype-playback-options-action':'advanced','aria-haspopup':'menu','aria-expanded':ui.advanced==='options','aria-controls':'prototype-playback-advanced-menu'}} trailing={trail}/>
      <Item {...props} itemKey="options-hide-ui" checked={s.options.uiHidden} label="Hide UI" command={{kind:'set-ui-hidden',hidden:!s.options.uiHidden}}
        attributes={{'data-prototype-playback-options-action':'hide-ui'}} trailing={<span className="prototype-playback-options-trail">{'⌘\\'}</span>}/>
    </div>
    <div className="prototype-playback-advanced-menu" id="prototype-playback-advanced-menu" role="menu" aria-label="Advanced settings" hidden={!optionsOpen||ui.advanced!=='options'}>
      <Item {...props} itemKey="advanced:shortcuts" first advanced checked={s.options.shortcuts} label="Enable Figmig shortcuts" command={{kind:'set-policy',option:'shortcuts',enabled:!s.options.shortcuts}} attributes={{'data-prototype-playback-advanced-option':'shortcuts'}}/>
      <Item {...props} itemKey="advanced:hints" advanced checked={s.options.hints} label="Show hints on click" command={{kind:'set-policy',option:'hints',enabled:!s.options.hints}} attributes={{'data-prototype-playback-advanced-option':'hints'}}/>
      {/* Native offline toggle clears ready/preparing availability; idle/error
          starts a new request. Preparing remains a reachable cancellation. */}
      <Item {...props} itemKey="advanced:offline" advanced separated checked={s.offline.phase==='ready'} label="Make available offline" disabled={!s.offline.available}
        command={{kind:'set-offline',available:s.offline.phase!=='ready'&&s.offline.phase!=='preparing'}} attributes={{'data-prototype-playback-advanced-option':'offline'}}/>
      <Item {...props} itemKey="advanced:accessibility" advanced checked={false} label="Accessibility settings…" uiCommand={{kind:'accessibility-dialog',open:true}} attributes={{'data-prototype-playback-advanced-option':'accessibility'}}/>
    </div>
  </>;
}

export function PrototypePlayerTitleMenu(props:PlayerUiProps){
  const {snapshot:s,ui}=props;
  // Native open-editor navigates on the standalone surface independently of
  // same-window exit capability. Only its exit branch requires exitEnabled.
  const editorEnabled=s.header.editorAction==='navigate'?!!s.header.editorHref:s.navigation.exitEnabled;
  return <div className="prototype-playback-title-menu" id="prototype-playback-title-menu" role="menu" hidden={ui.menu!=='title'||s.options.uiHidden} style={ui.titleMenuLeft===null?undefined:{left:ui.titleMenuLeft}}>
    <PlayerActionButton role="menuitem" data-player-menu-key="title:editor" data-prototype-playback-title-action="open-editor"
      tabIndex={!ui.rovingKey||ui.rovingKey==='title:editor'?0:-1} actions={props.actions} version={s.version} command={{kind:'open-editor'}}
      disabled={props.pending||!s.context.available||!editorEnabled}>Open in editor</PlayerActionButton>
  </div>;
}
