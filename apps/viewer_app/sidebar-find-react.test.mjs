import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createSidebarFindSearch,createSidebarFindReactAdapter } from './viewer-app/sidebar-find-react-adapter.js';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/sidebar-find/store'; export * from './src/features/sidebar-find/policy'; export {SidebarFindResults} from './src/components/molecules/SidebarFindResults'; export {SidebarFindPanel} from './src/components/organisms/SidebarFindPanel'; export {SidebarFindLayerIcon} from './src/components/atoms/SidebarFindLayerIcon'; export {createElement} from 'react'; export {renderToStaticMarkup} from 'react-dom/server';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner:{js:`import {createRequire} from 'node:module'; const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
const {createSidebarFindStore,sidebarFindStore,sidebarFindKeyboardAction,sidebarFindRovingIndex,scheduleSidebarFindFocusReturn,SidebarFindPanel,SidebarFindResults,revealFindOption,SidebarFindLayerIcon,createElement,renderToStaticMarkup}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
test('scheduled Find return focus yields to newer focus, stale generations and cancellation',()=>{
  const input={},body={},canvas={};let active=input,valid=true,restored=0,pending;
  const options={origin:input,active:()=>active,idle:()=>body,current:()=>valid,restore:()=>restored++,schedule:callback=>{pending=callback;return 1;},cancel:()=>{pending=null;}};
  scheduleSidebarFindFocusReturn(options);active=canvas;pending();assert.equal(restored,0,'a newly focused canvas supersedes return focus');
  active=input;scheduleSidebarFindFocusReturn(options);active=body;pending();assert.equal(restored,1,'automatic hidden-input blur still returns focus');
  active=input;scheduleSidebarFindFocusReturn(options);pending();assert.equal(restored,2,'the closing owner can return focus');
  scheduleSidebarFindFocusReturn(options);valid=false;pending();assert.equal(restored,2,'reopen or scope retirement invalidates return');
  valid=true;const cancel=scheduleSidebarFindFocusReturn(options);cancel();assert.equal(pending,null);
});
function harness(store=createSidebarFindStore()) {
  const context={scopeKey:'actor:document:main',pageId:'page-a',pageName:'Main page',available:true,suppressed:false};
  const rows=[{kind:'page',id:'page-b',label:'Find page',detail:'Page',iconKey:'frame'},{kind:'layer',id:'a',label:'Find text',detail:'TEXT',iconKey:'text'},{kind:'layer',id:'b',label:'Find frame',detail:'FRAME',iconKey:'frame'}];
  const calls=[],queries=[];
  const engine={context:()=>context,search:query=>{queries.push(query);return rows.filter(row=>row.label.toLowerCase().includes(query.trim().toLowerCase()));},enterContext(){calls.push('enter');context.available=true;store.getState().publish();},syncChrome(){calls.push('sync');store.getState().publish();},activate:(...args)=>{calls.push(['activate',...args]);return true;},showSettingsHint:()=>calls.push('settings')};
  store.getState().connect(engine);return {store,state:()=>store.getState(),context,rows,engine,calls,queries};
}
test('closed and blank Find do not query the native document; typing queries once per change',()=>{
  const h=harness();for(let index=0;index<10;index++)h.state().publish();assert.equal(h.queries.length,0);
  h.state().openPanel();assert.equal(h.queries.length,0);h.state().setQuery('Find');assert.deepEqual(h.queries,['Find']);assert.equal(h.state().results.length,3);
  h.state().close();const count=h.queries.length;h.state().publish();assert.equal(h.queries.length,count);
});
test('detached results are immutable and unchanged publication does not emit state',()=>{
  const h=harness();h.state().openPanel();h.state().setQuery('Find');h.rows[0].label='Changed';assert.equal(h.state().results[0].label,'Find page');assert.ok(Object.isFrozen(h.state().results[0]));
  h.state().publish();let changes=0;h.store.subscribe(()=>changes++);h.state().publish();assert.equal(changes,0);
});
test('navigation wraps and clamps when live results shrink without moving textarea focus',()=>{
  const h=harness();h.state().openPanel();h.state().setQuery('Find');const focus=h.state().focus;
  h.state().move('previous');assert.equal(h.state().activeIndex,2);h.state().move('next');assert.equal(h.state().activeIndex,0);h.state().move('next');assert.equal(h.state().activeIndex,1);
  h.rows.splice(1);h.state().publish();assert.equal(h.state().activeIndex,0);assert.equal(h.state().focus,focus);
});
test('input keeps Home/End/newline native without matches and only result navigation is captured',()=>{
  for(const key of ['ArrowUp','ArrowDown','Enter','Home','End','ArrowLeft','Delete'])assert.equal(sidebarFindKeyboardAction(key,0),'native');
  assert.equal(sidebarFindKeyboardAction('Escape',0),'close');assert.equal(sidebarFindKeyboardAction('ArrowUp',3),'previous');assert.equal(sidebarFindKeyboardAction('ArrowDown',3),'next');assert.equal(sidebarFindKeyboardAction('Enter',3),'activate');
  assert.equal(sidebarFindKeyboardAction('Home',3),'native');assert.equal(sidebarFindRovingIndex(0,5,'next'),0);
  const h=harness();h.state().openPanel();h.state().setQuery('missing\n');assert.equal(h.state().query,'missing\n');assert.equal(h.state().results.length,0);assert.equal(h.state().activateCurrent(),false);
});
test('activation carries current scope/page to native command, closes and retains the query',()=>{
  const h=harness();h.state().openPanel();h.state().setQuery('Find');h.state().move('next');assert.equal(h.state().activateCurrent(),true);
  const command=h.calls.find(call=>Array.isArray(call)&&call[0]==='activate');assert.equal(command[1].id,'a');assert.deepEqual(command[2],{scopeKey:'actor:document:main',pageId:'page-a'});assert.equal(h.state().open,false);assert.equal(h.state().query,'Find');assert.equal(h.state().focus.target,'none');
  h.state().openPanel();assert.equal(h.state().query,'Find');assert.equal(h.state().activeIndex,0);assert.equal(h.state().focus.target,'input');
});
test('page activation preserves query through synchronous native page renders and retires old layer results',()=>{
  const h=harness();h.state().openPanel();h.state().setQuery('Find');
  h.engine.activate=(result)=>{h.context.pageId=result.id;h.context.pageName='Destination';h.rows.splice(1);h.state().publish();return true;};
  assert.equal(h.state().activate('page','page-b'),true);assert.equal(h.state().open,false);assert.equal(h.state().query,'Find');assert.equal(h.state().results.length,0);assert.equal(h.state().context.pageId,'page-b');assert.equal(h.state().returnFocus,null);
  h.state().openPanel();assert.equal(h.state().query,'Find');assert.equal(h.state().results.length,1);assert.equal(h.state().results[0].kind,'page');assert.equal(h.state().activeIndex,0);assert.equal(h.state().activate('layer','a'),false);
});
test('Escape/Close clears query and returns focus only when requested',()=>{
  const h=harness(),trigger={isConnected:true};h.state().openPanel(trigger);h.state().setQuery('Find');h.state().close({clearQuery:true,restoreFocus:true});
  assert.equal(h.state().query,'');assert.equal(h.state().returnFocus,trigger);assert.equal(h.state().focus.target,'return');assert.equal(h.state().close(),false);
});
test('Assets or Agents retire Find while Missing Fonts suppression retains draft and active result',()=>{
  const h=harness();h.state().openPanel();h.state().setQuery('Find');h.state().move('previous');const count=h.queries.length;
  h.context.suppressed=true;assert.equal(h.state().isVisible(),false);h.state().publish();assert.equal(h.queries.length,count);assert.equal(h.state().activeIndex,2);assert.equal(h.state().open,true);assert.equal(h.state().activate('layer','b'),false);
  h.context.suppressed=false;h.state().publish();assert.equal(h.state().activeIndex,2);h.context.available=false;assert.equal(h.state().isOpen(),false);assert.equal(h.state().query,'Find');assert.equal(h.state().returnFocus,null);
  h.state().openPanel();assert.equal(h.state().open,true);assert.equal(h.context.available,true);
});
test('scope changes retire query/results/focus before chrome openness reads without querying',()=>{
  const h=harness();h.state().openPanel({});h.state().setQuery('Find');const queries=h.queries.length;h.context.scopeKey='other';assert.equal(h.state().isOpen(),false);assert.equal(h.state().query,'');assert.equal(h.state().results.length,0);assert.equal(h.state().returnFocus,null);assert.equal(h.queries.length,queries);assert.equal(h.state().activate('layer','a'),false);
});
test('late input and result activation cannot cross context replacement or detached document rows',()=>{
  const h=harness();h.state().openPanel();h.state().setQuery('Find');h.context.scopeKey='next';h.state().setQuery('old event');assert.equal(h.state().query,'');assert.equal(h.state().open,false);
  h.state().openPanel();h.state().setQuery('Find');h.rows.splice(1);assert.equal(h.state().activate('layer','a'),false);assert.equal(h.calls.some(call=>Array.isArray(call)&&call[0]==='activate'),false);
});
test('page changes invalidate old layer results while keeping the search draft',()=>{
  const h=harness();h.state().openPanel();h.state().setQuery('Find');h.state().move('previous');h.context.pageId='page-next';h.rows.splice(1);h.state().publish();assert.equal(h.state().query,'Find');assert.equal(h.state().activeIndex,0);assert.equal(h.state().results.length,1);assert.equal(h.state().activate('layer','b'),false);
});
test('native search includes every visible page name and every match on the current page',()=>{
  const pages=Array.from({length:10},(_,index)=>({id:`page-${index}`,name:'Needle page'}));
  const nodes=Array.from({length:30},(_,index)=>({id:`layer-${index}`,name:'Layer',kind:'TEXT',text:'needle body',privateMetadata:'no-copy'}));let trees=0;const passed=[];
  const search=createSidebarFindSearch({userVisiblePages:()=>pages,currentPage:()=>pages[0],buildLayerTreeForPage:page=>{trees++;assert.equal(page,pages[0]);return {byId:new Map(nodes.map(node=>[node.id,node]))};},filterNode:(node,query)=>{passed.push(query);return node.text.includes(query);},nodeKind:node=>node.kind,layerIconKey:()=> 'text'});
  assert.deepEqual(search('  '),[]);assert.equal(trees,0);const results=search('  NEEDLE ');assert.equal(results.length,40);assert.equal(results[9].kind,'page');assert.equal(results[10].kind,'layer');assert.equal(results.at(-1).id,'layer-29');assert.ok(passed.every(value=>value==='needle'));assert.equal(JSON.stringify(results).includes('privateMetadata'),false);
});
test('native adapter validates scope, current page and live result membership before navigation',()=>{
  let engine;const calls=[],context={scopeKey:'doc',pageId:'a',available:true,suppressed:false},pages=[{id:'a'},{id:'b'}],tree={byId:new Map([['layer',{}]])};
  const ui={connectSidebarFind:value=>engine=value,openSidebarFind:value=>calls.push(['open',value]),closeSidebarFind:value=>calls.push(['close',value]),publishSidebarFind:()=>calls.push('publish'),isSidebarFindOpen:()=>true,isSidebarFindVisible:()=>true};
  const adapter=createSidebarFindReactAdapter({getContext:()=>context,search:()=>[],enterContext(){},syncChrome(){},userVisiblePages:()=>pages,currentPage:()=>pages[0],buildLayerTreeForPage:()=>tree,switchToPage:id=>calls.push(['page',id]),navigateLayerTreeSelection:(...args)=>calls.push(['layer',...args]),flashToolHint:(...args)=>calls.push(['hint',...args]),editorUi:ui});
  const expected={scopeKey:'doc',pageId:'a'};assert.equal(engine.activate({kind:'layer',id:'layer'},expected),true);assert.deepEqual(calls.at(-1),['layer','layer',tree,{center:true}]);assert.equal(engine.activate({kind:'page',id:'b'},expected),true);assert.equal(engine.activate({kind:'page',id:'missing'},expected),false);assert.equal(engine.activate({kind:'layer',id:'missing'},expected),false);
  context.pageId='b';assert.equal(engine.activate({kind:'layer',id:'layer'},expected),false);context.pageId='a';context.scopeKey='other';assert.equal(engine.activate({kind:'page',id:'b'},expected),false);context.scopeKey='doc';context.suppressed=true;assert.equal(engine.activate({kind:'page',id:'b'},expected),false);
  adapter.openSidebarFind({returnFocus:null});adapter.closeSidebarFind({clearQuery:true});adapter.renderSidebarSearchResults();assert.equal(adapter.isSidebarFindOpen(),true);assert.equal(adapter.isSidebarFindVisible(),true);engine.showSettingsHint();assert.match(calls.at(-1)[1],/local find searches pages and layers/);assert.throws(()=>createSidebarFindReactAdapter({editorUi:null}),/Refresh/);
});
test('Find keeps native layer icon vectors for every supplied icon key',()=>{
  const source=readFileSync(new URL('viewer-app.js',import.meta.url),'utf8');const start=source.indexOf('    function layerIconMarkup('),end=source.indexOf('    function layerRowToneClass(',start);const native=source.slice(start,end);const evaluate=vm.runInNewContext(`(${native.trim()})`);const keys=[...native.matchAll(/case '([^']+)'/g)].map(match=>match[1]);keys.push('unknown');
  for(const name of keys)assert.equal(renderToStaticMarkup(createElement(SidebarFindLayerIcon,{name})),evaluate(name),name);
});
test('React renders escaped metadata, a stable combobox owner and exactly one active option',()=>{
  const h=harness(sidebarFindStore);h.rows[1].label='Find <script>bad</script>';h.state().openPanel();h.state().setQuery('Find');sidebarFindStore.getInitialState=sidebarFindStore.getState;const markup=renderToStaticMarkup(createElement(SidebarFindPanel));
  assert.match(markup,/role="combobox"/);assert.match(markup,/aria-activedescendant="sidebar-find-result-0"/);assert.equal((markup.match(/aria-selected="true"/g)||[]).length,1);assert.match(markup,/Find &lt;script&gt;bad&lt;\/script&gt;/);assert.ok(!markup.includes('<script>'));assert.equal((markup.match(/id="sidebar-canvas-search-input"/g)||[]).length,1);h.state().disconnect();
});
test('Find buttons navigate visible rows, skip collapsed groups and preserve the active layer across expansion', () => {
  const h = harness();
  h.state().openPanel();
  h.state().setQuery('Find');
  const controls = () => {
    const result = {};
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!node?.props) return;
      if (node.type === 'button' || node.type === 'select') {
        result[node.props['aria-label'] || node.props.children[1].props.children] = node.props;
      }
      visit(node.props.children);
    }
    const current = h.state();
    visit(SidebarFindResults({ ...current, total: current.matches.length, pageCount: current.matches.filter(row=>row.kind==='page').length, index: current.activeIndex, pageName: 'Canvas', onMove: current.move,
      onToggle: current.toggleGroup, onFilter: current.setFilter }));
    return result;
  };
  controls()['Previous result'].onClick();
  assert.equal(h.state().activeIndex, 2);
  controls().Pages.onClick();
  assert.equal(h.state().activeIndex, 1);
  assert.equal(h.state().results[1].id, 'b');
  controls()['Next result'].onClick();
  assert.equal(h.state().activeIndex, 0);
  controls().Pages.onClick();
  assert.equal(h.state().results[h.state().activeIndex].id, 'a');
  assert.equal(h.queries.length, 1, 'navigation must not re-search the document on each click');
  controls().Canvas.onClick();
  controls().Pages.onClick();
  assert.equal(controls()['Next result'].disabled, true);
  const collapsed = h.state().results;
  h.state().publish();
  assert.equal(h.state().results, collapsed);
  h.state().setQuery('Find ');
  assert.equal(h.state().results.length, 3);
  controls().Canvas.onClick();
  controls().Pages.onClick();
  assert.equal(h.state().activateCurrent(), false);
  controls()['Filter results'].onChange({currentTarget: {value: 'layer'}});
  assert.deepEqual(h.state().results.map(row => row.id), ['a', 'b']);
  h.rows.splice(1);
  assert.equal(h.state().activateCurrent(), false, 'a removed result cannot activate');
  controls()['Filter results'].onChange({currentTarget: {value: 'page'}});
  assert.deepEqual(h.state().results.map(row => row.id), ['page-b']);
});
test('Find scrolls only its result list to reveal offscreen active rows', () => {
  const list = { scrollTop: 30, clientHeight: 100, clientTop: 0, getBoundingClientRect: () => ({ top: 100 }),
    querySelector: () => ({ getBoundingClientRect: () => ({ top: 196, bottom: 230 }) }) };
  revealFindOption(list, 7);
  assert.equal(list.scrollTop, 60);
  list.querySelector = () => ({ getBoundingClientRect: () => ({ top: 85, bottom: 119 }) });
  revealFindOption(list, 2);
  assert.equal(list.scrollTop, 45);
});
test('Find exposes all 10,000 hits with at most 24 mounted rows and wraps to the last match', () => {
  const h = harness(sidebarFindStore);
  const tree = { byId: new Map(Array.from({ length: 10000 }, (_, id) => [id, { id: String(id) }])) };
  const search = createSidebarFindSearch({ userVisiblePages: () => [], currentPage: () => ({}), buildLayerTreeForPage: () => tree,
    filterNode: () => true, nodeKind: () => 'FRAME', layerIconKey: () => 'frame' });
  let scans = 0;
  h.engine.search = query => { scans++; return search(query); };
  h.state().openPanel();
  h.state().setQuery('a');
  sidebarFindStore.getInitialState = sidebarFindStore.getState;
  const render = () => renderToStaticMarkup(createElement(SidebarFindPanel));
  assert.equal(h.state().results.length, 10000);
  assert.equal((render().match(/role="option"/g) || []).length, 24);
  h.state().move(sidebarFindKeyboardAction('PageDown', 10000));
  assert.match(render(), /aria-activedescendant="sidebar-find-result-24"/);
  h.state().move(sidebarFindKeyboardAction('PageUp', 10000));
  h.state().move('previous');
  const tail = render();
  assert.match(tail, /aria-activedescendant="sidebar-find-result-9999"/);
  assert.match(tail, /data-search-layer-id="9999"/);
  assert.equal((tail.match(/role="option"/g) || []).length, 16);
  assert.equal(scans, 1);
  assert.equal(h.state().activateCurrent(), true);
  assert.equal(h.calls.find(Array.isArray)[1].id, '9999');
  h.state().disconnect();
});
test('a late Enter cannot select a same-id layer on a replacement page', () => {
  const h = harness();
  h.state().openPanel();
  h.state().setQuery('Find');
  h.state().move('next');
  h.context.pageId = 'other-page';
  assert.equal(h.state().activateCurrent(), false);
  assert.equal(h.calls.some(call => Array.isArray(call) && call[0] === 'activate'), false);
  assert.equal(h.state().open, true);
  assert.equal(h.state().activeIndex, 0);
});
test('Edit Find and Collapse commands dispatch through the keyboard and menu to their live owners', async () => {
  const { viewerFunctionSource } = await import('./viewer-app/viewer-function-test-support.mjs');
  const { SIDEBAR_MAIN_SUBMENUS } = await import('./viewer-app/menu-data.js');
  const source = readFileSync(new URL('viewer-app.js', import.meta.url), 'utf8');
  const h = harness();
  const actions = [];
  const env = {
    state: { activeToolbarMode: 'design' }, document: {body:{classList:{contains:()=>false}}},
    window:{ FigmigEditorUI:{ openSidebarFind: options => h.state().openPanel(null, options?.direction) }},
    runSidebarUtilityAction: action=>actions.push(action),
    vectorToolbeltUi:null, viewerShortcutDirectionalKey:()=>null, viewerShortcutLayerNavigationTarget:()=>null,
    viewerShortcutPrimaryModifier: event=>!!event.metaKey, viewerShortcutNoPrimaryModifier: event=>!event.metaKey,
    isStrokeWidthProfileEditMode:()=>false, prototypeModeShortcutMatches:()=>false, viewerShortcutLayerRenameCommand:()=>null,
  };
  const names = ['shortcutCommandForKeydown','runEditorShortcutCommand','runSidebarMainItemAction','openSidebarFindCommand','openSidebarFind'];
  const api = Function(...Object.keys(env), names.map(name => viewerFunctionSource(source, name)).join('\n') + '\nreturn {shortcutCommandForKeydown,runEditorShortcutCommand,runSidebarMainItemAction};')(...Object.values(env));
  const command = (label, event) => {
    const item = Object.values(SIDEBAR_MAIN_SUBMENUS).flatMap(menu=>menu.items).find(row=>row.label===label);
    assert.ok(item.action, label);
    assert.equal(api.shortcutCommandForKeydown(event), item.action);
    return item.action;
  };
  const find = command('Find', {metaKey:true, key:'f', code:'KeyF'});
  const next = command('Find next', {metaKey:true, shiftKey:true, key:'F', code:'KeyF'});
  const previous = command('Find previous', {metaKey:true, shiftKey:true, key:'D', code:'KeyD'});
  const collapse = command('Collapse layers', {altKey:true, key:'l', code:'KeyL'});
  assert.equal(api.runSidebarMainItemAction(find), true);
  h.state().setQuery('Find');
  assert.equal(api.runEditorShortcutCommand(previous), true);
  assert.equal(h.state().activeIndex, 2);
  assert.equal(api.runSidebarMainItemAction(next), true);
  assert.equal(h.state().activeIndex, 0);
  api.runEditorShortcutCommand(next);
  assert.equal(h.state().activateCurrent(), true);
  assert.equal(h.state().open, false);
  assert.equal(api.runSidebarMainItemAction(next), true);
  assert.equal(h.state().activeIndex, 2, 'resume after the previously selected layer');
  assert.equal(api.runEditorShortcutCommand(collapse), true);
  assert.deepEqual(actions,['collapse-all']);
});
