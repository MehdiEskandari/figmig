import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import test from 'node:test';
import {createSidebarFindReactAdapter} from './sidebar-find-react-adapter.js';
const {outputFiles}=await build({stdin:{contents:"export {createLayersStore} from './src/features/layers/store';export {createSidebarFindStore} from './src/features/sidebar-find/store';",resolveDir:fileURLToPath(new URL('..',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createLayersStore,createSidebarFindStore}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const source=readFileSync(new URL('../viewer-app.js',import.meta.url),'utf8');
const start=source.indexOf('    function syncSidebarFindChrome()'),end=source.indexOf('    createSidebarFindReactAdapter({',start);
assert.ok(start>=0&&end>start,'Find and Layers must share an explicit panel publication transition');
const nativeBridge=source.slice(end,source.indexOf('    let missingFontsSidebarRestore',end));
assert.match(nativeBridge,/enterContext\(\)[\s\S]*syncSidebarFindChrome\(\)/);
assert.match(nativeBridge,/syncChrome: syncSidebarFindChrome/);
function harness(){
 const layers=createLayersStore(),find=createSidebarFindStore(),calls=[];let selected='frame';
 const row=id=>({id,name:id,parentId:null,depth:0,owner:'document',sourceId:id,glyph:{kind:'static',key:'frame'},hasChildren:false,expanded:false,mask:false,accent:false,visibility:'visible',lock:'unlocked',directlyHidden:false,directlyLocked:false,canRename:true,canDrag:true,canLock:true,canChangeVisibility:true});
 const selection=()=>({directIds:[selected],paintedIds:[selected],ancestorIds:[],primaryId:selected});
 const sync=Function('renderSidebar','renderSidebarPanel',`${source.slice(start,end)};return syncSidebarFindChrome;`)(
  ()=>{calls.push('chrome');layers.getState().isActive();},
  ()=>{calls.push('panel');layers.getState().publishTree();},
 );
 layers.getState().connect({context:()=>({scopeKey:'document',pageId:'page',active:!find.getState().isVisible(),query:''}),tree(){calls.push('tree');return {rows:['frame','text'].map(row),totalCount:2,empty:null,validExpandedIds:[],selection:selection()};},selection,run:()=>true,treePublished(){},persistDisclosure(){},dragIds:()=>[],resolveDrop:()=>null,focusCanvas(){}});
 createSidebarFindReactAdapter({editorUi:{connectSidebarFind:engine=>find.getState().connect(engine)},getContext:()=>({scopeKey:'document',pageId:'page',pageName:'Page',available:true,suppressed:false}),search:()=>[{kind:'layer',id:'text',label:'Text',detail:'Text',iconKey:'text'}],enterContext:sync,syncChrome:sync,userVisiblePages:()=>[{id:'page'}],currentPage:()=>({id:'page'}),buildLayerTreeForPage:()=>({byId:new Map([['text',{}]])}),switchToPage(){},navigateLayerTreeSelection(id){selected=id;calls.push('selection-only');layers.getState().publishSelection();assert.equal(layers.getState().rows.size,0,'selection publication does not project a retired tree');},flashToolHint(){}});
 layers.getState().publishTree();calls.length=0;return {layers,find,calls};
}
test('opening Find retires Layers and explicit Close restores rows and current selection in the same transition',()=>{
 const h=harness();h.find.getState().openPanel();assert.equal(h.layers.getState().rows.size,0);assert.equal(h.calls.includes('tree'),false,'hidden Layers never projects');
 h.find.getState().setQuery('Text');assert.equal(h.calls.includes('tree'),false,'Find queries do not project Layers');
 h.find.getState().close();assert.equal(h.layers.getState().rows.size,2);assert.equal(h.layers.getState().rows.get('frame').selected,true);assert.equal(h.calls.filter(c=>c==='tree').length,1);
});
test('activating a Find result restores the tree after cheap native selection and paints that result',()=>{
 const h=harness();h.find.getState().openPanel();h.find.getState().setQuery('Text');assert.equal(h.find.getState().activateCurrent(),true);assert.equal(h.find.getState().isVisible(),false);
 assert.equal(h.layers.getState().rows.size,2);assert.equal(h.layers.getState().rows.get('text').selected,true);assert.equal(h.layers.getState().rows.get('frame').selected,false);
 assert.ok(h.calls.indexOf('selection-only')<h.calls.indexOf('tree'));assert.equal(h.calls.filter(c=>c==='tree').length,1);
 h.layers.getState().publishSelection();assert.equal(h.calls.filter(c=>c==='tree').length,1,'ordinary selection remains cheap');
});
