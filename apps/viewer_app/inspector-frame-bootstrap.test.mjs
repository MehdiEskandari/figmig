import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {build} from 'esbuild';
// Execute the real entry. Only React's client renderer is replaced. For the
// first frame mount, actual SSR creates the permanent islands before main can
// look them up; no browser layout or client reconciliation claim is made.
const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('./src/main.tsx',import.meta.url))],bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',plugins:[{name:'inspector-bootstrap-renderer',setup(builder){
 builder.onResolve({filter:/^react-dom(?:\/client)?$/},args=>args.importer.includes('/node_modules/react-dom/')?undefined:({path:args.path,namespace:'bootstrap-renderer'}));
 builder.onLoad({filter:/.*/,namespace:'bootstrap-renderer'},()=>({contents:`import {renderToStaticMarkup} from 'react-dom/server';export const createRoot=node=>({render:element=>globalThis.__mount(node,element.type.name,node.id==='editor-inspector-frame-root'?renderToStaticMarkup(element):'')});export const createPortal=element=>element;export const flushSync=callback=>callback();`,loader:'js',resolveDir:fileURLToPath(new URL('.',import.meta.url))}));
}}]});
const entry=Buffer.from(outputFiles[0].contents).toString(),plain=value=>JSON.parse(JSON.stringify(value));
const islands=['editor-profile-menu-root','editor-prototype-launch-root','editor-view-options-root','editor-version-history-root','inspector-toolbar-zoom-slot','inspector-zoom-tabs-slot','viewer-comments-shell','inspector-body','editor-inspector-sections-root','editor-inspector-section-parking','editor-inspector-position-root','editor-inspector-layout-root'];
function bootstrap(mode='editor'){
 const mounts=[],lookups=[],nodes=new Map();const node=id=>{if(!nodes.has(id))nodes.set(id,{id,dataset:{}});return nodes.get(id);};
 const window={},document={activeElement:null,documentElement:{dataset:{figmigSurface:mode==='player'?'prototype':'design'}},getElementById(id){lookups.push(id);if(mode==='missing-host'&&id==='editor-inspector-frame-root')return null;if(islands.includes(id))return nodes.get(id)||null;return node(id);}};
 vm.runInNewContext(entry,{window,document,__mount(host,name,html){mounts.push([host.id,name]);if(html){host.html=html;for(const match of html.matchAll(/\bid="([^"]+)"/g)){assert.equal(nodes.has(match[1]),false,`duplicate permanent island ${match[1]}`);node(match[1]);}}},require:createRequire(import.meta.url),module:{exports:{}},exports:{},process,console,setTimeout,clearTimeout,setImmediate,clearImmediate,queueMicrotask,Buffer,TextEncoder,TextDecoder,ReadableStream,AbortController,URL},{timeout:10000});
 return{ui:window.FigmigEditorUI,mounts,nodes,lookups};
}
function native({prototype=false,frameAvailable=true,available=true}={}){
 const calls=[],context={scopeKey:'actor:doc',pageId:'page',available,frameAvailable,prototype};let mode='design';
 return{calls,context,mode:value=>mode=value,engine:{context:()=>context,initialUi:()=>({tab:'design',devTab:'inspect'}),readFrame:ui=>{calls.push('frame');return{route:ui.tab==='comments'?'comments':mode==='handoff'?`dev-${ui.devTab}`:ui.tab,historyOpen:false,minimized:false,expanded:false,compactSelection:false};},readLayout:()=>{calls.push('layout');return{value:280,min:240,max:500,canResize:true};},routeChanged:(previous,next,context)=>calls.push(['route',previous.tab,next.tab,context]),resize:()=>calls.push('resize'),scrolled:()=>calls.push('scroll')}};
}
test('actual main synchronously creates permanent Inspector islands before mounting their child roots',()=>{
 const h=bootstrap(),frame=h.nodes.get('editor-inspector-frame-root');assert.equal(frame.dataset.editorInspectorFrame,'react');assert.deepEqual(plain(h.mounts[0]),['editor-inspector-frame-root','EditorInspectorFrame']);
 for(const id of islands){assert.ok(h.nodes.has(id),id);assert.equal((frame.html.match(new RegExp(`id="${id}"`,'g'))||[]).length,1,id);}
 for(const id of ['editor-profile-menu-root','editor-prototype-launch-root','editor-view-options-root','editor-version-history-root'])assert.equal(h.mounts.filter(([host])=>host===id).length,1,id);
 assert.match(frame.html,/<div class="inspector-body" id="inspector-body" hidden=""><\/div>/);assert.doesNotMatch(frame.html,/dangerouslySetInnerHTML/);
 const identity=new Map(islands.map(id=>[id,h.nodes.get(id)])),count=h.mounts.length,n=native();h.ui.connectInspectorFrame(n.engine);h.ui.changeInspectorUi({tab:'prototype'});h.ui.publishInspectorFrame();h.ui.publishInspectorFrameLayout();
 assert.equal(h.mounts.length,count,'Headless publication must not rerun entry-level root creation');for(const[id,host]of identity)assert.equal(h.nodes.get(id),host);assert.equal(h.ui.readInspectorUi().tab,'prototype');assert.equal(n.calls.filter(call=>Array.isArray(call)&&call[0]==='route').length,1);
});
test('player mounts one shared Comments panel/canvas owner plus its carrier and Sharing while retaining canonical headless routes',()=>{
 const h=bootstrap('player');assert.deepEqual(plain(h.mounts),[['editor-inspector-frame-root','PrototypeCommentsShell'],['viewer-comments-shell','CommentsPanel'],['editor-comments-canvas-root','CommentsCanvas'],['share-modal-root','SharingDialog']]);const html=h.nodes.get('editor-inspector-frame-root').html;
 assert.match(html,/class="inspector-scroll"/);assert.match(html,/id="viewer-comments-shell"/);for(const id of islands.filter(id=>id!=='viewer-comments-shell'))assert.equal(h.nodes.has(id),false,id);
 assert.doesNotMatch(html,/inspector-toolbar|data-inspector-tab|inspector-body/);
 const n=native({prototype:true,frameAvailable:true});h.ui.connectInspectorFrame(n.engine);assert.equal(h.ui.changeInspectorUi({tab:'comments'}),true);h.ui.publishInspectorFrame();h.ui.publishInspectorFrameLayout();h.ui.cancelInspectorFrameInteractions();assert.equal(h.ui.readInspectorUi().tab,'comments');assert.equal(n.calls.includes('frame'),false);assert.equal(n.calls.includes('layout'),false);assert.equal(n.calls.includes('resize'),false);
 n.context.pageId='next-page';assert.equal(h.ui.readInspectorUi().tab,'comments');n.context.scopeKey='new-actor:doc';assert.equal(h.ui.readInspectorUi().tab,'design');
});
test('missing frame host keeps route service usable without mounting or reading editor presentation',()=>{
 const h=bootstrap('missing-host'),n=native({frameAvailable:false});assert.equal(h.mounts.some(([id])=>id==='editor-inspector-frame-root'),false);h.ui.connectInspectorFrame(n.engine);h.ui.changeInspectorUi({tab:'comments'},{notify:false});h.ui.publishInspectorFrame();h.ui.publishInspectorFrameLayout();assert.equal(h.ui.readInspectorUi().tab,'comments');assert.deepEqual(n.calls,[]);
});
test('HTML retains one direct Inspector host and leaves all permanent child shells to React',async()=>{
 const html=await readFile(new URL('./index.html',import.meta.url),'utf8');assert.equal((html.match(/id="editor-inspector-frame-root"/g)||[]).length,1);assert.match(html,/<aside[^>]+id="editor-inspector-frame-root"/);for(const id of islands)assert.equal(html.includes(`id="${id}"`),false,id);
});
