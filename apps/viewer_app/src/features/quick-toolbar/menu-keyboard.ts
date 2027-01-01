import {toolbarRovingIndex} from './policy';
/** Horizontal navigation belongs to the crop family, never the canvas. */
export function handleToolbarCropKeydown(event:{key:string;nativeEvent?:{isComposing?:boolean};preventDefault():void;stopPropagation():void},target:{submenu:''|'landscape'|'portrait';nested:boolean},open:(value:''|'landscape'|'portrait',options:{focus:true})=>void) {
 if(event.nativeEvent?.isComposing)return false;
 if(event.key==='ArrowRight'&&target.submenu){event.preventDefault();event.stopPropagation();open(target.submenu,{focus:true});return true;}
 if(event.key==='ArrowLeft'&&target.nested){event.preventDefault();event.stopPropagation();open('',{focus:true});return true;}
 return false;
}
/** UI-only roving for preset menus. Button activation keeps its native default. */
export function handleToolbarPresetKeydown(event:{key:string;target:EventTarget|null;nativeEvent?:{isComposing?:boolean};preventDefault():void;stopPropagation():void},container:HTMLElement,close:(restore:boolean)=>void) {
 event.stopPropagation();if(event.nativeEvent?.isComposing)return;
 if(event.key==='Escape'){event.preventDefault();close(true);return;}
 if(event.key==='Tab'){close(false);return;}
 if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
 const target=event.target as HTMLElement|null,region=target?.closest<HTMLElement>('[role="menu"],[role="listbox"]');
 const owner=region&&container.contains(region)?region:container;
 const rows=Array.from(owner.querySelectorAll<HTMLElement>('[role="option"],[role="menuitem"],[role="menuitemradio"]')).filter(row=>row.getAttribute('aria-disabled')!=='true'&&!row.hasAttribute('disabled')&&!row.closest('[hidden],[inert]'));
 const current=target?.closest('[role="option"],[role="menuitem"],[role="menuitemradio"]'),index=toolbarRovingIndex(rows.length,rows.findIndex(row=>row===current),event.key),next=rows[index];if(!next)return;
 event.preventDefault();const bounds=next.getBoundingClientRect(),viewport=owner.getBoundingClientRect();if(bounds.top<viewport.top)owner.scrollTop+=bounds.top-viewport.top;else if(bounds.bottom>viewport.bottom)owner.scrollTop+=bounds.bottom-viewport.bottom;next.focus({preventScroll:true});
}
