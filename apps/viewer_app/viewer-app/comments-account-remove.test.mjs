import test from 'node:test';
import assert from 'node:assert/strict';
import {createCommentsAccountService} from './comments-account-service.js';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const tick=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
function harness(){
 let records=[{id:'root',body:'Root',author_user_id:'me'},{id:'reply',parent_id:'root',body:'Reply',author_user_id:'me'}],metadata={me:{id:'me'},mentionCandidates:[],notificationMode:'everything',notificationModeExplicit:true};
 const context={page:'page',actor:'me',branch:'main',role:'owner'},requests=[],events=[];
 let observe;
 const service=createCommentsAccountService({documentId:'document',role:'owner',getScope:({includePage})=>JSON.stringify([context.actor,context.branch,context.role,includePage?context.page:'']),isMounted:()=>true,
  apiFetch:(path,init)=>{const request={path,init,...deferred(),jsonReads:0};requests.push(request);return request.promise;},
  getRecords:()=>records,setRecords:value=>{records=value;events.push('write');},getMetadata:()=>metadata,setMetadata:value=>{metadata={...metadata,...value};events.push('metadata');},
  render:()=>events.push('render'),publish:()=>events.push('publish'),renderMenus:()=>events.push('menus'),warn:()=>{},subscribeScope:callback=>{observe=callback;return()=>{};}});
 const respond=(index,data={},status=200,json)=>requests[index].resolve({ok:status>=200&&status<300,status,json:()=>{requests[index].jsonReads++;return json?json():Promise.resolve(data);}});
 return {service,context,requests,events,respond,observe:()=>observe(),get records(){return records;}};
}
function transaction(h,isCurrent=()=>true){let accepted=false;return {isCurrent:()=>!accepted&&isCurrent(),commit(write,publish){if(!this.isCurrent())return false;const result=write();if(result===false)return false;accepted=true;h.events.push('acknowledge');publish();return true;}};}

test('strict DELETE stages its own GET and acknowledges removal before UI publication',async()=>{
 const h=harness();let sourceCurrent=true;
 const work=h.service.prepareRemove(' reply ',{isCurrent:()=>sourceCurrent});
 assert.equal(h.requests[0].path,'/v1/comments/reply');assert.equal(h.requests[0].init.method,'DELETE');
 h.respond(0,{},204);await tick();assert.equal(h.requests[0].jsonReads,0);assert.equal(h.requests[1].path,'/v1/documents/document/comments');
 h.respond(1,{comments:[h.records[0]]});const prepared=await work;
 assert.equal(prepared.value,true);assert.equal(h.records.length,2);assert.deepEqual(h.events,[]);
 assert.equal(prepared.commit(transaction(h,()=>sourceCurrent),{write:()=>{sourceCurrent=false;h.events.push('native-write');}}),true);
 assert.deepEqual(h.events,['write','native-write','acknowledge','render','publish']);assert.equal(h.records.length,1);
 assert.equal(prepared.commit(transaction(h)),false,'No second deletion commit');
});
test('held DELETE response and GET JSON stop after source, permission or observed page ABA retirement',async()=>{
 for(const stage of ['delete','get-json','prepared']){
  const h=harness(),json=deferred();let sourceCurrent=true;
  const work=h.service.prepareRemove('reply',{isCurrent:()=>sourceCurrent});
  if(stage==='delete'){sourceCurrent=false;h.respond(0);assert.equal(await work,false);assert.equal(h.requests.length,1);}
  else {
   h.respond(0);await tick();h.respond(1,{comments:[]},200,stage==='get-json'?()=>json.promise:undefined);
   if(stage==='get-json'){await tick();h.context.role='viewer';h.observe();json.resolve({comments:[]});assert.equal(await work,false);}
   else {const prepared=await work;h.context.page='other';h.observe();h.context.page='page';h.observe();assert.equal(prepared.commit(transaction(h)),false);}
  }
  assert.deepEqual(h.events,[]);assert.equal(h.records.length,2);
 }
});
test('proposed deletion accepts native idempotent 404 and fails a captured GET without publishing',async()=>{
 const h=harness(),work=h.service.prepareRemove('reply',{isCurrent:()=>true});h.respond(0,{},404);await tick();h.respond(1,{},503);
 await assert.rejects(work,/comments 503/);assert.deepEqual(h.events,[]);assert.equal(h.records.length,2);assert.equal(h.requests[0].jsonReads,0);
});
test('legacy Sharing remove still publishes its captured DELETE then own GET independently of a background refresh',async()=>{
 const h=harness(),background=h.service.refresh();let current=true;
 const remove=h.service.remove('reply',{isCurrent:()=>current});assert.equal(h.requests.length,2);
 h.respond(1,{},204);await tick();assert.equal(h.requests.length,3);assert.equal(h.requests[2].path,'/v1/documents/document/comments');
 h.respond(2,{comments:[h.records[0]]});assert.equal(await remove,true);assert.equal(h.records.length,1);assert.deepEqual(h.events,['write','render','publish']);
 h.respond(0,{comments:[{id:'reply',body:'obsolete'}]});await background;assert.equal(h.records[0].id,'root');
 current=false;
});
test('a newer published snapshot is never replaced by an older prepared deletion snapshot',async()=>{
 const h=harness(),remove=h.service.prepareRemove('reply',{isCurrent:()=>true});h.respond(0);await tick();
 const refresh=h.service.refresh({isCurrent:()=>true});h.respond(2,{comments:[{id:'root',body:'Newer remote edit'}]});await refresh;
 h.respond(1,{comments:[{id:'root',body:'Old'}]});const prepared=await remove;h.events.length=0;
 assert.equal(prepared.commit(transaction(h)),true);assert.equal(h.records[0].body,'Newer remote edit');assert.deepEqual(h.events,['acknowledge','render','publish']);
});
