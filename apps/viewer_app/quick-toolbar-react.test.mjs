import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {createQuickToolbarReactAdapter,projectQuickToolbarPresentation} from './viewer-app/quick-toolbar-react-adapter.js';
import {TOOLBAR_GROUP_CONFIG} from './viewer-app/toolbar-data.js';
import {createDrawPresetsData} from './viewer-app/draw-presets-data.js';
import {IMAGE_TOOLBAR_CROP_PRESETS} from './viewer-app/image-toolbar-presets.js';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/quick-toolbar/store'; export * from './src/features/quick-toolbar/policy'; export * from './src/features/quick-toolbar/catalog'; export * from './src/features/quick-toolbar/menu-keyboard'; export * from './src/components/organisms/QuickToolbar'; export {QuickToolbarToolGroup} from './src/components/molecules/QuickToolbarToolGroup'; export {SidebarToolItems} from './src/components/molecules/SidebarTools'; export * from './src/components/atoms/QuickToolbarIcon'; export {createElement} from 'react'; export {renderToStaticMarkup} from 'react-dom/server';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner:{js:`import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
const {handleToolbarCropKeydown,handleToolbarActionsKeydown,handleToolbarPresetKeydown,createQuickToolbarStore,quickToolbarStore,toolbarCommandAllowed,visibleQuickActions,toolbarRovingIndex,stopToolbarButtonActivation,TOOL_GROUPS,QUICK_ACTIONS,CROP_PRESETS,DRAW_PRESETS,QuickToolbar,QuickToolbarToolGroup,SidebarToolItems,QuickToolbarIcon,createElement,renderToStaticMarkup}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function harness({store=createQuickToolbarStore(),value={}}={}) {
 const context={scopeKey:'actor:doc',pageId:'page',ownerKey:'selection:1',available:true};let presentation={activeTool:'move',groups:{move:'move'},...value},execute=()=>true,validate=()=>true,read=()=>presentation,connected;const calls=[];
 const editorUi={publishQuickToolbarCropZoom:value=>store.getState().publishCropZoom(value),connectQuickToolbar:engine=>{connected=engine;store.getState().connect(engine);},publishQuickToolbar:()=>store.getState().publish(),openQuickToolbarMenu:(...args)=>store.getState().openMenu(...args),closeQuickToolbarMenus:options=>store.getState().closeMenus(options),readQuickToolbarMenus:()=>store.getState().readMenus()};
 const adapter=createQuickToolbarReactAdapter({getContext:()=>context,getPresentation:options=>{calls.push(['read',options]);return read();},validateCommand:(...args)=>{calls.push(['validate',...args]);return validate(...args);},executeCommand:(...args)=>{calls.push(['execute',...args]);return execute(...args);},beginCropDrag:(...args)=>{calls.push(['crop',...args]);return true;},importFiles:(...args)=>{calls.push(['files',...args]);return execute(...args);},onError:error=>calls.push(['error',error]),editorUi});
 return {store,state:()=>store.getState(),context,calls,adapter,engine:()=>connected,value:()=>presentation,setValue:value=>{presentation={...presentation,...value};},setExecute:value=>execute=value,setValidate:value=>validate=value,setRead:value=>read=value};
}
const executions=h=>h.calls.filter(call=>call[0]==='execute');
const modifiers={altKey:false,shiftKey:false,ctrlKey:false,metaKey:false};
test('native projection strips records/markup, copies bounded presentation and preserves literal text',()=>{
 const input={activeTool:'pen',groups:{shape:'ellipse'},draw:{visible:true,colorLabel:'<img> literal'},meta:{hint:'<script>literal</script>'},node:{secret:'document'},html:'<svg/>',actions:{'selection.flatten':false,unknown:false}};const value=projectQuickToolbarPresentation(input);input.groups.shape='star';input.actions['selection.flatten']=true;
 assert.equal(value.groups.shape,'ellipse');assert.equal(value.actions['selection.flatten'],false);assert.equal(value.draw.colorLabel,'<img> literal');assert.equal('node' in value,false);assert.equal('html' in value,false);assert.equal('unknown' in value.actions,false);assert.ok(Object.isFrozen(value)&&Object.isFrozen(value.draw)&&Object.isFrozen(value.groups));
});
test('all static tool choices and crop/Draw preset metadata match their actual native catalogs',()=>{
 for(const group of TOOL_GROUPS){const native=TOOLBAR_GROUP_CONFIG[group.key];assert.equal(group.menu,native.menuName);assert.deepEqual(group.items.map(item=>[item.id,item.label,item.shortcut]),Object.entries(native.items).map(([id,item])=>[id,item.label,item.shortcut]));}
 assert.deepEqual(CROP_PRESETS,IMAGE_TOOLBAR_CROP_PRESETS);const native=createDrawPresetsData();for(const [key,list] of [['brushes',native.DRAW_BRUSH_PRESETS],['pencils',native.DRAW_PENCIL_PRESETS]])assert.deepEqual(DRAW_PRESETS[key],list.map(item=>Object.fromEntries(['id','label','previewImage','triggerImage','previewPath','previewWidth','previewHeight','weightMultiplier','roughness','group'].filter(field=>Object.hasOwn(item,field)).map(field=>[field,item[field]]))));
 assert.equal(QUICK_ACTIONS.length,13);assert.equal(QUICK_ACTIONS.filter(item=>item.plugin).length,3);assert.equal(visibleQuickActions('','assets').length,0,'Native Assets tab contains no fabricated results');
});
test('canonical catalog projections are deeply immutable and exclude mutable native command data',()=>{
 const frozen=value=>{if(value&&typeof value==='object'){assert.ok(Object.isFrozen(value));for(const child of Object.values(value))frozen(child);}};
 for(const catalog of [TOOL_GROUPS,CROP_PRESETS,DRAW_PRESETS])frozen(catalog);
 for(const group of TOOL_GROUPS){assert.deepEqual(Object.keys(group).sort(),['defaultItem','items','key','menu']);for(const item of group.items)assert.deepEqual(Object.keys(item).sort(),['icon','id','label','shortcut']);}
 for(const item of DRAW_PRESETS.pencils)for(const field of ['pointDistance','smoothing','cssClass'])assert.equal(Object.hasOwn(item,field),false);
 assert.throws(()=>{TOOL_GROUPS[0].items[0].label='Changed';},TypeError);
 assert.throws(()=>{CROP_PRESETS.find(item=>item.value==='landscape').submenu[0].ratio=99;},TypeError);
 assert.throws(()=>{DRAW_PRESETS.brushes.push({id:'invented'});},TypeError);
 const native=createDrawPresetsData();native.DRAW_BRUSH_PRESETS[0].label='Native session';assert.equal(DRAW_PRESETS.brushes[0].label,'Heist');assert.equal(Object.isFrozen(native.DRAW_BRUSH_PRESETS[0]),false);
 assert.ok(!JSON.stringify([TOOL_GROUPS,CROP_PRESETS,DRAW_PRESETS]).includes('<svg'));
});
test('static React toolbar icons preserve all 32 captured native SVGs exactly after retiring their runtime owner',async()=>{
 const fixture=JSON.parse(await readFile(new URL('./testfixtures/quick-toolbar-native-icons.json',import.meta.url),'utf8'));assert.equal(fixture.sha256,'66f3acd4bd348f6f5f16280462e5d0226c017fe647119a8fcd40e59cdb71a32e');assert.equal(Object.keys(fixture.icons).length,32);for(const [name,markup] of Object.entries(fixture.icons))assert.equal(renderToStaticMarkup(createElement(QuickToolbarIcon,{name})),markup,name);
});
test('tool selection invokes native command once and only native publication changes active tools',async()=>{
 const h=harness();h.state().openMenu('move-tools');h.setExecute(command=>{assert.equal(h.state().snapshot.groups.move,'move');assert.equal(h.state().menus.toolbar,'');assert.deepEqual(command,{kind:'group',group:'move',value:'scale'});h.setValue({activeTool:'move',groups:{move:'scale'}});return true;});
 assert.equal(await h.state().dispatch({kind:'group',group:'move',value:'scale'}),true);assert.equal(executions(h).length,1);assert.equal(h.state().snapshot.groups.move,'scale');assert.equal('activeTool' in h.state(),false,'There is no competing mutable engine state');
});
test('the Move group primary button reactivates the displayed Hand or Scale after switching tools', async () => {
  const group = TOOL_GROUPS.find(item => item.key === 'move');
  for (const [value, label] of [['hand', 'Hand tool'], ['scale', 'Scale']]) {
    const h = harness({ store: quickToolbarStore, value: { activeTool: 'shape', groups: { move: value } } });
    try {
      const renderButton = () => QuickToolbarToolGroup({ group, snapshot: h.state().snapshot, menu: '' }).props.children[0];
      const button = renderButton();
      assert.equal(button.props['aria-label'], label);
      assert.equal(button.props['aria-pressed'], false);
      h.setExecute(command => {
        h.setValue({ activeTool: 'move', groups: { move: command.kind === 'group' ? command.value : 'move' } });
        return true;
      });
      button.props.onClick();
      await Promise.resolve();
      assert.deepEqual(executions(h).map(call => call[1]), [{ kind: 'group', group: 'move', value }]);
      assert.equal(renderButton().props['aria-label'], label);
      assert.equal(renderButton().props['aria-pressed'], true);
    } finally {
      h.state().disconnect();
    }
  }
});

