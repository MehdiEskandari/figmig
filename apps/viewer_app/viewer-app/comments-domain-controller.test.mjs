import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSync} from 'esbuild';
import {createCommentsDomainController} from './comments-domain-controller.js';
import {createCommentsAccountService} from './comments-account-service.js';
const built=buildSync({stdin:{contents:"export {createCommentsStore} from './apps/viewer_app/src/features/comments/store.ts';",resolveDir:process.cwd()},bundle:true,format:'esm',platform:'node',write:false});
const {createCommentsStore}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
const held=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
const turn=()=>new Promise(resolve=>setImmediate(resolve));
function harness({account=false,records=[],pendingApi,copyText=async()=>true}={}){
 const store=createCommentsStore(),state={pageId:'page',comments:records,viewport:{scale:1},showComments:true,showAnnotations:true,activeCommentId:null,activeTool:'comment'},events=[],calls=[];
 const context={scopeKey:'actor:doc:main',pageId:'page',permissionKey:'owner',available:true,panelVisible:true,player:false,canCompose:true,canAttach:account,account,role:'owner',documentId:account?'doc':''};
 let server=account?records.map(value=>({id:value.id,body:value.text,page_id:value.pageId,position_x:value.x,position_y:value.y,author_user_id:'me',created_at:new Date(value.createdAt||1).toISOString(),...value})):[],canonical=server.slice(),revision=0,controller,service;
 const metadata={me:{id:'me'},mentionCandidates:[],notificationMode:'everything',notificationModeExplicit:false};
 const normalized=value=>!value.parent_id&&!value.resolved_at?{...value,text:value.body,pageId:value.page_id,x:value.position_x,y:value.position_y,serverComment:true,serverPending:false,authorUserId:value.author_user_id}:null;
 const write=(next,options)=>{events.push(['write',options]);state.comments=next;if(state.activeCommentId&&!next.some(v=>v.id===state.activeCommentId))state.activeCommentId=null;};
 const sync=(values,options)=>write([...state.comments.filter(value=>!value.serverComment||value.serverPending),...values.map(normalized).filter(Boolean)],{...options,history:false,persist:false});
 const publish=()=>{events.push(['publish']);controller?.publish();};
 if(account)service=createCommentsAccountService({documentId:'doc',role:'owner',workspaceId:'',getScope:({includePage=true})=>JSON.stringify([context.scopeKey,context.permissionKey,includePage?context.pageId:'']),isMounted:()=>context.available,getRecords:()=>canonical,setRecords:value=>{canonical=value;revision++;},getMetadata:()=>metadata,setMetadata:value=>Object.assign(metadata,value),render:publish,renderMenus:publish,publish:()=>{sync(canonical,{render:false});publish();},apiFetch:async(path,init={})=>{calls.push([path,init]);const intercepted=await pendingApi?.(path,init);if(intercepted)return intercepted;
  if(init.method==='POST'&&path.endsWith('/comments')){const value={...JSON.parse(init.body),id:`saved-${server.length}`,author_user_id:'me',created_at:new Date(100).toISOString()};server.push(value);return{ok:true,json:async()=>value};}
  if(init.method==='PATCH'){const id=decodeURIComponent(path.split('/').at(-1)),patch=JSON.parse(init.body);server=server.map(v=>v.id===id?{...v,...patch}:v);return{ok:true,json:async()=>server.find(v=>v.id===id)};}
  if(init.method==='DELETE'){const id=decodeURIComponent(path.split('/').at(-1));server=server.filter(v=>v.id!==id);return{ok:true};}
  return{ok:true,json:async()=>({comments:server})};}});
 const ui={connectComments:engine=>store.getState().connect(engine),publishCommentsPanel:()=>store.getState().publishPanel(),publishCommentsCanvas:()=>store.getState().publishCanvas(),openCommentsComposer:seed=>store.getState().openComposer(seed),readCommentsComposer:()=>store.getState().isComposing()?store.getState().composer:null,isCommentsComposing:()=>store.getState().isComposing(),closeCommentsMenus:()=>store.getState().closeMenus(),cancelCommentsComposer:options=>store.getState().cancelComposer(options),handleCommentsEscape:()=>store.getState().handleEscape()};
 controller=createCommentsDomainController({state,isReady:()=>true,hasHost:()=>true,getContext:()=>context,getService:()=>service,getApi:()=>({remove:(...args)=>service.remove(...args)}),currentPage:()=>({id:state.pageId}),scenePointFromClient:(x,y)=>({worldX:x,worldY:y}),sceneOffsetX:(x,b)=>x-b.x,sceneOffsetY:(y,b)=>y-b.y,sceneBounds:()=>({x:0,y:0,w:1000,h:800}),annotationAnchorForRecord:record=>record.targetId?{x:200+Number(record.anchorOffsetX||0),y:100+Number(record.anchorOffsetY||0)}:null,getViewportMetrics:()=>({anchorX:20,anchorY:20,viewportWidth:1000,viewportHeight:800}),getCurrentAuthor:()=>({key:'me',name:'Me',avatarUrl:''}),getMentions:()=>[],getFrequentEmojis:()=>['👍'],rememberEmoji:()=>{},getPageLabel:value=>value.pageId||value.page_id,getTimeLabel:()=>'',setComments:write,syncServerSnapshot:sync,normalizeServerComment:normalized,publish,selectComment:(value,options)=>{events.push(['select',value.id,options]);state.pageId=context.pageId=value.pageId||value.page_id;state.activeCommentId=value.id;publish();},setPanelOpen:open=>{context.panelVisible=open;publish();},setVisibility:visible=>{state.showComments=visible;publish();},confirmDelete:id=>events.push(['confirm',id]),copyText,flashToolHint:hint=>events.push(['hint',hint]),measureSurface:()=>null,getRealtime:()=>({setTyping(){},clearTyping(){}}),editorUi:ui,now:()=>100,random:()=>.12});
 controller.publish();return{state,store,context,events,calls,service,controller,replaceServer(values){server=values;},setPage(id){state.pageId=context.pageId=id;service?.observeScope();controller.publish();},target:(id,kind='thread')=>controller.target(id,kind)};
}
const root={id:'root',pageId:'page',x:12,y:24,text:'Original',createdAt:1};
test('native domain owns anchors/regions while React alone owns editable draft and local history commit',async()=>{const h=harness({records:[root]});assert.equal(h.controller.openCommentComposer({x:40,y:50,regionWidth:20,regionHeight:10,text:'New'}),true);assert.equal('commentComposer'in h.state,false);assert.equal(h.store.getState().canvas.composerPlacement.x,40);assert.equal(h.store.getState().canvas.regions[0].width,20);h.store.getState().setComposerText('Committed',9,9);assert.equal(await h.store.getState().submitComposer(),true);assert.equal(h.state.comments.at(-1).text,'Committed');assert.equal(h.store.getState().composer,null);assert.equal(h.state.comments.at(-1).sessionId,undefined);assert.equal(h.events.filter(e=>e[0]==='write').length,1);});
test('local roots/replies edit and reaction mutation use immutable native records',async()=>{const h=harness({records:[{...root,replies:[{id:'reply',parentId:'root',text:'Reply',canEdit:true}]}]});h.state.activeCommentId='root';h.controller.publish();const old=h.state.comments;assert.equal(await h.store.getState().dispatch({kind:'reaction',target:h.target('reply','entry'),emoji:'👍',active:true}),true);assert.equal(old[0].replies[0].reactions,undefined);assert.equal(h.state.comments[0].replies[0].reactions['👍'].count,1);assert.equal(h.controller.editComment('reply'),true);h.store.getState().setComposerText('Edited reply',12,12);assert.equal(await h.store.getState().submitComposer(),true);assert.equal(h.state.comments[0].replies[0].text,'Edited reply');});
test('annotation follows its target, has independent visibility, and does not count as a comment',()=>{const h=harness({records:[root,{...root,id:'annotation',kind:'annotation',targetId:'frame'}]});assert.equal(h.controller.pageCommentCount('page'),1);assert.equal(h.store.getState().canvas.pins[1].placement.x,200);h.state.showComments=false;h.controller.publish();assert.deepEqual(h.store.getState().canvas.pins.map(x=>x.id),['annotation']);h.state.showAnnotations=false;h.controller.publish();assert.equal(h.store.getState().canvas.pins.length,0);});
test('pending account create is accepted before transport and reconciles after page change without stealing selection',async()=>{const post=held();const h=harness({account:true,pendingApi:(path,init)=>init.method==='POST'&&path.endsWith('/comments')?post.promise:null});h.controller.openCommentComposer({x:12,y:20,text:'Accepted'});assert.equal(await h.store.getState().submitComposer(),true);const pending=h.state.comments[0];assert.equal(pending.serverPending,true);assert.equal(h.store.getState().composer,null);h.setPage('other');h.state.activeCommentId='another';const saved={id:'saved',body:'Accepted',page_id:'page',position_x:12,position_y:20,author_user_id:'me'};h.replaceServer([saved]);post.resolve({ok:true,json:async()=>saved});await turn();await turn();assert.equal(h.state.comments.length,1);assert.equal(h.state.comments[0].id,'saved');assert.notEqual(h.state.activeCommentId,'saved');});
test('removed/reintroduced pending record cannot be replaced by old success or cause compensating DELETE',async()=>{const post=held();const h=harness({account:true,pendingApi:(path,init)=>init.method==='POST'?post.promise:null});h.controller.openCommentComposer({x:1,y:2,text:'Accepted'});await h.store.getState().submitComposer();const pending=h.state.comments[0];h.state.comments=[{...pending,text:'Replacement'}];h.controller.publish();post.resolve({ok:true,json:async()=>({id:'server',body:'Old'})});await turn();assert.equal(h.state.comments[0].text,'Replacement');assert.equal(h.calls.some(([,init])=>init.method==='DELETE'),false);});
test('offline failure retains only its accepted pending record and does not touch a newer composer',async()=>{const post=held();const h=harness({account:true,pendingApi:(_path,init)=>init.method==='POST'?post.promise:null});h.controller.openCommentComposer({x:1,y:2,text:'Accepted'});await h.store.getState().submitComposer();h.controller.openCommentComposer({x:2,y:3,text:'New draft'});post.reject(new Error('offline'));await turn();assert.equal(h.state.comments[0].serverPending,true);assert.match(h.state.comments[0].syncError,/offline/);assert.equal(h.store.getState().composer.text,'New draft');});
test('actor/permission ABA retires accepted pending reconciliation before its GET/publication',async()=>{const post=held();const h=harness({account:true,pendingApi:(_path,init)=>init.method==='POST'?post.promise:null});h.controller.openCommentComposer({x:1,y:2,text:'Accepted'});await h.store.getState().submitComposer();h.context.permissionKey='viewer';h.service.observeScope();h.controller.publish();h.context.permissionKey='owner';h.service.observeScope();h.controller.publish();post.resolve({ok:true,json:async()=>({id:'server',body:'Old'})});await turn();assert.equal(h.state.comments[0].serverPending,true);assert.equal(h.calls.length,1);});
test('held account edit cannot mutate a replaced draft and own current edit acknowledges before source publication',async()=>{const patch=held();const h=harness({account:true,records:[{...root,serverComment:true}],pendingApi:(_path,init)=>init.method==='PATCH'?patch.promise:null});h.controller.editComment('root');h.store.getState().setComposerText('Late',4,4);const stale=h.store.getState().submitComposer();h.controller.openCommentComposer({text:'New',x:1,y:1});patch.resolve({ok:true,json:async()=>({id:'root',body:'Late'})});assert.equal(await stale,false);assert.equal(h.store.getState().composer.text,'New');assert.equal(h.state.comments[0].text,'Original');});
test('cross-page selection deliberately navigates once without re-entering public account focus',async()=>{const h=harness({records:[{...root,pageId:'other'}]});await h.store.getState().dispatch({kind:'select',target:h.target('root')});assert.equal(h.state.pageId,'other');assert.equal(h.state.activeCommentId,'root');assert.equal(h.calls.length,0);});
test('root delete opens captured Sharing confirmation; reply delete commits native collection only',async()=>{const h=harness({records:[{...root,replies:[{id:'reply',parentId:'root',text:'R'}]}]});assert.equal(await h.store.getState().dispatch({kind:'delete',target:h.target('root')}),true);assert.deepEqual(h.events.find(e=>e[0]==='confirm'),['confirm','root']);assert.equal(h.state.comments.length,1);assert.equal(await h.store.getState().dispatch({kind:'delete',target:h.target('reply','entry')}),true);assert.equal(h.state.comments[0].replies.length,0);});
test('denied unauthenticated context rejects local edit/reply/delete before history or service writes',async()=>{const h=harness({records:[root]});h.context.canCompose=false;h.context.permissionKey='viewer';h.controller.publish();assert.equal(h.controller.editComment('root'),false);assert.equal(await h.store.getState().dispatch({kind:'delete',target:h.target('root')}),false);assert.equal(await h.controller.deleteComment('root'),false);assert.equal(h.events.some(e=>e[0]==='write'),false);});

