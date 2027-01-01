import type {DevModeUiProps} from '../../features/dev-mode/types';
import {DevActionButton} from '../atoms/DevActionButton';
import {DevIcon} from '../atoms/DevIcon';
export function DevAssets({snapshot,actions,pending}:Pick<DevModeUiProps,'snapshot'|'actions'|'pending'>){
  const inspector=snapshot.inspector;
  return <section className="dev-mode-code-section"><header><DevIcon name="chevron"/><h3>Assets</h3><span>{inspector.assets.length}</span></header><div className="dev-mode-asset-list">{inspector.assets.length?inspector.assets.map(asset=><DevActionButton key={asset.index} command={{kind:'download-asset',index:asset.index}} actions={actions} version={snapshot.version} disabled={pending||!snapshot.context.available} className="dev-mode-asset-row" data-dev-download-asset={asset.index} title={`Download ${asset.name}`}><span className="dev-mode-asset-icon">{asset.type.slice(0,1)}</span><span><strong>{asset.name}</strong><small>{asset.detail}</small></span><DevIcon name="download"/></DevActionButton>):<div className="dev-mode-muted">No downloadable assets in this layer.</div>}</div></section>;
}