test('Actions open resets query/category while capability/selection publications preserve the current search draft',()=>{
 const h=harness();h.state().openMenu('actions');assert.equal(h.state().focus.selector,'[data-quick-actions-search]');h.state().setQuery('vector');h.state().setCategory('all');assert.equal(h.state().activeAction,'vector.split');h.setValue({actions:{'vector.split':false,'vector.simplify':false}});h.context.ownerKey='selection:2';h.state().publish();assert.equal(h.state().query,'vector');assert.equal(h.state().activeAction,'vector.offset');assert.equal(h.state().menus.toolbar,'actions');
 h.state().setCategory('assets');assert.equal(h.state().activeAction,'');h.state().openMenu('actions');h.state().openMenu('actions');assert.equal(h.state().query,'');assert.equal(h.state().category,'all');assert.equal(h.state().activeAction,QUICK_ACTIONS[0].id);
});
test('Actions filtering keeps disabled results visible but roving search skips them without stealing input focus',()=>{
 const h=harness({value:{actions:{'vector.split':false}}});h.state().openMenu('actions');h.state().setQuery('vector');assert.equal(visibleQuickActions('vector','all').length,3);assert.equal(h.state().activeAction,'vector.simplify');h.state().moveAction('ArrowDown',true);assert.equal(h.state().activeAction,'vector.offset');assert.equal(h.state().focus.revealOnly,true);h.state().moveAction('End',false);assert.equal(h.state().focus.revealOnly,false);h.state().moveAction('ArrowDown',false);assert.equal(h.state().activeAction,'vector.simplify');assert.equal(toolbarRovingIndex(3,0,'ArrowLeft'),2);
});
test('native command eligibility reentry and replaced scopes fail before mutation',async()=>{
 const h=harness();h.setValidate(()=>{h.context.pageId='other';return true;});assert.equal(await h.state().dispatch({kind:'group',group:'shape',value:'star'}),false);assert.equal(executions(h).length,0);
 h.state().publish();h.context.available=false;assert.equal(await h.state().dispatch({kind:'tool',tool:'pen'}),false);assert.equal(h.state().snapshot,null);assert.equal(h.state().scope,null);
});
test('a reentrant presentation read cannot publish the previous page into a replacement scope',()=>{
 const h=harness();h.state().openMenu('actions');h.context.pageId='new-page';h.setRead(()=>{h.context.pageId='third-page';return {meta:{hint:'stale'}};});h.state().publish();assert.equal(h.state().snapshot,null);assert.equal(h.state().menus.toolbar,'');assert.equal(h.state().focus,null);
});
test('ordinary publications reuse snapshot identity and expose menu activity for demand-driven native capability reads',()=>{
 const h=harness(),snapshot=h.state().snapshot;h.state().publish();assert.equal(h.state().snapshot,snapshot);h.state().openMenu('actions');h.state().publish();assert.equal(h.calls.filter(call=>call[0]==='read').at(-1)[1].menus.toolbar,'actions');assert.equal(h.state().snapshot,snapshot);
});
test('specialized menus retire with source/mode changes while scoped Draw banner dismissal survives page navigation',()=>{
 const h=harness({value:{draw:{visible:true,tool:'brush'},image:{visible:true},vector:{visible:true,coexist:true}}});h.state().toggleSpecial('draw');h.state().toggleSpecial('imageMore');h.state().toggleSpecial('vectorMore');h.state().dismissBanner();h.context.ownerKey='selection:2';h.state().publish();assert.equal(h.state().menus.draw,'brush');assert.equal(h.state().menus.imageMore,false);assert.equal(h.state().menus.vectorMore,false);h.context.pageId='other-page';h.state().publish();assert.equal(h.state().menus.draw,'');assert.equal(h.state().bannerHidden,true);h.context.scopeKey='other-actor:doc';h.state().publish();assert.equal(h.state().bannerHidden,false);
});
test('Draw size keeps its picker open and preset commit closes only that picker',async()=>{
 const h=harness({value:{draw:{visible:true,tool:'brush',size:4,presetId:'heist'}}});h.state().toggleSpecial('draw');await h.state().dispatch({kind:'draw-size',value:'22'});assert.equal(h.state().menus.draw,'brush');assert.equal(h.state().snapshot.draw.size,4,'Native owns normalized size');await h.state().dispatch({kind:'draw-preset',tool:'brush',id:'heist'});assert.equal(h.state().menus.draw,'');assert.equal(executions(h).length,2);
});
test('read-only/mode and native selection capabilities fence hidden or disabled controls',async()=>{
 const h=harness({value:{readonly:true,image:{visible:true,mode:'crop'},draw:{visible:true},vector:{visible:true},editAccess:{visible:true,pending:true}}});
 for(const command of [{kind:'mode',mode:'motion'},{kind:'group',group:'move',value:'scale'},{kind:'tool',tool:'pen'},{kind:'draw-size',value:'3'},{kind:'image-secondary',action:'done'},{kind:'vector-tool',tool:'cut'},{kind:'request-edit'}])assert.equal(await h.state().dispatch(command),false);
 assert.equal(h.state().openMenu('actions'),false);assert.equal(await h.state().dispatch({kind:'mode',mode:'handoff'}),true);assert.equal(await h.state().dispatch({kind:'group',group:'move',value:'hand'}),true);assert.equal(executions(h).length,2);
 assert.equal(toolbarCommandAllowed(projectQuickToolbarPresentation({image:{visible:true,mode:'select-area'}}),{kind:'image-secondary',action:'erase'}),false);
});
test('crop drag passes real pointer and stable slider to native owner without storing a geometry replica',()=>{
 const h=harness({value:{image:{visible:true,mode:'crop',cropZoom:25}}}),event={pointerId:7,clientX:340},slider={};assert.equal(h.state().beginCropDrag(event,slider),true);const call=h.calls.find(call=>call[0]==='crop');assert.equal(call[1],event);assert.equal(call[2],slider);assert.equal(call[3].isCurrent(),true);h.context.ownerKey='different-image';assert.equal(call[3].isCurrent(),false);assert.equal('cropDrag' in h.state(),false);
});
test('async duplicate commands invoke once, stale failures stay quiet and new documents own independent operations',async()=>{
 const h=harness();let reject;h.setExecute(()=>new Promise((_,fail)=>reject=fail));const command={kind:'action',id:'selection.flatten',modifiers},pending=h.state().dispatch(command);assert.equal(await h.state().dispatch(command),false);h.context.pageId='new-page';h.state().publish();reject(new Error('Old operation failed'));assert.equal(await pending,false);assert.equal(h.calls.filter(call=>call[0]==='error').length,0);assert.equal(executions(h).length,1);
 h.setExecute(()=>Promise.reject(new Error('Current failure')));await h.state().dispatch(command);assert.equal(h.calls.filter(call=>call[0]==='error').length,1);
});
test('focus requests respect a newer control, page retirement and explicit menu closure',()=>{
 const origin={},other={},body={};let active=origin;const h=harness({store:createQuickToolbarStore({focusEnvironment:()=>({activeElement:active,body})})});h.state().openMenu('actions');const ticket=h.state().focus.sequence;assert.equal(h.state().canApplyFocus(ticket),true);active=other;assert.equal(h.state().canApplyFocus(ticket),false);h.state().closeMenus({restore:true});assert.equal(h.state().focus.selector,'[data-quick-tool="actions"]');h.context.pageId='other';assert.equal(h.state().canApplyFocus(h.state().focus.sequence),false);assert.equal(h.state().focus,null);
});
test('button Enter/Space stop before native canvas while normal modified global shortcuts stay available',()=>{
 for(const key of ['Enter',' ']){let stopped=0;assert.equal(stopToolbarButtonActivation({key,stopPropagation:()=>stopped++}),true);assert.equal(stopped,1);assert.equal(stopToolbarButtonActivation({key,ctrlKey:true,stopPropagation(){throw Error('Global shortcut intercepted');}}),false);}
});
test('actual React toolbar renders all native groups, read-only navigation, modes, search and exact owned anchor IDs',()=>{
 const h=harness({store:quickToolbarStore,value:{meta:{label:'Move',hint:'<script>literal</script>'}}});h.state().openMenu('shape-tools');quickToolbarStore.getInitialState=quickToolbarStore.getState;const html=renderToStaticMarkup(createElement(QuickToolbar));for(const id of ['quick-toolbar','quick-image-file-input','quick-toolbar-image-actions','quick-toolbar-image-secondary','quick-toolbar-vector-edit-row','quick-toolbar-tools-row','quick-tool-hint'])assert.equal((html.match(new RegExp(`id="${id}"`,'g'))||[]).length,1,id);assert.equal((html.match(/data-toolbar-group-item=/g)||[]).length,17);assert.equal((html.match(/data-toolbar-mode-option=/g)||[]).length,4);assert.match(html,/&lt;script&gt;literal&lt;\/script&gt;/);assert.ok(!html.includes('<script>literal'));assert.match(html,/data-editor-quick-toolbar="react"/);h.state().disconnect();
});
test('actual specialized React rows preserve Draw preview, width-profile, crop controls and area disabled semantics',()=>{
 const h=harness({store:quickToolbarStore,value:{draw:{visible:true,tool:'brush',presetId:'heist',size:14,colorLabel:'Solid color hex: FFFFFF'},vector:{visible:true,widthProfile:true,activeTool:'move'},image:{visible:true,mode:'crop',cropZoom:25,cropScale:1.5,cropPreset:'16:9'}}});h.state().toggleSpecial('draw');h.state().toggleSpecial('vectorMore');h.state().toggleSpecial('crop');h.state().setCropSubmenu('landscape');quickToolbarStore.getInitialState=quickToolbarStore.getState;let html=renderToStaticMarkup(createElement(QuickToolbar));assert.equal((html.match(/data-draw-brush-option=/g)||[]).length,25);assert.match(html,/heist-trigger\.png/);assert.match(html,/data-vector-edit-tool="more-width"/);assert.match(html,/aria-label="Scale image"/);assert.match(html,/aria-valuenow="1.5"/);assert.match(html,/aria-label="Landscape crop ratio"/);assert.match(html,/data-image-toolbar-crop-preset="16:9"/);
 h.setValue({image:{visible:true,mode:'select-area',areaSelected:false}});h.state().publish();quickToolbarStore.getInitialState=quickToolbarStore.getState;html=renderToStaticMarkup(createElement(QuickToolbar));assert.match(html,/aria-disabled="true" data-image-toolbar-secondary="erase"/);assert.ok(!html.includes('data-image-toolbar-crop-zoom="true"'));h.state().disconnect();
});


