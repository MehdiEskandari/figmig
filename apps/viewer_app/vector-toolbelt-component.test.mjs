import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
// Execute actual component callbacks/effects with deterministic hook scheduling;
// native browser input events, layout and pixels remain browser acceptance.
const {outputFiles}=await build({stdin:{contents:"export {VectorToolbelts} from './src/components/organisms/VectorToolbelts';export {vectorToolbeltStore} from './src/features/vector-toolbelt/store';export {setRoot,effects} from 'react';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',plugins:[{name:'vector-handler-effects',setup(b){
 b.onResolve({filter:/^(react|react\/jsx-runtime|zustand)$/},a=>({path:a.path,namespace:'hooks'}));b.onLoad({filter:/.*/,namespace:'hooks'},a=>({contents:a.path==='react'?"let root=null;export const effects=[];export const setRoot=value=>{root=value;effects.length=0;};export const useRef=()=>({current:root});export const useLayoutEffect=effect=>effects.push(effect);":a.path==='zustand'?"export const useStore=store=>store.getState();":"export const Fragment=Symbol.for('fragment');export const jsx=(type,props)=>({type,props});export const jsxs=jsx;",loader:'js'}));
}}]});
const {VectorToolbelts,vectorToolbeltStore:store,setRoot,effects}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
class Target {constructor(name){this.name=name;this.isConnected=true;}closest(){return null;}getClientRects(){return[{}];}focus(){globalThis.document.activeElement=this;}}
function harness(t){
 const saved=Object.fromEntries(['document','Node','Element','getComputedStyle','requestAnimationFrame','cancelAnimationFrame'].map(key=>[key,globalThis[key]]));
 const body=new Target('body'),input=new Target('input'),canvas=new Target('canvas'),external=new Target('external'),listeners=new Map(),frames=new Map(),calls=[];let frame=0,native=null,id=0;
 globalThis.Node=Target;globalThis.Element=Target;globalThis.getComputedStyle=()=>({visibility:'visible'});
 globalThis.requestAnimationFrame=fn=>{frames.set(++frame,fn);return frame;};globalThis.cancelAnimationFrame=id=>frames.delete(id);
 globalThis.document={body,activeElement:body,querySelector:()=>canvas,addEventListener:(name,fn,capture)=>listeners.set(name,{fn,capture}),removeEventListener:(name,fn)=>{if(listeners.get(name)?.fn===fn)listeners.delete(name);}};
 const context={scopeKey:'doc',pageId:'a',ownerKey:'vector',available:true};
 store.getState().connect({context:()=>context,beforeOpen(){},begin(kind){return native={id:++id,kind,range:{min:-5,max:10,step:.01},value:kind==='offset'?2:3,join:'miter',canConfirm:false};},read:key=>native?.id===key?native:null,
 preview(key,controls){return native?.id===key?(native={...native,...controls,canConfirm:true}):null;},cancel(key,options){if(native?.id!==key)return false;native=null;calls.push(['cancel',key,options]);return true;},confirm(key){if(native?.id!==key)return false;native=null;calls.push(['confirm',key]);return true;}});
 const root={contains:target=>target===input,querySelector:()=>input};
 const render=()=>{setRoot(root);return VectorToolbelts();},toolbar=view=>view.props.children.find(value=>value.props.children)?.props.children;
 t.after(()=>{store.getState().disconnect();for(const [key,value]of Object.entries(saved)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}});
 return{body,input,canvas,external,listeners,frames,calls,context,render,toolbar,flush(){for(const fn of [...frames.values()])fn();frames.clear();}};
}
test('old rendered controls cannot preview/cancel/confirm a newer session before React commits its replacement',t=>{
 const h=harness(t);store.getState().open('simplify');const old=h.toolbar(h.render());store.getState().open('offset');const latest=store.getState().active.id;
 old.props.children[0].props.onValue(-2);old.props.children[2].props.onCancel();old.props.children[2].props.onConfirm();
 assert.equal(store.getState().active.id,latest);assert.equal(store.getState().active.value,2);assert.equal(h.calls.filter(call=>call[0]==='confirm').length,0);
});
test('actual outside capture cancels quietly before target work and stale listener cannot cancel a replacement',t=>{
 const h=harness(t);store.getState().open('offset');h.render();const cleanup=effects[0]();const event=h.listeners.get('pointerdown');assert.equal(event.capture,true);
 event.fn({target:h.input});assert.ok(store.getState().active);event.fn({target:h.external});assert.equal(store.getState().active,null);assert.equal(store.getState().focus,null);assert.equal(h.calls.at(-1)[2].quiet,true);
 store.getState().open('simplify');event.fn({target:h.external});assert.equal(store.getState().active.kind,'simplify');cleanup();assert.equal(h.listeners.size,0);
});
test('scheduled actual focus effect avoids stealing later focus, and keyboard handler keeps native Cancel activation',t=>{
 const h=harness(t);store.getState().open('offset');let toolbar=h.toolbar(h.render());effects[1]();document.activeElement=h.external;h.flush();assert.equal(document.activeElement,h.external);
 const calls=[],target=new Target('button');target.closest=()=>target;
 toolbar.props.onKeyDown({key:'Enter',target,stopPropagation:()=>calls.push('stop'),preventDefault:()=>calls.push('prevent')});assert.deepEqual(calls,['stop']);assert.ok(store.getState().active);
 toolbar.props.children[2].props.onCancel();h.render();effects[1]();h.flush();assert.equal(document.activeElement,h.canvas);assert.equal(store.getState().active,null);
});
