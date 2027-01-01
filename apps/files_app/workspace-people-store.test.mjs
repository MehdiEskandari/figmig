import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/workspace-people/store';export * from './src/features/workspace-people/api';export * from './src/features/workspace-people/presentation';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createPeopleStore,fetchPeople,fetchGroups,fetchGroupRoster,changeBulkRoles,parseGroup,visiblePeople,personOnline}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const wait=()=>{let resolve;const promise=new Promise(done=>resolve=done);return{promise,resolve};};const tick=()=>new Promise(setImmediate);
const members=(id='a')=>[{user_id:'owner',display_name:'Owner',role:'owner'},{user_id:'b',display_name:'Zara',role:'editor'},{user_id:'c',display_name:'Arman',role:'viewer'}].map(row=>({...row,email:`${row.user_id}@example.test`,workspace_id:id,seat_type:row.role==='viewer'?'view':'full',billing_cycle:'annual',last_active_at:null}));
const group=(id='g')=>({id,name:'Design',description:'Team',member_count:0,created_at:'2030-01-01T00:00:00Z'});
function harness(respond) {
 const scope={id:'a',identity:'account',role:'owner',userId:'owner'},calls=[],notifications=[],changes=[];let cancelCount=0,confirm=async()=>true;
 const store=createPeopleStore({identity:()=>scope.identity,workspace:()=>({id:scope.id,name:'Workspace',role:scope.role,userId:scope.userId}),request:async(url,init)=>{calls.push({url,...init});const override=respond&&await respond(url,init);return override||Response.json(url.endsWith('/groups/g')?{group:group(),members:[]}:url.endsWith('/groups')?{groups:[group()]}:{members:members(scope.id)});},notify:m=>notifications.push(m),membersChanged:id=>changes.push(id),profileChanged:p=>{scope.role=p.your_role;},confirm:(...args)=>confirm(...args),cancelConfirmation:()=>{cancelCount++;},modalChanged:()=>{}});
 store.getState().present();return{scope,calls,notifications,changes,store,s:store.getState,confirm:fn=>confirm=fn,cancelCount:()=>cancelCount};
}
test('people API follows pagination, encodes scope and rejects repeated identities or cursors',async()=>{
 const seen=[],signal=new AbortController().signal,people=members('a/b');const result=await fetchPeople(async(url,init)=>{seen.push({url,...init});return Response.json(url.includes('?')?{members:people.slice(1)}:{members:people.slice(0,1),next_cursor:'next/cursor'});},'a/b',signal);assert.equal(result.length,3);assert.equal(seen[1].url,'/v1/workspaces/a%2Fb/members?cursor=next%2Fcursor');assert.equal(seen[1].signal,signal);
 await assert.rejects(fetchPeople(async()=>Response.json({members:[people[0]],next_cursor:'repeated'}),'a/b',signal));await assert.rejects(fetchPeople(async()=>Response.json({members:[{...people[0],workspace_id:'other'}]}),'a/b',signal));
});
test('group API validates identities, counts, dates and complete roster contracts',async()=>{
 for(const value of [{...group(),id:''},{...group(),name:''},{...group(),member_count:-1},{...group(),created_at:'bad'}])assert.throws(()=>parseGroup(value));
 await assert.rejects(fetchGroups(async()=>Response.json({groups:[group(),group()]}),'a',new AbortController().signal));
 for(const data of [{group:group('wrong'),members:[]},{group:{...group(),member_count:1},members:[]}])await assert.rejects(fetchGroupRoster(async()=>Response.json(data),'a','g',new AbortController().signal));
});
test('member search, role/seat/activity filters and stable sort respect missing timestamps and future clocks',async()=>{
 const data=await fetchPeople(async()=>Response.json({members:members()}),'a',new AbortController().signal),filter={query:'ＺＡＲＡ',seat:'',role:'',activity:''},sort={key:'name',direction:'ascending'};assert.deepEqual(visiblePeople(data,filter,sort,0).map(row=>row.id),['b']);assert.equal(visiblePeople(data,{...filter,query:'',seat:'view'},sort,0)[0].id,'c');assert.equal(personOnline({...data[0],seen:'2030-01-01T00:00:00Z'},Date.parse('2029-01-01T00:00:00Z')),false);
});
test('reads deduplicate and tabs cache independently while page refresh preserves query and draft',async()=>{
 const h=harness();await Promise.all([h.s().load(),h.s().load()]);assert.equal(h.calls.length,1);h.s().setFilter('query','a');h.s().selectTab('groups');await tick();assert.equal(h.calls.length,2);h.s().openCreate();h.s().editDraft('name','Draft');h.s().present();await h.s().load();assert.equal(h.calls.length,2);await h.s().load('groups',true);assert.equal(h.s().draft.name,'Draft');h.s().selectTab('people');await tick();assert.equal(h.calls.length,3);assert.equal(h.s().filter.query,'a');
});
test('selection skips self/owner, ranges follow filtered sorted rows and the server batch limit is enforced',async()=>{
 const h=harness();await h.s().load();h.s().select('owner');assert.equal(h.s().selected.length,0);h.s().select('c');h.s().select('b',true);assert.deepEqual(h.s().selected,['c','b']);h.s().setFilter('query','Zara');h.s().selectVisible();assert.deepEqual(h.s().selected,['c']);h.s().clearSelection();assert.equal(h.s().selected.length,0);
 for(const ids of [[],Array.from({length:51},(_,i)=>String(i)),['b','b']])await assert.rejects(changeBulkRoles(async()=>{throw new Error('must not send');},'a',ids,'editor',new AbortController().signal));
});
test('group create keeps failed drafts, serializes duplicate submits and accepts canonical response only',async()=>{
 let fail=true;const pending=wait();const h=harness((url,init)=>init.method==='POST'?fail?Response.json({message:'Conflict'},{status:409}):pending.promise:null);h.s().selectTab('groups');await tick();h.s().openCreate();await h.s().create();assert.equal(h.s().actionError,'Name is required');h.s().editDraft('name','  Requested  ');await h.s().create();assert.equal(h.s().draft.name,'  Requested  ');fail=false;const first=h.s().create();await h.s().create();assert.equal(h.calls.filter(c=>c.method==='POST').length,2);pending.resolve(Response.json({...group('new'),name:'Canonical'}));await first;assert.equal(h.s().groups.data[0].name,'Canonical');assert.equal(h.s().draft.open,false);assert.deepEqual(JSON.parse(h.calls.at(-1).body),{name:'Requested',description:null});
});
test('bulk roles retain selection on failure and reload confirmed roles, including a retryable failed refresh',async()=>{
 let fail=true,reloadFail=false;const h=harness((url,init)=>init.method==='POST'?Response.json(fail?{message:'Failed'}:{updated_count:1,skipped_count:0},{status:fail?503:200}):reloadFail?Response.json({}, {status:503}):null);await h.s().load();h.s().select('b');h.s().setRole('admin');await h.s().applyRoles();assert.deepEqual(h.s().selected,['b']);fail=false;reloadFail=true;await h.s().applyRoles();assert.equal(h.s().selected.length,0);assert.equal(h.s().people.data,null);assert.equal(h.s().people.error,'failed');assert.deepEqual(JSON.parse(h.calls.find(c=>c.method==='POST').body),{user_ids:['b'],role:'admin'});
});
test('delete confirmation does not remove rows until success, supports cancellation and fences route exit',async()=>{
 const confirmation=wait();const h=harness((url,init)=>init.method==='DELETE'?new Response(null,{status:204}):null);h.s().selectTab('groups');await tick();h.confirm(()=>confirmation.promise);const pending=h.s().removeGroup('g');assert.equal(h.s().groups.data.length,1);h.s().leave();assert.equal(h.cancelCount(),1);confirmation.resolve(true);await pending;assert.equal(h.calls.filter(c=>c.method==='DELETE').length,0);h.s().present();await h.s().load('groups');h.confirm(async()=>false);await h.s().removeGroup('g');assert.equal(h.s().groups.data.length,1);h.confirm(async()=>true);await h.s().removeGroup('g');assert.equal(h.s().groups.data.length,0);
});
test('roster membership is confirmed by a fresh detail response and closing fences delayed mutations',async()=>{
 let added=false;const pending=wait();let held=false;const h=harness((url,init)=>url.endsWith('/groups/g/members')?(held?pending.promise:(added=true,new Response(null,{status:204}))):url.endsWith('/groups/g')?Response.json({group:{...group(),member_count:added?1:0},members:added?[{user_id:'b',display_name:'Zara',email:'b@example.test'}]:[]}):null);await h.s().load();h.s().selectTab('groups');await tick();h.s().openGroup('g');await tick();await h.s().toggleMember('b');assert.equal(h.s().detail.data.members[0].id,'b');assert.equal(h.s().groups.data[0].count,1);held=true;const request=h.s().toggleMember('c');h.s().closeGroup();pending.resolve(new Response(null,{status:204}));await request;assert.equal(h.s().detail.id,'');assert.equal(h.s().busy,'');
});
test('workspace/account replacement rejects delayed lists and aborts future pagination requests',async()=>{
 for(const kind of ['workspace','identity']){const pending=wait();const h=harness(()=>pending.promise);const first=h.s().load();if(kind==='workspace')h.scope.id='b';else h.scope.identity='another';pending.resolve(Response.json({members:members('a'),next_cursor:'secret'}));await first;assert.equal(h.calls.length,1);assert.equal(h.s().people.data,null);assert.equal(h.s().people.error,'identity');}
});
test('403 revokes private resources, forms and roster state rather than exposing stale members',async()=>{
 let denied=false;const h=harness(()=>denied?Response.json({}, {status:403}):null);await h.s().load();h.s().selectTab('groups');await tick();h.s().openCreate();h.s().editDraft('name','Private');denied=true;await h.s().load('groups',true);assert.equal(h.s().people.data,null);assert.equal(h.s().groups.data,null);assert.equal(h.s().draft.name,'');assert.equal(h.s().groups.error,'no_access');assert.equal(h.s().groups.loading,false);
});
test('ownership transfer is owner-only, explicit, scoped and confirmed before publishing caller role',async()=>{
 const h=harness((url,init)=>url.endsWith('/transfer-owner')?Response.json({id:'a',name:'Workspace',plan:'team',your_role:'admin',logo_url:null}):null);await h.s().load();await h.s().transfer('c');assert.equal(h.calls.filter(c=>c.method==='POST').length,0);await h.s().transfer('b');assert.equal(h.scope.role,'admin');assert.deepEqual(JSON.parse(h.calls.find(c=>c.method==='POST').body),{new_owner_user_id:'b'});await h.s().transfer('b');assert.equal(h.calls.filter(c=>c.method==='POST').length,1);
});