test('crop zoom publication changes only presentation without re-reading scene capabilities and rejects replaced image owners',()=>{
 const h=harness({value:{image:{visible:true,mode:'crop',cropZoom:0,cropScale:1}}}),snapshot=h.state().snapshot,reads=h.calls.filter(call=>call[0]==='read').length;
 assert.equal(h.adapter.publishCropZoom(37.5,1.75),true);assert.equal(h.state().snapshot.image.cropZoom,37.5);assert.equal(h.state().snapshot.groups,snapshot.groups);assert.equal(h.state().snapshot.draw,snapshot.draw);assert.equal(h.calls.filter(call=>call[0]==='read').length,reads);
 const updated=h.state().snapshot;assert.equal(h.adapter.publishCropZoom(37.5,1.75),true);assert.equal(h.state().snapshot,updated);h.context.ownerKey='replacement-image';assert.equal(h.adapter.publishCropZoom(50,2),false);assert.equal(h.state().snapshot,updated);
});
test('selective native menu retirement preserves other menu owners and Escape targets the matching trigger',()=>{
 const h=harness({value:{draw:{visible:true,tool:'brush'},vector:{visible:true,coexist:true},image:{visible:true,mode:'crop'}}});h.state().openMenu('actions');h.state().toggleSpecial('draw');h.state().toggleSpecial('vectorMore');h.state().toggleSpecial('crop');h.state().setCropSubmenu('landscape');h.state().closeMenus({only:'crop',restore:true});assert.equal(h.state().menus.crop,false);assert.equal(h.state().menus.cropSubmenu,'');assert.equal(h.state().menus.toolbar,'actions');assert.equal(h.state().menus.draw,'brush');assert.equal(h.state().menus.vectorMore,true);assert.equal(h.state().focus.selector,'[data-image-toolbar-secondary="crop-presets"]');h.state().closeMenus({only:'draw',restore:true});assert.equal(h.state().focus.selector,'[data-draw-brush-trigger]');assert.equal(h.state().menus.vectorMore,true);
 const exposed=h.adapter.menus();assert.ok(Object.isFrozen(exposed));assert.notEqual(exposed,h.state().menus);
});
test('actual Actions key handler owns one Enter/Space activation, composition, tabs and search/row navigation',()=>{
 const run=(key,target,extra={})=>{const calls=[];handleToolbarActionsKeydown({key,preventDefault:()=>calls.push('prevent'),stopPropagation:()=>calls.push('stop'),...extra},target,{activeId:'selected',close:restore=>calls.push(['close',restore]),category:value=>calls.push(['tab',value]),move:(value,search)=>calls.push(['move',value,search]),activate:id=>calls.push(['activate',id])});return calls;};
 assert.deepEqual(run('Enter',{kind:'search',id:''}),['stop','prevent',['activate','selected']]);assert.deepEqual(run(' ',{kind:'row',id:'vector.split'}),['stop','prevent',['activate','vector.split']]);assert.deepEqual(run(' ',{kind:'search',id:''}),['stop']);assert.deepEqual(run('Enter',{kind:'row',id:'vector.split'},{nativeEvent:{isComposing:true}}),['stop']);
 assert.deepEqual(run('ArrowDown',{kind:'search',id:''}),['stop','prevent',['move','ArrowDown',true]]);assert.deepEqual(run('End',{kind:'row',id:'vector.split'}),['stop','prevent',['move','End',false]]);assert.deepEqual(run('ArrowLeft',{kind:'tab',id:'all'}),['stop','prevent',['tab','plugins']]);assert.deepEqual(run('Tab',{kind:'row',id:'vector.split'}),['stop',['close',false]]);assert.deepEqual(run('Escape',{kind:'search',id:''}),['stop','prevent',['close',true]]);
});
test('preset keyboard skips disabled options and scrolls only its menu carrier',()=>{
 const calls=[],region={scrollTop:0,contains:()=>true,getBoundingClientRect:()=>({top:0,bottom:100})},make=(id,top,disabled=false)=>({id,getAttribute:()=>disabled?'true':'false',hasAttribute:()=>false,closest:()=>null,getBoundingClientRect:()=>({top,bottom:top+24}),focus:options=>calls.push(['focus',id,options])});
 const rows=[make('a',0),make('disabled',50,true),make('c',120)];region.querySelectorAll=()=>rows;const target={closest:selector=>selector.includes('listbox')?region:rows[0]};handleToolbarPresetKeydown({key:'ArrowDown',target,stopPropagation:()=>calls.push('stop'),preventDefault:()=>calls.push('prevent')},region,()=>{throw Error('Menu unexpectedly closed');});assert.deepEqual(calls,['stop','prevent',['focus','c',{preventScroll:true}]]);assert.equal(region.scrollTop,44);
});
test('inactive rendering keeps only stable native host/input and avoids hidden Draw preview resource loads',()=>{
 quickToolbarStore.getState().disconnect();quickToolbarStore.getInitialState=quickToolbarStore.getState;let html=renderToStaticMarkup(createElement(QuickToolbar));assert.match(html,/id="quick-toolbar"/);assert.match(html,/id="quick-image-file-input"/);assert.ok(!html.includes('<img'));
 const h=harness({store:quickToolbarStore});quickToolbarStore.getInitialState=quickToolbarStore.getState;html=renderToStaticMarkup(createElement(QuickToolbar));assert.ok(!html.includes('heist-trigger.png'));assert.ok(!html.includes('data-vector-edit-tool='));h.state().disconnect();
});
test('native file importer receives the original files/input with retirement guard and cannot run in Dev Mode',async()=>{
 const h=harness(),files={length:1,0:{name:'private.png'}},input={};let finish,context;h.setExecute((actualFiles,actualInput,current)=>{assert.equal(actualFiles,files);assert.equal(actualInput,input);context=current;return new Promise(resolve=>finish=resolve);});h.state().importFiles(files,input);assert.equal(context.isCurrent(),true);h.context.pageId='other-page';assert.equal(context.isCurrent(),false);finish();await Promise.resolve();h.setValue({mode:'handoff'});h.state().publish();h.state().importFiles(files,input);assert.equal(h.calls.filter(call=>call[0]==='files').length,1);
});

