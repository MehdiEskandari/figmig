import { memo,useEffect,useState } from 'react';
import { useStore } from 'zustand';
import type { AssetDetails } from '../../features/assets/types';
import { assetsStore as store } from '../../features/assets/store';
import { trapAssetsDialogTab,scheduleAssetsDetailsDragPassthrough } from '../../features/assets/policy';
import { useAssetsDrag } from '../../features/assets/use-assets-drag';
import { AssetsIcon } from '../atoms/AssetsIcon';
import { SidebarFindLayerIcon } from '../atoms/SidebarFindLayerIcon';
export const AssetsDetails=memo(function AssetsDetails({item}:{item:AssetDetails}) {
  const drag=useAssetsDrag(item),dragSession=useStore(store,state=>state.drag?.resultId===item.id?state.drag.session:null),editable=useStore(store,state=>state.context.editable);
  const [passthroughSession,setPassthroughSession]=useState<number|null>(null),dragging=dragSession!==null;
  useEffect(()=>{
    if(dragSession===null)return;
    return scheduleAssetsDetailsDragPassthrough(dragSession,{requestFrame:callback=>requestAnimationFrame(callback),cancelFrame:frame=>cancelAnimationFrame(frame),isCurrent:session=>store.getState().drag?.session===session&&store.getState().details?.item.id===item.id,activate:setPassthroughSession});
  },[dragSession,item.id]);
  const title=`assets-component-details-title-${item.id.replace(/[^a-z0-9_-]/gi,'-')}`;
  return <div className={`assets-component-details-backdrop${dragging&&passthroughSession===dragSession?' is-dragging':''}`} data-assets-component-details-close="backdrop" onClick={event=>{event.stopPropagation();if(event.target===event.currentTarget)store.getState().closeDetails();}}>
    <section className="assets-component-details" role="dialog" aria-modal="true" aria-labelledby={title} tabIndex={-1} data-assets-component-details-dialog="" onKeyDown={event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();store.getState().closeDetails();return;}trapAssetsDialogTab(event,event.currentTarget);}}>
      <header className="assets-component-details-header"><div><h2 id={title}>{item.name}</h2><p>{item.pageName}</p></div><button type="button" aria-label="Close component details" data-assets-component-details-close="button" onClick={()=>store.getState().closeDetails()}><AssetsIcon name="close"/></button></header>
      <div className={`assets-component-details-preview${dragging?' is-drag-source':''}`} draggable={editable&&item.canInsert} data-assets-component-drag-source-id={item.sourceId} data-assets-component-result-id={item.id} aria-label={`Drag ${item.name||'component'} onto the canvas`} {...drag}><span aria-hidden="true"><SidebarFindLayerIcon name={item.kind==='set'?'component-set':'component'}/></span><strong>{item.variantCount?`${item.variantCount.toLocaleString('en-US')} variants`:'Component'}</strong></div>
      <div className="assets-component-details-body"><p>{item.description||'No component description is included in this file.'}</p>{item.properties.length>0&&<div className="assets-component-details-properties"><strong>Properties</strong><div>{item.properties.map((property,index)=><span key={index}>{property}</span>)}</div></div>}</div>
      <footer className="assets-component-details-footer"><button type="button" data-assets-component-details-insert-id={item.sourceId} disabled={!editable||!item.canInsert} onClick={event=>{event.stopPropagation();store.getState().insert(item.sourceId,item.sourceVersion,event.altKey);}}>Insert instance</button></footer>
    </section>
  </div>;
});
