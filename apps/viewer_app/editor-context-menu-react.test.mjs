import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {createEditorContextMenuReactAdapter,projectEditorContextMenuItems} from './viewer-app/context-menu-react-adapter.js';
import {figmaIconMarkup} from './viewer-app/figma-icon-markup.js';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/context-menu/store'; export {createAgentsWorkspaceStore} from './src/features/agents-workspace/store'; export * from './src/features/context-menu/policy'; export * from './src/features/context-menu/layout'; export {EditorContextMenu} from './src/components/organisms/EditorContextMenu'; export {EditorContextMenuIcon} from './src/components/atoms/EditorContextMenuIcon'; export {createElement} from 'react'; export {renderToStaticMarkup} from 'react-dom/server';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner:{js:`import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
const {visibleContextMenuAnchor,revealContextMenuItem,layoutEditorContextMenus,createAgentsWorkspaceStore,createEditorContextMenuStore,editorContextMenuStore,contextMenuRovingKey,editorContextMenuPosition,handleEditorContextMenuKeydown,shouldRestoreContextActionFocus,EditorContextMenu,EditorContextMenuIcon,createElement,renderToStaticMarkup}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const anchor={left:20,right:80,top:40,bottom:64,width:60,height:24};
const nativeItems=[{label:'Unavailable',action:'disabled',disabled:true},{type:'divider'},{label:'Copy/Paste as',action:'copy-paste-as',id:'node',submenu:true},{label:'Flatten',action:'flatten-selection',id:'node'},{label:'Locked',action:'lock',id:'node',active:true,icon:'lock',shortcut:['⌘','L']}];
function harness({store=createEditorContextMenuStore(),items=nativeItems}={}) {
 const context={scopeKey:'actor:document',pageId:'page',ownerKey:'node:revision-1',available:true},calls=[];
 let validate=()=>true,execute=()=>true,resolve=command=>command.level===0?[{action:'copy-as-code',label:'Copy as code',submenu:true},{action:'select-context-layer',id:'child',label:'Child',hint:'literal'}]:[{action:'copy-css',id:'node',label:'CSS'},{action:'disabled-nested',label:'Unavailable',disabled:true},{action:'copy-swift',id:'node',label:'Swift'}],connected;
 const editorUi={connectEditorContextMenu(engine){connected=engine;store.getState().connect(engine);},openEditorContextMenu:value=>store.getState().open(value),closeEditorContextMenu:options=>store.getState().close(options?.restoreFocus===true),publishEditorContextMenu:()=>store.getState().publish(),isEditorContextMenuOpen:()=>store.getState().isOpen()};
 const adapter=createEditorContextMenuReactAdapter({getContext:()=>context,resolveChildren:(...args)=>{calls.push(['children',...args]);return resolve(...args);},validateItem:(...args)=>{calls.push(['validate',...args]);return validate(...args);},executeItem:(...args)=>{calls.push(['execute',...args]);return execute(...args);},onClosed:id=>calls.push(['closed',id]),focusCanvas:()=>calls.push(['canvas']),onError:error=>calls.push(['error',error]),editorUi});
 const open=(options={})=>adapter.openContextMenu(50,70,items,options);
 return {store,state:()=>store.getState(),context,calls,open,adapter,engine:()=>connected,setValidate:value=>validate=value,setExecute:value=>execute=value,setResolve:value=>resolve=value};
}
const executions=h=>h.calls.filter(call=>call[0]==='execute');
test('native projection transports only immutable literal menu metadata, explicit checks and reachable icon/class keys',()=>{
 const source={label:'<img src=x>',action:'copy',id:'node',node:{secret:'record'},html:'<script>x</script>',icon:'unsafe',shortcut:['⌘','C'],active:true,checked:false};const items=projectEditorContextMenuItems([source,{type:'divider'},null]);source.label='changed';source.shortcut.push('X');
 assert.equal(items.length,2);assert.equal(items[0].label,'<img src=x>');assert.equal(items[0].icon,'');assert.equal(items[0].checked,false);assert.deepEqual(items[0].shortcut,['⌘','C']);assert.equal('node' in items[0],false);assert.equal('html' in items[0],false);assert.ok(Object.isFrozen(items)&&Object.isFrozen(items[0])&&Object.isFrozen(items[0].shortcut));assert.equal(projectEditorContextMenuItems([{active:true}])[0].checked,undefined);
});
test('opening owns one root surface, defaults to menu focus and first-item focus skips disabled/divider rows',()=>{
 const h=harness();assert.equal(h.open(),true);assert.equal(h.state().surfaces.length,1);assert.equal(h.state().focus.key,'');h.open({focusFirstItem:true});assert.equal(h.state().focus.key,'root:2');assert.equal(h.state().surfaces[0].focusKey,'root:2');assert.equal(h.calls.filter(call=>call[0]==='closed').length,0,'Replacing native request cannot clear new candidate state');
 h.context.available=false;h.adapter.publishContextMenu();assert.equal(h.state().request,null);assert.equal(h.calls.filter(call=>call[0]==='closed').length,1);
});
test('real hover/focus branches resolve immediately, retain the current child and close sibling descendants',()=>{
 const h=harness();h.open();h.state().highlight(0,'root:2',anchor);assert.equal(h.state().surfaces.length,2);assert.equal(h.state().surfaces[1].parentKey,'root:2');const child=h.state().surfaces[1];h.state().highlight(0,'root:2',anchor);assert.equal(h.state().surfaces[1],child);assert.equal(h.calls.filter(call=>call[0]==='children').length,1);
 h.state().enter(1,child.items[0].key,anchor,true);assert.equal(h.state().surfaces.length,3);assert.equal(h.state().focus.level,2);assert.equal(h.state().focus.key,h.state().surfaces[2].items[0].key);h.state().highlight(0,'root:3',anchor);assert.equal(h.state().surfaces.length,1);
 h.state().highlight(0,'root:0',anchor);assert.equal(h.state().surfaces.length,1);assert.equal(executions(h).length,0);
});
test('keyboard navigation skips disabled and separators, wraps at both ends and gives each surface one roving owner',()=>{
 const h=harness();h.open();h.state().move(0,'ArrowDown');assert.equal(h.state().focus.key,'root:2');h.state().move(0,'ArrowUp');assert.equal(h.state().focus.key,'root:4');h.state().move(0,'Home');assert.equal(h.state().focus.key,'root:2');h.state().move(0,'End');assert.equal(h.state().focus.key,'root:4');assert.equal(contextMenuRovingKey(projectEditorContextMenuItems([{disabled:true}]),'','Home'),'');
 h.state().enter(0,'root:2',anchor,true);h.state().enter(1,h.state().surfaces[1].items[0].key,anchor,true);h.state().move(2,'End');assert.equal(h.state().focus.key,h.state().surfaces[2].items[2].key);h.state().move(2,'ArrowDown');assert.equal(h.state().focus.key,h.state().surfaces[2].items[0].key);
});
test('Escape preserves depth-specific behavior, ArrowLeft returns to trigger, Tab dismisses without preventing traversal',()=>{
 const h=harness();h.open();h.state().enter(0,'root:2',anchor,true);h.state().enter(1,h.state().surfaces[1].items[0].key,anchor,true);
 const dispatch=(key,level,submenu=false)=>{const calls=[];handleEditorContextMenuKeydown({key,preventDefault:()=>calls.push('prevent'),stopPropagation:()=>calls.push('stop')},level,submenu,{close:restore=>h.state().close(restore),back:container=>h.state().back(level,container),move:value=>h.state().move(level,value),enter:()=>calls.push('enter'),activate:()=>calls.push('activate')});return calls;};
 assert.deepEqual(dispatch('Escape',2),['stop','prevent']);assert.equal(h.state().surfaces.length,2);assert.equal(h.state().focus.level,1);assert.equal(h.state().focus.key,'');dispatch('ArrowLeft',1);assert.equal(h.state().surfaces.length,1);assert.equal(h.state().focus.key,'root:2');h.state().enter(0,'root:2',anchor,true);dispatch('Escape',1);assert.equal(h.state().request,null);assert.ok(h.state().restore);h.open();assert.deepEqual(dispatch('Tab',0),['stop']);assert.equal(h.state().request,null);assert.equal(h.state().restore,null);
});
test('menu Enter and Space own one activation without browser duplicate click or downstream shortcuts',()=>{
 for(const key of ['Enter',' '])for(const submenu of [false,true]){const calls=[];handleEditorContextMenuKeydown({key,preventDefault:()=>calls.push('prevent'),stopPropagation:()=>calls.push('stop')},0,submenu,{close(){},back(){},move(){},enter:()=>calls.push('enter'),activate:()=>calls.push('activate')});assert.deepEqual(calls,['stop','prevent',submenu?'enter':'activate']);}
 let intercepted=0;assert.equal(handleEditorContextMenuKeydown({key:'Enter',isComposing:true,preventDefault(){throw Error('Composition prevented');},stopPropagation:()=>intercepted++},0,false,{activate(){throw Error('Composition activated');}}),false);assert.equal(intercepted,1);
});
test('terminal action consumes visible UI before native reentry and invokes one scoped command',async()=>{
 const h=harness();h.open();h.setExecute((command,context)=>{assert.equal(h.state().request,null);assert.equal(context.isCurrent(),true);assert.equal(command.requestId,context.requestId);h.state().publish();return true;});const first=h.state().activate(0,'root:3',{shiftKey:true,altKey:false,ctrlKey:false,metaKey:false}),second=h.state().activate(0,'root:3');assert.equal(await first,true);assert.equal(await second,false);assert.equal(executions(h).length,1);assert.equal(executions(h)[0][1].modifiers.shiftKey,true);assert.equal(h.calls.filter(call=>call[0]==='closed').length,1);assert.ok(h.state().restore);
});
test('async completion cannot close or focus a newer menu, while native context can reject a stale continuation',async()=>{
 const h=harness();let finish,oldContext;h.setExecute((_,context)=>{oldContext=context;return new Promise(resolve=>finish=resolve);});h.open({returnFocusTarget:'canvas-application'});const pending=h.state().activate(0,'root:3');assert.equal(oldContext.isCurrent(),true);h.open();const current=h.state().request.id;assert.equal(oldContext.isCurrent(),false);finish(true);await pending;assert.equal(h.state().request.id,current);assert.equal(h.state().restore,null);assert.equal(h.calls.filter(call=>call[0]==='closed').length,1);
});
test('new selection/source scope, live disabled eligibility and forged payloads fail before native mutation',async()=>{
 const h=harness();h.open();const request=h.state().request,item=request.items[3],context={...request.scope,requestId:request.id,returnFocusTarget:'',isCurrent:()=>true};assert.equal(h.engine().execute({requestId:request.id,item:{...item,action:'delete-all'},level:0,path:[],modifiers:{}},context),false);assert.equal(executions(h).length,0);h.setValidate(()=>false);assert.equal(await h.state().activate(0,'root:3'),false);assert.equal(executions(h).length,0);
 h.setValidate(()=>true);h.open();h.context.ownerKey='replaced-source';assert.equal(await h.state().activate(0,'root:3'),false);assert.equal(h.state().request,null);assert.equal(executions(h).length,0);
});
test('late child resolution cannot overwrite a newly opened request or transmit a forged ancestry',()=>{
 const h=harness();h.open();h.setResolve(()=>{h.open();return [{label:'Old result',action:'old'}];});assert.equal(h.state().enter(0,'root:2',anchor),false);assert.equal(h.state().surfaces.length,1);assert.ok(!h.state().surfaces[0].items.some(item=>item.label==='Old result'));
 const request=h.state().request;assert.deepEqual(h.engine().children({requestId:request.id,item:request.items[2],level:1,path:[],modifiers:{}},request.scope),[]);
});
test('focus tickets respect newer controls and restore canvas/trigger only for the requesting document',async()=>{
 const body={},origin={},other={};let active=origin;const h=harness({store:createEditorContextMenuStore({focusEnvironment:()=>({activeElement:active,body})})});h.open();let sequence=h.state().focus.sequence;assert.equal(h.state().canApplyFocus(sequence),true);active=other;assert.equal(h.state().canApplyFocus(sequence),false);h.state().consumeFocus(sequence);assert.equal(h.state().isFocusCurrent(sequence),false);
 active=origin;h.open({returnFocusTarget:'canvas-application'});h.state().close(true);sequence=h.state().restore.sequence;active=other;assert.equal(h.state().applyRestore(sequence),false);assert.equal(h.calls.some(call=>call[0]==='canvas'),false);
 active=body;h.open({returnFocusTarget:'canvas-application'});await h.state().activate(0,'root:3');assert.equal(h.state().applyRestore(h.state().restore.sequence),true);assert.equal(h.calls.filter(call=>call[0]==='canvas').length,1);
 h.open({returnFocusTarget:'canvas-application'});h.state().close(true);sequence=h.state().restore.sequence;h.context.pageId='other-page';assert.equal(h.state().applyRestore(sequence),false);assert.equal(h.calls.filter(call=>call[0]==='canvas').length,1);
 assert.equal(shouldRestoreContextActionFocus('edit-inspector-object',0,'canvas-application'),false);assert.equal(shouldRestoreContextActionFocus('select-context-layer',1,''),true);assert.equal(shouldRestoreContextActionFocus('copy-css',2,'canvas-application'),false);
});
test('root, tall-left and nested menu positions preserve existing viewport clamping geometry',()=>{
 const base={level:0,point:{x:900,y:700},width:200,height:300,viewportWidth:1000,viewportHeight:800};assert.deepEqual(editorContextMenuPosition(base),{x:788,y:488});assert.deepEqual(editorContextMenuPosition({...base,edgeInset:4}),{x:796,y:496});assert.deepEqual(editorContextMenuPosition({...base,point:{x:100,y:500},height:680}),{x:110,y:108});assert.deepEqual(editorContextMenuPosition({...base,level:1,anchor}),{x:92,y:32});assert.deepEqual(editorContextMenuPosition({...base,level:2,anchor:{...anchor,right:990,left:950}}),{x:788,y:32});
});
test('actual React surfaces preserve literal labels, checks, shortcuts, disabled and nested menu accessibility',()=>{
 const h=harness({store:editorContextMenuStore,items:[{action:'root',id:'<node>',label:'<script>unsafe</script>',submenu:true,icon:'lock',shortcut:['⌘','L'],ariaLabel:'safe',ariaKeyshortcuts:'Meta+L'},{type:'divider'},{action:'delete',label:'Delete',danger:true,disabled:true},{action:'check',label:'Checked',checked:false,role:'menuitemcheckbox'}]});h.open({surfaceClass:'context-menu--inspector-text-actions',focusFirstItem:true});h.state().enter(0,'root:0',anchor,true);editorContextMenuStore.getInitialState=editorContextMenuStore.getState;
 const html=renderToStaticMarkup(createElement(EditorContextMenu));assert.equal((html.match(/id="context-menu"/g)||[]).length,1);assert.equal((html.match(/id="context-submenu"/g)||[]).length,1);assert.equal((html.match(/id="context-nested-submenu"/g)||[]).length,1);assert.equal((html.match(/class="context-menu-scroll"/g)||[]).length,2,'Only open surfaces own a native scroll carrier');assert.match(html,/context-menu--inspector-text-actions/);assert.match(html,/&lt;script&gt;unsafe&lt;\/script&gt;/);assert.ok(!html.includes('<script>'));assert.match(html,/aria-expanded="true"/);assert.match(html,/aria-checked="false"/);assert.match(html,/class="is-danger"[^>]+aria-disabled="true"/);assert.match(html,/context-menu-shortcut-key">⌘L</);assert.match(html,/role="separator"/);assert.match(html,/data-context-id="&lt;node&gt;"/);h.state().disconnect();
});
test('all thirteen static React menu icons preserve native SVG geometry exactly',()=>{
 for(const name of ['lock','motionPosition','motionScale','motionRotation','motionOpacity','createSymbol','maskSelection','booleanUnion','booleanSubtract','booleanIntersect','booleanExclude','flatten','editObject'])assert.equal(renderToStaticMarkup(createElement(EditorContextMenuIcon,{name})),figmaIconMarkup(name),name);
});

test('explicit close cancels pending action restoration and unavailable editor cannot receive delayed focus',async()=>{
 const h=harness();let finish;h.setExecute(()=>new Promise(resolve=>finish=resolve));h.open({returnFocusTarget:'canvas-application'});const pending=h.state().activate(0,'root:3');h.adapter.closeContextMenu();finish(true);await pending;assert.equal(h.state().restore,null);
 h.open({returnFocusTarget:'canvas-application'});h.state().close(true);const ticket=h.state().restore.sequence;h.context.available=false;assert.equal(h.state().applyRestore(ticket),false);assert.equal(h.calls.some(call=>call[0]==='canvas'),false);
});
test('native eligibility reentry cannot resolve or execute the old request against a new request ledger',async()=>{
 const h=harness();h.open();h.setValidate(()=>{h.open();return true;});assert.equal(h.state().enter(0,'root:2',anchor),false);assert.equal(h.calls.some(call=>call[0]==='children'),false);assert.equal(await h.state().activate(0,'root:3'),false);assert.equal(executions(h).length,0);assert.ok(h.state().request);
});
test('native action rejection reports through its error boundary without leaking an unhandled promise or closing new menus',async()=>{
 const h=harness(),failure=new Error('Native action failed');h.setExecute(()=>Promise.reject(failure));h.open();assert.equal(await h.state().activate(0,'root:3'),false);assert.equal(h.calls.find(call=>call[0]==='error')[1],failure);assert.equal(h.state().request,null);assert.equal(h.state().restore,null);
});

test('ArrowLeft return focus does not reopen a dismissed branch; subsequent real focus or hover still does',()=>{
 const h=harness();h.open();h.state().enter(0,'root:2',anchor,true);h.state().back(1);const ticket=h.state().focus;h.state().focusItem(0,'root:2',anchor);assert.equal(h.state().surfaces.length,1);assert.equal(h.state().surfaces[0].focusKey,'root:2');h.state().consumeFocus(ticket.sequence);h.state().focusItem(0,'root:2',anchor);assert.equal(h.state().surfaces.length,2);h.state().back(1);h.state().highlight(0,'root:2',anchor);assert.equal(h.state().surfaces.length,2);
});

test('Send to Make hands focus to the actual Agents store without queuing a competing canvas restoration',async()=>{
 const body={},trigger={},input={};let active=trigger,generations=0;const focusEnvironment=()=>({activeElement:active,body});
 const agents=createAgentsWorkspaceStore({focusEnvironment}),source={nodeId:'node',name:'Frame',nodeType:'FRAME',version:'source-v1'};
 agents.getState().connect({context:()=>({scopeKey:'actor:document',pageId:'page',available:true,sidebarActive:false,editable:true}),makeSource:()=>source,generateMake:()=>{generations++;return '<html>Native generated project</html>';},focusCanvas(){throw Error('Make launch must not focus canvas');}});
 const h=harness({store:createEditorContextMenuStore({focusEnvironment}),items:[{action:'send-to-figma-make',id:'node',label:'Send to Figmig Make'}]});
 h.setExecute(()=>agents.getState().openMake(source));h.open({returnFocusTarget:'canvas-application'});
 assert.equal(await h.state().activate(0,'root:0'),true);assert.equal(h.state().request,null);assert.equal(h.state().restore,null,'Context closure cannot race the new dialog focus');
 assert.equal(agents.getState().make.open,true);assert.equal(generations,1);assert.equal(agents.getState().focus.target,'make-input');
 active=body;const sequence=agents.getState().focus.sequence;assert.equal(agents.getState().canApplyFocus(sequence),true);active=input;agents.getState().consumeFocus(sequence);
 assert.equal(h.calls.some(call=>call[0]==='canvas'),false);agents.getState().disconnect();
});

test('compact Inspector expanded trigger is independent of canvas restoration and retires on replacement/activation',async()=>{
 const attrs=new Map(),trigger={setAttribute:(name,value)=>attrs.set(name,value)},secondAttrs=new Map(),second={setAttribute:(name,value)=>secondAttrs.set(name,value)};
 const h=harness();h.open({expandedTriggerElement:trigger,returnFocusTarget:'canvas-application'});assert.equal(h.state().request.returnFocusElement,null);assert.equal(attrs.get('aria-expanded'),'true');
 h.state().close(true);assert.equal(attrs.get('aria-expanded'),'false');assert.equal(h.state().applyRestore(h.state().restore.sequence),true);assert.equal(h.calls.filter(call=>call[0]==='canvas').length,1);
 h.open({expandedTriggerElement:trigger,returnFocusTarget:'canvas-application'});h.open({expandedTriggerElement:second,returnFocusTarget:'canvas-application'});assert.equal(attrs.get('aria-expanded'),'false');assert.equal(secondAttrs.get('aria-expanded'),'true');
 await h.state().activate(0,'root:3');assert.equal(secondAttrs.get('aria-expanded'),'false');
 h.open({returnFocusElement:trigger});assert.equal(attrs.get('aria-expanded'),'true');h.state().close();assert.equal(attrs.get('aria-expanded'),'false');
});


test('late native failures cannot publish into a reopened, replaced, unavailable or disconnected owner',async()=>{
 for(const retire of [h=>h.open(),h=>{h.context.pageId='other';},h=>{h.context.scopeKey='other-actor';},h=>{h.context.ownerKey='replaced-source';},h=>{h.context.available=false;},h=>h.state().disconnect(),h=>h.adapter.closeContextMenu()]){
  const h=harness();let reject;h.setExecute(()=>new Promise((_,fail)=>reject=fail));h.open();const pending=h.state().activate(0,'root:3');retire(h);const request=h.state().request;
  reject(new Error('Retired operation failed'));assert.equal(await pending,false);assert.equal(h.calls.filter(call=>call[0]==='error').length,0);assert.equal(h.state().request,request);assert.equal(h.state().restore,null);
 }
});
test('synchronous native reentry followed by a throw preserves the new request without stale error publication',async()=>{
 const h=harness();h.setExecute(()=>{h.open();throw new Error('Previous handler failed');});h.open();assert.equal(await h.state().activate(0,'root:3'),false);assert.ok(h.state().request);assert.equal(h.calls.filter(call=>call[0]==='error').length,0);assert.equal(h.calls.filter(call=>call[0]==='closed').length,0,'Old request cleanup cannot consume the replacement ledger');
});
const box=(left,top,width,height)=>({left,top,right:left+width,bottom:top+height,width,height});
function menuGeometry(h){
 const size=[{width:180,height:120},{width:160,height:100},{width:140,height:80}],offsets=[50,30],elements=size.map(({width,height})=>({style:{left:'0px',top:'0px'},getBoundingClientRect(){return box(parseFloat(this.style.left),parseFloat(this.style.top),width,height);}}));
 for(let level=0;level<2;level++){
  const parent=elements[level],carrier={getBoundingClientRect:()=>parent.getBoundingClientRect()},trigger={dataset:{editorContextKey:h.state().surfaces[level+1].parentKey},closest:()=>carrier,getBoundingClientRect:()=>{const parentBox=parent.getBoundingClientRect();return box(parentBox.left+5,parentBox.top+offsets[level],150,24);}};
  parent.querySelectorAll=()=>[trigger];
 }
 return {elements,offsets};
}
test('nested positioning measures moved parents after viewport clamping and tracks real parent scrolling',()=>{
 const h=harness();h.open();h.state().enter(0,'root:2',anchor);h.state().enter(1,h.state().surfaces[1].items[0].key,anchor);const geometry=menuGeometry(h),retired=[];
 const layout=(width,height)=>layoutEditorContextMenus({request:{...h.state().request,x:700,y:500},surfaces:h.state().surfaces,elements:geometry.elements,viewportWidth:width,viewportHeight:height,isCurrent:()=>true,retireChildren:level=>retired.push(level)});
 layout(1000,800);assert.equal(geometry.elements[0].style.left,'700px');assert.equal(geometry.elements[1].style.left,'828px');assert.equal(geometry.elements[1].style.top,'542px');assert.equal(geometry.elements[2].style.top,'564px');
 layout(620,420);assert.equal(geometry.elements[0].style.left,'428px');assert.equal(geometry.elements[0].style.top,'288px');assert.equal(geometry.elements[1].style.left,'448px');assert.equal(geometry.elements[1].style.top,'308px');assert.equal(geometry.elements[2].style.top,'328px');
 geometry.offsets[0]=4;layout(1000,800);assert.equal(geometry.elements[1].style.top,'496px');assert.equal(geometry.elements[2].style.top,'518px');assert.deepEqual(retired,[]);
});
test('fully clipped submenu triggers retire only descendants and cancel their queued focus without stealing focus',()=>{
 const h=harness();h.open();h.state().enter(0,'root:2',anchor);h.state().enter(1,h.state().surfaces[1].items[0].key,anchor,true);const geometry=menuGeometry(h),root=h.state().surfaces[0],request=h.state().request;geometry.offsets[1]=120;
 layoutEditorContextMenus({request,surfaces:h.state().surfaces,elements:geometry.elements,viewportWidth:1000,viewportHeight:800,isCurrent:()=>true,retireChildren:level=>h.state().retireChildren(level)});
 assert.equal(h.state().surfaces.length,2);assert.equal(h.state().surfaces[0],root);assert.equal(h.state().surfaces[1].activeKey,'');assert.equal(h.state().focus,null);assert.equal(h.state().restore,null);assert.equal(h.state().request,request);assert.equal(h.calls.some(call=>call[0]==='closed'||call[0]==='canvas'),false);
 assert.deepEqual(visibleContextMenuAnchor(box(10,90,100,30),box(0,0,90,100)),box(10,90,80,10));assert.equal(visibleContextMenuAnchor(box(10,100,100,30),box(0,0,90,100)),null);
});
test('retired layout cannot move or dismiss a newer menu during geometry measurement',()=>{
 const h=harness();h.open();h.state().enter(0,'root:2',anchor);h.state().enter(1,h.state().surfaces[1].items[0].key,anchor);const geometry=menuGeometry(h);let current=true,retired=0;geometry.elements[0].getBoundingClientRect=()=>{current=false;return box(0,0,180,120);};
 layoutEditorContextMenus({request:h.state().request,surfaces:h.state().surfaces,elements:geometry.elements,viewportWidth:1000,viewportHeight:800,isCurrent:()=>current,retireChildren:()=>retired++});
 assert.deepEqual(geometry.elements.map(element=>element.style),Array.from({length:3},()=>({left:'0px',top:'0px'})));assert.equal(retired,0);
});
test('keyboard reveal scrolls only the current menu carrier in either direction and leaves visible rows unchanged',()=>{
 const carrier={scrollTop:40,getBoundingClientRect:()=>box(10,100,200,120)};let itemBox=box(10,240,180,24);const item={closest:selector=>{assert.equal(selector,'.context-menu-scroll');return carrier;},getBoundingClientRect:()=>itemBox,scrollIntoView(){throw Error('Must not scroll the editor page');}};
 assert.equal(revealContextMenuItem(item),true);assert.equal(carrier.scrollTop,84);itemBox=box(10,80,180,24);assert.equal(revealContextMenuItem(item),true);assert.equal(carrier.scrollTop,64);itemBox=box(10,105,180,24);assert.equal(revealContextMenuItem(item),false);assert.equal(carrier.scrollTop,64);itemBox=box(10,40,180,220);assert.equal(revealContextMenuItem(item),true);assert.equal(carrier.scrollTop,4);assert.equal(revealContextMenuItem({closest:()=>null}),false);
});
