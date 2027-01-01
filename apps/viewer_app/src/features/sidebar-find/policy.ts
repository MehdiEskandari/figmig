export const FIND_WINDOW_SIZE = 24;
export type FindDirection = 'previous' | 'next' | 'previousPage' | 'nextPage';

export function sidebarFindKeyboardAction(key:string,count:number) {
  if(key==='Escape')return 'close';
  if(!count)return 'native';
  if(key==='ArrowUp')return 'previous';
  if(key==='ArrowDown')return 'next';
  if(key==='Enter')return 'activate';
  if(count > FIND_WINDOW_SIZE && key==='PageUp')return 'previousPage';
  if(count > FIND_WINDOW_SIZE && key==='PageDown')return 'nextPage';
  return 'native';
}
export function sidebarFindRovingIndex(count:number,index:number,direction:FindDirection) {
  if(!count)return 0;
  const current=Number.isInteger(index)&&index>=0&&index<count?index:0;
  const start = Math.floor(current / FIND_WINDOW_SIZE) * FIND_WINDOW_SIZE;
  if (direction === 'previousPage') return Math.max(0, start - FIND_WINDOW_SIZE);
  if (direction === 'nextPage') return start + FIND_WINDOW_SIZE < count ? start + FIND_WINDOW_SIZE : current;
  return (current+(direction==='previous'?-1:1)+count)%count;
}

// Hiding Find can blur its input to body. That automatic blur permits return
// focus, but a new focus owner between Close and the frame supersedes it.
export function scheduleSidebarFindFocusReturn<T>({ origin, active, idle, current, restore, schedule, cancel }: {
  origin:T|null;active:()=>T|null;idle:()=>T|null;current:()=>boolean;restore:()=>void;
  schedule:(callback:()=>void)=>number;cancel:(frame:number)=>void;
}) {
  const frame=schedule(()=>{
    if(!current())return;
    const next=active();
    if(next!==origin&&next!==idle())return;
    restore();
  });
  return ()=>cancel(frame);
}

// Scroll only the result list. scrollIntoView can move the canvas host too.
export function revealFindOption(list: HTMLElement, index: number) {
  const row = list.querySelector<HTMLElement>(`[data-sidebar-find-index="${index}"]`);
  if (!row) return;
  const { top, bottom } = row.getBoundingClientRect();
  const start = list.getBoundingClientRect().top + list.clientTop;
  const end = start + list.clientHeight;
  if (top < start) list.scrollTop += top - start;
  else if (bottom > end) list.scrollTop += bottom - end;
}
