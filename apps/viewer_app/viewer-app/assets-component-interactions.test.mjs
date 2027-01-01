import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { assetComponentInsertionOffset } from './assets-component-interactions.js';
import { reactAssets,createAssetsContractHarness } from './assets-react-test-utils.mjs';
const {assetKeyboardAction,handleAssetResultKeydown,ASSETS_DRAG_MIME,assetsStore,AssetsPanel,createElement,renderToStaticMarkup}=reactAssets;
const viewerSource=fs.readFileSync(new URL('../viewer-app.js',import.meta.url),'utf8');
const entries=[{id:'button-family',nodeId:'button-family',name:'Button',kind:'set',variantIds:['button-default-variant'],propNames:['State'],pageName:'Source',searchText:'button state'}];

test('typed Assets result keyboard actions keep insertion, Alt swap and primary Enter details distinct',()=>{
 assert.equal(assetKeyboardAction({key:'Enter'}),'insert');assert.equal(assetKeyboardAction({key:' '}),'insert');
 assert.equal(assetKeyboardAction({key:'Enter',metaKey:true}),'details');assert.equal(assetKeyboardAction({key:'Enter',ctrlKey:true}),'details');
 assert.equal(assetKeyboardAction({key:'Enter',altKey:true}),'swap');assert.equal(assetKeyboardAction({key:'Enter',isComposing:true}),'');
});
test('React Assets Enter/Space inserts the concrete variant exactly once and prevents default plus canvas shortcuts',()=>{
 for(const key of ['Enter',' ']){const h=createAssetsContractHarness({entries});h.state().setQuery('Button');const item=h.state().projection.results[0],events=[];
 assert.equal(handleAssetResultKeydown({key,preventDefault:()=>events.push('prevent'),stopPropagation:()=>events.push('stop')},{insert:swap=>h.state().insert(item.sourceId,item.sourceVersion,swap),details(){throw Error('Insertion opened details');}}),true);
 assert.deepEqual(events,['prevent','stop']);assert.equal(h.calls.length,1);assert.equal(h.calls[0].command.type,'insert');assert.equal(h.calls[0].command.sourceId,'button-default-variant');assert.equal(h.calls[0].command.swapSelected,false);}
});
test('React Assets primary Enter opens real details while composition and unrelated keys remain untouched',()=>{
 for(const modifier of ['metaKey','ctrlKey']){const h=createAssetsContractHarness({entries});let owned=0;handleAssetResultKeydown({key:'Enter',[modifier]:true,preventDefault:()=>owned++,stopPropagation:()=>owned++},{insert(){throw Error('Details inserted');},details:()=>h.state().openDetails('button-family')});assert.equal(h.state().details.item.id,'button-family');assert.equal(owned,2);assert.equal(h.calls.length,0);}
 for(const fields of [{key:'Enter',isComposing:true},{key:' ',nativeEvent:{isComposing:true}},{key:'ArrowDown'},{key:'Enter',metaKey:true,altKey:true}]){const fail=()=>{throw Error('Unowned key intercepted');};assert.equal(handleAssetResultKeydown({...fields,preventDefault:fail,stopPropagation:fail},{details:fail,insert:fail}),false);}
});
test('drag insertion centers the decoded default variant on the canvas drop point',()=>{
 assert.equal(ASSETS_DRAG_MIME,'application/x-figmig-component');assert.deepEqual(assetComponentInsertionOffset({id:'1136:10747',x:100,y:200,width:393,height:852},{worldX:1000,worldY:1000}),{x:703.5,y:374});assert.equal(assetComponentInsertionOffset(null,{worldX:0,worldY:0}),null);
});
test('React Assets tiles expose clear, drag, details and accessible concrete insertion contracts',()=>{
 const h=createAssetsContractHarness({entries,store:assetsStore});h.state().setQuery('Button');h.state().openDetails('button-family');assetsStore.getInitialState=assetsStore.getState;
 const markup=renderToStaticMarkup(createElement(AssetsPanel));assert.match(markup,/data-assets-search-clear/);assert.match(markup,/draggable="true"/);assert.match(markup,/data-assets-component-drag-source-id="button-default-variant"/);assert.match(markup,/Press Command\+Enter to view details/);assert.match(markup,/role="dialog"/);assert.match(markup,/data-assets-component-details-insert-id="button-default-variant"/);assert.match(markup,/Insert instance/);h.state().disconnect();
});
test('details and explicit Clear search return typed focus to the invoking Assets surface',()=>{
 const h=createAssetsContractHarness({entries});h.state().setQuery('Button');h.state().openDetails('button-family');assert.equal(h.state().focus.target,'details');h.state().closeDetails();assert.equal(h.state().focus.target,'result');assert.equal(h.state().focus.id,'button-family');h.state().clearSearch();assert.equal(h.state().query,'');assert.equal(h.state().focus.target,'search');assert.equal(h.state().projection.libraries.length,3);
});
test('closing and reopening Assets or invoking Search preserves query until explicit Clear search',()=>{
 const h=createAssetsContractHarness({entries});h.state().setQuery('Button');h.context.mode='none';h.state().publish();h.context.mode='assets';h.state().publish();h.state().focusSearch();assert.equal(h.state().query,'Button');assert.equal(h.state().projection.results[0].id,'button-family');h.state().clearSearch();assert.equal(h.state().query,'');
});
test('drag and details insertion reuse one history, selection, persistence, and reload path', () => {
  const insertStart = viewerSource.indexOf('function insertComponentInstanceFromBrowser(');
  const insertEnd = viewerSource.indexOf('\n    function displayLayerOrder(', insertStart);
  const insertSource = viewerSource.slice(insertStart, insertEnd);
  const finalizeStart = viewerSource.indexOf('function structuralMutationFinalize(');
  const finalizeEnd = viewerSource.indexOf('\n    function ', finalizeStart + 1);
  const finalizeSource = viewerSource.slice(finalizeStart, finalizeEnd);
  const restoreStart = viewerSource.indexOf('function restoreLocalScene()');
  const restoreEnd = viewerSource.indexOf('\n    function ', restoreStart + 1);
  const restoreSource = viewerSource.slice(restoreStart, restoreEnd);

  const h=createAssetsContractHarness({entries});h.state().setQuery('Button');const item=h.state().projection.results[0],session=h.state().startDrag(item);
  h.state().overDrag(session,{x:100,y:200});assert.equal(h.state().drop(session,{x:100,y:200}),true);assert.equal(h.state().endDrag(session,true),false);
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].command.sourceId,'button-default-variant');assert.deepEqual(h.calls[0].command.point,{x:100,y:200});
  assert.equal(h.calls[0].command.sourceVersion,item.sourceVersion);assert.deepEqual(h.calls[0].scope,{scopeKey:'assets-contract',pageId:'page'});
  assert.match(viewerSource,/insert: insertComponentInstanceFromBrowser/);
  assert.match(insertSource, /assetComponentInsertionOffset\(source,\s*targetPoint\)/);
  assert.match(insertSource, /pushLocalHistorySnapshot\('create component instance', \{ historyDomain: 'layers-structure' \}\)/);
  assert.match(insertSource, /structuralMutationFinalize\(nextId,/);
  assert.match(finalizeSource, /focusDocumentSelection\(selectedId,/);
  assert.match(finalizeSource, /persistLocalScene\(\)/);
  assert.match(restoreSource, /applyPersistedDocumentState\(parsed\.documentState\)/);
  assert.match(viewerSource, /restoreLocalScene\(\);/);
});
