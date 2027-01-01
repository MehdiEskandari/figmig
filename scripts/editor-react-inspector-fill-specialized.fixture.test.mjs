import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createInspectorFillSpecializedFixture, specializedFillUrl, assertSpecializedFillFootprint,
  captureInspectorFillSpecialized, installSpecializedFillReadonlyServices,
  toggleSpecializedFillExport, assertSpecializedFillPageSelection,
  FILL_SPECIALIZED_NAME, FILL_SPECIALIZED_MANIFEST, FILL_SPECIALIZED_SESSION,
  FILL_SPECIALIZED_VIEW_DOCUMENT } from './editor-react-inspector-fill-specialized.mjs';
import { materializeInspectorFillRecords } from './editor-react-inspector-fill-capture.mjs';
import { createLocalObjectRecordUtils } from '../apps/viewer_app/viewer-app/local-object-record-utils.js';
import { buildMixedInspectorSelectionAggregate } from '../apps/viewer_app/viewer-app/mixed-inspector-selection-utils.js';
import { mixedTextSelectionNodes } from '../apps/viewer_app/viewer-app/mixed-text-inspector.js';
import { createInspectorFillPresentation } from '../apps/viewer_app/viewer-app/inspector-fill-presentation.js';
import { frameSupportsBackgroundVisibleInExports } from '../apps/viewer_app/inspector/fill-section.js';
import { viewerFunctionSource } from '../apps/viewer_app/viewer-app/viewer-function-test-support.mjs';
import { paintColorVariableId } from '../apps/viewer_app/data/paint-variable-bindings.js';
import * as utils from '../apps/viewer_app/core/utils.js';
import { createSelectionController } from '../apps/viewer_app/state/selection-controller.js';

