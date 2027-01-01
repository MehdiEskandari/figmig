import { Fragment, type CSSProperties } from 'react';
import type { PaintEditorStyleRow, PaintEditorVariableRow } from '../../presentation-types';
import type { PaintEditorComponentProps } from '../types';
import { PaintButton, menuKey, paintSearchKey } from '../atoms/PaintEditorControls';
import { PaintEditorIcon } from '../atoms/PaintEditorIcon';

function LibrarySwatch({row,className}:{row:PaintEditorVariableRow|PaintEditorStyleRow;className:string}) {
  return <span className={`${className}${row.kind==='style'?' is-style':''}${row.kind==='style'&&row.outlined?' is-outlined':''}${row.kind==='style'&&row.thumbnailUrl?' has-thumbnail':''}`} style={row.kind==='style'&&row.thumbnailUrl?undefined:{background:row.color}}>
    {row.kind==='style'&&row.thumbnailUrl&&<img src={row.thumbnailUrl} alt="" draggable={false} loading="lazy"/>}
  </span>;
}
export function PaintEditorLibraries({snapshot,callbacks,descriptionTooltip,idPrefix='paint-editor'}:PaintEditorComponentProps&{idPrefix?:string}) {
  const library=snapshot.libraries;
  const renderRow=(row:PaintEditorVariableRow|PaintEditorStyleRow,grid:boolean)=>{
    const description=row.kind==='style'?row.description:'';
    const descriptionId=description?`${idPrefix}-style-${encodeURIComponent(row.id)}`:undefined;
    const tooltipVisible=descriptionTooltip?.styleId===row.id;
    const tooltip=description?<span className={`design-color-style-description-tooltip${tooltipVisible?' is-visible':''}`} id={descriptionId} role="tooltip" data-paint-editor-description-tooltip={row.id} style={tooltipVisible?{left:descriptionTooltip.left,top:descriptionTooltip.top}:undefined}>{description}</span>:null;
    const descriptionEvents=description?{
      onPointerEnter:(event:import('react').PointerEvent<HTMLElement>)=>{if(event.pointerType!=='touch')callbacks.description(row.id,'enter',event);},
      onPointerLeave:(event:import('react').PointerEvent<HTMLElement>)=>callbacks.description(row.id,'leave',event),
      onFocus:(event:import('react').FocusEvent<HTMLElement>)=>callbacks.description(row.id,'enter',event),
      onBlur:(event:import('react').FocusEvent<HTMLElement>)=>{if(!event.currentTarget.contains(event.relatedTarget))callbacks.description(row.id,'leave',event);}
    }:{};
    const button=<PaintButton {...(grid?descriptionEvents:{})} className={`${grid?'design-color-picker-library-grid-item':'design-color-picker-library-row'} design-color-picker-library-variable-row${row.selected?' is-active':''}`}
      enabled={row.enabled} aria-label={!grid&&row.kind==='style'?row.accessibleName:row.leaf} title={description?undefined:!grid&&row.kind==='style'?row.accessibleName:row.leaf} data-tooltip={grid&&!description?row.leaf:undefined} data-paint-editor-description-row={grid&&description?true:undefined} aria-describedby={descriptionId}
      onClick={()=>callbacks.command({kind:'library-selection',entryType:row.kind,id:row.id})}>
      <LibrarySwatch row={row} className={grid?'design-color-picker-library-grid-swatch':'design-color-picker-library-swatch'}/>
      {!grid&&<span className="design-color-picker-library-name">{row.leaf}{row.kind==='style'&&row.identityMeta?` · ${row.identityMeta}`:''}</span>}
      {grid&&tooltip}
    </PaintButton>;
    if(grid)return <Fragment key={row.id}>{button}</Fragment>;
    if(row.kind==='variable')return <Fragment key={row.id}>{button}</Fragment>;
    return <div key={row.id} {...descriptionEvents} className="design-color-picker-library-style-row" data-paint-editor-description-row={description?true:undefined}>
      {button}<PaintButton className="design-color-picker-library-style-edit" aria-label="Edit style" title="Edit style" aria-haspopup="dialog" aria-expanded={row.viewing} aria-describedby={descriptionId}
        icon="variableEditSliders" enabled={row.provider?snapshot.interactive:snapshot.editable} onClick={event=>callbacks.command({kind:row.navigation==='view'?'open-definition':'edit-definition',entryType:'style',id:row.id},event.currentTarget)}/>
      {tooltip}
    </div>;
  };
  const renderRows=(rows:readonly (PaintEditorVariableRow|PaintEditorStyleRow)[])=>library.grid
    ?Array.from({length:Math.ceil(rows.length/6)},(_,index)=><div key={index} className="design-color-picker-library-grid-row">{rows.slice(index*6,index*6+6).map(row=>renderRow(row,true))}</div>)
    :rows.map(row=>renderRow(row,false));
  const renderVariableGroups=(rows:readonly PaintEditorVariableRow[])=>{
    const groups:{group:string;rows:PaintEditorVariableRow[]}[]=[];
    for(const row of rows){let group=groups.at(-1);if(!group||group.group!==row.group){group={group:row.group,rows:[]};groups.push(group);}group.rows.push(row);}
    return groups.map((group,index)=><Fragment key={`${group.group}:${index}`}>{group.group&&<div className="design-color-picker-library-group-row">{group.group}</div>}{renderRows(group.rows)}</Fragment>);
  };
  const styles: {group:string;rows:PaintEditorStyleRow[]}[]=[];
  for(const row of library.styleRows){let group=styles.at(-1);if(!group||group.group!==row.group){group={group:row.group,rows:[]};styles.push(group);}group.rows.push(row);}
  return <div className="design-color-picker-libraries-panel">
    <div className="design-color-picker-library-search-container"><label className="design-color-picker-library-search"><span className="design-color-picker-library-search-icon" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 11 11"><path fill="currentColor" fillRule="evenodd" d="M6.453 7.16C5.776 7.687 4.924 8 4 8 1.79 8 0 6.21 0 4c0-2.21 1.79-4 4-4 2.21 0 4 1.79 4 4 0 .924-.314 1.776-.84 2.453l3.194 3.193-.708.707zM7 4c0 1.657-1.343 3-3 3-1.657 0-3-1.343-3-3 0-1.657 1.343-3 3-3 1.657 0 3 1.343 3 3"/></svg></span>
      <input type="text" value={library.query} placeholder="Search" aria-label="Search" autoComplete="off" spellCheck={false} readOnly={!snapshot.interactive} onChange={event=>{if(snapshot.interactive)callbacks.updateUi({librarySearch:event.currentTarget.value});}} onKeyDown={paintSearchKey(callbacks)}/>
    </label></div>
    <div className="design-color-picker-library-field"><span>Variable set</span>
      <PaintButton className="design-fill-picker-select design-fill-picker-select--wide" role="combobox" aria-label="Variable set" aria-haspopup="listbox" aria-expanded={library.sourceMenuOpen} enabled={snapshot.interactive} data-paint-editor-library-provider={library.provider||undefined} data-paint-editor-library-source={library.sourceId}
        style={library.providerControlWidth?{'--design-color-picker-library-provider-control-width':`${library.providerControlWidth}px`} as CSSProperties:undefined}
        onKeyDown={menuKey(callbacks,'library-source')} onClick={()=>callbacks.updateUi({libraryMenuOpen:!library.sourceMenuOpen})}>
        <span className="design-color-picker-library-filter-label">{library.sourceLabel}{library.provider&&<span className="design-color-picker-library-provider-icon"><PaintEditorIcon name="variableLibrary"/></span>}</span><PaintEditorIcon name="caretDown"/>
      </PaintButton>
      {library.sourceMenuOpen&&<div className="design-color-picker-library-menu" role="listbox" aria-label="Variable set" style={{'--design-color-picker-library-menu-selected-offset':`${library.selectedMenuOffset}px`} as CSSProperties} onKeyDown={menuKey(callbacks,'library-source')}>
        {library.sourceOptions.map(option=><Fragment key={option.value}>{option.separatorBefore&&<div className="design-color-picker-library-menu-separator" role="separator"/>}<PaintButton className={`design-color-picker-library-menu-option${option.selected?' is-active':''}`} role="option" aria-selected={option.selected} enabled={option.enabled}
          onClick={()=>callbacks.updateUi({libraryFilter:option.value,libraryMenuOpen:false})}><svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true">{option.selected&&<path fill="currentColor" d="M11.584 3.723a.5.5 0 0 1 .832.554l-5 7.5a.502.502 0 0 1-.77.077l-3-3a.5.5 0 0 1 .708-.708l2.568 2.569z"/>}</svg><span>{option.label}</span></PaintButton></Fragment>)}
      </div>}
      {library.gridToggleVisible&&<PaintButton className={`design-fill-picker-head-action design-color-picker-library-grid-toggle${library.gridRequested?' is-active':''}`} title={library.gridToggleLabel} aria-label={library.gridToggleLabel} aria-pressed={library.gridRequested} icon="paintPattern" enabled={snapshot.interactive} onClick={()=>callbacks.updateUi({librariesGrid:!library.gridRequested})}/>}
    </div>
    <div className={`design-color-picker-library-section${library.grid?' is-grid':''}`} data-paint-editor-library-list="true">
      {library.emptyText&&<div className="design-color-picker-library-empty">{library.emptyText}</div>}
      {library.variableGroups.map(group=><Fragment key={group.id}>{group.headingVisible&&<div className="design-color-picker-library-section-heading">{group.label}</div>}{renderVariableGroups(group.rows)}</Fragment>)}
      {library.styleHeadingVisible&&<div className="design-color-picker-library-section-heading">Styles</div>}
      {styles.map((group,index)=><Fragment key={`${group.group}:${index}`}>{group.group&&<div className="design-color-picker-library-group-row">{group.group}</div>}{renderRows(group.rows)}</Fragment>)}
    </div>
  </div>;
}
export function PaintEditorSwatches({snapshot,callbacks,idPrefix='paint-editor'}:PaintEditorComponentProps&{idPrefix?:string}) {
  const swatches=snapshot.swatches;if(!swatches.visible)return null;const menuId=`${idPrefix}-swatches`;
  return <div className="design-color-picker-swatches"><div className="design-color-picker-swatches-head">
    <PaintButton className="design-fill-picker-select design-fill-picker-select--wide" role="combobox" aria-label="Color swatch set selector" aria-haspopup="listbox" aria-controls={menuId} aria-expanded={swatches.menuOpen} enabled={snapshot.interactive}
      onKeyDown={menuKey(callbacks,'swatch-source')} onClick={()=>callbacks.updateUi({swatchMenuOpen:!swatches.menuOpen})}><span>{swatches.label}</span><PaintEditorIcon name="caretDown"/></PaintButton>
    {swatches.menuOpen&&<div className="design-color-picker-swatch-menu" id={menuId} role="listbox" aria-label="Color swatch set" onKeyDown={menuKey(callbacks,'swatch-source')}>
      {swatches.options.map(option=><Fragment key={option.value}>{option.separatorBefore&&<div className="design-color-picker-swatch-menu-separator" role="separator"/>}<PaintButton className={`design-color-picker-swatch-menu-row${option.selected?' is-active':''}`} role="option" aria-selected={option.selected} enabled={option.enabled}
        onClick={()=>callbacks.updateUi({swatchSet:option.value,swatchMenuOpen:false})}><span className={`design-color-picker-swatch-menu-check${option.selected?' is-visible':''}`}><PaintEditorIcon name="checkSmall"/></span><span>{option.label}</span></PaintButton></Fragment>)}
      <span className="design-color-picker-swatch-menu-scroll-arrow is-up" aria-hidden="true"/><span className="design-color-picker-swatch-menu-scroll-arrow is-down" aria-hidden="true"><PaintEditorIcon name="caretDown"/></span>
    </div>}
  </div><div className="design-color-picker-swatch-grid">{swatches.rows.map((row,index)=><PaintButton key={`${row.hex}:${index}`} className={`design-color-picker-swatch${row.bordered?' is-bordered':''}${row.checker?' has-checker':''}`} title={row.hex} aria-label={`Solid color hex: ${row.hex}`} enabled={row.enabled} style={{'--swatch-color':row.color,backgroundColor:row.color} as CSSProperties} onClick={()=>callbacks.command({kind:'swatch',color:`#${row.hex}`,opacity:row.opacity})}/>)}</div></div>;
}
