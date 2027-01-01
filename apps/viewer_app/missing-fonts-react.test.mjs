import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createMissingFontsReactAdapter, createMissingFontsSnapshot } from './viewer-app/missing-fonts-react-adapter.js';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/missing-fonts/store'; export * from './src/features/missing-fonts/policy'; export { MissingFontsDialog } from './src/components/organisms/MissingFontsDialog'; export { MissingFontsSidebar } from './src/components/organisms/MissingFontsSidebar'; export {createElement} from 'react'; export {renderToStaticMarkup} from 'react-dom/server';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner:{js:`import {createRequire} from 'node:module'; const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
const {createMissingFontsStore,missingFontsStore,filteredFontCatalog,filteredReplacementFonts,fontPickerPosition,MissingFontsDialog,MissingFontsSidebar,createElement,renderToStaticMarkup}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function harness(store=createMissingFontsStore()) {
  const calls=[],snapshot={scopeKey:'actor:document:main',sidebarActive:false,query:'',catalog:[{id:'missing',family:'Missing',searchText:'Missing Bold Regular',count:2,styles:'Bold, Regular',sampleNodeId:'a',installed:false,statusLabel:'Missing',statusMessage:'Install Missing',selected:false,preview:{family:'"Missing"',weight:400,style:'normal'}}],missing:[{id:'missing',family:'Missing',count:2,sampleNodeId:'a',styles:[{id:'missing::regular',name:'Regular',count:1,sampleNodeId:'a'},{id:'missing::bold',name:'Bold',count:1,sampleNodeId:'b'}]}],replacements:[{id:'arial',family:'Arial',previewFamily:'Arial',defaultStyle:'Regular'},{id:'serif',family:'serif',previewFamily:'serif',defaultStyle:'Regular'}]};
  let snapshotReads=0;
  const engine={context:()=>({scopeKey:snapshot.scopeKey,sidebarActive:snapshot.sidebarActive,query:snapshot.query}),snapshot:()=>{snapshotReads++;return snapshot;},enterSidebarContext(){calls.push('enter');snapshot.sidebarActive=true;},leaveSidebarContext(){calls.push('leave');snapshot.sidebarActive=false;},navigateSample:id=>calls.push(['sample',id]),showHint:(...args)=>calls.push(['hint',...args]),applyReplacements:replacements=>{calls.push(['apply',replacements]);return 1;}};
  store.getState().connect(engine);return {store,state:()=>store.getState(),snapshot,engine,calls,snapshotReads:()=>snapshotReads};
}
function pending(h,style='missing::regular',font='arial'){h.state().openPicker('missing',style,null);h.state().chooseFont(font);}
test('unconnected controls stay inert and visible metadata is detached from engine objects',()=>{
  const store=createMissingFontsStore();store.getState().openModal();store.getState().apply();assert.equal(store.getState().open,false);
  const h=harness();h.snapshot.sidebarActive=true;h.state().publish();h.snapshot.missing[0].styles[0].name='External';assert.equal(h.state().snapshot.missing[0].styles[0].name,'Regular');assert.ok(Object.isFrozen(h.state().snapshot.missing[0].styles));
  h.state().publish();assert.equal(h.state().snapshot.missing[0].styles[0].name,'External');let changes=0;h.store.subscribe(()=>changes++);h.state().publish();assert.equal(changes,0);
});
test('one missing family auto-expands and open/close delegates sidebar context exactly once',()=>{
  const h=harness();h.state().openModal();h.state().openModal();assert.equal(h.state().expanded.has('missing'),true);assert.equal(h.state().snapshot.sidebarActive,true);assert.deepEqual(h.calls,['enter']);
  h.state().close();h.state().close();assert.deepEqual(h.calls,['enter','leave']);assert.equal(h.state().focus.target,'return');
});
test('pending replacements and expansion survive close/reopen while query/banner reset',()=>{
  const h=harness();h.state().openModal();pending(h);h.state().dismissBanner();h.state().openPicker('missing','missing::bold',null);h.state().setQuery('ari');h.state().close();
  assert.equal(h.state().pending.size,1);h.state().openModal();assert.equal(h.state().bannerDismissed,false);assert.equal(h.state().picker,null);assert.equal(h.state().pending.get('missing::regular').replacementFamily,'Arial');assert.equal(h.state().expanded.has('missing'),true);
});
test('picker search/navigation never commits replacement until choosing a current allowed option',()=>{
  const h=harness();h.state().openModal();h.state().openPicker('missing','missing::regular',{left:12,top:40});h.state().navigateOptions('ArrowUp');assert.equal(h.state().picker.focusedId,'serif');assert.equal(h.state().pending.size,0);
  h.state().setQuery('ari');h.state().navigateOptions('End');assert.equal(h.state().picker.focusedId,'arial');h.state().chooseFont('serif');assert.equal(h.state().pending.size,0);h.state().chooseFont('__proto__');assert.equal(h.state().pending.size,0);
  h.state().chooseFont('arial');assert.equal(h.state().picker,null);assert.equal(h.state().focus.target,'trigger');assert.equal(h.state().focus.id,'missing::regular');
});
test('clear-query and close-picker explicitly return focus to live controls',()=>{
  const h=harness();h.state().openModal();h.state().openPicker('missing','missing::regular',null);h.state().setQuery('none');h.state().clearQuery();assert.equal(h.state().picker.query,'');assert.equal(h.state().focus.target,'search');h.state().closePicker();assert.equal(h.state().focus.target,'trigger');
});
test('catalog/style retirement prunes pending selections and closes their picker without touching remaining drafts',()=>{
  const h=harness();h.state().openModal();pending(h);pending(h,'missing::bold','serif');h.state().openPicker('missing','missing::bold',null);
  h.snapshot.missing[0].styles=h.snapshot.missing[0].styles.filter(row=>row.name==='Regular');h.state().publish();assert.equal(h.state().pending.size,1);assert.equal(h.state().pending.has('missing::regular'),true);assert.equal(h.state().picker,null);assert.equal(h.state().focus.target,'dialog');
});
test('scope replacement retires UI and rejects stale apply/sample events',()=>{
  for(const action of [h=>h.state().apply(),h=>h.state().sample('missing')]){
    const h=harness();h.state().openModal();pending(h);h.snapshot.scopeKey='other:document';action(h);assert.equal(h.state().open,false);assert.equal(h.state().pending.size,0);assert.equal(h.state().expanded.size,0);assert.deepEqual(h.calls,['enter']);
  }
});
test('apply dispatches explicit immutable commands once and collapses partially replaced families',()=>{
  const h=harness();h.state().openModal();pending(h);h.engine.applyReplacements=replacements=>{h.calls.push(['apply',replacements]);h.state().apply();return 1;};h.state().apply();
  const commands=h.calls.filter(call=>Array.isArray(call)&&call[0]==='apply');assert.equal(commands.length,1);assert.deepEqual(commands[0][1],[{missingFamily:'Missing',missingStyle:'Regular',replacementFamily:'Arial',replacementStyle:'Regular'}]);assert.ok(Object.isFrozen(commands[0][1]));assert.ok(Object.isFrozen(commands[0][1][0]));assert.equal(h.state().expanded.has('missing'),false);assert.equal(h.state().snapshot.missing[0].styles.length,2);assert.equal(h.state().pending.size,0);assert.match(h.calls.at(-1)[1],/1 text layers now use Arial/);
});
test('apply refreshes document-derived entries and reentrant scope retirement prevents stale notices',()=>{
  const h=harness();h.state().openModal();pending(h);h.engine.applyReplacements=()=>{h.snapshot.scopeKey='replacement';h.state().publish();return 1;};h.state().apply();assert.equal(h.state().open,false);assert.equal(h.state().applying,false);assert.equal(h.calls.some(call=>call[0]==='hint'),false);
});
test('sample controls pass one existing node to the engine and close without stealing selection focus',()=>{
  const h=harness();h.state().openModal();h.state().sample('missing','missing::bold');assert.deepEqual(h.calls.slice(1,3),[['sample','b'],'leave']);assert.equal(h.state().open,false);assert.notEqual(h.state().focus.target,'return');assert.match(h.calls.at(-1)[1],/Missing Bold/);
  h.snapshot.sidebarActive=true;h.state().publish();h.state().sidebarSample('missing');assert.deepEqual(h.calls.at(-1),['sample','a']);
});
test('closing through outside click preserves native follow-through by issuing no return-focus request',()=>{
  const h=harness();h.state().openModal();const focus=h.state().focus;h.state().close({restoreFocus:false});assert.equal(h.state().focus,focus);assert.equal(h.state().snapshot.sidebarActive,false);
});
test('replacement search excludes source family and picker anchors remain inside the legacy bounds',()=>{
  const h=harness();assert.deepEqual(filteredReplacementFonts(h.snapshot.replacements,'arial',''),[h.snapshot.replacements[1]]);assert.equal(filteredReplacementFonts(h.snapshot.replacements,'','  ARI ').length,1);
  assert.deepEqual(fontPickerPosition({left:20,top:5,width:100},{left:30,top:10,width:200}),{left:12,top:12});assert.deepEqual(fontPickerPosition({left:400,top:200,width:300},{left:0,top:20,width:536}),{left:284,top:170});
  h.snapshot.query='bold';assert.equal(filteredFontCatalog(h.snapshot).length,1);h.snapshot.query='none';assert.equal(filteredFontCatalog(h.snapshot).length,0);
});
test('native snapshot builder preserves installed/missing sorting, sample metrics and style keys without copying nodes',()=>{
  const rows=[{family:'Arial',styles:new Set(['Regular']),count:1,sampleNodeIds:['available']},{family:'Missing',styles:new Set(['Bold']),count:2,sampleNodeIds:['missing']}];
  const snapshot=createMissingFontsSnapshot({scopeKey:'fixture',sidebarActive:true,query:'',fontCatalog:rows,selectedText:{fontFamily:'Missing'},primaryFontFamily:value=>value,normalizeFontFamily:value=>value.toLowerCase(),fontAvailability:family=>({installed:family==='Arial',label:family==='Arial'?'Installed':'Missing'}),nodeForId:()=>({fontFamily:'Missing',fontStyle:'Bold',secretNodeData:'not copied'}),fontFamilyCssValue:value=>`"${value}"`,fontWeightValue:()=>700,textFontStyle:()=> 'normal',missingFontEntries:()=>[{id:'missing',family:'Missing',count:2,sampleNodeIds:['missing']}],missingFontStyleEntries:()=>[{style:'Bold',count:2,sampleNodeIds:['missing']}],missingFontReplacementKey:()=> 'missing::bold',availableReplacementFonts:()=>['Arial'],defaultReplacementFontStyle:()=> 'Regular'});
  assert.equal(snapshot.catalog[0].family,'Missing');assert.equal(snapshot.catalog[0].selected,true);assert.equal(snapshot.catalog[0].preview.weight,700);assert.equal(snapshot.missing[0].styles[0].id,'missing::bold');assert.equal(snapshot.replacements[0].id,'arial');assert.equal(JSON.stringify(snapshot).includes('secretNodeData'),false);
});
test('catalog filtering matches native fallback-family and multi-style queries exactly',()=>{
  const rows=[{family:'Display, Fallback',styles:new Set(['Regular','Bold']),count:1,sampleNodeIds:['a']},{family:'No authored style',styles:new Set(),count:1,sampleNodeIds:['b']}];
  const snapshot=createMissingFontsSnapshot({scopeKey:'fixture',sidebarActive:true,query:'',fontCatalog:rows,selectedText:null,primaryFontFamily:value=>value.split(',')[0],normalizeFontFamily:value=>value.toLowerCase(),fontAvailability:()=>({installed:true,label:'Installed'}),nodeForId:()=>null,fontFamilyCssValue:value=>value,fontWeightValue:()=>400,textFontStyle:()=> 'normal',missingFontEntries:()=>[],missingFontStyleEntries:()=>[],missingFontReplacementKey:()=>'',availableReplacementFonts:()=>[],defaultReplacementFontStyle:()=> 'Regular'});
  assert.equal(snapshot.catalog[0].family,'Display');assert.equal(snapshot.catalog[0].styles,'Bold, Regular');assert.equal(snapshot.catalog[1].styles,'Regular');
  for(const query of ['fallback','regular bold','bold regular','bold, regular','  DISPLAY ','regular','not present','']){
    const needle=query.trim().toLowerCase();
    const native=rows.filter(row=>!needle||`${row.family} ${[...row.styles].join(' ')}`.toLowerCase().includes(needle)).map(row=>row.family);
    assert.deepEqual(filteredFontCatalog({...snapshot,query}).map(row=>row.id),native,query);
  }
});
test('React markup preserves control contracts and escapes untrusted font labels',()=>{
  const h=harness(missingFontsStore);h.snapshot.missing[0].family='<unsafe>';h.snapshot.catalog[0].family='<unsafe>';h.state().publish();h.state().openModal();h.state().openPicker('missing','missing::regular',null);missingFontsStore.getInitialState=missingFontsStore.getState;
  const markup=renderToStaticMarkup(createElement(MissingFontsDialog));assert.ok(markup.includes('&lt;unsafe&gt;'));assert.ok(!markup.includes('<unsafe>'));assert.match(markup,/id="missing-font-picker-search"/);assert.match(markup,/role="listbox"/);assert.match(markup,/aria-disabled="true"/);assert.match(markup,/rel="noreferrer"/);assert.ok(!markup.includes('aria-modal="true"'));
  const sidebar=renderToStaticMarkup(createElement(MissingFontsSidebar));assert.match(sidebar,/data-font-sample-node-id="a"/);assert.match(sidebar,/font-synthesis:none/);h.state().disconnect();
});
test('adapter is a command boundary and reports a missing React bundle explicitly',()=>{
  const calls=[];let engine;const ui={connectMissingFonts:value=>engine=value,openMissingFonts:()=>calls.push('open'),closeMissingFonts:value=>calls.push(['close',value]),publishMissingFonts:()=>calls.push('publish'),isMissingFontsOpen:()=>true};
  const context={scopeKey:'test',sidebarActive:false,query:''};
  const adapter=createMissingFontsReactAdapter({getContext:()=>context,getSnapshot:()=>({}),enterSidebarContext(){},leaveSidebarContext(){},applyReplacements:()=>3,navigateSelection:id=>calls.push(['sample',id]),flashToolHint(){},editorUi:ui});adapter.openMissingFontsModal();adapter.renderMissingFontsModal();adapter.closeMissingFontsModal({restoreFocus:false});assert.equal(adapter.isMissingFontsOpen(),true);assert.equal(engine.context(),context);engine.navigateSample('a');assert.deepEqual(calls,['open','publish',['close',{restoreFocus:false}],['sample','a']]);assert.throws(()=>createMissingFontsReactAdapter({editorUi:null}),/Refresh the page/);
});

