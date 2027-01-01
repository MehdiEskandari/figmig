import { ASSET_LIBRARY_PRESETS } from './assets-data.js';
export { createAssetsPresentation } from './assets-presentation.js';

const methods=['connectAssets','publishAssets','publishAssetsSelection','isAssetsActive','openAssetsSettings','openAssetsDetails','closeAssetsDetails','hasExpandedComponent','changeComponentDisclosure','cancelAssetsDrag','focusAssetsSearch'];
export function createAssetsReactAdapter({ getContext,presentation,getSelection,insert,selectSource,hover,revealConsumed,openContextMenu,library,setting,scenePointFromClient,published,focusCanvas,editorUi=globalThis.window?.FigmigEditorUI }) {
  if(!editorUi||methods.some(name=>typeof editorUi[name]!=='function'))throw new Error('Editor interface could not load. Refresh the page.');
  const current=expected=>{const context=getContext();return context.mode!=='none'&&context.scopeKey===expected?.scopeKey&&context.pageId===expected?.pageId;};
  editorUi.connectAssets({
    context:getContext,project:(query,expanded)=>presentation.project(getContext(),query,expanded),selection:getSelection,details:presentation.details,sourceVersion:presentation.sourceVersion,published,focusCanvas,
    revealConsumed(id,expected){if(current(expected)&&getContext().mode==='components')revealConsumed?.(id,expected);},
    run(command,expected){
      if(!current(expected)||!command)return false;
      if(command.type==='insert'){
        if(!getContext().editable||!command.sourceVersion||presentation.sourceVersion(command.sourceId)!==command.sourceVersion)return false;
        const point=command.point;
        if(point&&(!Number.isFinite(point.x)||!Number.isFinite(point.y)))return false;
        const worldPoint=point?scenePointFromClient(point.x,point.y):undefined;
        if(point&&(!Number.isFinite(worldPoint?.worldX)||!Number.isFinite(worldPoint?.worldY)))return false;
        if(!current(expected)||!getContext().editable||presentation.sourceVersion(command.sourceId)!==command.sourceVersion)return false;
        return !!insert(command.sourceId,{swapSelected:command.swapSelected===true,...(worldPoint?{worldPoint}:{})});
      }
      if(command.type==='select-source'||command.type==='context-menu'){
        if(!presentation.hasEntry(command.id)||!current(expected))return false;
        if(command.type==='select-source')return selectSource(command.id)!==false;
        if(!Number.isFinite(command.x)||!Number.isFinite(command.y))return false;
        return openContextMenu(command.id,command.x,command.y,{selectBeforeOpen:command.selectBeforeOpen===true})!==false;
      }
      if(command.type==='hover'){
        if(getContext().mode!=='components'||command.id!==null&&!presentation.hasEntry(command.id)||!current(expected))return false;
        return typeof hover==='function'&&hover(command.id)!==false;
      }
      if(command.type==='library'){
        if(!ASSET_LIBRARY_PRESETS.some(item=>item.key===command.key)||!current(expected))return false;
        return library(command.key)!==false;
      }
      if(command.type==='setting'&&['local-components','team-library','variables'].includes(command.action)&&current(expected))return setting(command.action)!==false;
      return false;
    },
  });
  return {
    publishAssets:()=>editorUi.publishAssets(),publishAssetsSelection:()=>editorUi.publishAssetsSelection(),isAssetsActive:()=>editorUi.isAssetsActive(),
    focusAssetsSearch:()=>editorUi.focusAssetsSearch(),openAssetsSettings:()=>editorUi.openAssetsSettings(),openAssetsDetails:id=>editorUi.openAssetsDetails(id),closeAssetsDetails:options=>editorUi.closeAssetsDetails(options),
    hasExpandedComponent:id=>editorUi.hasExpandedComponent(id),changeComponentDisclosure:(change,publish)=>editorUi.changeComponentDisclosure(change,publish),cancelAssetsDrag:()=>editorUi.cancelAssetsDrag(),
  };
}
