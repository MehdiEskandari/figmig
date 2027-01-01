import {TOOL_GROUPS} from '../../features/quick-toolbar/catalog';
import {quickToolbarStore as store} from '../../features/quick-toolbar/store';
import type {QuickToolbarSnapshot,ToolbarMenu} from '../../features/quick-toolbar/types';
import {QuickToolbarIcon,type QuickToolbarIconName} from '../atoms/QuickToolbarIcon';
const titles={move:'Move tools',frame:'Region tools',shape:'Shape tools',pen:'Creation tools',text:'Type tools'};
export const toolbarButtonClass='quick-tool toolbelt_button--topLevelButtonNew--KhQeE toolbelt_button--topLevelButtonPrimaryPadding--iBHjf';
export function QuickToolbarToolGroup({group,snapshot,menu}:{group:(typeof TOOL_GROUPS)[number];snapshot:QuickToolbarSnapshot;menu:ToolbarMenu}) {
 const selected=group.items.find(item=>item.id===snapshot.groups[group.key])||group.items[0],expanded=menu===group.menu,active=!(snapshot.vector.visible&&!snapshot.vector.coexist)&&snapshot.activeTool===group.key;
 // The generic Move command resets the subtool. Reuse the menu's group command
 // so Hand and Scale re-enter their native sessions when the primary button is clicked.
 const activatePrimary = () => {
   if (group.key === 'move' && selected.id !== 'move') {
     void store.getState().dispatch({ kind: 'group', group: 'move', value: selected.id });
   } else {
     void store.getState().dispatch({ kind: 'tool', tool: group.key });
   }
 };
 return <div className="quick-tool-group tool_group--toolGroup--dSfxx" role="group" aria-label={selected.label} data-toolbar-group={group.key}>
  <button className={`${toolbarButtonClass}${active?' toolbelt_button--selectedButton--ebyl7':''}`} type="button" data-quick-tool={group.key} data-toolbar-primary={group.key} aria-label={selected.label} aria-pressed={active} title={selected.shortcut?`${selected.label} (${selected.shortcut})`:selected.label} onClick={activatePrimary}>
   <span className="quick-tool-icon-slot" data-toolbar-icon-slot={group.key} aria-hidden="true"><QuickToolbarIcon name={selected.icon}/></span><span className="quick-tool-label">{selected.label}</span><span className="quick-tool-key">{selected.shortcut}</span>
  </button>
  <button id={group.key==='shape'?'quick-shape-toggle':undefined} className={`quick-tool tool_group--flyoutChevron--2HxuG${expanded?' tool_group--flyoutChevronSelected--fcdE-':''}`} type="button" data-quick-toolbar-action="toggle-menu" data-toolbar-toggle="true" data-toolbar-menu-name={group.menu} aria-label={titles[group.key]} aria-haspopup="menu" aria-expanded={expanded} title={titles[group.key]} onClick={()=>store.getState().openMenu(group.menu)} onKeyDown={event=>{if(event.key==='ArrowDown'){event.preventDefault();event.stopPropagation();store.getState().openMenu(group.menu,{toggle:false,focus:true});}}}><span aria-hidden="true"><QuickToolbarIcon name="chevron"/></span></button>
  <div className={`quick-toolbar-menu-panel${group.key==='text'?' quick-toolbar-menu-panel--type':''}`} id={group.key==='shape'?'quick-shape-menu':undefined} data-toolbar-menu={group.menu} hidden={!expanded} onKeyDown={event=>{event.stopPropagation();if(event.nativeEvent.isComposing)return;if(event.key==='Escape'){event.preventDefault();store.getState().closeMenus({restore:true});}else if(event.key==='Tab')store.getState().closeMenus();else if(['ArrowUp','ArrowDown','Home','End'].includes(event.key)){event.preventDefault();store.getState().moveGroup(group.menu,event.key,(event.target as HTMLElement).closest<HTMLElement>('[data-toolbar-item-value]')?.dataset.toolbarItemValue);}}}>
   <div className="quick-toolbar-menu-list" role="menu" aria-orientation="vertical" aria-label={titles[group.key]}><ul className="menu__group__KwU4I" role="group" aria-labelledby={`quick-toolbar-menu-title-${group.key}`}>
    <li id={`quick-toolbar-menu-title-${group.key}`} role="none" className={`quick-toolbar-menu-heading${group.key==='text'?' quick-toolbar-menu-heading--sr-only':''}`}>{titles[group.key]}</li>
    {group.items.map(item=><li key={item.id} role="menuitemradio" aria-checked={item.id===selected.id} tabIndex={-1} className="menu__item__Tl2MO menu__selectItem__I9GzL" data-toolbar-group-item={group.key} data-toolbar-item-value={item.id} onClick={()=>void store.getState().dispatch({kind:'group',group:group.key,value:item.id})} onKeyDown={event=>{if(!event.nativeEvent.isComposing&&(event.key==='Enter'||event.key===' ')){event.preventDefault();event.stopPropagation();void store.getState().dispatch({kind:'group',group:group.key,value:item.id});}}}>
     <span className="menu__itemText__qcxtq menu__selectItemText__m9o3C"><QuickToolbarIcon name="check"/><span className="menu__lead__EftIO"><QuickToolbarIcon name={`menu-${group.key}-${item.id}` as QuickToolbarIconName}/></span><div>{item.label}<div className="menu__subText__0OMd9"/></div>{item.shortcut&&<span className="menu__trail__fEaqN"><div className="menu__subText__0OMd9" aria-hidden="true">{item.shortcut}</div></span>}</span>
    </li>)}
   </ul></div>
  </div>
 </div>;
}
