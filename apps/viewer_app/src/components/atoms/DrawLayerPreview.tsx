import type {LayerDrawPreview} from '../../features/layers/types';

/** Scalar scene projection only: native drawing geometry remains outside React. */
export function DrawLayerPreview({preview}:{preview:LayerDrawPreview|null|undefined}) {
  if(!preview)return null;
  if(preview.kind==='image')return <img className="draw-layer-thumbnail-image" src={preview.src} alt=""/>;
  if(preview.kind==='color')return <span className="draw-layer-frame-preview" style={{background:preview.color}}/>;
  return <svg className="draw-layer-preview-svg" viewBox={preview.viewBox.join(' ')} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    {preview.paths.map((path,index)=><path key={index} d={path.d} fill={path.fill} stroke={path.stroke} strokeWidth={path.strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>)}
  </svg>;
}
