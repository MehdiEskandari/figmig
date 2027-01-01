import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import test from 'node:test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
// Execute the actual TSX handlers/store. Only hook scheduling and the element
// transport are controlled here; focused browser coverage owns real DOM focus.
const {outputFiles}=await build({stdin:{contents:"export {InspectorFrameTabs} from './src/components/molecules/InspectorFrameTabs';export {inspectorFrameStore} from './src/features/inspector-frame/store';export {setTestRoot,effects} from 'react';",resolveDir:fileURLToPath(new URL('..',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',plugins:[{name:'inspector-handler-hooks',setup(b){
 b.onResolve({filter:/^(react|react\/jsx-runtime|zustand)$/},a=>({path:a.path,namespace:'hooks'}));b.onLoad({filter:/.*/,namespace:'hooks'},a=>({contents:a.path==='react'?"let root=null;export const effects=[];export const setTestRoot=value=>{root=value;effects.length=0;};export const useRef=()=>({current:root});export const useLayoutEffect=effect=>effects.push(effect);":a.path==='zustand'?"export const useStore=(store,selector)=>selector(store.getState());":"export const Fragment=Symbol.for('fragment');export const jsx=(type,props)=>({type,props});export const jsxs=jsx;",loader:'js'}));
}}]});
const {InspectorFrameTabs,inspectorFrameStore:store,setTestRoot,effects}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function harness(){
 const calls=[],focus=[],context={scopeKey:'doc',pageId:'page',available:true,frameAvailable:true,prototype:false};let mode='design';
 store.getState().connect({context:()=>context,initialUi:()=>({tab:'design'}),readFrame:ui=>({route:ui.tab==='comments'?'comments':mode==='handoff'?`dev-${ui.devTab}`:ui.tab,historyOpen:false,minimized:false,expanded:false,compactSelection:false}),readLayout:()=>({value:280,min:240,max:500,canResize:true}),routeChanged:(_,next)=>calls.push(next.tab),resize(){},scrolled(){}});
 setTestRoot({querySelector:selector=>({focus:options=>focus.push([selector,options])})});
 const view=()=>InspectorFrameTabs().props.children[1],flush=()=>{view();for(const run of effects.splice(0))run();};
 const event=(key,id)=>({key,nativeEvent:{isComposing:false},target:{closest:()=>id?{dataset:{inspectorTab:id}}:null},prevented:false,stopped:false,preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;}});
 return{calls,focus,view,flush,event,mode:value=>{mode=value;store.getState().publish();},buttons:()=>view().props.children.map(item=>item.props)};
}
test('actual typed tab list excludes hidden/disabled Motion and exposes only the active route family',()=>{
 const h=harness();assert.deepEqual(h.buttons().filter(p=>!p.hidden&&!p.disabled).map(p=>p['data-inspector-tab']),['design','prototype']);h.mode('handoff');assert.deepEqual(h.buttons().filter(p=>!p.hidden&&!p.disabled).map(p=>p['data-inspector-tab']),['dev-inspect','dev-plugins']);store.getState().changeUi({tab:'motion'},{notify:false});h.mode('design');assert.deepEqual(h.buttons().filter(p=>!p.hidden&&!p.disabled),[]);
});
test('actual Arrow handler wraps, commits one route and synchronizes roving selection/focus ticket',()=>{
 const h=harness(),event=h.event('ArrowRight','design');h.view().props.onKeyDown(event);assert.equal(event.prevented,true);assert.equal(event.stopped,true);assert.deepEqual(h.calls,['prototype']);h.flush();assert.deepEqual(h.focus.at(-1),['[data-inspector-tab="prototype"]',{preventScroll:true}]);
 let selected=h.buttons().filter(p=>p['aria-selected']);assert.equal(selected.length,1);assert.equal(selected[0]['data-inspector-tab'],'prototype');assert.equal(selected[0].tabIndex,0);assert.equal(h.buttons().find(p=>p['data-inspector-tab']==='design').tabIndex,-1);
 h.view().props.onKeyDown(h.event('ArrowRight','prototype'));assert.equal(store.getState().readUi().tab,'design');h.view().props.onKeyDown(h.event('ArrowLeft','design'));assert.equal(store.getState().readUi().tab,'prototype');
});
test('actual Home/End handler activates and focuses the first/last enabled tab',()=>{
 const h=harness();h.view().props.onKeyDown(h.event('End','design'));h.flush();assert.equal(store.getState().readUi().tab,'prototype');h.view().props.onKeyDown(h.event('Home','prototype'));h.flush();assert.equal(store.getState().readUi().tab,'design');assert.deepEqual(h.focus.at(-1),['[data-inspector-tab="design"]',{preventScroll:true}]);
});
test('native button Enter/Space stays single-click while unrelated keys, composition, modifiers and non-tabs do not navigate',()=>{
 const h=harness();for(const key of ['Enter',' ']){const e=h.event(key,'design');h.view().props.onKeyDown(e);assert.equal(e.prevented,false);assert.equal(e.stopped,true);assert.deepEqual(h.calls,[]);}
 for(const e of [h.event('ArrowDown','design'),h.event('ArrowRight',null),{...h.event('ArrowRight','design'),ctrlKey:true},{...h.event('ArrowRight','design'),nativeEvent:{isComposing:true}}]){h.view().props.onKeyDown(e);assert.equal(e.prevented,false);assert.deepEqual(h.calls,[]);}
 h.buttons().find(p=>p['data-inspector-tab']==='prototype').onClick();assert.deepEqual(h.calls,['prototype']);
});
test('native DOM keyboard owner and delegates are retired after typed handler replacement',()=>{
 const source=readFileSync(new URL('../viewer-app.js',import.meta.url),'utf8');assert.doesNotMatch(source,/handleInspectorTabKeydown|inspectorTabsGroup\?\.addEventListener/);assert.equal(existsSync(new URL('./inspector-tab-keyboard-utils.js',import.meta.url)),false);
});
