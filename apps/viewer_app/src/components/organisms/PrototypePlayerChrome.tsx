import type {CSSProperties} from 'react';
import type {PlayerUiProps} from '../../features/prototype-player/types';
import {PrototypePlayerHeader} from '../molecules/PrototypePlayerHeader';
import {PrototypePlayerFooter} from '../molecules/PrototypePlayerFooter';
import {PrototypePlayerMenus,PrototypePlayerTitleMenu} from '../molecules/PrototypePlayerMenus';
import {PrototypePlayerFlowSidebar} from '../molecules/PrototypePlayerFlowSidebar';
import {PrototypePlayerAccessibility,PrototypePlayerSemanticTree} from '../molecules/PrototypePlayerAccessibility';
import {PrototypePlayerStatus,PrototypePlayerSpotlight} from '../molecules/PrototypePlayerStatus';

/** Persistent complete chrome. Native scene/device/media owners are outside
 * this carrier and remain the sole source of playback geometry and actions. */
export function PrototypePlayerChrome(props:PlayerUiProps){
  const {snapshot:s,ui}=props;
  const flowsOpen=s.flows.available&&ui.flowSidebarOpen&&!s.options.uiHidden;
  const className=['prototype-playback-chrome',ui.chromeVisible?'is-visible':'',s.options.uiHidden?'is-ui-hidden':'',
    ui.spotlightActive?'is-spotlighting':'',ui.accessibilityOpen?'has-accessibility-dialog':'',flowsOpen?'has-flow-sidebar':''].filter(Boolean).join(' ');
  const style={'--prototype-playback-footer-center-offset':`${s.layout.footerCenterOffset}px`,
    '--prototype-playback-comments-panel-width':`${s.layout.commentsWidth}px`} as CSSProperties;
  return <div className={className} id="prototype-playback-chrome" hidden={!s.visible} data-prototype-player-react="true"
    data-prototype-playback-frame-id={s.navigation.frameId} data-prototype-playback-frame-index={s.navigation.index}
    data-prototype-playback-frame-count={s.navigation.count} style={style}>
    <PrototypePlayerHeader {...props}/><PrototypePlayerSpotlight {...props}/><PrototypePlayerSemanticTree {...props}/><PrototypePlayerFlowSidebar {...props}/>
    <PrototypePlayerFooter {...props}/><PrototypePlayerMenus {...props}/><PrototypePlayerAccessibility {...props}/><PrototypePlayerTitleMenu {...props}/><PrototypePlayerStatus {...props}/>
  </div>;
}
