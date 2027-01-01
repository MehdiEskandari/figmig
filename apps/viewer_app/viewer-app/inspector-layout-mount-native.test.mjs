import { installCanvasPrototypeFlowsHarness, installInspectorAppearanceHarness, installInspectorFillHarness } from './inspector-session-test-support.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {parseAst} from 'rolldown/parseAst';
import {createInspectorLayoutPresentation} from './inspector-layout-presentation.js';
import {createInspectorLayoutReactAdapter} from './inspector-layout-react-adapter.js';
const source=readFileSync(new URL('../viewer-app.js',import.meta.url),'utf8'),bodies=new Map();
function visit(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionDeclaration'&&n.id)bodies.set(n.id.name,source.slice(n.start,n.end));for(const v of Object.values(n))if(Array.isArray(v))v.forEach(visit);else if(v&&typeof v==='object')visit(v);}visit(parseAst(source));
const native=(name,env)=>Function('env',`with(env){return (${bodies.get(name)});}`)(env);
const {outputFiles}=await build({stdin:{contents:"export {createInspectorLayoutStore} from './src/features/inspector-layout/store';",resolveDir:fileURLToPath(new URL('..',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createInspectorLayoutStore}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

for(const kind of ['padding','gap'])test(`actual canvas ${kind} entry cancels the Inspector owner before reading/capturing restored geometry and honors a publishing veto`,()=>{
  const state={activeTool:'move',activeMoveTool:'move'},events=[];
  let node={id:'frame',pageId:'page',itemSpacing:90,paddingLeft:90},veto=false;
  const env={state,el:{sceneStage:{}},prepareInspectorSessionMutation(){events.push('retire');if(veto)return false;node={...node,itemSpacing:12,paddingLeft:12};return true;},
    selectedNode:()=>{events.push('read');return node;},currentPage:()=>({id:'page'}),scenePointFromClient:()=>({worldX:10,worldY:20}),
    autoLayoutInfo:()=>({layoutMode:'HORIZONTAL'}),autoLayoutCanvasHoverAtWorldPoint:()=>({kind,side:kind==='padding'?'left':null}),
    currentAutoLayoutGapValue:n=>n.itemSpacing,currentAutoLayoutPaddingValue:n=>n.paddingLeft,cloneNodeRecord:structuredClone,
    nextAutoLayoutPointerInteractionId:()=> 'gesture',publishAutoLayoutPointerLifecycle:()=>events.push('publish'),setAutoLayoutHover:()=>{},
    clearAndSyncSmartGuides:()=>{},clearDragDropTarget:()=>{},setPointerCaptureSafe:()=>events.push('capture')};
  const start=native(kind==='padding'?'startAutoLayoutPaddingDrag':'startAutoLayoutGapDrag',env);
  assert.equal(start({button:0,pointerId:7,clientX:10,clientY:20}),true);
  const gesture=state[kind==='padding'?'autoLayoutPaddingDrag':'autoLayoutGapDrag'];
  assert.equal(gesture.snapshot.paddingLeft,12);assert.equal(gesture[kind==='padding'?'initialPadding':'initialGap'],12);
  assert.deepEqual(events,['retire','read','publish','capture']);
  events.length=0;veto=true;assert.equal(start({button:0,pointerId:8}),false);assert.deepEqual(events,['retire']);
});

test('actual legacy geometry and canvas field ingress publish authoritative records through the real Layout store without DOM writes',()=>{
  const node={id:'shape',pageId:'page',type:'RECTANGLE',width:80,height:20},nodes=new Map([[node.id,node]]);
  const projector=createInspectorLayoutPresentation({nodeById:nodes,childrenById:new Map(),autoLayoutInfo:()=>null,parentForInspector:()=>null,
    sizingForAxis:()=> 'FIXED',isAspectRatioLocked:()=>false,formatMetric:String,variableById:new Map(),variableCollectionById:new Map(),getVariables:()=>[],getVariableLibraries:()=>[]});
  const store=createInspectorLayoutStore(),ctx={scopeKey:'doc:actor',pageId:'page',selectionKey:'shape',available:true,editable:true};
  const adapter=createInspectorLayoutReactAdapter({editorUi:{connectInspectorLayout:e=>store.getState().connect(e),publishInspectorLayout:()=>store.getState().publish()},
    getContext:()=>ctx,read:ui=>projector.read({node},ui),menu:()=>[],variables:()=>({rows:[],libraries:[]}),format:(_,v)=>String(v),begin:()=>null,preview:()=>false,finish:()=>false,execute:()=>false,uiChanged:()=>{},hover:()=>{}});
  let positionPublications=0;const env={window:{},state:{selectedId:'shape'},utils:{formatMetric:String},el:{get inspectorBody(){throw Error('Layout must not write native field DOM');}},
    capturedVariablesManagerScope:null,capturedVariableEditorSession:null,
    publishInspectorPosition:()=>positionPublications++,publishInspectorLayout:()=>adapter.publish()};
  installInspectorAppearanceHarness(env);
  installInspectorFillHarness(env);
  installCanvasPrototypeFlowsHarness(env);
  env.publishInspectorSections=native('publishInspectorSections',env);
  const field=native('updateDesignPropertyFieldPreview',env),geometry=native('applyInspectorGeometryPreviewValues',env);
  node.width=120;field('width',999);assert.equal(store.getState().snapshot.fields.find(f=>f.id==='width').value,120,'raw incoming carrier values never replace canonical projection');
  node.width=140;geometry({nodeId:'shape',width:1000});assert.equal(store.getState().snapshot.fields.find(f=>f.id==='width').value,140);assert.equal(positionPublications,1);
  node.width=160;geometry({nodeId:'retired',width:2000});assert.equal(store.getState().snapshot.fields.find(f=>f.id==='width').value,140,'retired preview cannot publish a new field');
  native('syncAutoLayoutGapDragField',env)(7);assert.equal(store.getState().snapshot.fields.find(f=>f.id==='width').value,160);
  ctx.available=false;native('syncAutoLayoutPaddingDragField',env)('left',12);assert.equal(store.getState().snapshot,null);
});