const source=readFileSync(new URL('../apps/viewer_app/viewer-app.js',import.meta.url),'utf8');
const native=(name,env)=>Function('env',`with(env){return (${viewerFunctionSource(source,name)});}`)(env);
const href=`http://127.0.0.1:9123/design/?manifest=${FILL_SPECIALIZED_MANIFEST}&audit=1#page=page-1`;
function localTools(fixture) {
  const pages=new Map(fixture.pages.map(page=>[page.id,page]));
  return createLocalObjectRecordUtils({state:{localObjects:fixture.figmigEditorState.localObjects},pageById:pages,
    currentPage:()=>pages.get('page-1'),sanitizeLocalObjectParentId:value=>value,worldRectForItem:item=>item,
    currentPageBackgroundColor:()=> '#353B48',rgbaParts:()=>({r:53,g:59,b:72,a:1})});
}
const {outputFiles}=await build({stdin:{contents:`export {InspectorFillSection} from './src/components/organisms/InspectorFillSection';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';`,resolveDir:fileURLToPath(new URL('../apps/viewer_app',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner:{js:`import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
const ui=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function presentation() {
  const env={utils,clamp:utils.clamp,paintColorVariableId,variableById:new Map(),designVariableDisplayName:item=>item.name,
    shortType:value=>String(value).toLowerCase(),sceneDocumentImageHref:()=>''};
  for(const name of ['rgbaParts','figmaColorChannelByte','rgbaToHex','colorHexToken','paintDisplayColor','paintPreviewBackground','paintKindLabel','designVariableNameForPaint','designVariableInspectorLabel','assetPreviewUrlForPaint']) env[name]=native(name,env);
  const projector=createInspectorFillPresentation(env);
  return {read:input=>projector.read({active:true,editable:true,...input}),html:input=>ui.renderToStaticMarkup(ui.createElement(ui.InspectorFillSection,{snapshot:projector.read({active:true,editable:true,...input}),open:true,callbacks:{command(){},field(){},scrub(){},reorder(){}}}))};
}

test('specialized fixture is detached, native-normalized and cannot overwrite the existing Fill fixture',()=>{
  const f=createInspectorFillSpecializedFixture(), before=structuredClone(f), tools=localTools(f);
  assert.deepEqual(f,JSON.parse(JSON.stringify(f)));assert.deepEqual(f,createInspectorFillSpecializedFixture());
  assert.equal(f.sourceFile,FILL_SPECIALIZED_NAME);assert.notEqual(f.sourceFile,'Inspector Fill migration fixture');
  assert.equal(new Set(f.nodes.map(node=>node.id)).size,f.nodes.length);
  assert.deepEqual(f.figmigEditorState.localObjects,JSON.parse(JSON.stringify(tools.normalizeLocalObjectsCollection(f.figmigEditorState.localObjects))));
  assert.deepEqual(f.nodes.find(node=>node.id==='special-text-a').fills,tools.inspectorNodeForLocalObject(f.figmigEditorState.localObjects.find(node=>node.kind==='text')).fills);
  assert.deepEqual(f.imageMap,{});assert.deepEqual(f.providerFillStyleCatalogs,[]);
  f.nodes[1].fills[0].color='#000000';assert.deepEqual(createInspectorFillSpecializedFixture(),before);
});

test('exact URL guard rejects user documents, other fixtures and ambiguous scope before any storage access',async()=>{
  assert.equal(specializedFillUrl(href).pathname,'/design/');
  const view=new URL(href);view.searchParams.set('doc',FILL_SPECIALIZED_VIEW_DOCUMENT);assert.equal(specializedFillUrl(view.href,{readonly:true}).searchParams.get('doc'),FILL_SPECIALIZED_VIEW_DOCUMENT);
  for(const url of ['https://example.com/design/?manifest=/inspector-fill-specialized-fixture.json&audit=1',href.replace('/inspector-fill-specialized-fixture.json','/fixture.json'),`${href.split('#')[0]}&doc=8123`,`${href.split('#')[0]}&audit=1`,`${href.split('#')[0]}&share=123`,href.replace('page-1','page-2'),href+'&version=wrong']) assert.throws(()=>specializedFillUrl(url));
  assert.throws(()=>specializedFillUrl(view.href));
  const old=process.env.FIGMIG_EDITOR_INSPECTOR_FILL_SPECIALIZED;delete process.env.FIGMIG_EDITOR_INSPECTOR_FILL_SPECIALIZED;
  try{await assert.rejects(()=>captureInspectorFillSpecialized({page:new Proxy({},{get(){assert.fail('Browser accessed without explicit opt-in');}})}),/explicitly enabled/);}finally{if(old!==undefined)process.env.FIGMIG_EDITOR_INSPECTOR_FILL_SPECIALIZED=old;}
});

test('actual native mixed-text aggregate and current Atomic controls expose uniform vs differing replacement',()=>{
  const f=createInspectorFillSpecializedFixture(), records=new Map(f.nodes.map(node=>[node.id,node])),tools=localTools(f),p=presentation();
  const entry=id=>({owner:'document',sourceId:id,record:records.get(id),inspectorNode:records.get(id)});
  for(const entries of [[entry('special-text-a'),entry('special-text-b')],[entry('special-text-a'),{owner:'local',sourceId:'special-local-text',inspectorNode:tools.inspectorNodeForLocalObject(f.figmigEditorState.localObjects.find(node=>node.id==='special-local-text'))}]]) {
    assert.equal(mixedTextSelectionNodes({entries},node=>node.type==='TEXT').length,2);
    const node=buildMixedInspectorSelectionAggregate(entries), snapshot=p.read({node,route:'mixed-text'}),html=p.html({node,route:'mixed-text'});
    assert.equal(snapshot.kind,'rows');assert.equal(snapshot.rows[0].opacity.mode,'picker');assert.match(html,/data-inspector-fill-action="opacity-picker"/);assert.doesNotMatch(html,/replace mixed content/);
  }
  const node=buildMixedInspectorSelectionAggregate([entry('special-text-a'),entry('special-text-other')]);
  const snapshot=p.read({node,route:'mixed-text'});assert.equal(snapshot.kind,'mixed');assert.equal(snapshot.header.addMode,'replace');
  assert.match(p.html({node,route:'mixed-text'}),/Click \+ to replace mixed content/);
});

test('actual native export capability and Atomic checkbox admit only eligible single document/local Frames',()=>{
  const f=createInspectorFillSpecializedFixture(),tools=localTools(f),p=presentation();
  const doc=f.nodes.find(node=>node.id==='special-export'),local=f.figmigEditorState.localObjects.find(node=>node.id==='special-local-export');
  for(const node of [doc,{...tools.inspectorNodeForLocalObject(local),backgroundVisible:local.backgroundVisible}]) {
    assert.equal(frameSupportsBackgroundVisibleInExports(node),true);assert.equal(p.read({node}).exportVisibility.checked,true);
    assert.match(p.html({node}),/data-inspector-fill-action="export-visibility"/);
    assert.equal(p.read({node:{...node,backgroundVisible:false}}).exportVisibility.checked,false);
    for(const denied of [{...node,__mixedSelection:true},{...node,type:'RECTANGLE'},{...node,exportSettings:[]},{...node,fills:[]}]) assert.equal(frameSupportsBackgroundVisibleInExports(denied),false);
  }
});

test('export browser action clicks the real associated label and still requires exact checkbox state change',async()=>{
  let checked=true,clicks=0;
  const section={getByRole(role,options){assert.equal(role,'checkbox');assert.equal(options.name,'Show in exports');return {isChecked:async()=>checked,uncheck:()=>assert.fail('Covered input is not the pointer owner')};},
    locator(selector){assert.equal(selector,'label.design-fill-export-visibility');return {click:async options=>{assert.equal(options,undefined,'No forced click');clicks++;checked=!checked;}};}};
  await toggleSpecializedFillExport(section);assert.equal(checked,false);assert.equal(clicks,1);
  section.locator=()=>({click:async()=>{}});await assert.rejects(()=>toggleSpecializedFillExport(section),/associated checkbox/);
  const node=createInspectorFillSpecializedFixture().nodes.find(node=>node.id==='special-export');
  assert.match(presentation().html({node}),/<label class="design-fill-export-visibility"[^>]*><input[^>]*data-inspector-fill-action="export-visibility"[\s\S]*design-fill-export-visibility-control/);
});

test('locked/read-only current SSR keeps inspection while denying writes, and replacement routes are absent',()=>{
  const p=presentation(),node=createInspectorFillSpecializedFixture().nodes.find(node=>node.id==='special-locked');
  const snapshot=p.read({node,editable:false}),html=p.html({node,editable:false});
  assert.equal(snapshot.rows[0].controls.openEditor,true);assert.equal(snapshot.rows[0].hex.enabled,false);assert.equal(snapshot.header.add,false);
  assert.match(html,/data-inspector-fill-field="hex"/);assert.match(html,/readOnly=""/);
  for(const route of ['scale','prototype','local-slice','page','connector']) assert.equal(p.read({node,route}).visible,false);
  for(const route of ['vector-point','line','local-section','mixed-text']) assert.equal(p.read({node,route}).visible,true);
});

test('empty-page browser oracle executes the native page selection contract and rejects retained targets',()=>{
  const state={pageId:'page-1',selectedId:'special-text-a',selectedLayerTreeId:'special-text-a',selectedLayerTreeIds:['special-text-a'],activeLocalObjectId:null};
  createSelectionController(state).commit({targetKind:'page'});
  assertSpecializedFillPageSelection(state);
  for(const change of [{selectedId:null},{selectedId:'special-text-a'},{selectedLayerTreeId:'special-text-a'},{selectedLayerTreeIds:['special-text-a']},{activeLocalObjectId:'special-local-text'},{pageId:'page-2'}]) {
    assert.throws(()=>assertSpecializedFillPageSelection({...state,...change}));
  }
});

test('complete-record footprint accepts only exact paint or export field changes and rejects unrelated/default materialization',()=>{
  const f=createInspectorFillSpecializedFixture(),before=materializeInspectorFillRecords(f,null),after=structuredClone(before);
  after.documents.get('special-text-a').fills[0].opacity=.61;
  after.locals.find(record=>record.id==='special-local-text').fills[0].opacity=.61;
  assert.doesNotThrow(()=>assertSpecializedFillFootprint(before,after,['document:special-text-a','local:special-local-text']));
  after.locals.find(record=>record.id==='special-local-text').text='wrong';assert.throws(()=>assertSpecializedFillFootprint(before,after,['document:special-text-a','local:special-local-text']));
  const exported=structuredClone(before);exported.locals.find(record=>record.id==='special-local-export').backgroundVisible=false;
  assert.doesNotThrow(()=>assertSpecializedFillFootprint(before,exported,['local:special-local-export'],'backgroundVisible'));
  exported.locals.find(record=>record.id==='special-local-export').fills[0].opacity=.4;assert.throws(()=>assertSpecializedFillFootprint(before,exported,['local:special-local-export'],'backgroundVisible'));
});

function service({url,marker='1'}={}) {
  const nativeCalls=[],context={URL,Response,location:{href:url||`http://localhost:9123/design/?manifest=${FILL_SPECIALIZED_MANIFEST}&audit=1&doc=${FILL_SPECIALIZED_VIEW_DOCUMENT}#page=page-1`},sessionStorage:{getItem:key=>key===FILL_SPECIALIZED_SESSION?marker:null}};
  context.window={fetch:(...args)=>{nativeCalls.push(args);return Promise.resolve(new Response('{}'));}};
  const installed=vm.runInNewContext(`(${installSpecializedFillReadonlyServices.toString()})()`,context);
  return {installed,context,nativeCalls,fetch:context.window.fetch};
}
test('readonly transport returns viewer from actual document endpoint and never grants mutation APIs',async()=>{
  const h=service();assert.equal(h.installed,true);
  const result=await (await h.fetch(`/v1/documents/${FILL_SPECIALIZED_VIEW_DOCUMENT}`)).json();assert.equal(result.your_role,'viewer');assert.equal(result.owner_user_id,'different-owner');
  assert.equal((await h.fetch(`/v1/documents/${FILL_SPECIALIZED_VIEW_DOCUMENT}`,{method:'PATCH',body:'{}'})).status,501);
  assert.equal(h.context.window.__fillSpecializedReadonlyTransport.unexpected.length,1);
  assert.equal((await h.fetch(`/v1/documents/${FILL_SPECIALIZED_VIEW_DOCUMENT}/session`,{method:'POST'})).status,503);
  assert.equal(service({marker:null}).installed,false);
  assert.equal(service({url:href}).installed,false);
  assert.equal(service({url:`http://localhost:9123/design/?manifest=${FILL_SPECIALIZED_MANIFEST}&audit=1&doc=8123`}).installed,false);
});

test('readonly member service permits only the native bounded GET limit query',async()=>{
  const h=service(),path='/v1/workspaces/00000000-0000-4000-8000-000000000f82/members';
  assert.match(readFileSync(new URL('../apps/viewer_app/viewer-app/comments-account-service.js',import.meta.url),'utf8'),/members\?limit=200/);
  assert.deepEqual(await (await h.fetch(`${path}?limit=200`)).json(),{members:[]});
  for(const url of [`${path}?limit=201`,`${path}?limit=200&limit=200`,`${path}?limit=200&offset=0`,`${path}?foo=200`,`${path.replace('f82','f83')}?limit=200`]) assert.equal((await h.fetch(url)).status,501);
  assert.equal((await h.fetch(`${path}?limit=200`,{method:'POST'})).status,501);
  assert.equal(h.context.window.__fillSpecializedReadonlyTransport.unexpected.length,6);
});
