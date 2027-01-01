import type {DevModeUiProps} from '../../features/dev-mode/types';
import {DevActionButton} from '../atoms/DevActionButton';
import {DevIcon} from '../atoms/DevIcon';
import {DevBoxModel} from '../molecules/DevBoxModel';
import {DevHandoffStatus} from '../molecules/DevHandoffStatus';
import {DevCodeConnect} from '../molecules/DevCodeConnect';
import {DevCodePreferences} from '../molecules/DevCodePreferences';
import {DevCodeContent} from '../molecules/DevCodeContent';
import {DevColors} from '../molecules/DevColors';
import {DevAssets} from '../molecules/DevAssets';
import {DevPlugins} from '../molecules/DevPlugins';

/** Complete scalar Inspect/Plugins owner; the native engine supplies all code,
 * projections and durable/external action authority. No injected legacy HTML. */
export function DevModeInspector(props:DevModeUiProps){
  const {snapshot,actions,pending}=props,inspector=snapshot.inspector;
  if(!inspector.visible)return null;
  if(inspector.tab==='plugins')return <DevPlugins {...props}/>;
  if(inspector.empty)return <div className="dev-mode-panel dev-mode-empty-state" data-dev-react-owner="inspect"><div className="dev-mode-empty-icon">{'</>'}</div><strong>{inspector.emptyTitle}</strong><p>Select a layer to inspect layout, colors, code, and assets.</p></div>;
  return <div className="dev-mode-panel" data-dev-react-owner="inspect" data-dev-mode-language={inspector.language} data-dev-mode-view={inspector.view}>
    <div className="dev-mode-selection-title"><span className="dev-mode-layer-glyph">{inspector.glyph}</span><div><strong>{inspector.name}</strong><span>{inspector.type}</span></div><DevActionButton command={{kind:'copy-link'}} actions={actions} version={snapshot.version} disabled={pending||!inspector.canCopyLink} data-dev-copy-node-link="true" aria-label="Copy layer link"><DevIcon name="copy"/></DevActionButton></div>
    <DevHandoffStatus handoff={inspector.handoff}/>
    {inspector.codeConnect?<DevCodeConnect mapping={inspector.codeConnect} actions={actions} version={snapshot.version} disabled={pending||!inspector.canCopyCode}/>:null}
    <section className="dev-mode-layer-properties"><header><DevIcon name="chevron"/><h2>Layer properties</h2></header><DevBoxModel box={inspector.box}/></section>
    <DevCodePreferences snapshot={snapshot} actions={actions}/><DevCodeContent snapshot={snapshot} actions={actions} pending={pending}/><DevColors snapshot={snapshot} actions={actions} pending={pending}/><DevAssets snapshot={snapshot} actions={actions} pending={pending}/>
  </div>;
}
