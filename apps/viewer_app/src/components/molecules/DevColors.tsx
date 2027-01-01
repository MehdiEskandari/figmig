import type {CSSProperties} from 'react';
import type {DevModeUiProps} from '../../features/dev-mode/types';
import {DevActionButton} from '../atoms/DevActionButton';
import {DevIcon} from '../atoms/DevIcon';
export function DevColors({snapshot,actions,pending}:Pick<DevModeUiProps,'snapshot'|'actions'|'pending'>){
  const inspector=snapshot.inspector,disabled=pending||!inspector.canCopyColors;
  return <section className="dev-mode-code-section"><header><DevIcon name="chevron"/><h3>Colors</h3><DevActionButton command={{kind:'copy-colors'}} actions={actions} version={snapshot.version} disabled={disabled} data-dev-copy-colors-inline="true" aria-label="Copy colors"><DevIcon name="copy"/></DevActionButton></header><div className="dev-mode-color-list">{inspector.colors.length?inspector.colors.map(color=><DevActionButton key={color.index} command={{kind:'copy-color',index:color.index}} actions={actions} version={snapshot.version} disabled={disabled} className="dev-mode-color-row" data-dev-copy-color={color.css}><span className="dev-mode-color-swatch" style={{'--dev-color':color.css} as CSSProperties}/><span>{color.source}</span><strong>{color.css}</strong></DevActionButton>):<div className="dev-mode-muted">No inspectable colors on this layer.</div>}</div></section>;
}