test('catalog sample navigation owns dismissal before sidebar context retires the row',()=>{
  const h=harness();h.state().openModal();const focus=h.state().focus;h.state().sidebarSample('missing');
  assert.deepEqual(h.calls,['enter',['sample','a'],'leave']);assert.equal(h.state().open,false);assert.equal(h.state().snapshot.sidebarActive,false);assert.equal(h.state().focus,focus);
  h.state().sidebarSample('missing');assert.equal(h.calls.length,3);
});

test('closed Fonts surfaces publish context without scanning font metadata',()=>{
  const h=harness();assert.equal(h.snapshotReads(),0);
  for(let index=0;index<100;index++)h.state().publish();
  assert.equal(h.snapshotReads(),0);assert.equal(h.state().snapshot.scopeKey,h.snapshot.scopeKey);
  h.snapshot.sidebarActive=true;h.state().publish();assert.equal(h.snapshotReads(),1);assert.equal(h.state().snapshot.catalog.length,1);
  h.snapshot.sidebarActive=false;h.snapshot.query='layer';h.state().publish();assert.equal(h.snapshotReads(),1);assert.equal(h.state().snapshot.sidebarActive,false);assert.equal(h.state().snapshot.query,'layer');
  let changes=0;h.store.subscribe(()=>changes++);for(let index=0;index<100;index++)h.state().publish();assert.equal(h.snapshotReads(),1);assert.equal(changes,0);
});