test('opening Actions immediately reads its current native capabilities without waiting for another scene render',()=>{
 const h=harness();let readsWhileOpen=0;h.setRead(()=>{const open=h.adapter.menus().toolbar==='actions';if(open)readsWhileOpen++;return {actions:{'selection.flatten':!open}};});
 assert.equal(h.state().openMenu('actions'),true);assert.equal(readsWhileOpen,1);assert.equal(h.state().snapshot.actions['selection.flatten'],false);h.state().setQuery('flatten');assert.equal(h.state().activeAction,'');
});
test('native close ingress after consumed activation preserves its async scope while a real new menu retires it',async()=>{
 const h=harness();let context,finish;h.state().openMenu('actions');h.setExecute((command,current)=>{context=current;h.adapter.closeMenus({only:'toolbar'});assert.equal(current.isCurrent(),true);return new Promise(resolve=>finish=resolve);});
 const pending=h.state().dispatch({kind:'action',id:'selection.flatten',modifiers});h.adapter.closeMenus();assert.equal(context.isCurrent(),true);h.state().openMenu('shape-tools');assert.equal(context.isCurrent(),false);finish(true);await pending;
});
test('availability and owner replacement during a presentation read cannot leave stale actionable controls mounted',()=>{
 const h=harness();h.setRead(()=>{h.context.available=false;return {activeTool:'text'};});h.state().publish();assert.equal(h.state().snapshot,null);assert.equal(h.state().scope,null);
 h.context.available=true;h.setRead(()=>({activeTool:'move'}));h.state().publish();h.setRead(()=>{h.context.ownerKey='reentrant-selection';return {activeTool:'text'};});h.state().publish();assert.equal(h.state().snapshot,null);assert.equal(h.state().scope.ownerKey,'reentrant-selection');
});
test('file chooser completion revalidates native readonly presentation before invoking the importer',()=>{
 const h=harness();h.setValue({readonly:true});h.state().importFiles({length:1},{});assert.equal(h.calls.filter(call=>call[0]==='files').length,0);
});
test('actual crop horizontal keyboard navigation opens children and restores the matching family trigger',()=>{
 const h=harness({value:{image:{visible:true,mode:'crop'}}});h.state().toggleSpecial('crop');const calls=[],event=key=>({key,stopPropagation:()=>calls.push('stop'),preventDefault:()=>calls.push('prevent')}),open=(value,options)=>h.state().setCropSubmenu(value,options);
 assert.equal(handleToolbarCropKeydown(event('ArrowRight'),{submenu:'landscape',nested:false},open),true);assert.equal(h.state().menus.cropSubmenu,'landscape');assert.equal(h.state().focus.selector,'.quick-toolbar-crop-preset-menu--submenu [data-image-toolbar-crop-preset]');
 assert.equal(handleToolbarCropKeydown(event('ArrowLeft'),{submenu:'',nested:true},open),true);assert.equal(h.state().menus.cropSubmenu,'');assert.equal(h.state().focus.selector,'[data-image-toolbar-crop-preset-submenu="landscape"]');assert.equal(h.state().menus.crop,true);assert.deepEqual(calls,['prevent','stop','prevent','stop']);
 assert.equal(handleToolbarCropKeydown({...event('ArrowRight'),nativeEvent:{isComposing:true}},{submenu:'portrait',nested:false},open),false);
});

