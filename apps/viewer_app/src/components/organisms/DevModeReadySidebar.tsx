import type {ReactNode} from 'react';
import type {DevModeUiProps,DevReadyRow} from '../../features/dev-mode/types';
import {DevReadyTreeRow} from '../molecules/DevReadyTreeRow';

/** The native scalar tree already names each displayed parent/root and DFS
 * order. React groups those descriptors without reading/inferencing records. */
export function DevModeReadySidebar({snapshot,actions,pending}:DevModeUiProps){
  const ready=snapshot.ready;
  if(!ready.visible)return null;
  if(ready.empty==='no-page')return <div className="dev-ready-empty" data-dev-react-owner="ready"><strong>No page selected</strong><span>Choose a page in Design Mode first.</span></div>;
  if(ready.empty==='no-ready')return <div className="dev-ready-empty" data-dev-react-owner="ready"><span className="dev-ready-empty-icon">{'</>'}</span><strong>Nothing is ready yet</strong><span>Mark a top-level frame or section ready for development in Design Mode.</span></div>;
  const children=new Map<string|null,DevReadyRow[]>();
  for(const row of ready.rows){const siblings=children.get(row.parentId)||[];siblings.push(row);children.set(row.parentId,siblings);}
  const render=(row:DevReadyRow):ReactNode=><div key={row.id} className="dev-ready-tree-item" role="treeitem" aria-level={row.depth+1}><DevReadyTreeRow row={row} snapshot={snapshot} actions={actions} pending={pending}/>{row.hasChildren?<div className="dev-ready-tree-children" role="group">{(children.get(row.id)||[]).map(render)}</div>:null}</div>;
  return <div className="dev-ready-tree" role="tree" aria-label="Ready for development" data-dev-react-owner="ready">{(children.get(null)||[]).map(render)}</div>;
}