test('closed drafts retain same-scope replacements and prune changed metadata when reopened',()=>{
  const h=harness();h.state().openModal();pending(h);pending(h,'missing::bold','serif');h.state().close();const reads=h.snapshotReads();
  h.snapshot.missing[0].styles=h.snapshot.missing[0].styles.filter(row=>row.name==='Regular');h.state().publish();assert.equal(h.snapshotReads(),reads);assert.equal(h.state().pending.size,2);
  h.state().openModal();assert.equal(h.state().pending.size,1);assert.equal(h.state().pending.has('missing::regular'),true);assert.equal(h.state().snapshot.missing[0].styles.length,1);
});

test('hidden context changes retire drafts without scanning or restoring a previous sidebar',()=>{
  const h=harness();h.state().openModal();pending(h);h.state().close();const reads=h.snapshotReads(),calls=[...h.calls],previousScope=h.snapshot.scopeKey;
  h.snapshot.scopeKey='other:document';h.state().publish();assert.equal(h.snapshotReads(),reads);assert.equal(h.state().pending.size,0);assert.equal(h.state().expanded.size,0);assert.equal(h.state().snapshot.catalog.length,0);assert.deepEqual(h.calls,calls);
  h.snapshot.scopeKey=previousScope;h.state().publish();assert.equal(h.snapshotReads(),reads);assert.equal(h.state().pending.size,0);h.state().openModal();assert.equal(h.state().pending.size,0);assert.equal(h.state().snapshot.catalog.length,1);
});

test('first openness read after a scope change retires the modal before native chrome reads it',()=>{
  const h=harness();h.state().openModal();pending(h);const reads=h.snapshotReads();
  assert.equal(h.state().isOpen(),true);assert.equal(h.snapshotReads(),reads);
  h.snapshot.scopeKey='actor:document:other-branch';assert.equal(h.state().isOpen(),false);
  assert.equal(h.snapshotReads(),reads);assert.equal(h.state().pending.size,0);assert.equal(h.state().expanded.size,0);assert.equal(h.state().returnFocus,null);assert.deepEqual(h.calls,['enter']);
  h.state().close();assert.deepEqual(h.calls,['enter']);
});