test('image More preserves the native label-before-caret order',()=>{
 const h=harness({store:quickToolbarStore,value:{image:{visible:true}}});quickToolbarStore.getInitialState=quickToolbarStore.getState;const html=renderToStaticMarkup(createElement(QuickToolbar)),button=html.match(/<button[^>]*data-image-toolbar-action="more"[^>]*>(.*?)<\/button>/)?.[1];assert.ok(button);assert.ok(button.indexOf('<span>More</span>')<button.indexOf('<svg'));h.state().disconnect();
});

test('native menu reads fence absent, unavailable and replaced scopes without presentation recursion',()=>{
 const unmounted=createQuickToolbarStore();assert.deepEqual(unmounted.getState().readMenus(),{toolbar:'',draw:'',vectorMore:false,imageMore:false,crop:false,cropSubmenu:''});assert.ok(Object.isFrozen(unmounted.getState().readMenus()));
 const h=harness({value:{image:{visible:true}}});h.state().openMenu('actions');h.state().toggleSpecial('imageMore');const reads=h.calls.filter(call=>call[0]==='read').length;
 assert.equal(h.adapter.menus().toolbar,'actions');assert.equal(h.adapter.menus().imageMore,true);assert.equal(h.calls.filter(call=>call[0]==='read').length,reads);
 h.context.ownerKey='next-image';assert.equal(h.adapter.menus().imageMore,false);assert.equal(h.adapter.menus().toolbar,'actions');
 h.context.pageId='next-page';assert.equal(h.adapter.menus().toolbar,'');assert.equal(h.calls.filter(call=>call[0]==='read').length,reads);
 h.state().openMenu('actions');const afterOpen=h.calls.filter(call=>call[0]==='read').length;h.context.available=false;assert.equal(h.adapter.menus().toolbar,'');assert.equal(h.state().snapshot,null);assert.equal(h.calls.filter(call=>call[0]==='read').length,afterOpen);
 h.state().disconnect();h.engine().context=()=>{throw Error('Disconnected read called native context');};assert.equal(h.state().readMenus().toolbar,'');
});

