export function sidebarFindKeyboardAction(key:string,count:number) {
  if(key==='Escape')return 'close';
  if(!count)return 'native';
  if(key==='ArrowUp')return 'previous';
  if(key==='ArrowDown')return 'next';
  if(key==='Enter')return 'activate';
  return 'native';
}
export function sidebarFindRovingIndex(count:number,index:number,direction:'previous'|'next') {
  if(!count)return 0;
  const current=Number.isInteger(index)&&index>=0&&index<count?index:0;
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
