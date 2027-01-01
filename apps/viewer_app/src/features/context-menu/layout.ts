import {editorContextMenuPosition} from './policy';
import type {EditorContextMenuLevel,EditorContextMenuRect,EditorContextMenuRequest,EditorContextMenuSurface} from './types';

export function visibleContextMenuAnchor(item:EditorContextMenuRect,viewport:EditorContextMenuRect):EditorContextMenuRect|null {
  const left=Math.max(item.left,viewport.left),right=Math.min(item.right,viewport.right),top=Math.max(item.top,viewport.top),bottom=Math.min(item.bottom,viewport.bottom);
  return right>left&&bottom>top?{left,right,top,bottom,width:right-left,height:bottom-top}:null;
}

/** Move only the menu's own scroll carrier; never scroll the editor/page. */
export function revealContextMenuItem(item:HTMLElement):boolean {
  const carrier=item.closest<HTMLElement>('.context-menu-scroll');if(!carrier)return false;
  const target=item.getBoundingClientRect(),viewport=carrier.getBoundingClientRect();
  const delta=target.top<viewport.top?target.top-viewport.top:target.bottom>viewport.bottom?(target.height>viewport.height?target.top-viewport.top:target.bottom-viewport.bottom):0;
  if(!delta)return false;carrier.scrollTop=Math.max(0,carrier.scrollTop+delta);return true;
}

/** Re-measure each parent after positioning it; entry-time rects are not owners. */
export function layoutEditorContextMenus({request,surfaces,elements,viewportWidth,viewportHeight,isCurrent,retireChildren}:{
  request:EditorContextMenuRequest;surfaces:readonly EditorContextMenuSurface[];elements:readonly(HTMLDivElement|null)[];
  viewportWidth:number;viewportHeight:number;isCurrent():boolean;retireChildren(level:EditorContextMenuLevel):void;
}) {
  for(const surface of surfaces){
    if(!isCurrent())return;
    const element=elements[surface.level];if(!element)continue;
    let anchor:EditorContextMenuRect|null=null;
    if(surface.level>0){
      const parent=elements[surface.level-1],trigger=parent?Array.from(parent.querySelectorAll<HTMLElement>('[data-editor-context-key]')).find(item=>item.dataset.editorContextKey===surface.parentKey):null;
      const carrier=trigger?.closest<HTMLElement>('.context-menu-scroll');
      if(trigger&&carrier)anchor=visibleContextMenuAnchor(trigger.getBoundingClientRect(),carrier.getBoundingClientRect());
      if(!isCurrent())return;
      if(!anchor){retireChildren((surface.level-1) as EditorContextMenuLevel);return;}
    }
    const bounds=element.getBoundingClientRect(),point=editorContextMenuPosition({level:surface.level,point:request,anchor,width:bounds.width,height:bounds.height,viewportWidth,viewportHeight,edgeInset:request.edgeInset});
    if(!isCurrent())return;
    element.style.left=`${point.x}px`;element.style.top=`${point.y}px`;
  }
}
