import type {DevModeUiProps} from '../../features/dev-mode/types';
import {DevActionButton} from '../atoms/DevActionButton';
import {DevIcon} from '../atoms/DevIcon';
export function DevCodeContent({snapshot,actions,pending}:Pick<DevModeUiProps,'snapshot'|'actions'|'pending'>){
  const inspector=snapshot.inspector,disabled=pending||!inspector.canCopyCode;
  if(inspector.view==='code')return <section className="dev-mode-code-block-section"><header><span>{inspector.codeLabel}</span><DevActionButton command={{kind:'copy-code'}} actions={actions} version={snapshot.version} disabled={disabled} data-dev-copy-code="true"><DevIcon name="copy"/><span>Copy</span></DevActionButton></header><pre><code>{inspector.code}</code></pre></section>;
  return <>{inspector.properties.map(group=><section key={group.title} className="dev-mode-code-section"><header><DevIcon name="chevron"/><h3>{group.title}</h3></header><div className="dev-mode-property-list">{group.rows.map(row=><div key={row.index} className="dev-mode-property-row"><span>{row.property}</span><DevActionButton command={{kind:'copy-property',index:row.index}} actions={actions} version={snapshot.version} disabled={disabled} data-dev-copy-property={row.value} aria-label={`Copy ${row.property}`}>{row.value}</DevActionButton></div>)}</div></section>)}</>;
}
