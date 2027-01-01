import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {createCommentsAccountService} from './viewer-app/comments-account-service.js';
import {projectCommentsPanel,projectCommentsCanvas} from './viewer-app/comments-react-adapter.js';
import {parseAst} from '../../node_modules/rolldown/dist/parse-ast-index.mjs';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const source=read('./viewer-app.js'),markup=read('./index.html'),main=read('./src/main.tsx');
const functions=new Map(),sceneClicks=[],selectionPorts=[];
function walk(node){if(!node||typeof node!=='object')return;if(node.type==='Property'&&node.key?.name==='selectComment'&&node.value?.type==='ArrowFunctionExpression')selectionPorts.push(source.slice(node.value.start,node.value.end));if(node.type==='CallExpression'&&node.callee?.property?.name==='addEventListener'&&node.callee?.object?.property?.name==='sceneStage'&&node.arguments?.[0]?.value==='click')sceneClicks.push(source.slice(node.arguments[1].start,node.arguments[1].end));if(node.type==='FunctionDeclaration'&&node.id)functions.set(node.id.name,source.slice(node.start,node.end));for(const [key,value]of Object.entries(node)){if(key==='parent')continue;if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);}}
walk(parseAst(source));
const fn=name=>{assert.ok(functions.has(name),name);return functions.get(name);};
test('native context keeps authenticated viewer comment privileges separate from document mutation and denies absent service',()=>{
 const access={role:'viewer',mode:'viewer'},ctx={me:{id:'actor'},documentId:'doc',yourRole:'viewer'};
 const run=vm.runInNewContext(`(${fn('commentsContext')})`,{window:{FigmaViewerComments:{service:{getScopeEpoch:()=>1},getCurrentUser:()=>ctx.me},FigmaViewerSessionAccess:access},viewerContext:ctx,commentsPresentationReady:true,currentPage:()=>({id:'page'}),fileHeaderContextKey:()=> 'actor:doc',viewerSessionAllowsMutation:()=>false,state:{pageId:'page',uiMinimized:false,prototypePlaybackActive:true},inspectorUiValue:()=>({tab:'comments'}),versionHistory:{open:false}});
 assert.equal(run().canCompose,true);assert.equal(run().player,true);assert.equal(run().available,true);access.role='none';assert.equal(run().canCompose,false);
});
test('pin gestures release captured accessible state after click, cancel and source retirement',()=>{
 let record={id:'comment',serverComment:true,serverPending:false,canEdit:true,x:1,y:2},scope={scopeKey:'doc',pageId:'p',permissionKey:'viewer'};
 const attrs=new Map(),pin={dataset:{commentId:'comment'},setAttribute:(key,value)=>attrs.set(key,value),removeAttribute:key=>attrs.delete(key)};
 const context=vm.createContext({commentForId:()=>record,commentsContext:()=>scope,document:{body:{classList:{add(){},remove(){}}}},state:{},replaceCommentRecord:(_id,value)=>record=value,serverCommentRelocationAtClientPoint:()=>({x:30,y:40}),commentRecordAtRelocation:(value,position)=>({...value,...position}),commentsUi:{moveComment:()=>true}});
 const controls=vm.runInContext(`let serverCommentPinDrag=null,serverCommentDragSequence=0;${fn('beginServerCommentPinDrag')}${fn('updateServerCommentPinDrag')}${fn('finishServerCommentPinDrag')}({begin:beginServerCommentPinDrag,update:updateServerCommentPinDrag,finish:finishServerCommentPinDrag})`,context);
 const event={button:0,pointerId:1,clientX:5,clientY:5,target:{closest:()=>pin},stopPropagation(){},preventDefault(){}};
 assert.equal(controls.begin(event),true);assert.equal(attrs.get('aria-grabbed'),'true');controls.finish(event);assert.equal(attrs.has('aria-grabbed'),false);
 controls.begin(event);controls.update({...event,clientX:20});controls.finish(event,{cancel:true});assert.equal(attrs.has('aria-grabbed'),false);assert.equal(record.x,1);
 controls.begin(event);record={...record,text:'new'};assert.equal(controls.update({...event,clientX:20}),false);assert.equal(attrs.has('aria-grabbed'),false);
});
test('shared Comments React hosts live outside replaceable scene content and mount on Editor and player',()=>{
 assert.match(markup,/<div class="scene-stage-content" id="scene-stage-content"><\/div>\s*<div class="scene-stage-content editor-prototype-flow-carrier" id="editor-prototype-flow-carrier">\s*<div class="scene-root" id="editor-prototype-flow-camera">\s*<div id="editor-prototype-flow-root" style="display:contents"><\/div>\s*<\/div>\s*<\/div>\s*<div class="scene-stage-content editor-comments-carrier"/);
 assert.equal((markup.match(/id="editor-comments-canvas-root"/g)||[]).length,1);
 assert.match(main,/\['editor-comments-canvas-root', <CommentsCanvas \/>\]/);
 assert.match(main,/\['viewer-comments-shell', <CommentsPanel \/>\]/);
 for(const name of ['connectComments','publishCommentsPanel','publishCommentsCanvas','openCommentsComposer','readCommentsComposer','isCommentsComposing','closeCommentsMenus','cancelCommentsComposer','handleCommentsEscape'])assert.ok(main.includes(name),name);
 assert.match(fn('setPrototypePlaybackCommentOverlayHost'),/commentsCarrier\.parentElement/);
 assert.doesNotMatch(fn('setPrototypePlaybackCommentOverlayHost'),/sceneStageContent/);
});
test('old editable state, native markup and placement owners are absent while document/Inspector ownership remains',()=>{
 for(const name of ['commentComposer','commentThreadReplyDraft','commentThreadMenuId','commentThreadReactionPickerId'])assert.doesNotMatch(source,new RegExp(`state\\.${name}\\b`));
 for(const name of ['syncCommentComposerViewportPlacement','syncCommentThreadViewportPlacement','syncCommentReactionPickerViewportPlacement','handleCommentTransientAction'])assert.equal(functions.has(name),false,name);
 assert.doesNotMatch(source,/createLocalCommentsPanelController|createLocalCommentController|commentMarkup\(/);
 for(const name of ['setComments','focusCommentSelection','setInspectorTab','renderCanvas'])assert.ok(functions.has(name),name);
 assert.match(source,/const syncServerCommentSnapshot =/);
 assert.match(source,/copyText: \(value, operation\) => copyTextToClipboard\(value, operation\)/);
 assert.match(source,/#editor-comments-carrier, #viewer-comments-shell, #viewer-comment-row-menu, #viewer-comment-resolution-toast/);
 assert.doesNotMatch(source,/openCommentsMenuTrigger/);
});


test('native canvas click ignores original Comments event path after React unmounts the clicked menu',()=>{
 const carrier={id:'editor-comments-carrier'},detachedButton={closest:()=>null};let created=0;
 const context=vm.createContext({commentsCarrier:carrier,document:{getElementById:()=>null},state:{suppressSceneClick:false,spacePanActive:false,activeTool:'comment'},gradientEditSceneInteractionSuppressed:()=>false,addCommentAt:()=>{created++;throw Error('React edit became a new comment');}});
 vm.runInContext(fn('canvasPrototypeFlowEventOwnsTarget'),context);
 vm.runInContext(fn('commentsEventOwnsTarget'),context);
 assert.equal(sceneClicks.length,1);
 const handler=vm.runInContext(`(${sceneClicks[0]})`,context);
 handler({target:detachedButton,composedPath:()=>[detachedButton,carrier]});assert.equal(created,0);
 assert.equal(vm.runInContext('commentsEventOwnsTarget',context)({target:detachedButton,composedPath:()=>[detachedButton]}),false);
});


test('native account sidebar navigation centers same-page threads while pin and local selection preserve the camera',()=>{
 assert.equal(selectionPorts.length,1);
 const calls=[],selected=[],state={pageId:'page',viewport:{scale:1.25}},context={account:true};
 const select=vm.runInNewContext(`(${selectionPorts[0]})`,{state,commentsContext:()=>context,viewerRuntimeApi:{followViewportState:(viewport,options)=>calls.push({viewport,options})},serverCommentRecord:value=>({...value,pageId:value.page_id,x:value.position_x,y:value.position_y}),focusCommentSelection:(...args)=>selected.push(args)});
 const record={id:'root',pageId:'page',x:120,y:80};
 select(record,{origin:'panel'});
 assert.equal(calls.length,1);assert.equal(calls[0].viewport.centerWorldX,120);assert.equal(calls[0].viewport.centerWorldY,80);assert.equal(calls[0].viewport.scale,1.25);
 select(record,{origin:'pin'});assert.equal(calls.length,1);
 context.account=false;select(record,{origin:'panel'});assert.equal(calls.length,1);
 select({...record,pageId:'other'},{origin:'panel'});assert.equal(calls.length,2);assert.equal(calls[1].viewport.pageId,'other');
 context.account=true;select({id:'server',page_id:'page',position_x:9,position_y:11},{origin:'panel'});assert.equal(calls.length,3);assert.equal(calls[2].viewport.centerWorldY,11);
 assert.equal(selected.length,5);assert.ok(selected.every(([,options])=>options.openPanel===false));
});


test('actual native context and typed drafts observe account actor ABA before held upload completion',async()=>{
 const {outputFiles}=await build({stdin:{contents:"export {createCommentsStore} from './src/features/comments/store';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
 const {createCommentsStore}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
 let identity='actor-a',resolveUpload;
 const requests=[],service=createCommentsAccountService({documentId:'doc',role:'viewer',getScope:()=>identity,isMounted:()=>true,getRecords:()=>[],getMetadata:()=>({me:{id:'bootstrap-actor'},mentionCandidates:[]}),apiFetch:(_path,options)=>{requests.push(options);return new Promise(resolve=>{resolveUpload=resolve;});}});
 const native=vm.runInNewContext(`(${fn('commentsContext')})`,{window:{FigmaViewerComments:{service,getCurrentUser:()=>({id:'bootstrap-actor'})},FigmaViewerSessionAccess:{role:'viewer',mode:'viewer'}},viewerContext:{me:{id:'bootstrap-actor'},documentId:'doc',yourRole:'viewer'},commentsPresentationReady:true,currentPage:()=>({id:'page'}),fileHeaderContextKey:()=> 'bootstrap-actor:doc',viewerSessionAllowsMutation:()=>false,state:{pageId:'page',uiMinimized:false,prototypePlaybackActive:false},inspectorUiValue:()=>({tab:'comments'}),versionHistory:{open:false}});
 const store=createCommentsStore(),panel=projectCommentsPanel({}),canvas=projectCommentsCanvas({});
 store.getState().connect({context:native,readPanel:()=>panel,readCanvas:()=>canvas,targetCurrent:()=>true,measureSurface:()=>null,execute:()=>true,uploadAttachment:(file,operation)=>service.uploadAttachment(file,operation),typing(){},clearTyping(){},rememberEmoji(){}});
 const open=id=>store.getState().openComposer({sessionId:id,target:{id,kind:'composer',revision:'1'},kind:'comment',label:'Add a comment',pinLabel:'+',targetLabel:'',text:'Unsent private draft',attachments:[]});
 const initialScope=native().scopeKey;open('unsent');identity='actor-b';service.observeScope();store.getState().publishPanel();assert.equal(store.getState().composer,null);assert.notEqual(native().scopeKey,initialScope);
 identity='actor-a';service.observeScope();store.getState().publishPanel();assert.notEqual(native().scopeKey,initialScope,'Returning actor cannot revive an older scope');
 open('held');const work=store.getState().upload([new File(['png'],'held.png',{type:'image/png'})]);
 identity='actor-b';service.observeScope();store.getState().publishPanel();identity='actor-a';service.observeScope();store.getState().publishPanel();open('new');
 assert.equal(requests[0].signal.aborted,true);resolveUpload({ok:true,json:async()=>({asset_url:'/old.png',content_type:'image/png',byte_size:3,sha256:'old'})});
 assert.equal(await work,false);assert.equal(store.getState().composer.sessionId,'new');assert.equal(store.getState().composer.attachments.length,0);
 const refreshedScope=native().scopeKey;service.observeScope();store.getState().publishPanel();assert.equal(native().scopeKey,refreshedScope);assert.equal(store.getState().composer.text,'Unsent private draft','Equivalent identity refresh preserves the current draft');
 store.getState().disconnect();service.dispose();
});
