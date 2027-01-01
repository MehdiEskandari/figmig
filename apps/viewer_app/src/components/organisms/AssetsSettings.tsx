import type { KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { assetsStore as store } from '../../features/assets/store';
export function AssetsSettings() {
  const localCount=useStore(store,state=>state.projection.localCount),variableCount=useStore(store,state=>state.projection.variableCount);
  function keyboard(event:KeyboardEvent<HTMLDivElement>){event.stopPropagation();if(event.key==='Escape'){event.preventDefault();store.getState().closeSettings(true);return;}if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();const buttons=[...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')],index=buttons.indexOf(document.activeElement as HTMLButtonElement),next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;buttons[next]?.focus();}}
  return <div className="assets-browser-popover" role="menu" aria-label="Libraries and settings" onKeyDown={keyboard}>{([
    ['local-components','Local components',localCount.toLocaleString('en-US')],['team-library','Team library','Off'],['variables','Variables',variableCount.toLocaleString('en-US')],
  ] as const).map(([action,label,count])=><button key={action} type="button" role="menuitem" data-assets-setting-action={action} onClick={event=>{event.stopPropagation();store.getState().setting(action);}}><span>{label}</span><span>{count}</span></button>)}</div>;
}
