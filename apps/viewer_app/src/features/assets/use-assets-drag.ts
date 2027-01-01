import { useRef } from 'react';
import type { DragEvent } from 'react';
import type { AssetItem } from './types';
import { assetsStore as store } from './store';
import { ASSETS_DRAG_MIME } from './policy';
export function useAssetsDrag(item:AssetItem) {
  const session=useRef<number|null>(null);
  return {
    onDragStart(event:DragEvent<HTMLElement>){event.stopPropagation();const id=store.getState().startDrag(item);if(id===null){event.preventDefault();return;}session.current=id;event.dataTransfer.effectAllowed='copy';event.dataTransfer.setData(ASSETS_DRAG_MIME,item.sourceId);event.dataTransfer.setData('text/plain',`figmig-component:${item.sourceId}`);},
    onDragEnd(event:DragEvent<HTMLElement>){event.stopPropagation();const id=session.current;session.current=null;if(id!==null)store.getState().endDrag(id,event.dataTransfer.dropEffect==='copy');},
  };
}
