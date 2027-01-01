import type { SidebarFindResult as Result } from '../../features/sidebar-find/types';
import { SidebarFindIcon } from '../atoms/SidebarFindIcon';
import { SidebarFindResult } from './SidebarFindResult';
export function SidebarFindResults({results,index,pageName,onActivate}:{results:readonly Result[];index:number;pageName:string;onActivate:(result:Result)=>void}) {
  if(!results.length)return <div className="sidebar-search-empty">No results found</div>;
  const pages=results.filter(row=>row.kind==='page'),layers=results.filter(row=>row.kind==='layer');
  const group=(name:string,count:number)=><button className="sidebar-search-group" type="button"><span className="sidebar-search-group-caret" aria-hidden="true"><SidebarFindIcon name="caret"/></span><span className="sidebar-search-group-name">{name}</span><span className="sidebar-search-group-count">{count.toLocaleString()}</span></button>;
  const row=(result:Result,resultIndex:number)=><SidebarFindResult key={`${result.kind}:${result.id}`} result={result} index={resultIndex} selected={resultIndex===index} onActivate={()=>onActivate(result)}/>;
  return <>
    <div className="sidebar-search-status"><div className="sidebar-search-status-copy"><span>{results.length.toLocaleString()} {results.length===1?'result':'results'}</span><span className="sidebar-search-status-selection">{results[index]?.label}, result {index+1} of {results.length.toLocaleString()}</span><span className="sidebar-search-status-dot">·</span><button className="sidebar-search-scope" type="button">This page</button></div><div className="sidebar-search-nav" aria-hidden="true"><button type="button" aria-label="Previous result" tabIndex={-1}><SidebarFindIcon name="previous"/></button><button type="button" aria-label="Next result" tabIndex={-1}><SidebarFindIcon name="next"/></button></div></div>
    {pages.length>0&&<>{group('Pages',pages.length)}{pages.map(row)}</>}
    {layers.length>0&&<>{group(pageName||'Layers',layers.length)}{layers.map((result,layerIndex)=>row(result,pages.length+layerIndex))}</>}
  </>;
}
