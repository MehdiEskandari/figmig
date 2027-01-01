import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { createVectorToolbeltFixture, vectorToolbeltFixtureUrl, assertVectorToolbeltFixture, vectorToolbeltPresentHref, materializeVectorToolbeltNodes, assertVectorToolbeltResult, installVectorToolbeltObserver, vectorToolbeltCaptureError, VECTOR_TOOLBELT_FIXTURE_NAME as name, VECTOR_TOOLBELT_FIXTURE_MARKER as marker, VECTOR_TOOLBELT_FIXTURE_SESSION as sessionKey } from './editor-react-vector-toolbelt-capture.mjs';
import { normalizeUrlImportCoordinates } from '../apps/viewer_app/viewer-app/normalize-url-import.js';
import { mergeVariableLibraryCatalogs } from '../apps/viewer_app/viewer-app/variable-library-catalogs.js';
import { compactPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { simplifyEditableVectorPath } from '../apps/viewer_app/viewer-app/vector-path-simplify.js';
import { offsetEditableVectorPath } from '../apps/viewer_app/viewer-app/vector-path-offset.js';
const require = createRequire(import.meta.url), paper = require('paper'), {PaperOffset} = require('paperjs-offset');
const href = 'http://127.0.0.1:8123/design/?manifest=/vector-toolbelt-fixture.json&audit=1&restore-local-scene=0';
const plain = value => JSON.parse(JSON.stringify(value));
function observer(url=href, token=marker) {
  const storage = new Map([[sessionKey,token]]), location={href:url}, window={FigmaViewerRuntime:{getStateSnapshot:()=>({pageId:'page-1'})},FigmaViewerSessionAccess:{userId:'fixture',mode:'edit',canEdit:true}};
  const context=vm.createContext({window,location,sessionStorage:{getItem:key=>storage.get(key)},URL});
  vm.runInContext(`(${installVectorToolbeltObserver.toString()})(${JSON.stringify({marker,sessionKey,fixtureName:name})})`,context);
  return {window,location,storage,context,read:()=>window.__editorVectorToolbeltFixture.read()};
}
test('deterministic self-contained fixture has a real closed noisy vector and presentable two-page hierarchy',()=>{
  const fixture=createVectorToolbeltFixture();assert.deepEqual(fixture,createVectorToolbeltFixture());assert.equal(fixture.nodes.length,5);assert.equal(new Set(fixture.nodes.map(n=>n.id)).size,5);assert.deepEqual(fixture.imageMap,{});assert.equal(fixture.fontFaceCss,'');
  for(const n of fixture.nodes){const parent=fixture.nodes.find(p=>p.id===n.parentId),page=fixture.pages.find(p=>p.id===n.pageId);assert.ok(page);assert.ok(parent||n.parentId===page.id);assert.equal(n.x,(parent?.x||0)+n.localTransform.m02);assert.equal(n.y,(parent?.y||0)+n.localTransform.m12);assert.equal(n.childCount,fixture.nodes.filter(c=>c.parentId===n.id).length);}
  assert.equal(fixture.nodes[0].prototypeStartingPoint.name,'Vector tools flow');assert.match(fixture.nodes[1].name,/<safe>.*فارسی/);assert.match(fixture.nodes[1].vectorPaths[0].svgPath,/Z$/);
});
test('explicit fixture authorization rejects widened URL scopes before any network request',async()=>{
  const saved=[process.env.FIGMIG_EDITOR_VECTOR_TOOLBELT_CAPTURE,process.env.FIGMIG_EDITOR_FOCUS_CHECK];let requests=0;
  const page=url=>({url:()=>url,request:{get:async()=>{requests++;return{ok:()=>true,json:async()=>createVectorToolbeltFixture()};}}});
  try{delete process.env.FIGMIG_EDITOR_VECTOR_TOOLBELT_CAPTURE;delete process.env.FIGMIG_EDITOR_FOCUS_CHECK;await assert.rejects(assertVectorToolbeltFixture(page(href)),/explicitly/);assert.equal(requests,0);process.env.FIGMIG_EDITOR_VECTOR_TOOLBELT_CAPTURE='1';
    for(const url of [href.replace('127.0.0.1','example.org'),href.replace('http:','https:'),href.replace('/design/','/proto/'),href.replace('/vector-toolbelt-fixture.json','/jobs/private/manifest.json'),href.replace('&audit=1',''),...['doc','branch-id','version-id','share','prototype-flow-session'].map(key=>`${href}&${key}=private`)]){await assert.rejects(assertVectorToolbeltFixture(page(url)));assert.equal(requests,0);}
    await assertVectorToolbeltFixture(page(href));assert.equal(requests,1);delete process.env.FIGMIG_EDITOR_VECTOR_TOOLBELT_CAPTURE;process.env.FIGMIG_EDITOR_FOCUS_CHECK='vector-toolbelt';await assertVectorToolbeltFixture(page(href));assert.equal(requests,2);
    await assert.rejects(assertVectorToolbeltFixture({...page(href),request:{get:async()=>({ok:()=>true,json:async()=>({...createVectorToolbeltFixture(),sourceFile:'Private document'})})}}));
  }finally{for(const [key,value]of [['FIGMIG_EDITOR_VECTOR_TOOLBELT_CAPTURE',saved[0]],['FIGMIG_EDITOR_FOCUS_CHECK',saved[1]]])if(value===undefined)delete process.env[key];else process.env[key]=value;}
});
test('native Present builder preserves exact private route and player never installs the observer',()=>{
  const url=vectorToolbeltPresentHref(href,createVectorToolbeltFixture()),parsed=vectorToolbeltFixtureUrl(url,{player:true});assert.equal(parsed.pathname,'/proto/');assert.equal(parsed.searchParams.get('prototype-flow-session'),'frame-a');assert.equal(new URLSearchParams(parsed.hash.slice(1)).get('selection'),'frame-a');assert.throws(()=>vectorToolbeltFixtureUrl(url));assert.throws(()=>vectorToolbeltFixtureUrl(href,{player:true}));assert.throws(()=>vectorToolbeltPresentHref(`${href}&doc=private`,createVectorToolbeltFixture()));
  for(const other of [url,href.replace('127.0.0.1','example.org'),`${href}&doc=private`,href.replace('&audit=1','')])assert.equal(observer(other).window.__editorVectorToolbeltFixture,undefined);assert.equal(observer(href,'wrong').window.__editorVectorToolbeltFixture,undefined);
});
test('read-only bootstrap wrapper preserves this, arguments and exact return identity; disposal restores its callable',()=>{
  const h=observer(),fixture=createVectorToolbeltFixture(),result=Promise.resolve('native-result'),calls=[],self={receiver:true},args=[fixture,{manifestUrl:'/vector-toolbelt-fixture.json'},'extra'];
  const original=function(...actual){calls.push({self:this,actual});return result;};h.window.FigmaViewerApp={bootstrapViewer:original};const wrapped=h.window.FigmaViewerApp.bootstrapViewer;
  assert.equal(wrapped.apply(self,args),result);assert.equal(calls.length,1);assert.equal(calls[0].self,self);assert.deepEqual(calls[0].actual,args);assert.equal(calls[0].actual[0],fixture);assert.deepEqual(plain(h.read().nodes),fixture.nodes);
  const snapshot=h.read();snapshot.nodes[1].name='tamper';assert.notEqual(fixture.nodes[1].name,'tamper');h.window.__editorVectorToolbeltFixture.dispose();assert.equal(h.window.FigmaViewerApp.bootstrapViewer,original);assert.throws(h.read,/outside/);
});
test('observer rechecks actor, page, URL, source and explicit marker without exposing a stale collection',()=>{
  for(const change of ['actor','page','url','marker','source','identity']){const h=observer(),fixture=createVectorToolbeltFixture();h.window.FigmaViewerApp={bootstrapViewer:()=>undefined};h.window.FigmaViewerApp.bootstrapViewer(fixture,{});h.read();
    if(change==='actor')h.window.FigmaViewerSessionAccess.canEdit=false;if(change==='page')h.window.FigmaViewerRuntime.getStateSnapshot=()=>({pageId:'unknown'});if(change==='url')h.location.href=href.replace('/vector-toolbelt-fixture.json','/fixture.json');if(change==='marker')h.storage.delete(sessionKey);if(change==='source')h.window.FigmaViewerApp.bootstrapViewer({...fixture,sourceFile:'other'},{});if(change==='identity')fixture.nodes.pop();assert.throws(h.read);
  }
  const h=observer();h.window.FigmaViewerApp={bootstrapViewer:()=>undefined};h.window.FigmaViewerApp.bootstrapViewer(createVectorToolbeltFixture(),{documentId:'live'});assert.throws(h.read,/outside/);
});
test('actual bootstrap normalizers retain the observed collection and real syncNodeRecord updates it in place',async()=>{
  const source=await readFile(new URL('../apps/viewer_app/viewer-app.js',import.meta.url),'utf8'),start=source.indexOf('    function syncNodeRecord('),end=source.indexOf('    function applyMixedAutoLayoutEntries(',start);assert.ok(start>0&&end>start);
  const fixture=createVectorToolbeltFixture(),normalized=mergeVariableLibraryCatalogs(normalizeUrlImportCoordinates(fixture));assert.equal(normalized.nodes,fixture.nodes);
  const calls=[],nodes=normalized.nodes,nodeById=new Map(nodes.map(n=>[n.id,n])),h=observer();h.window.FigmaViewerApp={bootstrapViewer:payload=>{assert.equal(payload.nodes,nodes);}};h.window.FigmaViewerApp.bootstrapViewer(fixture,{});const original=plain(h.read());
  const context=vm.createContext({nodes,nodeById,viewerSessionAllowsMutation:()=>true,applyingRealtimeUpdate:false,localHistory:{applying:false,suppressRecordDepth:1},assetsSourceRevisions:{changed:()=>false},scheduleAssetsPublication:()=>{},performanceProfileMutationDepth:1,instancesByMasterId:new Map(),documentAssetResolver:{registerNode:()=>{},unregisterNode:()=>{}},schedulePendingViewerLocationSelectionRestore:()=>{},mirrorNodeMutationToRealtime:(id,next)=>calls.push([id,next]),scheduleCollaborationGeometryChanged:()=>{}});
  const sync=vm.runInContext(`${source.slice(start,end)};syncNodeRecord`,context),before=nodeById.get('vector-fixture-path'),next={...before,name:'Actual native update'};
  assert.equal(sync(next.id,next),true);assert.equal(nodes,fixture.nodes);assert.equal(nodeById.get(next.id),next);assert.equal(fixture.nodes.find(n=>n.id===next.id),next);assert.equal(h.read().nodes.find(n=>n.id===next.id).name,next.name);assert.equal(original.nodes.find(n=>n.id===next.id).name,before.name);assert.equal(calls.length,1);
  const restored=structuredClone(fixture.nodes);restored[1]={...before};nodes.splice(0,nodes.length,...restored);assert.deepEqual(plain(h.read().nodes),restored);assert.equal(h.read().generation,1);
});
test('compact and full persistence records reconstruct exact originals including deleted fields',()=>{
  const fixture=createVectorToolbeltFixture(),before=fixture.nodes[1],next={...before,vectorPaths:[{svgPath:'M 0 0 L 2 2 L 3 0 Z',windingRule:'NONZERO'}],width:3};delete next.opacity;
  for(const record of [next,compactPersistedNodeRecord(before,next)]){const nodes=materializeVectorToolbeltNodes(fixture,{documentState:{updatedNodes:[record],addedNodes:[],removedNodeIds:[]}});assert.deepEqual(nodes.get(before.id),next);for(const n of fixture.nodes)if(n.id!==before.id)assert.deepEqual(nodes.get(n.id),n);}
  for(const documentState of [{updatedNodes:[{id:'unknown'}]},{addedNodes:[{id:'new'}]},{removedNodeIds:[before.id]}])assert.throws(()=>materializeVectorToolbeltNodes(fixture,{documentState}));
});
test('actual Paper geometry satisfies result proof, while label-only, invalid geometry and unrelated paint changes do not',()=>{
  const before=createVectorToolbeltFixture().nodes[1];
  for(const kind of ['simplify','offset']){const result=kind==='simplify'?simplifyEditableVectorPath(paper,before.vectorPaths[0].svgPath,{threshold:-2}):offsetEditableVectorPath(paper,PaperOffset,before.vectorPaths[0].svgPath,{amount:4,join:'round'});assert.ok(result);const after={...before,vectorPaths:[{svgPath:result.path,windingRule:'NONZERO'}]};assertVectorToolbeltResult(before,after,kind);
    for(const bad of [{...after,type:'RECTANGLE'},{...after,x:NaN},{...after,width:0},{...after,fills:[]},{...after,vectorPaths:before.vectorPaths},{...after,absoluteTransform:{...after.absoluteTransform,m02:NaN}}])assert.throws(()=>assertVectorToolbeltResult(before,bad,kind));
  }
});
test('helper uses only real gestures/public reads and bounded diagnostics; persistent tests remove opt-out',async()=>{
  const source=await readFile(new URL('./editor-react-vector-toolbelt-capture.mjs',import.meta.url),'utf8');assert.doesNotMatch(source,/__viewerDebug|force:\s*true|dispatchEvent\(|persistForTest|navigator\.clipboard/);assert.match(source,/searchParams\.delete\('restore-local-scene'\)/);assert.match(source,/observer must match full persisted records/);assert.match(source,/reload proves the observer follows/);assert.match(source,/keyboard\.press\('Enter'\)/);
  const error=Error('original');error.stack=`original\n${'frame\n'.repeat(3000)}`;const detail=vectorToolbeltCaptureError(error,'cleanup');assert.match(detail,/cleanup.*original/s);assert.ok(detail.length<5200);
});
