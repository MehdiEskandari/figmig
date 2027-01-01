import type {ReactNode} from 'react';
import {useStore} from 'zustand';
import type {HeaderButton,HeaderControl} from '../../features/selection-header/types';
import {selectionHeaderStore as store} from '../../features/selection-header/store';
import {SelectionHeaderIcon} from '../atoms/SelectionHeaderIcon';
export function SelectionHeaderButton({button,children}:{button:HeaderButton;children?:ReactNode}) {
  const version=useStore(store,state=>state.version),pending=useStore(store,state=>state.pending),menu=useStore(store,state=>state.menu?.kind);
  const unsupported=!button.command&&!button.menu;
  const expanded=button.menu?menu===button.menu:button.expanded;
  const action=button.command?.kind==='action'?button.command.action:button.command?.kind==='boolean'?'apply-boolean-operation':undefined;
  const menuId=button.menu|| (button.command?.kind==='menu'?button.command.menu:undefined);
  const label=button.className==='design-header-mask-toggle'
    ?<><span className="design-header-mask-toggle-label">{button.label}</span><span className="design-header-mask-toggle-icon" aria-hidden="true"><SelectionHeaderIcon name={button.icon}/></span></>
    :button.className==='design-text-header-link'
      ?<>{button.showLabel&&<span className="design-text-header-link-label">{button.label}</span>}<span aria-hidden="true"><SelectionHeaderIcon name={button.icon}/></span></>
      :<SelectionHeaderIcon name={button.icon}/>;
  return <button id={button.id} className={`${button.className}${expanded||button.pressed?' is-open':''}`} type="button" title={button.title||undefined} aria-label={button.label}
    role={button.role||(button.checked===undefined?undefined:'checkbox')} aria-checked={button.checked} aria-pressed={button.pressed} aria-haspopup={button.popup} aria-expanded={expanded}
    disabled={unsupported} aria-controls={button.menu&&expanded?`design-select-menu-${button.menu}`:undefined}
    aria-disabled={unsupported||!button.enabled||pending?true:undefined} data-design-action={action} data-design-menu-trigger={menuId}
    data-design-value={button.command?.kind==='boolean'?button.command.operation:button.value} data-design-mixed-state={button.mixed||undefined} data-testid={button.testId}
    onClick={event=>{event.preventDefault();event.stopPropagation();if(!button.enabled||pending)return;
      if(button.menu)store.getState().openMenu(button.menu,event.currentTarget,version);
      else if(button.command)void store.getState().run(button.command,version,event.currentTarget);}}>{children??label}</button>;
}
export function SelectionHeaderControl({control}:{control:HeaderControl}) {
  return control.kind==='group'?<span className={control.className} role="group" aria-label={control.label}>{control.children.map(child=><SelectionHeaderControl key={child.key} control={child}/>)}</span>
    :<SelectionHeaderButton button={control}/>;
}
