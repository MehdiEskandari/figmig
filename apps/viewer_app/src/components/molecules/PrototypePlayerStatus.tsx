import type {PlayerUiProps} from '../../features/prototype-player/types';
import {PlayerActionButton} from '../atoms/PlayerActionButton';
import {PlayerUiButton} from '../atoms/PlayerUiButton';
import {PlayerIcon} from '../atoms/PlayerIcon';

export function PrototypePlayerSpotlight({snapshot:s,ui,actions}:PlayerUiProps){
  return <div className="prototype-playback-spotlight-status" id="prototype-playback-spotlight-status" hidden={!ui.spotlightActive||s.options.uiHidden}>
    <span role="status" aria-live="polite">Waiting for followers…</span>
    <PlayerUiButton id="prototype-playback-spotlight-cancel" actions={actions} version={s.version} command={{kind:'spotlight',active:false}}>Cancel</PlayerUiButton>
  </div>;
}
export function PrototypePlayerStatus({snapshot:s,ui,actions,pending}:PlayerUiProps){
  const error=s.offline.phase==='error';
  return <>
    <section className="prototype-playback-offline-status" id="prototype-playback-offline-status" aria-labelledby="prototype-playback-offline-status-title" hidden={!ui.offlineStatusOpen} data-status={error?'error':'preparing'}>
      <header className="prototype-playback-offline-status__header"><h2 id="prototype-playback-offline-status-title">{error?'Could not download prototype':'Downloading prototype…'}</h2>
        <PlayerActionButton className="prototype-playback-offline-status__close" id="prototype-playback-offline-status-close" aria-label="Close" actions={actions} version={s.version}
          command={{kind:'cancel-offline',requestKey:s.offline.requestKey}} disabled={!s.context.available}><PlayerIcon name="offline-close"/></PlayerActionButton>
      </header><div className="prototype-playback-offline-status__message" id="prototype-playback-offline-status-message" role={error?'alert':'status'}>
        {error?"Check your internet connection to make sure you're online, then try again.":'Keep this tab open—closing it will stop your download.'}
      </div>
    </section>
    <div className="prototype-playback-scale-status" id="prototype-playback-scale-status" role="alert" hidden={ui.feedback.kind!=='scale'}>{ui.feedback.kind==='scale'?ui.feedback.text:''}</div>
    <div className="prototype-playback-hide-ui-status" id="prototype-playback-hide-ui-status" role="group" hidden={ui.feedback.kind!=='hide-ui'&&ui.feedback.kind!=='copy'}>
      <span className="prototype-playback-hide-ui-status__message" role="alert">{ui.feedback.kind==='copy'||ui.feedback.kind==='hide-ui'?ui.feedback.text:'Press ⌘\\ to show the Figmig UI again'}</span>
      <PlayerActionButton className="prototype-playback-hide-ui-status__copy" data-prototype-playback-hide-ui-copy="true" actions={actions} version={s.version} command={{kind:'copy-link'}} disabled={pending||!s.context.available}>Copy sharing link</PlayerActionButton>
    </div>
    <section className="prototype-player-loading-state" id="prototype-player-loading-state" data-phase={s.loading.phase} role={s.loading.phase==='error'||s.loading.phase==='revoked'?'alert':'status'} hidden={s.loading.phase==='idle'}>
      <h2>{s.loading.title}</h2><p>{s.loading.message}</p>
    </section>
  </>;
}