test('authenticated viewer may create, reply, react and edit own comment but cannot edit peers or resolve',async()=>{
 const h=harness({account:true,records:[{...root,serverComment:true,author_user_id:'me'},{...root,id:'peer',serverComment:true,author_user_id:'peer'}]});
 h.context.role='viewer';h.context.permissionKey='viewer';h.controller.publish();
 assert.equal(h.controller.editComment('peer'),false);
 assert.equal(await h.store.getState().dispatch({kind:'delete',target:h.target('peer')}),false);
 assert.equal(await h.store.getState().dispatch({kind:'resolve',target:h.target('root'),resolved:true}),false);
 assert.equal(h.controller.editComment('root'),true);h.store.getState().setComposerText('Own viewer edit');
 assert.equal(await h.store.getState().submitComposer(),true);assert.equal(h.state.comments.find(v=>v.id==='root').text,'Own viewer edit');
 assert.equal(await h.store.getState().dispatch({kind:'reply',target:h.target('root'),text:'Viewer reply'}),true);
 assert.ok(h.service.getRecords().some(v=>v.body==='Viewer reply'));
 assert.equal(await h.store.getState().dispatch({kind:'reaction',target:h.target('peer'),emoji:'👍',active:true}),true);
 h.controller.openCommentComposer({x:1,y:2,text:'Viewer creation'});assert.equal(await h.store.getState().submitComposer(),true);
 await turn();await turn();assert.ok(h.state.comments.some(v=>v.text==='Viewer creation'));
});
test('native local reply hash opens and selects its root across pages and marks it read',()=>{
 const h=harness({records:[{...root,pageId:'other',replies:[{id:'reply',text:'Reply'}]}]});h.context.panelVisible=false;
 assert.equal(h.controller.focusLinkedComment('reply'),true);assert.equal(h.context.panelVisible,true);assert.equal(h.state.pageId,'other');assert.equal(h.state.activeCommentId,'root');assert.equal(h.state.comments[0].readAt,100);
 assert.equal(h.controller.focusLinkedComment('missing'),false);
});
test('guarded native clipboard preserves fallback contract and rejects a held copy into a newer scope',async()=>{
 const value=held();let operation,copied;
 const h=harness({records:[root],copyText:(text,tx)=>{copied=text;operation=tx;return value.promise;}});
 const oldLocation=globalThis.location;globalThis.location={href:'http://127.0.0.1/design/?manifest=test'};
 try{const work=h.store.getState().dispatch({kind:'copy-link',target:h.target('root')});assert.match(copied,/#comment=root$/);assert.equal(operation.isCurrent(),true);h.setPage('other');assert.equal(operation.isCurrent(),false);value.resolve(false);assert.equal(await work,false);assert.equal(h.store.getState().toast,null);}finally{globalThis.location=oldLocation;}
});
test('current pin movement stages exactly one canonical update and acknowledges before source publication',async()=>{
 const h=harness({account:true,records:[{...root,serverComment:true}]});const original=h.state.comments[0],preview={...original,x:60,y:80};h.state.comments=[preview];h.controller.publish();
 assert.equal(await h.controller.moveComment(original,preview,{x:60,y:80,pageId:'page'}),true);
 assert.equal(h.state.comments[0].x,60);assert.equal(h.state.comments[0].y,80);assert.equal(h.calls.filter(([,v])=>v.method==='PATCH').length,1);
 assert.equal(h.events.filter(v=>v[0]==='hint'&&v[1]==='Comment moved.').length,1);
});
test('held pin movement cannot publish or roll back after replacement draft, source, page or actor ABA',async()=>{
 for(const retire of ['draft','source','page','actor'])for(const fail of [false,true]){
  const response=held(),h=harness({account:true,records:[{...root,serverComment:true}],pendingApi:(_path,init)=>init.method==='PATCH'?response.promise:null});
  const original=h.state.comments[0],preview={...original,x:60};h.state.comments=[preview];h.controller.publish();
  const work=h.controller.moveComment(original,preview,{x:60});
  if(retire==='draft')h.controller.openCommentComposer({x:5,y:8,text:'Keep new draft'});
  if(retire==='source'){h.state.comments=[{...preview,text:'Replacement'}];h.controller.publish();}
  if(retire==='page')h.setPage('other');
  if(retire==='actor'){h.context.scopeKey='other';h.service.observeScope();h.controller.publish();h.context.scopeKey='actor:doc:main';h.service.observeScope();h.controller.publish();}
  const retained=h.state.comments,events=h.events.length;
  if(fail)response.reject(Error('late failure'));else response.resolve({ok:true,json:async()=>({id:'root',body:'Old',position_x:60})});
  assert.equal(await work,false,`${retire}/${fail}`);assert.equal(h.state.comments,retained);assert.equal(h.events.length,events);assert.equal(h.calls.length,1);
  if(retire==='draft')assert.equal(h.store.getState().composer.text,'Keep new draft');
 }
});
test('pin failure rolls back only its own preview and cannot erase an accepted newer move',async()=>{
 const response=held(),h=harness({account:true,records:[{...root,serverComment:true}],pendingApi:(_path,init)=>init.method==='PATCH'?response.promise:null});
 const original=h.state.comments[0],preview={...original,x:60};h.state.comments=[preview];h.controller.publish();
 const work=h.controller.moveComment(original,preview,{x:60});response.reject(Error('offline'));assert.equal(await work,false);assert.equal(h.state.comments[0],original);assert.match(h.events.at(-1)[1],/could not sync/);
});
test('Sharing optimistic delete rollback is scoped to the captured collection and never restores into a newer page',async()=>{
 for(const changed of [false,true]){
  const response=held(),h=harness({account:true,records:[{...root,serverComment:true}],pendingApi:(_path,init)=>init.method==='DELETE'?response.promise:null});
  const work=h.controller.deleteComment('root');assert.equal(h.state.comments.length,0);if(changed)h.setPage('other');response.reject(Error('offline'));assert.equal(await work,false);assert.equal(h.state.comments.length,changed?0:1);
 }
});

test('local Settings commits notification choice through actual typed dispatch and retains it after reopen',async()=>{
 const h=harness({records:[root]});h.store.getState().openMenu('settings');assert.equal(h.store.getState().panel.notification,'everything');
 h.store.getState().closeMenus();assert.equal(await h.store.getState().dispatch({kind:'notification',mode:'mentions'}),true);
 h.store.getState().openMenu('settings');assert.equal(h.store.getState().panel.notification,'mentions');h.controller.publish();assert.equal(h.store.getState().panel.notification,'mentions');
});


test('actual root edit command preserves captured root identity and never appends another comment',async()=>{
 const h=harness({records:[root,{...root,id:'other'}]});h.state.activeCommentId='root';h.controller.publish();
 h.store.getState().openMenu('canvas-thread:root');h.store.getState().closeMenus();
 await h.store.getState().dispatch({kind:'begin-edit',target:h.target('root')});
 assert.equal(h.store.getState().composer.text,'Original');h.store.getState().setComposerText('Edited **bold**');
 assert.equal(await h.store.getState().submitComposer(),true);
 assert.deepEqual(h.state.comments.map(value=>value.id),['root','other']);assert.equal(h.state.comments[0].text,'Edited **bold**');assert.equal(h.state.comments[1].text,'Original');
});

test('local panel selection marks the captured thread read before navigation; pin selection alone retains native policy',async()=>{
 const h=harness({records:[{...root,readAt:null},{...root,id:'other',readAt:null}]});
 await h.store.getState().dispatch({kind:'select',target:h.target('root'),markRead:true});assert.equal(h.state.comments[0].readAt,100);assert.equal(h.store.getState().panel.threads.find(v=>v.id==='root').unread,false);
 await h.store.getState().dispatch({kind:'select',target:h.target('other')});assert.equal(h.state.comments[1].readAt,null);
});
test('Settings Hide comments closes the canonical panel after publishing visibility in local and account modes',async()=>{
 for(const account of [false,true]){const h=harness({account,records:[{...root,serverComment:account}]});h.state.activeCommentId='root';h.controller.publish();assert.equal(await h.store.getState().dispatch({kind:'visibility',visible:false}),true);assert.equal(h.state.showComments,false);assert.equal(h.state.activeCommentId,null);assert.equal(h.context.panelVisible,false);assert.equal(h.store.getState().context.panelVisible,false);}
});


test('canvas gesture suppression never consumes explicit sidebar selection after draft cancellation or page return',async()=>{
 const h=harness({records:[root,{...root,id:'other'}]});h.state.suppressSceneClick=true;
 await h.store.getState().dispatch({kind:'select',target:h.target('root'),origin:'panel',markRead:true});
 assert.equal(h.state.activeCommentId,'root');assert.equal(h.state.suppressSceneClick,false);assert.equal(h.state.comments[0].readAt,100);
 h.state.suppressSceneClick=true;assert.equal(await h.store.getState().dispatch({kind:'select',target:h.target('other'),origin:'pin'}),false);
 assert.equal(h.state.activeCommentId,'root');assert.equal(h.state.suppressSceneClick,false);
 await h.store.getState().dispatch({kind:'select',target:h.target('other'),origin:'pin'});assert.equal(h.state.activeCommentId,'other');
});


test('typed sidebar and canvas selections preserve their captured origin through the native command port',async()=>{
 const h=harness({account:true,records:[{...root,serverComment:true}]});
 for(const origin of ['panel','pin']){
  assert.equal(await h.store.getState().dispatch({kind:'select',target:h.target('root'),origin}),true);
  assert.deepEqual(h.events.filter(value=>value[0]==='select').at(-1),['select','root',{origin}]);
 }
});
