import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCommentsAccountService } from './comments-account-service.js';
import { createClipboardTextController } from './clipboard-text-controller.js';
const source=readFileSync(new URL('../viewer-loader.js',import.meta.url),'utf8');
const between=(start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert.ok(a>=0&&b>a);return source.slice(a,b);};
const tick=async()=>{for(let i=0;i<50;i++)await Promise.resolve();};
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};}
class Events {listeners=new Map();addEventListener(name,cb){if(!this.listeners.has(name))this.listeners.set(name,new Set());this.listeners.get(name).add(cb);}removeEventListener(name,cb){this.listeners.get(name)?.delete(cb);}dispatchEvent(event){for(const cb of [...this.listeners.get(event.type)||[]])cb(event);return true;}count(){return [...this.listeners.values()].reduce((a,b)=>a+b.size,0);}}
class Event {constructor(type,{detail}={}){this.type=type;this.detail=detail;}}
const response=data=>({ok:true,status:200,json:async()=>structuredClone(data)});
function harness(){
  const calls=[],requests=[],timers=new Map(),host={hidden:false},state={pageId:'page-a',actor:'actor-a',tokenRevision:0,host,rows:[{id:'root',body:'Root',parent_id:null,read_at:null,author_user_id:'actor-a'},{id:'reply',body:'Reply',parent_id:'root',read_at:null,author_user_id:'actor-a'},{id:'other',body:'Other',parent_id:null,read_at:null,author_user_id:'actor-a'}],hold:null,clipboard:()=>Promise.resolve()};
  const window=Object.assign(new Events(),{location:new URL('http://127.0.0.1:8123/design/?doc=doc-a'),sessionStorage:{},localStorage:{},FigmaViewerRuntime:{getStateSnapshot:()=>({pageId:state.pageId})},FigmaViewerSessionAccess:{role:'owner',mode:'edit'},FigmigEditorUI:{publishCommentsPanel:options=>calls.push(['panel',options,window.FigmaViewerComments?.service.getScopeEpoch()]),publishCommentsCanvas:()=>calls.push(['canvas']),closeCommentsMenus:()=>calls.push(['closeMenus'])},FigmaViewerInspector:{openCommentsPanel:options=>{calls.push(['open',options]);window.dispatchEvent(new Event('figma:open-comments-panel'));},closeCommentsPanel:()=>calls.push(['close'])},setInterval:callback=>{const id=timers.size+1;timers.set(id,callback);return id;},clearInterval:id=>timers.delete(id)});
  const document=Object.assign(new Events(),{visibilityState:'visible',getElementById:id=>{assert.equal(id,'viewer-comments-shell');return state.host;},createElement:()=>{throw Error('Headless mount must not create UI or stale fallback');}});
  const nativeDispatch=window.dispatchEvent.bind(window);window.dispatchEvent=event=>{calls.push(['event',event.type,event.detail]);return nativeDispatch(event);};
  const apiFetch=async(path,init={})=>{requests.push({path,init});if(state.hold){const hold=state.hold(path,init);if(hold)return hold;}
    if(path==='/v1/me')return response({id:state.actor,email:'fixture@example.test'});
    if(path==='/v1/me/notification-prefs')return response({prefs:{'email.comments.file.doc-a.mentions':true}});
    if(path.includes('/members?'))return response({members:[{user_id:'collaborator',email:'peer@example.test',display_name:'Peer'}]});
    if(path==='/v1/documents/doc-a/comments'&&!init.method)return response({comments:state.rows});
    if(path.endsWith('/read'))return response({});
    if(path.startsWith('/v1/comments/')&&init.method==='PATCH'){const id=decodeURIComponent(path.split('/')[3]),patch=JSON.parse(init.body);state.rows=state.rows.map(row=>row.id===id?{...row,...patch}:row);return response(state.rows.find(row=>row.id===id));}
    if(path.startsWith('/v1/comments/')&&init.method==='DELETE'){state.rows=state.rows.filter(row=>row.id!==decodeURIComponent(path.split('/')[3]));return response({});}
    throw Error(`Unexpected service ${init.method||'GET'} ${path}`);
  };
  const code=between('  function mountCommentsPanel(', '  // ── /M14.5');
  const mount=Function('window','document','navigator','apiFetch','readStoredAuth','accessTokenSubject','CustomEvent','URL','URLSearchParams',`const AUTH_STORAGE_KEY='figma.auth',TAB_AUTH_STORAGE_KEY='figma.viewer.auth';let mountedCommentsCleanup=null,mountedCommentsService=null;${code};return mountCommentsPanel;`)(window,document,{clipboard:{writeText:text=>{calls.push(['clipboard',text]);return state.clipboard();}}},apiFetch,()=>({access_token:`fixture.${Buffer.from(JSON.stringify({sub:state.actor,revision:state.tokenRevision})).toString('base64url')}.fixture`}),Function(`${between('  function accessTokenSubject(', '  async function refreshAccessToken(')};return accessTokenSubject;`)(),Event,URL,URLSearchParams);
  const run=()=>mount({id:'doc-a',your_role:'owner',workspace_id:'workspace'},createCommentsAccountService,createClipboardTextController);
  run();return{window,document,state,calls,requests,timers,run,get api(){return window.FigmaViewerComments;},event:(type,detail)=>window.dispatchEvent(new Event(type,{detail}))};
}
test('actual classic-loader dynamic mount retires old owner immediately and rejects superseded document/actor/private setup',async()=>{
  const code=between('  function mountDocumentComments(', '  function startDocumentCollaboration(').replace("import('./viewer-app/comments-account-service.js')",'loadCommentsService()').replace("import('./viewer-app/clipboard-text-controller.js')",'Promise.resolve({createClipboardTextController:"clipboard"})');
  const pending=[],mounts=[],state={public:false,actor:'actor',search:'?doc=one'},cleanup=[];
  const mount=Function('isPublicShareMode','readStoredAuth','accessTokenSubject','window','URLSearchParams','loadCommentsService','mountCommentsPanel','cleanup',`let commentsServiceMountSequence=0,mountedCommentsCleanup=()=>cleanup.push('dispose');${code};return mountDocumentComments;`)(()=>state.public,()=>({access_token:state.actor}),token=>token,{location:{get search(){return state.search;}}},URLSearchParams,()=>{const request=deferred();pending.push(request);return request.promise;},(...args)=>mounts.push(args),cleanup);
  state.public=true;mount({id:'one'});assert.equal(pending.length,0);assert.equal(cleanup.length,1);state.public=false;mount({id:'one'});state.search='?doc=two';mount({id:'two'});pending[0].resolve({createCommentsAccountService:'old'});pending[1].resolve({createCommentsAccountService:'current'});await tick();assert.deepEqual(mounts,[[{id:'two'},'current','clipboard']]);mount({id:'two'});state.actor='new';pending[2].resolve({createCommentsAccountService:'stale'});await tick();assert.equal(mounts.length,1);
});
test('headless actual mount exposes canonical service and metadata, publishes typed surfaces and never touches React-owned DOM',async()=>{
  const h=harness();await tick();assert.equal(h.api.getCurrentUser().id,'actor-a');assert.equal(h.api.getNotificationMode(),'mentions');assert.equal(h.api.getMentionCandidates()[0].email,'peer@example.test');assert.deepEqual(h.api.getCanonicalRecords(),h.state.rows);assert.ok(h.api.getRecordsVersion()>0);
  for(const [key,native]of [['create','create'],['update','update'],['remove','remove'],['uploadAttachment','uploadAttachment'],['setReaction','setReaction'],['markThreadRead','markThreadRead'],['markThreadUnread','markThreadUnread']])assert.equal(h.api[key],h.api.service[native]);
  assert.ok(h.calls.some(call=>call[0]==='panel'));assert.ok(h.calls.some(call=>call[0]==='canvas'));assert.equal(h.calls.filter(call=>call[1]==='figma:comments-snapshot-changed').length,1);
  const copy=h.api.getComments();copy[0].body='outside';assert.equal(h.api.getCanonicalRecords()[0].body,'Root');h.api.open({focusSearch:true,refresh:false});assert.ok(h.calls.some(call=>call[0]==='panel'&&call[1]?.focusSearch));h.api.close();assert.ok(h.calls.some(call=>call[0]==='closeMenus'));assert.ok(h.calls.some(call=>call[0]==='close'));
});
test('actual public focus refreshes/marks captured root and emits exactly one domain event with no legacy focus or DOM lookup',async()=>{
  const h=harness();await tick();h.calls.length=0;assert.equal(await h.api.focus('reply'),true);const events=h.calls.filter(call=>call[1]==='figma:server-comment-focus-request');assert.equal(events.length,1);assert.equal(events[0][2].comment.id,'root');assert.equal(events[0][2].documentId,'doc-a');assert.equal(h.requests.filter(r=>r.path==='/v1/comments/root/read').length,1);assert.equal(await h.api.focus('absent'),false);
});
test('held public focus is retired at GET/read stages by page ABA, newer focus or explicit close',async()=>{
  for(const stage of ['refresh','read'])for(const retirement of ['page','newer','close']){const h=harness();await tick();const held=deferred();let consumed=false;h.state.hold=(path,init)=>{if(!consumed&&(stage==='refresh'?path==='/v1/documents/doc-a/comments'&&!init.method:path==='/v1/comments/root/read')){consumed=true;return held.promise;}};h.calls.length=0;const api=h.api,work=api.focus('reply');await tick();assert.equal(consumed,true);
    if(retirement==='page'){h.state.pageId='page-b';h.event('figma:viewer-camera-changed',{pageId:'page-b'});h.state.pageId='page-a';h.event('figma:viewer-camera-changed',{pageId:'page-a'});}else if(retirement==='newer'){await api.focus('other');}else api.close();
    held.resolve(response(stage==='refresh'?{comments:h.state.rows}:{}));assert.equal(await work,false);assert.deepEqual(h.calls.filter(c=>c[1]==='figma:server-comment-focus-request').map(c=>c[2].comment.id),retirement==='newer'?['other']:[]);
  }
});
test('resolve public wrapper preserves captured root event and rejects retired completion without owning React toast/focus',async()=>{
  for(const retired of [true,false]){const h=harness();await tick();const held=deferred();h.state.hold=(path,init)=>path==='/v1/comments/root'&&init.method==='PATCH'?held.promise:null;h.calls.length=0;const work=h.api.setResolved('reply',true);if(retired){h.state.pageId='page-b';h.event('figma:viewer-camera-changed',{pageId:'page-b'});}held.resolve(response({id:'root',resolved:true}));assert.equal(await work,!retired);assert.deepEqual(h.calls.filter(c=>c[1]==='figma:comment-thread-selection-changed').map(c=>c[2]),retired?[]:[{commentId:null,resolvedCommentId:'root'}]);}
});
test('copy link uses the captured native URL and guarded shared clipboard; late rejection cannot create a textarea fallback',async()=>{
  const h=harness();await tick();const success=await h.api.copyThreadLink('reply');assert.equal(new URL(success).hash,'#comment=root');const held=deferred();h.state.clipboard=()=>held.promise;const work=h.api.copyThreadLink('reply');h.state.actor='new-actor';h.event('figma:session-access-changed');held.reject(Error('clipboard denied'));assert.equal(await work,false);
});
test('same-host remount and pagehide dispose all old listeners, timers and service continuations without removing React islands',async()=>{
  const h=harness();await tick();const old=h.api,oldEpoch=old.service.getScopeEpoch(),count=h.window.count(),docCount=h.document.count();h.run();await tick();assert.notEqual(h.api,old);assert.notEqual(h.api.service.getScopeEpoch(),oldEpoch);assert.equal(h.window.count(),count);assert.equal(h.document.count(),docCount);assert.equal(h.timers.size,1);const before=h.requests.length;assert.equal(await old.refresh(),false);assert.equal(await old.focus('root'),false);assert.equal(h.requests.length,before);
  h.window.dispatchEvent(Object.assign(new Event('pagehide'),{persisted:true}));assert.ok(h.api);assert.equal(h.window.count(),count);h.event('pagehide');assert.equal(h.window.count(),0);assert.equal(h.document.count(),0);assert.equal(h.timers.size,0);assert.equal(h.api,undefined);
});
test('background refresh is visibility/document/mount scoped and realtime document filtering does not leak stale callbacks',async()=>{
  const h=harness();await tick();const before=h.requests.length;h.event('figma:comment-event',{documentId:'other'});await tick();assert.equal(h.requests.length,before);h.event('figma:comment-event',{documentId:'doc-a'});await tick();assert.equal(h.requests.length,before+1);
  h.state.host.hidden=true;for(const timer of h.timers.values())timer();await tick();assert.equal(h.requests.length,before+1);h.state.host.hidden=false;h.document.visibilityState='hidden';for(const timer of h.timers.values())timer();await tick();assert.equal(h.requests.length,before+1);h.document.visibilityState='visible';h.document.dispatchEvent(new Event('visibilitychange'));await tick();assert.equal(h.requests.length,before+2);
  h.window.location=new URL('http://127.0.0.1:8123/design/?doc=other');for(const timer of h.timers.values())timer();await tick();assert.equal(h.requests.length,before+2);assert.equal(await h.api.refresh(),false);
});

