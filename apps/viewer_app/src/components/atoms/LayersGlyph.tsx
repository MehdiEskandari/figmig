import type { LayerGlyph } from '../../features/layers/types';
import { SidebarFindLayerIcon } from './SidebarFindLayerIcon';

export function LayersGlyph({glyph}:{glyph:LayerGlyph}) {
  if(glyph.kind==='static')return <SidebarFindLayerIcon name={glyph.key}/>;
  return <svg width="10" height="10" fill="none" viewBox={glyph.viewBox.join(' ')} preserveAspectRatio="xMidYMid meet" aria-hidden="true">{glyph.paths.map((path,index)=><path key={index} d={path.d} fill="none" stroke="currentColor" strokeWidth={path.strokeWidth}/>)}</svg>;
}
