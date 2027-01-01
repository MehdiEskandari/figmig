import type {PlayerUiProps} from '../../features/prototype-player/types';
import {PlayerActionButton} from '../atoms/PlayerActionButton';
import {PlayerUiButton} from '../atoms/PlayerUiButton';
import {PlayerIcon} from '../atoms/PlayerIcon';

export function PrototypePlayerFooter({snapshot:s,ui,actions,pending}:PlayerUiProps){
  const {navigation:n}=s,version=s.version,unavailable=!s.context.available;
  return <footer className="prototype-playback-footer" role="navigation" aria-label="Pages">
    <div className="prototype-playback-stepper" role="toolbar" aria-label="Stepper" aria-orientation="horizontal" hidden={s.options.uiHidden}>
      <PlayerActionButton id="prototype-playback-previous" aria-label="Previous frame" title="Previous frame" hidden={!n.controlsVisible}
        aria-disabled={!n.previousEnabled} disabled={pending||unavailable||!n.previousEnabled} actions={actions} version={version} command={{kind:'adjacent',offset:-1}}><PlayerIcon name="previous"/></PlayerActionButton>
      <PlayerActionButton id="prototype-playback-next" aria-label="Next frame" title="Next frame" hidden={!n.controlsVisible}
        aria-disabled={!n.nextEnabled} disabled={pending||unavailable||!n.nextEnabled} actions={actions} version={version} command={{kind:'adjacent',offset:1}}><PlayerIcon name="next"/></PlayerActionButton>
      <span className="prototype-playback-divider" data-prototype-playback-frame-navigation-chrome="leading" aria-hidden="true" hidden={!n.leadingDividerVisible}/>
      <span className="prototype-playback-counter" id="prototype-playback-frame-counter" hidden={!n.counterVisible}>{n.count?n.index+1:0} / {n.count}</span>
      <span className="prototype-playback-divider" data-prototype-playback-frame-navigation-chrome="trailing" aria-hidden="true" hidden={!n.trailingDividerVisible}/>
      <div className="prototype-playback-device-toolbar" id="prototype-playback-device-toolbar" hidden={!s.device.available||s.options.uiHidden}>
        <PlayerUiButton className="prototype-playback-device-trigger" id="prototype-playback-device-trigger" aria-label={s.device.label} aria-haspopup="menu" aria-expanded={ui.menu==='device'}
          hidden={!s.device.available||s.options.uiHidden} disabled={unavailable} actions={actions} version={version} command={{kind:'menu',menu:ui.menu==='device'?null:'device'}}>
          <span id="prototype-playback-device-trigger-label">{s.device.label}</span><PlayerIcon name="device-caret"/>
        </PlayerUiButton>
      </div>
    </div>
    <PlayerActionButton className="prototype-playback-restart" id="prototype-playback-restart" aria-label="Restart" aria-keyshortcuts="R" actions={actions} version={version} command={{kind:'restart'}}
      disabled={pending||unavailable||!n.restartEnabled}><PlayerIcon name="restart"/><span>Restart</span><span className="prototype-playback-restart-shortcut" aria-hidden="true">R</span></PlayerActionButton>
  </footer>;
}
