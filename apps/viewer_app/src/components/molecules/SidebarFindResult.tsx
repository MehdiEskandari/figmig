import type { SidebarFindResult as Result } from '../../features/sidebar-find/types';
import { SidebarFindLayerIcon } from '../atoms/SidebarFindLayerIcon';
export function SidebarFindResult({result,index,selected,onActivate}:{result:Result;index:number;selected:boolean;onActivate:()=>void}) {
  return <button id={`sidebar-find-result-${index}`} className={`sidebar-search-result ${selected?'is-selected':''}`} type="button" role="option" aria-selected={selected} data-sidebar-find-index={index} data-search-page-id={result.kind==='page'?result.id:undefined} data-search-layer-id={result.kind==='layer'?result.id:undefined} onClick={onActivate}>
    <span className={`sidebar-search-result-icon${result.kind==='layer'?` layer-icon layer-icon--${result.iconKey}`:''}`} aria-hidden="true"><SidebarFindLayerIcon name={result.iconKey}/></span>
    <span className="sidebar-search-result-main"><span className="sidebar-search-result-title">{result.label}</span><span className="sidebar-search-result-meta">{result.detail}</span></span>
  </button>;
}
