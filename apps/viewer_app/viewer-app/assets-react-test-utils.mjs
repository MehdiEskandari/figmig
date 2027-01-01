import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createAssetsPresentation } from './assets-presentation.js';
const { outputFiles } = await build({stdin:{contents:"export * from '../src/features/assets/store'; export * from '../src/features/assets/policy'; export {AssetsPanel} from '../src/components/organisms/AssetsPanel'; export {createElement} from 'react'; export {renderToStaticMarkup} from 'react-dom/server';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner:{js:`import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
export const reactAssets=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
export function createAssetsContractHarness({entries,selectedId='',mode='assets',store=reactAssets.createAssetsStore()}={}) {
 const context={scopeKey:'assets-contract',pageId:'page',mode,componentQuery:'',catalogRevision:1,editable:true},calls=[],nodes=new Map(),info=new Map();
 for(const entry of entries){info.set(entry.id,entry);nodes.set(entry.nodeId,{id:entry.nodeId,type:entry.kind==='set'?'FRAME':'SYMBOL',name:entry.name,x:0,y:0,width:100,height:40});for(const id of entry.variantIds||[]){info.set(id,{id,nodeId:id,kind:'variant',parentSetId:entry.id});nodes.set(id,{id,type:'SYMBOL',name:id,x:0,y:0,width:100,height:40});}}
 let selectionId=selectedId;
 const presentation=createAssetsPresentation({getEntries:()=>entries,getInfo:id=>info.get(id),getNode:id=>nodes.get(id)});
 const engine={context:()=>context,project:(query,expanded)=>presentation.project(context,query,expanded),selection:()=>({selectedId:selectionId,parentSetId:info.get(selectionId)?.parentSetId||'',ancestorIds:info.get(selectionId)?.parentSetId?[info.get(selectionId).parentSetId]:[]}),details:presentation.details,sourceVersion:presentation.sourceVersion,run:(command,scope)=>{calls.push({command,scope});return true;},published(){},focusCanvas(){}};
 store.getState().connect(engine);
 return {store,state:()=>store.getState(),context,calls,nodes,info,presentation,engine,select:id=>{selectionId=id;}};
}
