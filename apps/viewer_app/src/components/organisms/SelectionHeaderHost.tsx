import {useEffect,useLayoutEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import {useStore} from 'zustand';
import {selectionHeaderStore as store} from '../../features/selection-header/store';
import type {HeaderBooleanOperation,HeaderButton,SelectionHeaderCommand} from '../../features/selection-header/types';
import {SelectionHeaderIcon} from '../atoms/SelectionHeaderIcon';
import {SelectionHeaderButton,SelectionHeaderControl} from '../molecules/SelectionHeaderControl';
interface MenuOption {value:string;label:string;icon:string;shortcut:string;keyShortcut:string;command:SelectionHeaderCommand}
const booleanMenu:readonly (readonly [HeaderBooleanOperation|'FLATTEN',string,string,string])[]=[['UNION','Union','⌥⇧U','U'],['SUBTRACT','Subtract','⌥⇧S','S'],['INTERSECT','Intersect','⌥⇧I','I'],['EXCLUDE','Exclude','⌥⇧E','E'],['FLATTEN','Flatten','⌥⇧F','F']];

function BooleanPanel() {
  const panel=useStore(store,state=>state.snapshot?.boolean),open=useStore(store,state=>state.booleanOpen),version=useStore(store,state=>state.version);
  const editable=useStore(store,state=>state.context.editable),pending=useStore(store,state=>state.pending);
  if(!panel)return null;
  return <section className="design-section" data-design-section="booleanOperation" data-open={open}>
    <div className="design-section-toggle"><button className="design-section-toggle-button" type="button" data-action="toggle-design-section" data-section-id="booleanOperation" aria-expanded={open} aria-controls={panel.bodyId}
      onClick={event=>{event.stopPropagation();store.getState().toggleBoolean();}}><span className="design-section-leading-caret" aria-hidden="true"><SelectionHeaderIcon name="caretDown"/></span>
      <span className="design-section-heading"><span className="design-section-kicker">Operation</span><span className="design-section-title">Boolean group</span></span></button><span className="design-section-trailing"/></div>
    <div className="design-section-body" id={panel.bodyId}>
      <div className="design-field"><span className="design-label">Operation</span><div className="design-input"><strong>{panel.label}</strong><span>{panel.children} children</span></div></div>
      <div className="design-segment">{panel.options.map(option=><button key={option.value} className={option.value===panel.value?'is-active':''} type="button" aria-pressed={option.value===panel.value} aria-disabled={!editable||pending}
        data-design-action="set-boolean-operation" data-design-value={option.value} onClick={event=>{event.stopPropagation();if(editable&&!pending)void store.getState().run({kind:'boolean',operation:option.value,set:true},version,event.currentTarget);}}>{option.label}</button>)}</div>
      <button className="design-outline-button design-outline-button--full" type="button" data-design-action="release-boolean-operation" aria-disabled={!editable||pending}
        onClick={event=>{event.stopPropagation();if(editable&&!pending)void store.getState().run({kind:'boolean-release'},version,event.currentTarget);}}>Release boolean group</button>
      <p className="design-note">Boolean groups stay non-destructive, so their child geometry remains editable. Flatten creates one vector result.</p>
    </div>
  </section>;
}
function HeaderMenus({portal}:{portal:HTMLElement|null|undefined}) {
  const menu=useStore(store,state=>state.menu),snapshot=useStore(store,state=>state.snapshot),version=useStore(store,state=>state.version);
  const editable=useStore(store,state=>state.context.editable),pending=useStore(store,state=>state.pending),root=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!menu)return;
    const outside=(event:PointerEvent)=>{if(event.target instanceof Node&&!root.current?.contains(event.target)&&!menu.origin.contains(event.target))store.getState().closeMenu();};
    const geometry=()=>store.getState().closeMenu();
    document.addEventListener('pointerdown',outside,true);window.addEventListener('resize',geometry);
    return()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('resize',geometry);};
  },[menu?.sequence]);
  useLayoutEffect(()=>{
    if(!menu)return;
    const frame=requestAnimationFrame(()=>{
      const state=store.getState(),panel=root.current;
      if(!panel||!state.menuCurrent(menu.sequence))return;
      if(document.activeElement!==menu.origin&&!panel.contains(document.activeElement))return;
      const target=menu.index<0?panel:panel.querySelector<HTMLElement>(`[data-header-menu-row="${menu.index}"]`);
      if(target&&state.menuCurrent(menu.sequence))target.focus({preventScroll:true});
    });return()=>cancelAnimationFrame(frame);
  },[menu?.sequence,menu?.index]);
  if(!menu||!snapshot||!portal)return null;
  const mask=menu.kind==='mask-type';
  const options:MenuOption[]=mask?(snapshot.mask?.options||[]).map<MenuOption>(option=>({value:option.value,label:option.label,icon:'',shortcut:'',keyShortcut:'',command:{kind:'mask-type',value:option.value}}))
    :booleanMenu.map<MenuOption>(([value,label,shortcut,key])=>({value,label,shortcut,keyShortcut:`Alt+Shift+${key}`,icon:value==='FLATTEN'?'flatten':`boolean-${value.toLowerCase()}`,
      command:value==='FLATTEN'?{kind:'flatten'}:{kind:'boolean',operation:value}}));
  const choose=(index:number)=>{if(!editable||pending||!store.getState().menuCurrent(menu.sequence))return;const command=options[index]?.command;if(command)void store.getState().run(command,version);};
  return createPortal(<div ref={root} className={`design-flyout-popover design-select-menu-popover ${mask?'design-mask-type-menu':'design-boolean-operations-menu'}`}
    data-inspector-header-menu="react" id={`design-select-menu-${menu.kind}`} data-design-menu-popover={menu.kind} tabIndex={mask?-1:0}
    role={mask?'listbox':undefined} aria-label={mask?'Mask':undefined} style={{left:menu.layout.left,top:menu.layout.top,width:menu.layout.width}}
    onPointerDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()} onKeyDown={event=>{
      if(!store.getState().menuCurrent(menu.sequence))return;
      if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
        event.preventDefault();event.stopPropagation();const next=event.key==='Home'?0:event.key==='End'?options.length-1:menu.index<0?(event.key==='ArrowUp'?options.length-1:0):Math.max(0,Math.min(options.length-1,menu.index+(event.key==='ArrowDown'?1:-1)));
        store.getState().roving(next);
      }else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();store.getState().closeMenu(true);}
      else if((event.key==='Enter'||event.key===' ')&&menu.index>=0){event.preventDefault();event.stopPropagation();choose(menu.index);}
    }}>
    <div className="design-select-menu-list" role={mask?undefined:'menu'} aria-label={mask?undefined:'Boolean operations'}>{options.map((option,index)=>{
      const active=mask&&snapshot.mask?.value===option.value;
      const content=<>{!mask&&<span className="design-select-menu-option-icon"><SelectionHeaderIcon name={option.icon!}/></span>}
        {mask&&<span className="design-select-menu-option-check">{active&&<SelectionHeaderIcon name="checkSmall"/>}</span>}
        <span className="design-select-menu-option-label">{option.label}</span>{option.shortcut&&<span className="design-select-menu-option-shortcut" aria-hidden="true">{option.shortcut}</span>}</>;
      return <button key={option.value} className={`design-select-menu-option${mask?' check-start':' has-icon has-shortcut no-check'}${active?' is-active':''}${menu.index===index?' is-menu-focused':''}`} type="button"
        role={mask?'option':'menuitem'} aria-selected={mask?active:undefined} aria-disabled={!editable||pending} aria-keyshortcuts={option.keyShortcut||undefined} tabIndex={menu.index===index?0:-1}
        data-header-menu-row={index} data-design-menu-option="true" data-design-action={mask?'set-mask-type':option.value==='FLATTEN'?'flatten-selection':'apply-boolean-operation'} data-design-value={option.value}
        onClick={event=>{event.stopPropagation();choose(index);}}>{mask?content:<span className="design-select-menu-option-content">{content}</span>}</button>;
    })}</div>
  </div>,portal);
}
export function SelectionHeaderHost({portal}:{portal?:HTMLElement|null}) {
  const header=useStore(store,state=>state.snapshot?.header),active=useStore(store,state=>state.context.headerActive);
  const text=header?.section==='text'||header?.section==='connector';
  const heading=header?.titleMenu?<SelectionHeaderButton button={header.titleMenu}><span className="design-section-title">{header.title}</span><span aria-hidden="true"><SelectionHeaderIcon name="caretDown"/></span></SelectionHeaderButton>
    :<span className={header?.subtitle?'design-component-header-copy':'design-component-header-title-shell'}>{header?.subtitle?<><span className="design-component-header-title-shell"><h1 className={header.titleClass}>{header.title}</h1></span><span className="design-component-header-subtitle">{header.subtitle}</span></>:<h1 className={header?.titleClass}>{header?.title}</h1>}</span>;
  return <div data-inspector-selection-header="react" style={{display:'contents'}} onClick={event=>event.stopPropagation()}>
    {active&&header&&(header.generic?<section className="design-top-card"><div className="design-top-row">
      <SelectionHeaderButton button={header.titleMenu!}><span className="design-node-pill-main"><span className="design-node-pill-type-icon"><SelectionHeaderIcon name={header.generic.icon}/></span><span>{header.generic.label}</span></span><span className="design-node-pill-caret"><SelectionHeaderIcon name="caretDown"/></span></SelectionHeaderButton>
      <div className="design-icon-row">{header.controls.map(control=><SelectionHeaderControl key={control.key} control={control}/>)}</div></div>
      <div className="design-selection-caption">{header.generic.caption}</div>
    </section>:<><section className={header.className} data-design-section={header.section} data-design-primitive-type={header.primitiveType} data-design-mixed-selection-header={header.mixed==='selection'||undefined} data-design-mixed-text-header={header.mixed==='text'||undefined}>
      <div className={header.rowClass}>{text||header.titleHeading?<h1 className="design-section-heading"><span className={header.titleClass}>{header.title}</span></h1>:<span className={header.headingClass}>{heading}</span>}
        <div className={text?'design-text-header-actions':'design-frame-header-actions'}>{header.controls.map(control=><SelectionHeaderControl key={control.key} control={control}/>)}</div>
      </div>
      {header.variable&&<div className="design-component-prop-row design-text-content-row"><span className="design-label design-text-content-label">Content</span>
        <SelectionHeaderButton button={header.variable.open}><span className="design-text-bound-variable-icon" aria-hidden="true"><SelectionHeaderIcon name="variableString"/></span><span className="design-text-bound-variable-label-frame"><span className="design-text-bound-variable-label" title={header.variable.name}>{header.variable.name}</span></span></SelectionHeaderButton>
        <span className="design-component-header-actions"><SelectionHeaderButton button={header.variable.detach}/></span></div>}
      {header.maskRow&&<div className="design-header-mask-toggle-row"><SelectionHeaderButton button={header.maskRow}/></div>}
      {header.hint&&<div className="design-vector-edit-hint">{header.hint}</div>}
    </section><BooleanPanel/></>)}
    <HeaderMenus portal={portal}/>
  </div>;
}
export function InspectorMaskHost() {
  const mask=useStore(store,state=>state.snapshot?.mask),active=useStore(store,state=>state.context.maskActive);
  if(!active||!mask)return null;
  const control:HeaderButton={kind:'button',key:'mask-type',icon:'caretDown',label:'Mask',title:'',className:'design-mask-type-trigger',enabled:true,menu:'mask-type',popup:'listbox',role:'combobox',id:'design-mask-type-trigger'};
  return <section className="design-section design-mask-section" data-design-section="mask" data-inspector-mask="react"><div className="design-mask-section-header"><h2>Mask</h2></div>
    <div className="design-mask-control-row"><label className="inspector-visually-hidden" htmlFor="design-mask-type-trigger">Mask</label>
      <SelectionHeaderButton button={control}><span>{mask.label}</span><SelectionHeaderIcon name="caretDown"/></SelectionHeaderButton></div>
  </section>;
}