test('native explicit special-menu opens are idempotent and retain scoped focus targets',()=>{
 const h=harness({value:{draw:{visible:true,tool:'brush'},vector:{visible:true},image:{visible:true}}});
 for(const [name,selector] of [['draw','[data-draw-brush-option]'],['vectorMore','[data-vector-more-action]'],['imageMore','[data-image-toolbar-menu-action]']]){
  assert.equal(h.adapter.openMenu(name,{toggle:false,focus:true}),true);assert.equal(h.state().focus.selector,selector);const menus=h.state().menus;
  assert.equal(h.adapter.openMenu(name,{toggle:false}),true);assert.equal(h.state().menus,menus,'An explicit already-open ingress must preserve the menu owner');
  assert.equal(h.adapter.openMenu(name),true);assert.equal(h.state().menus[name],name==='draw'?'':false);
 }
 h.setValue({image:{visible:true,mode:'crop'}});assert.equal(h.adapter.openMenu('crop',{toggle:false,focus:true}),true);assert.match(h.state().focus.selector,/crop-preset-menu/);
 h.state().setCropSubmenu('landscape');const menus=h.state().menus;assert.equal(h.adapter.openMenu('crop',{toggle:false}),true);assert.equal(h.state().menus,menus);assert.equal(h.state().menus.cropSubmenu,'landscape');
 h.context.available=false;assert.equal(h.adapter.openMenu('crop',{toggle:false}),false);assert.equal(h.state().menus.crop,false);
});
test('an idempotent special open cannot retire an in-flight command but a real close does',async()=>{
 const h=harness({value:{image:{visible:true}}});h.adapter.openMenu('imageMore',{toggle:false});let context,finish;
 h.setExecute((command,current)=>{context=current;return new Promise(resolve=>finish=resolve);});
 const pending=h.state().dispatch({kind:'action',id:'selection.flip-horizontal',modifiers});assert.equal(context.isCurrent(),true);
 h.adapter.openMenu('imageMore',{toggle:false});assert.equal(context.isCurrent(),true);
 h.adapter.closeMenus({only:'imageMore'});assert.equal(context.isCurrent(),false);finish(true);await pending;
});

