import {Fragment} from 'react';
import type {PlayerRichNode,PlayerUiProps} from '../../features/prototype-player/types';
import {PlayerActionButton} from '../atoms/PlayerActionButton';
import {PlayerUiButton} from '../atoms/PlayerUiButton';
import {PlayerIcon} from '../atoms/PlayerIcon';
import {PlayerBrowserLink} from '../atoms/PlayerBrowserLink';

export function PrototypePlayerRichContent({nodes,props}:{readonly nodes:readonly PlayerRichNode[];readonly props:PlayerUiProps}){
  return <>{nodes.map(node=>{
    if(node.kind==='text')return <Fragment key={node.key}>{node.text}</Fragment>;
    if(node.kind==='br')return <br key={node.key}/>;
    const content=<PrototypePlayerRichContent nodes={node.children} props={props}/>;
    if(node.kind==='a')return <PlayerBrowserLink key={node.key} intent={{kind:'flow-description',entryKey:node.key,href:node.href}}
      actions={props.actions} version={props.snapshot.version}>{content}</PlayerBrowserLink>;
    const Tag=node.kind;return <Tag key={node.key}>{content}</Tag>;
  })}</>;
}
export function PrototypePlayerFlowSidebar(props:PlayerUiProps){
  const {snapshot:s,ui,actions,pending}=props;
  const open=s.flows.available&&ui.flowSidebarOpen&&!s.options.uiHidden;
  return <div className="prototype-playback-flow-sidebar" id="prototype-playback-flow-sidebar" role="region" aria-label="Prototype flows" hidden={!open}>
    <div className="prototype-playback-flow-sidebar-content" id="prototype-playback-flow-sidebar-content">{s.flows.available&&
      <nav className="prototype-playback-flow-list" aria-label="Flows"><div className="prototype-playback-flow-list-main">
        <div className="prototype-playback-flow-list-header"><div className="prototype-playback-flow-list-title">Flows</div>
          <PlayerUiButton className="prototype-playback-flow-close" aria-label="Close" data-prototype-playback-flow-close="" actions={actions} version={s.version} command={{kind:'flow-sidebar',open:false}}><PlayerIcon name="flow-close"/></PlayerUiButton>
        </div><div className="prototype-playback-flow-links">{s.flows.entries.map(flow=><PlayerActionButton key={flow.key} className="prototype-playback-flow-link" role="link"
          data-prototype-playback-flow-start={flow.nodeId} data-player-flow-key={flow.key} aria-current={flow.active?'page':'false'}
          actions={actions} version={s.version} command={{kind:'start-flow',entryKey:flow.key,nodeId:flow.nodeId,catalogKey:s.flows.catalogKey}} disabled={pending||!s.context.available}>
          <span className="prototype-playback-flow-check" aria-hidden="true"><PlayerIcon name="flow-check"/></span><span className="prototype-playback-flow-name">{flow.name}</span>
        </PlayerActionButton>)}</div>
      </div><section className="prototype-playback-flow-card" aria-label="Flow description" data-prototype-playback-flow-id={s.flows.activeNodeId}>
        {s.flows.description.length?<div className="prototype-playback-flow-description"><PrototypePlayerRichContent nodes={s.flows.description} props={props}/></div>:
          <p className="prototype-playback-flow-description-empty">No description</p>}
      </section></nav>}
    </div>
  </div>;
}
