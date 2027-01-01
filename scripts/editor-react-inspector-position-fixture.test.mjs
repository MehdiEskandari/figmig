import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createInspectorPositionFixture,inspectorPositionFixtureUrl,assertInspectorPositionFixture,materializeInspectorPositionNodes} from './editor-react-inspector-position-capture.mjs';
import {createInspectorVectorPointFixture,inspectorVectorPointUrl} from './editor-react-inspector-vector-point-capture.mjs';
const href='http://127.0.0.1:8123/design/?manifest=/inspector-position-fixture.json&audit=1';
test('Position fixture is deterministic private source with coherent parent/page transforms and AL cases',()=>{
 const fixture=createInspectorPositionFixture();assert.deepEqual(fixture,createInspectorPositionFixture());assert.equal(new Set(fixture.nodes.map(node=>node.id)).size,fixture.nodes.length);assert.equal(fixture.pages.length,2);assert.deepEqual(fixture.imageMap,{});
 for(const node of fixture.nodes){const parent=fixture.nodes.find(item=>item.id===node.parentId);assert.ok(fixture.pages.some(page=>page.id===node.pageId));assert.equal(node.x,(parent?.x||0)+node.localTransform.m02);assert.equal(node.y,(parent?.y||0)+node.localTransform.m12);assert.equal(node.childCount,fixture.nodes.filter(item=>item.parentId===node.id).length);}
 assert.equal(fixture.nodes.find(node=>node.id==='position-flow').layoutPositioning,'FLOW');assert.equal(fixture.nodes.find(node=>node.id==='position-absolute').layoutPositioning,'ABSOLUTE');assert.equal(fixture.nodes.find(node=>node.id==='position-locked').locked,true);
});
test('Position URL guard rejects live scope and unrelated manifests before requests',async()=>{
 const oldCapture=process.env.FIGMIG_EDITOR_INSPECTOR_POSITION_CAPTURE,oldFocus=process.env.FIGMIG_EDITOR_FOCUS_CHECK;
 try{delete process.env.FIGMIG_EDITOR_INSPECTOR_POSITION_CAPTURE;delete process.env.FIGMIG_EDITOR_FOCUS_CHECK;let requests=0;const page=url=>({url:()=>url,request:{get:async()=>{requests++;return {ok:()=>true,json:async()=>createInspectorPositionFixture()};}}});
 await assert.rejects(assertInspectorPositionFixture(page(href)),/explicitly/);assert.equal(requests,0);process.env.FIGMIG_EDITOR_INSPECTOR_POSITION_CAPTURE='1';
 for(const value of [href.replace('127.0.0.1','example.com'),href.replace('http:','https:'),href.replace('/design/','/proto/'),href.replace('/inspector-position-fixture.json','/jobs/private/manifest.json'),href.replace('&audit=1',''),...['doc','branch-id','version-id','share','prototype-flow-session'].map(key=>`${href}&${key}=private`)]){assert.throws(()=>inspectorPositionFixtureUrl(value));await assert.rejects(assertInspectorPositionFixture(page(value)));assert.equal(requests,0);}
 await assertInspectorPositionFixture(page(href));assert.equal(requests,1);await assert.rejects(assertInspectorPositionFixture({url:()=>href,request:{get:async()=>({ok:()=>true,json:async()=>({sourceFile:'Actual private document',nodes:[]})})}}));
 }finally{if(oldCapture===undefined)delete process.env.FIGMIG_EDITOR_INSPECTOR_POSITION_CAPTURE;else process.env.FIGMIG_EDITOR_INSPECTOR_POSITION_CAPTURE=oldCapture;if(oldFocus===undefined)delete process.env.FIGMIG_EDITOR_FOCUS_CHECK;else process.env.FIGMIG_EDITOR_FOCUS_CHECK=oldFocus;}
});
test('persisted proof materializes native full records while rejecting unowned IDs and protecting fixture',()=>{
 const fixture=createInspectorPositionFixture(),before=structuredClone(fixture),record={...fixture.nodes[1],x:99};const result=materializeInspectorPositionNodes(fixture,{documentState:{updatedNodes:[record]}});assert.equal(result.get(record.id).x,99);assert.deepEqual(fixture,before);
 assert.throws(()=>materializeInspectorPositionNodes(fixture,{documentState:{updatedNodes:[{id:'external'}]}}));assert.throws(()=>materializeInspectorPositionNodes(fixture,{documentState:{addedNodes:[fixture.nodes[0]]}}));assert.equal(materializeInspectorPositionNodes(fixture,{documentState:{removedNodeIds:['position-a']}}).has('position-a'),false);
});
test('Position helper uses actual production reads, UI gestures and explicit complete-record history evidence',async()=>{
 const capture=await readFile(new URL('./editor-react-inspector-position-capture.mjs',import.meta.url),'utf8'),viewer=await readFile(new URL('../apps/viewer_app/viewer-app.js',import.meta.url),'utf8');assert.match(viewer,/getStateSnapshot: viewerDebugApi\.getStateSnapshot/);assert.match(capture,/one Undo restores complete records/);assert.match(capture,/one Redo restores complete records/);assert.match(capture,/restore-local-scene/);assert.doesNotMatch(capture,/__viewerDebug|force:\s*true|dispatchEvent\(|navigator\.clipboard|FigmaViewerApp\.(bootstrapViewer|set)/);
});
test('vector-point fixture carries actual curve, native Line and parent-scoped local path records',()=>{
 const fixture=createInspectorVectorPointFixture();assert.deepEqual(fixture,createInspectorVectorPointFixture());
 assert.equal(fixture.nodes.find(node=>node.id==='position-line').type,'LINE');
 assert.match(fixture.nodes.find(node=>node.id==='position-vector').vectorPaths[0].svgPath,/ C /);
 const local=fixture.figmigEditorState.localObjects[0],parent=fixture.nodes.find(node=>node.id===local.parentId);
 assert.equal(local.pageId,parent.pageId);assert.equal(local.points[0].x-parent.x,45);assert.equal(local.points[0].y-parent.y,165);
 for(const page of fixture.pages)assert.equal(page.nodeCount,fixture.nodes.filter(node=>node.pageId===page.id).length);
 assert.deepEqual(materializeInspectorPositionNodes(fixture,null),new Map(fixture.nodes.map(node=>[node.id,node])));
});
test('vector-point baseline rejects nonprivate URLs and authenticated or player scope',()=>{
 const url='http://127.0.0.1:8123/design/?manifest=/inspector-vector-point-fixture.json&audit=1';
 assert.equal(inspectorVectorPointUrl(url).href,url);
 for(const value of [url.replace('127.0.0.1','example.com'),url.replace('http:','https:'),url.replace('/design/','/proto/'),url.replace('/inspector-vector-point-fixture.json','/jobs/private/manifest.json'),url.replace('&audit=1',''),...['doc','branch-id','version-id','share','prototype-flow-session','prototype-flow-session-mode'].map(key=>`${url}&${key}=private`)])assert.throws(()=>inspectorVectorPointUrl(value));
});
