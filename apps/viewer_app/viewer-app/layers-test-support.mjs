import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/layers/store'; export * from './src/features/layers/policy'; export {LayersPanel} from './src/components/organisms/LayersPanel'; export {LayersRowControls} from './src/components/molecules/LayersRowControls'; export {createElement} from 'react'; export {renderToStaticMarkup} from 'react-dom/server';",resolveDir:fileURLToPath(new URL('..',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',banner:{js:`import {createRequire} from 'node:module'; const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`}});
export const layersTestUi=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
export const layerRow=(id,extra={})=>({id,parentId:null,depth:0,name:id,owner:'document',sourceId:id,glyph:{kind:'static',key:'frame'},hasChildren:false,expanded:false,mask:false,accent:false,visibility:'visible',lock:'unlocked',directlyHidden:false,directlyLocked:false,canRename:true,canDrag:true,canLock:true,canChangeVisibility:true,...extra});
export function renderLayersRows(rows,selection={directIds:[],paintedIds:[],ancestorIds:[],primaryId:''}) {
 const {layersStore,LayersPanel,createElement,renderToStaticMarkup}=layersTestUi;
 layersStore.getState().connect({context:()=>({scopeKey:'test',pageId:'page',active:true,query:''}),tree:()=>({rows,totalCount:rows.length,empty:null,validExpandedIds:[],selection}),selection:()=>selection,treePublished(){},persistDisclosure(){},run(){return true;},dragIds:()=>[],resolveDrop:()=>null,focusCanvas(){}});
 layersStore.getState().publishTree();layersStore.getInitialState=layersStore.getState;const html=renderToStaticMarkup(createElement(LayersPanel));layersStore.getState().disconnect();return html;
}
export function renderLayerControls(row) {const {LayersRowControls,createElement,renderToStaticMarkup}=layersTestUi;return renderToStaticMarkup(createElement(LayersRowControls,{row,onLock(){},onVisibility(){}}));}
