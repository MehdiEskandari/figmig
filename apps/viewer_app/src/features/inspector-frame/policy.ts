import type {InspectorFrameContext,InspectorFrameLayout,InspectorFrameSnapshot,InspectorTab,InspectorUi,InspectorUiPatch} from './types';
export const inspectorTabs=Object.freeze([
 Object.freeze({id:'design',label:'Design',kind:'normal',disabled:false}),
 Object.freeze({id:'prototype',label:'Prototype',kind:'normal',disabled:false}),
 Object.freeze({id:'motion',label:'Motion',kind:'motion',disabled:true}),
 Object.freeze({id:'dev-inspect',label:'Inspect',kind:'dev',disabled:false}),
 Object.freeze({id:'dev-plugins',label:'Plugins',kind:'dev',disabled:false}),
] as const);
export function sameInspectorFrameScope(a:InspectorFrameContext,b:InspectorFrameContext){return a.scopeKey===b.scopeKey&&a.pageId===b.pageId&&a.prototype===b.prototype;}
export function inspectorTabVisible(snapshot:InspectorFrameSnapshot,id:string){
 if(snapshot.historyOpen||snapshot.route==='comments')return false;
 if(snapshot.route==='dev-inspect'||snapshot.route==='dev-plugins')return id==='dev-inspect'||id==='dev-plugins';
 if(snapshot.route==='motion')return id==='motion';
 return id==='design'||id==='prototype';
}
export function inspectorTabAllowed(snapshot:InspectorFrameSnapshot,id:string):id is InspectorTab{return id!=='motion'&&inspectorTabs.some(tab=>tab.id===id&&inspectorTabVisible(snapshot,id));}
export function nextInspectorTab(snapshot:InspectorFrameSnapshot,current:string,key:string):InspectorTab|null {
 const tabs=inspectorTabs.filter(tab=>!tab.disabled&&inspectorTabVisible(snapshot,tab.id)),index=tabs.findIndex(tab=>tab.id===current);
 if(index<0||!tabs.length)return null;
 const next=key==='ArrowRight'?(index+1)%tabs.length:key==='ArrowLeft'?(index-1+tabs.length)%tabs.length:key==='Home'?0:key==='End'?tabs.length-1:-1;
 return next<0?null:tabs[next]!.id as InspectorTab;
}
export function inspectorWidth(value:number,layout:InspectorFrameLayout){return Math.round(Math.max(layout.min,Math.min(layout.max,value)));}
export function inspectorResizeKeyValue(key:string,layout:InspectorFrameLayout,step=10){return key==='Home'?layout.min:key==='End'?layout.max:key==='ArrowLeft'?inspectorWidth(layout.value+step,layout):key==='ArrowRight'?inspectorWidth(layout.value-step,layout):null;}
export function isolateInspectorButtonKey(event:{key:string;metaKey?:boolean;ctrlKey?:boolean;altKey?:boolean;isComposing?:boolean;nativeEvent?:{isComposing?:boolean};stopPropagation():void}){
 if(event.isComposing||event.nativeEvent?.isComposing||event.metaKey||event.ctrlKey||event.altKey||!['Enter',' '].includes(event.key))return false;
 event.stopPropagation();return true;
}

export function inspectorUiPatchValid(patch:InspectorUiPatch){return !!patch&&typeof patch==='object'&&(patch.tab===undefined||['design','prototype','motion','comments'].includes(patch.tab))&&(patch.devTab===undefined||patch.devTab==='inspect'||patch.devTab==='plugins');}
export function inspectorUiValue(patch:InspectorUiPatch,revision:number):InspectorUi{return Object.freeze({tab:patch.tab&&['design','prototype','motion','comments'].includes(patch.tab)?patch.tab:'design',devTab:patch.devTab==='plugins'?'plugins':'inspect',revision});}
