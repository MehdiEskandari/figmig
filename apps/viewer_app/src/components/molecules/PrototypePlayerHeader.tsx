import type {PlayerUiProps} from '../../features/prototype-player/types';
import {PlayerActionButton} from '../atoms/PlayerActionButton';
import {PlayerUiButton} from '../atoms/PlayerUiButton';
import {PlayerIcon} from '../atoms/PlayerIcon';
import {PlayerBrowserLink} from '../atoms/PlayerBrowserLink';

export function PrototypePlayerHeader(props:PlayerUiProps){
  const {snapshot:s,ui,actions,pending}=props,version=s.version,unavailable=!s.context.available;
  const flowsOpen=s.flows.available&&ui.flowSidebarOpen&&!s.options.uiHidden;
  const multiplayerOpen=ui.menu==='multiplayer'&&!s.options.uiHidden;
  const fullScreenLabel=s.fullscreen.enabled?'Exit full screen (F)':'Enter full screen (F)';
  return <header className="prototype-playback-header" role="region" aria-label="Prototype controls">
    <PlayerUiButton className="prototype-playback-skip-content" id="prototype-playback-skip-content" actions={actions} version={version} command={{kind:'skip-content'}} disabled={unavailable}>Skip to content</PlayerUiButton>
    <div className="prototype-playback-header-column prototype-playback-header-column--left">
      <span className="prototype-playback-brand-slot"><PlayerBrowserLink className="prototype-playback-brand-link" id="prototype-playback-exit" aria-label="File browser"
        intent={{kind:'files',href:s.header.filesHref}} actions={actions} version={version}><PlayerIcon name="files"/></PlayerBrowserLink></span>
      <PlayerUiButton className="prototype-playback-icon-button" id="prototype-playback-flow-sidebar-toggle" aria-label={flowsOpen?'Close flows list':'Open flows list'}
        aria-controls="prototype-playback-flow-sidebar" aria-expanded={flowsOpen} aria-pressed={flowsOpen} data-open={flowsOpen?'true':'false'}
        hidden={!s.flows.available||flowsOpen||s.flows.anonymousDeepLink} disabled={unavailable} actions={actions} version={version} command={{kind:'flow-sidebar',open:!flowsOpen}}><PlayerIcon name="flows"/></PlayerUiButton>
      <PlayerActionButton className={`prototype-playback-icon-button${s.shared.commentsOpen?' is-active':''}`} id="prototype-playback-comment" aria-label="Comment" title="Add comment"
        actions={actions} version={version} command={{kind:'set-comments',open:!s.shared.commentsOpen}} disabled={pending||unavailable||!s.shared.commentsAvailable}><PlayerIcon name="comment"/></PlayerActionButton>
    </div>
    <div className="prototype-playback-header-column prototype-playback-header-column--center">
      <h1 className="prototype-playback-title" id="prototype-playback-title">{s.header.title}</h1>
      <PlayerUiButton className="prototype-playback-title-options" id="prototype-playback-title-options" aria-label="Options dropdown" aria-haspopup="menu" aria-expanded={ui.menu==='title'}
        actions={actions} version={version} command={{kind:'menu',menu:ui.menu==='title'?null:'title'}} disabled={unavailable}><PlayerIcon name="title-caret"/></PlayerUiButton>
    </div>
    <div className="prototype-playback-header-column prototype-playback-header-column--right">
      <PlayerUiButton className={`prototype-playback-presence${ui.spotlightActive?' is-spotlighting':''}`} id="prototype-playback-multiplayer"
        aria-label={ui.spotlightActive?'Multiplayer Tools, Currently spotlighted, 0 followers':'Multiplayer tools'} aria-haspopup="true" aria-expanded={multiplayerOpen}
        actions={actions} version={version} command={{kind:'menu',menu:ui.menu==='multiplayer'?null:'multiplayer'}} disabled={unavailable}>
        <span className="prototype-playback-avatar" data-prototype-playback-self-avatar="" aria-hidden="true">{s.header.identityInitial}</span><PlayerIcon name="presence-caret"/>
      </PlayerUiButton>
      <div className="prototype-playback-multiplayer-popover" id="prototype-playback-multiplayer-popover" hidden={!multiplayerOpen}
        style={ui.multiplayerLeft===null?undefined:{left:ui.multiplayerLeft}}>
        <div className="prototype-playback-multiplayer-content"><div className="prototype-playback-multiplayer-user">
          <span className="prototype-playback-avatar" data-prototype-playback-self-avatar="" aria-hidden="true">{s.header.identityInitial}</span>
          <span className="prototype-playback-multiplayer-name"><span data-prototype-playback-self-name="">{s.header.identityName}</span> <span>(You)</span></span>
        </div><PlayerUiButton className="prototype-playback-multiplayer-spotlight" id="prototype-playback-multiplayer-spotlight" actions={actions} version={version}
          command={{kind:'spotlight',active:true}} disabled={unavailable}>Spotlight me</PlayerUiButton></div>
      </div>
      <PlayerActionButton className="prototype-playback-share" id="prototype-playback-share" actions={actions} version={version} command={{kind:'open-share'}} disabled={pending||unavailable||!s.shared.shareAvailable}>Share prototype</PlayerActionButton>
      <PlayerUiButton className="prototype-playback-icon-button" id="prototype-playback-options" aria-label="Options" aria-haspopup="menu" aria-expanded={ui.menu==='options'} actions={actions} version={version}
        command={{kind:'menu',menu:ui.menu==='options'?null:'options'}} disabled={unavailable}><PlayerIcon name="options"/></PlayerUiButton>
      <PlayerActionButton className="prototype-playback-icon-button" id="prototype-playback-fullscreen" aria-label={fullScreenLabel} title={fullScreenLabel} actions={actions} version={version}
        command={{kind:'fullscreen',enabled:!s.fullscreen.enabled}} disabled={pending||unavailable||!s.fullscreen.available}><PlayerIcon name="fullscreen"/></PlayerActionButton>
    </div>
  </header>;
}
