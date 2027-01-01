import { memo } from 'react';
import { useStore } from 'zustand';
import type { AssetItem } from '../../features/assets/types';
import { handleAssetResultKeydown } from '../../features/assets/policy';
import { assetsStore as store } from '../../features/assets/store';
import { useAssetsDrag } from '../../features/assets/use-assets-drag';
import { SidebarFindLayerIcon } from '../atoms/SidebarFindLayerIcon';
export const AssetsResult=memo(function AssetsResult({item}:{item:AssetItem}) {
  const dragging=useStore(store,state=>state.drag?.resultId===item.id),editable=useStore(store,state=>state.context.editable),drag=useAssetsDrag(item);
  const variant=item.variantCount?`Includes ${item.variantCount.toLocaleString('en-US')} variants`:'Component';
  return <button className={`assets-component-result${dragging?' is-drag-source':''}`} type="button" draggable={editable&&item.canInsert} aria-label={`${variant} ${item.name} ${item.pageName}. Press Enter or Space to insert. Press Command+Enter to view details.`} data-assets-component-result-id={item.id} data-assets-component-insert-id={item.sourceId} data-assets-component-drag-source-id={item.sourceId} {...drag}
    onClick={event=>{event.stopPropagation();store.getState().insert(item.sourceId,item.sourceVersion,event.altKey);}}
    onKeyDown={event=>handleAssetResultKeydown(event,{details:()=>{store.getState().openDetails(item.id);},insert:swap=>{store.getState().insert(item.sourceId,item.sourceVersion,swap);}})}>
    <span className="assets-component-result-preview" aria-hidden="true"><span className="assets-component-result-icon"><SidebarFindLayerIcon name={item.kind==='set'?'component-set':'component'}/></span>{item.variantCount>0&&<span className="assets-component-result-badge">{item.variantCount.toLocaleString('en-US')}</span>}</span>
    <span className="assets-component-result-name-row"><span className="assets-component-result-name">{item.name}</span><span className="assets-component-result-caret" aria-hidden="true">⌄</span></span><span className="assets-component-result-meta">{item.pageName}</span>
  </button>;
});