test('same-role session actor ABA publishes each live opaque epoch before typed consumers and retires old service work',async()=>{
  const h=harness();await tick();const initial=h.api.service.getScopeEpoch(),operation=h.api.service.captureOperation();h.calls.length=0;
  h.state.actor='actor-b';h.event('figma:session-access-changed');
  h.state.actor='actor-a';h.event('figma:session-access-changed');
  const publications=h.calls.filter(call=>call[0]==='panel');assert.equal(publications.length,2);
  assert.notEqual(publications[0][2],initial);assert.notEqual(publications[1][2],publications[0][2]);assert.notEqual(publications[1][2],initial);
  assert.equal(operation.isCurrent(),false);assert.equal(h.window.FigmaViewerSessionAccess.role,'owner');
});
test('tab auth storage changes publish actor ABA and clear while equivalent JWT refresh preserves the current operation',async()=>{
  const h=harness();await tick();const initial=h.api.service.getScopeEpoch(),operation=h.api.service.captureOperation();h.calls.length=0;
  const storage=(key,storageArea=h.window.sessionStorage)=>h.window.dispatchEvent(Object.assign(new Event('storage'),{key,storageArea}));
  h.state.tokenRevision++;storage('figma.viewer.auth');
  assert.equal(h.calls.filter(call=>call[0]==='panel').length,1);assert.equal(h.api.service.getScopeEpoch(),initial);assert.equal(operation.isCurrent(),true);
  h.calls.length=0;h.state.actor='actor-b';storage('figma.viewer.auth');h.state.actor='actor-a';storage('figma.auth');
  const epochs=h.calls.filter(call=>call[0]==='panel').map(call=>call[2]);assert.equal(epochs.length,2);assert.notEqual(epochs[0],initial);assert.notEqual(epochs[1],epochs[0]);assert.equal(operation.isCurrent(),false);
  const beforeClear=epochs[1];h.calls.length=0;h.state.actor='';storage(null);assert.equal(h.calls.filter(call=>call[0]==='panel').length,1);assert.notEqual(h.api.service.getScopeEpoch(),beforeClear);
  h.calls.length=0;storage('unrelated');storage('figma.accounts');storage('figma.auth',h.window.localStorage);assert.equal(h.calls.filter(call=>call[0]==='panel').length,0);
  h.event('pagehide');h.calls.length=0;storage('figma.viewer.auth');assert.equal(h.calls.filter(call=>call[0]==='panel').length,0);assert.equal(h.window.count(),0);
});
