import type { LayerRowMetadata } from '../../features/layers/types';
import { LayersControlIcon } from '../atoms/LayersControlIcon';
export function LayersRowControls({row,onLock,onVisibility}:{row:LayerRowMetadata;onLock:()=>void;onVisibility:()=>void}) {
  const virtual=row.owner==='virtual',local=row.owner==='local';
  const lockIcon=!virtual&&!local&&row.lock==='locked-inherited'?'inheritedSmall':row.directlyLocked?'lock':'unlock';
  const visibilityIcon=!virtual&&!local&&row.visibility==='hidden-inherited'?'inheritedSmall':row.directlyHidden?'hiddenSmall':'eye';
  return <div className="layer-row-controls" onKeyDown={event=>event.stopPropagation()}>
    <button className="layer-row-control layer-row-control--lock" type="button" tabIndex={0} title="Toggle layer locking" aria-label="Toggle layer locking" role="checkbox" aria-checked={row.directlyLocked} disabled={!row.canLock} data-node-lock={!virtual&&!local?row.id:undefined} data-local-object-lock={local?row.sourceId:undefined} onClick={event=>{event.stopPropagation();onLock();}}><LayersControlIcon name={lockIcon}/></button>
    <button className="layer-row-control layer-row-control--visibility" type="button" tabIndex={0} title="Toggle layer visibility" aria-label="Toggle layer visibility" role="checkbox" aria-checked={row.directlyHidden} disabled={!row.canChangeVisibility} data-node-visibility={!virtual&&!local?row.id:undefined} data-local-object-visibility={local?row.sourceId:undefined} data-virtual-node-visibility={virtual?row.id:undefined} onClick={event=>{event.stopPropagation();onVisibility();}}><LayersControlIcon name={visibilityIcon}/></button>
  </div>;
}
