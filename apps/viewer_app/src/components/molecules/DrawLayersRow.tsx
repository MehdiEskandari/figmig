import type {CSSProperties} from 'react';
import {useLayerRow} from '../../features/layers/useLayerRow';
import {layersStore as store} from '../../features/layers/store';
import {DrawLayerPreview} from '../atoms/DrawLayerPreview';
import {LayersControlIcon} from '../atoms/LayersControlIcon';

export function DrawLayersRow({id}:{id:string}) {
  const { row } = useLayerRow(id);
  if(!row)return null;
  const classes=['draw-layer-row',row.selected&&'is-selected',row.ancestor&&'is-ancestor',row.expanded&&'is-expanded',row.hasChildren&&'has-children',
    row.accent&&'layer-row--accent',row.visibility!=='visible'&&'layer-row--hidden',row.visibility!=='visible'&&`layer-row--${row.visibility}`,
    row.lock!=='unlocked'&&'layer-row--locked',row.lock!=='unlocked'&&`layer-row--${row.lock}`].filter(Boolean).join(' ');
  const control=(target:EventTarget|null)=>target instanceof Element&&!!target.closest('.draw-layer-row-control,.draw-layer-toggle');
  return <div className={classes} role="row" aria-level={row.depth+1} aria-selected={row.selected} aria-expanded={row.hasChildren?row.expanded:undefined}
    aria-description={row.description} data-immediate-presentation-revision={row.presentationRevision} data-node-id={row.id} data-depth={row.depth} tabIndex={row.tabIndex}
    style={{'--draw-layer-depth':row.depth} as CSSProperties}
    onClick={event=>{event.stopPropagation();if(!control(event.target))store.getState().select(id,{additive:event.metaKey||event.ctrlKey,range:event.shiftKey});}}
    onContextMenu={event=>{if(control(event.target))return;event.preventDefault();event.stopPropagation();store.getState().contextMenu(id,event.clientX,event.clientY);}}
    onPointerEnter={()=>store.getState().hover(id)}>
    <div className="draw-layer-row-content">
      <button className="draw-layer-toggle" type="button" tabIndex={-1} disabled={!row.hasChildren} data-toggle-id={row.hasChildren?id:undefined}
        aria-label={row.expanded?'Collapse layer':'Expand layer'} aria-expanded={row.expanded}
        onClick={event=>{event.stopPropagation();store.getState().toggleDisclosure(id);}}>
        <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d={row.expanded?'M9.768 6.768a.5.5 0 0 1 .707.707l-2.12 2.121a.5.5 0 0 1-.708 0L5.525 7.475a.5.5 0 0 1 .708-.707l1.768 1.767z':'M6.768 5.525a.5.5 0 0 1 .707 0l2.121 2.121a.5.5 0 0 1 0 .707l-2.121 2.122a.5.5 0 0 1-.707-.708L8.535 8 6.768 6.232a.5.5 0 0 1 0-.707'}/></svg>
      </button>
      <span className="draw-layer-mini-preview" aria-hidden="true"><DrawLayerPreview preview={row.drawPreview}/></span>
      <span className="draw-layer-thumbnail" aria-hidden="true"><DrawLayerPreview preview={row.drawPreview}/></span>
      <div className="draw-layer-name">{row.name}</div>
      <div className="draw-layer-row-controls">
        <button className="draw-layer-row-control draw-layer-row-control--lock" type="button" tabIndex={-1} title={row.owner==='virtual'?'Lock':row.directlyLocked?'Unlock':'Lock'} aria-label="Toggle layer locking"
          role="checkbox" aria-checked={row.directlyLocked} disabled={!row.canLock}
          data-node-lock={row.owner==='document'?row.id:undefined} data-local-object-lock={row.owner==='local'?row.sourceId:undefined}
          onClick={event=>{event.stopPropagation();store.getState().lock(id);}}><LayersControlIcon name={row.directlyLocked?'lock':'unlock'}/></button>
        <button className="draw-layer-row-control draw-layer-row-control--visibility" type="button" tabIndex={-1} title="Visibility" aria-label="Toggle layer visibility"
          role="checkbox" aria-checked={row.directlyHidden} disabled={!row.canChangeVisibility}
          data-node-visibility={row.owner==='document'?row.id:undefined} data-local-object-visibility={row.owner==='local'?row.sourceId:undefined} data-virtual-node-visibility={row.owner==='virtual'?row.id:undefined}
          onClick={event=>{event.stopPropagation();store.getState().visibility(id);}}><LayersControlIcon name={row.directlyHidden?'eyeDisabled':'eye'}/></button>
      </div>
    </div>
  </div>;
}
