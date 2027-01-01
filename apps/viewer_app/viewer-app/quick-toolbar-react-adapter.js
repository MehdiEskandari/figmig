const text=value=>String(value??'');
const bool=value=>value===true;
const number=(value,fallback)=>Number.isFinite(Number(value))?Number(value):fallback;
const modes=new Set(['design','illustration','motion','handoff']);
const actions=['selection.select-matching','selection.flip-horizontal','selection.toggle-mask','selection.flatten','vector.split','vector.simplify','vector.offset','selection.copy-properties','selection.rasterize','selection.toggle-visibility'];
const sameScope=(a,b)=>a?.scopeKey===b?.scopeKey&&a?.pageId===b?.pageId&&a?.ownerKey===b?.ownerKey;
/** Copy only bounded, literal UI fields computed by native owners. No node/HTML transport. */
export function projectQuickToolbarPresentation(value={}) {
 const draw=value.draw||{},image=value.image||{},vector=value.vector||{},access=value.editAccess||{},meta=value.meta||{},groups=value.groups||{};
 return Object.freeze({
  mode:modes.has(value.mode)?value.mode:'design',readonly:bool(value.readonly),activeTool:text(value.activeTool),drawTool:['pen','brush','pencil'].includes(value.drawTool)?value.drawTool:'',
  groups:Object.freeze({move:text(groups.move||'move'),frame:text(groups.frame||'frame'),shape:text(groups.shape||'rectangle'),pen:text(groups.pen||'pen'),text:text(groups.text||'text')}),
  vector:Object.freeze({visible:bool(vector.visible),coexist:bool(vector.coexist),widthProfile:bool(vector.widthProfile),activeTool:text(vector.activeTool||'move')}),
  draw:Object.freeze({visible:bool(draw.visible),tool:['pen','brush','pencil'].includes(draw.tool)?draw.tool:'pen',label:text(draw.label),size:number(draw.size,1),presetId:text(draw.presetId),color:text(draw.color),colorPreview:text(draw.colorPreview),paintType:draw.paintType==='gradient'?'gradient':'solid',colorLabel:text(draw.colorLabel),colorExpanded:bool(draw.colorExpanded)}),
  image:Object.freeze({visible:bool(image.visible),video:bool(image.video),mode:['crop','select-area'].includes(image.mode)?image.mode:'',cropZoom:number(image.cropZoom,0),cropScale:number(image.cropScale,1),cropPreset:text(image.cropPreset||'custom'),areaSelected:bool(image.areaSelected)}),
  editAccess:Object.freeze({visible:bool(access.visible),pending:bool(access.pending),busy:bool(access.busy),label:text(access.label),title:text(access.title)}),
  copyColorsEnabled:bool(value.copyColorsEnabled),actions:Object.freeze(Object.fromEntries(actions.map(id=>[id,value.actions?.[id]!==false]))),
  meta:Object.freeze({label:text(meta.label),status:text(meta.status),tone:text(meta.tone),hint:text(meta.hint)}),
 });
}
export function createQuickToolbarReactAdapter({getContext,getPresentation,validateCommand,executeCommand,beginCropDrag,importFiles,onError,editorUi=globalThis.window?.FigmigEditorUI}) {
 const methods=['connectQuickToolbar','publishQuickToolbar','openQuickToolbarMenu','closeQuickToolbarMenus','readQuickToolbarMenus','publishQuickToolbarCropZoom'];
 if(!editorUi||methods.some(name=>typeof editorUi[name]!=='function'))throw new Error('Editor toolbar could not load. Refresh the page.');
 let lastKey='',lastValue=null;
 const current=context=>{const value=getContext();return value.available&&sameScope(value,context)&&context.isCurrent();};
 editorUi.connectQuickToolbar({
  context:getContext,
  read(){const value=projectQuickToolbarPresentation(getPresentation({menus:Object.freeze({...editorUi.readQuickToolbarMenus()})})),key=JSON.stringify(value);if(key!==lastKey){lastKey=key;lastValue=value;}return lastValue;},
  execute(command,context,anchor){if(!current(context)||validateCommand(command,context)!==true||!current(context))return false;return executeCommand(command,context,anchor);},
  beginCropDrag(event,slider,context){if(!current(context)||validateCommand({kind:'crop-drag'},context)!==true||!current(context))return false;return beginCropDrag(event,slider,context);},
  importFiles(files,input,context){if(!current(context)||validateCommand({kind:'import-files'},context)!==true||!current(context))return;return importFiles(files,input,context);},
  failed:onError,
 });
 return Object.freeze({publish:()=>editorUi.publishQuickToolbar(),publishCropZoom:(zoom,scale)=>editorUi.publishQuickToolbarCropZoom({context:Object.freeze({...getContext()}),zoom,scale}),openMenu:(name,options)=>editorUi.openQuickToolbarMenu(name,options),closeMenus:options=>editorUi.closeQuickToolbarMenus(options),menus:()=>Object.freeze({...editorUi.readQuickToolbarMenus()})});
}