test('Actions combobox clears its active descendant when the retained panel closes',()=>{
 const h=harness({store:quickToolbarStore});h.state().openMenu('actions');quickToolbarStore.getInitialState=quickToolbarStore.getState;
 let html=renderToStaticMarkup(createElement(QuickToolbar));const input=value=>value.match(/<input[^>]*data-quick-actions-search=""[^>]*>/)?.[0];
 assert.match(input(html),/aria-expanded="true"/);assert.match(input(html),/aria-activedescendant="[^"]+"/);
 h.state().closeMenus();quickToolbarStore.getInitialState=quickToolbarStore.getState;html=renderToStaticMarkup(createElement(QuickToolbar));
 assert.match(input(html),/aria-expanded="false"/);assert.doesNotMatch(input(html),/aria-activedescendant=/);h.state().disconnect();
});

test('Tools rail exposes native choices, routes exactly one command and follows native selection', async () => {
  const h = harness({store: quickToolbarStore});
  let closed = 0;
  try {
    const items = () => SidebarToolItems({
      snapshot: h.state().snapshot, scope: h.state().scope, close: () => { closed++; },
    }).filter(Boolean);
    const labels = () => items().map(row => row.props.children[1]);
    assert.deepEqual(labels(), TOOL_GROUPS.flatMap(group => group.items.map(item => item.label)));
    const markup = renderToStaticMarkup(createElement('div', null, items()));
    assert.equal((markup.match(/role="menuitemradio"/g) || []).length, labels().length);
    assert.equal((markup.match(/aria-checked="true"/g) || []).length, 1);
    h.setExecute(command => {
      h.setValue({activeTool: command.group, groups: {[command.group]: command.value}});
      return true;
    });
    const rectangle = labels().indexOf('Rectangle');
    assert.ok(rectangle >= 0);
    items()[rectangle].props.onClick();
    await Promise.resolve();
    assert.equal(closed, 1);
    assert.deepEqual(executions(h).map(call => call[1]), [{kind:'group',group:'shape',value:'rectangle'}]);
    assert.equal(items()[rectangle].props['aria-checked'], true);
    for (const value of [{readonly:true},{readonly:false,mode:'handoff'}]) {
      h.setValue(value);
      h.state().publish();
      assert.deepEqual(labels(), ['Move','Hand tool']);
    }
  } finally { h.state().disconnect(); }
});

test('Tools rail ignores an old row after page, permission or mode changes', async () => {
  const h = harness({store:quickToolbarStore});
  try {
    const getRow = () => SidebarToolItems({
      snapshot:h.state().snapshot,scope:h.state().scope,close:()=>{},
    }).find(item=>item?.props.children[1] === 'Text');
    const page = getRow();
    h.context.pageId = 'new-page';
    page.props.onClick();
    const mode = getRow();
    h.setValue({mode:'illustration'});
    mode.props.onClick();
    const permission = getRow();
    h.setValue({readonly:true});
    permission.props.onClick();
    await Promise.resolve();
    assert.deepEqual(executions(h),[]);
  } finally { h.state().disconnect(); }
});
