import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const {outputFiles}=await build({stdin:{contents:"export * from './src/features/settings/preferences-store'; export * from './src/features/settings/preferences-policy';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createSettingsPreferencesStore,decodeSettings,decodeDeliveryPrefs,radioMappings}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{resolve,reject,promise};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function harness(t,respond) {
  const context={identity:'a',permission:'default',fontPermission:'granted',theme:'dark'},calls=[],effects=[];
  const host={identity:()=>context.identity,request:async(url,init={})=>{calls.push({url,init,body:init.body?JSON.parse(init.body):null});return await respond?.(url,init)||Response.json(url==='/v1/me'?{settings:{}}:{prefs:{}});},readTheme:()=>context.theme,saveTheme:mode=>{context.theme=mode;effects.push(['saveTheme',mode]);},applyTheme:mode=>effects.push(['theme',mode]),contrast:value=>effects.push(['contrast',value]),toast:message=>effects.push(['toast',message]),fontsSupported:()=>true,fontsPermission:async()=>context.fontPermission,queryFonts:async()=>[{family:'Arial'},{family:'Arial'},{family:'Inter'}],notificationPermission:()=>context.permission,requestNotificationPermission:async()=> 'granted',sendTestNotification:welcome=>effects.push(['notification',welcome])};
  const store=createSettingsPreferencesStore(host),s=store.getState;s().sync();t.after(()=>s().stop());return{context,calls,effects,host,store,s};
}
test('settings preserve unowned JSON and reject malformed known catalog values without erasing unknown fields',()=>{
  const value=decodeSettings({foreign:{enabled:true},notificationPreferences:{fileComments:'bad',future:'on'},enhanceContrast:'true'});
  assert.deepEqual(value.foreign,{enabled:true});assert.equal(value.notificationPreferences.future,'on');assert.equal(value.notificationPreferences.fileComments,'mentions');assert.equal(value.enhanceContrast,false);
  for(const malformed of [[],false,42,'bad'])assert.throws(()=>decodeSettings(malformed));
  for(const malformed of [{prefs:[]},{prefs:{bad:'false'}},{}])assert.throws(()=>decodeDeliveryPrefs(malformed));
});
test('hydration preserves edits and unknown settings through full-object PATCH while comments remain email-only',async t=>{
  const h=harness(t);h.s().toggle('enhanceContrast',true);h.s().choose('fileComments','none');h.s().hydrate({settings:{enhanceContrast:false,foreign:{retained:42},notificationPreferences:{fileComments:'all',future:'yes'}}});
  await h.s().flush();const delivery=h.calls.find(call=>call.url.endsWith('notification-prefs')).body.prefs;assert.deepEqual(delivery,radioMappings.fileComments.none);assert.equal(Object.keys(delivery).some(key=>key.startsWith('inapp.')),false);
  const settings=h.calls.find(call=>call.url==='/v1/me'&&call.init.method==='PATCH').body.settings;assert.equal(settings.enhanceContrast,true);assert.equal(settings.notificationPreferences.fileComments,'none');assert.equal(settings.notificationPreferences.future,'yes');assert.deepEqual(settings.foreign,{retained:42});
});
test('delivery hydration respects edits made while GET was pending and missing toggles default on',async t=>{
  const gate=deferred(),h=harness(t,(url,init)=>url.endsWith('notification-prefs')&&!init.method?gate.promise:null);
  const pending=h.s().load();h.s().toggle('productTips',false);h.s().choose('fileComments','none');gate.resolve(Response.json({prefs:{'email.product_tips':true,'email.comments.global.everything':true}}));await pending;
  assert.equal(h.s().settings.productTips,false);assert.equal(h.s().settings.notificationPreferences.fileComments,'none');assert.equal(h.s().settings.emailNotifications,true);assert.equal(h.s().prefs['email.product_tips'],false);
});
test('204 delivery PATCH succeeds and serial coalescing keeps the latest shared-key radio choice',async t=>{
  const first=deferred();let writes=0;const h=harness(t,(url,init)=>init.method==='PATCH'&&url.endsWith('notification-prefs')?(++writes===1?first.promise:new Response(null,{status:204})):null);
  h.s().hydrate({settings:{}});h.s().choose('workspace','none');const save=h.s().flush();h.s().choose('userGroups','shared');assert.equal(writes,1);first.resolve(new Response(null,{status:204}));await save;
  const values=h.calls.filter(call=>call.url.endsWith('notification-prefs')&&call.init.method==='PATCH').map(call=>call.body.prefs);assert.equal(values[0]['inapp.share'],false);assert.equal(values[1]['inapp.share'],true);assert.equal(h.s().saveError,'');
  assert.equal(h.s().settings.notificationPreferences.workspace,'none');assert.equal(h.s().settings.notificationPreferences.userGroups,'shared');
});
test('a failed older delivery write cannot roll back newer edits and retry converges both endpoints',async t=>{
  const gate=deferred();let failed=false;const h=harness(t,(url,init)=>url.endsWith('notification-prefs')&&init.method==='PATCH'&&!failed?(failed=true,gate.promise):null);
  h.s().hydrate({settings:{}});h.s().choose('fileComments','none');const pending=h.s().flush();h.s().choose('fileComments','all');gate.resolve(new Response(null,{status:503}));await pending;
  assert.equal(h.s().settings.notificationPreferences.fileComments,'all');assert.ok(h.s().saveError);await h.s().retry();assert.equal(h.s().saveError,'');
  assert.deepEqual(h.calls.filter(call=>call.url.endsWith('notification-prefs')&&call.init.method==='PATCH').at(-1).body.prefs,radioMappings.fileComments.all);
});
test('partial two-endpoint failure retries the unsaved settings without repeating successful delivery',async t=>{
  let fail=true;const h=harness(t,(url,init)=>url==='/v1/me'&&init.method==='PATCH'&&fail?(fail=false,new Response(null,{status:503})):null);
  h.s().hydrate({settings:{unknown:'keep'}});h.s().choose('invites','none');await h.s().flush();assert.ok(h.s().saveError);assert.equal(h.s().settings.notificationPreferences.invites,'none');
  await h.s().flush();assert.equal(h.s().saveError,'');assert.equal(h.calls.filter(call=>call.url.endsWith('notification-prefs')&&call.init.method==='PATCH').length,1);assert.equal(h.calls.filter(call=>call.url==='/v1/me'&&call.init.method==='PATCH').length,2);
});
test('first edit waits for full account hydration before replacing the server settings object',async t=>{
  const gate=deferred(),h=harness(t,(url,init)=>url==='/v1/me'&&!init.method?gate.promise:null);
  h.s().toggle('enhanceContrast',true);const pending=h.s().flush();assert.equal(h.calls.length,1);assert.equal(h.calls[0].init.method,undefined);gate.resolve(Response.json({settings:{retained:1}}));await pending;
  assert.equal(h.calls.at(-1).body.settings.retained,1);assert.equal(h.calls.at(-1).body.settings.enhanceContrast,true);
});
test('account retirement cancels debounce and in-flight requests, and late parsing never publishes',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});const json=deferred(),h=harness(t,()=>({ok:true,json:()=>json.promise}));
  const read=h.s().load();await tick();h.s().toggle('productTips',false);h.context.identity='b';h.s().sync();json.resolve({prefs:{'email.product_tips':false}});await read;t.mock.timers.tick(500);
  assert.equal(h.calls.length,1);assert.equal(h.s().prefsLoaded,false);assert.equal(h.s().settings.productTips,true);assert.equal(h.s().identity,'b');
});
test('queued theme saves serialize and cannot start in a replacement account',async t=>{
  const gate=deferred();const h=harness(t,()=>gate.promise);h.s().selectTheme('light');h.s().selectTheme('dark');assert.equal(h.calls.length,1);assert.equal(h.calls[0].body.theme,'light');
  h.context.identity='b';h.s().sync();assert.equal(h.calls[0].init.signal.aborted,true);gate.resolve(new Response(null,{status:204}));await tick();assert.equal(h.calls.length,1);assert.equal(h.s().theme,'dark');
});
test('account retirement clears contrast from the document while keeping the device theme', t=>{
  const h=harness(t);h.s().hydrate({settings:{enhanceContrast:true}});h.s().stop();
  assert.equal(h.s().settings.enhanceContrast,false);assert.deepEqual(h.effects.at(-1),['contrast',false]);assert.equal(h.context.theme,'dark');
});
test('bootstrap theme cannot override a newer choice and external theme changes publish without another save',async t=>{
  const h=harness(t);h.s().selectTheme('light');await h.s().flush();h.s().hydrate({settings:{},theme:'dark'});assert.equal(h.s().theme,'light');const count=h.calls.length;
  h.s().storageTheme('dark');assert.equal(h.s().theme,'dark');assert.equal(h.calls.length,count);h.s().storageTheme('bad');assert.equal(h.s().theme,'dark');
});
test('local font discovery is deduplicated, explicit, and late native results are retired when panel closes',async t=>{
  const h=harness(t);h.s().hydrate({settings:{}});await h.s().enableFonts();assert.equal(h.s().fonts.count,2);assert.equal(h.s().settings.localFonts,true);
  const gate=deferred();h.host.queryFonts=()=>gate.promise;const pending=h.s().enableFonts();h.s().disableFonts();gate.resolve([{family:'Late'}]);await pending;assert.equal(h.s().fonts.enabled,false);assert.equal(h.s().settings.localFonts,false);
  const denied=new Error('denied');denied.name='NotAllowedError';h.host.queryFonts=async()=>{throw denied;};await h.s().enableFonts();assert.equal(h.s().fonts.denied,true);
});
test('restored font opt-in never prompts automatically and browser permission completion is panel/account fenced',async t=>{
  const h=harness(t);h.context.fontPermission='prompt';let queries=0;h.host.queryFonts=async()=>{queries++;return[];};h.s().hydrate({settings:{localFonts:true}});await tick();assert.equal(queries,0);
  const gate=deferred();h.host.requestNotificationPermission=()=>gate.promise;const pending=h.s().enableBrowserNotifications();h.s().leavePanel();gate.resolve('granted');await pending;assert.equal(h.effects.some(effect=>effect[0]==='notification'),false);
  h.host.requestNotificationPermission=async()=> 'denied';await h.s().enableBrowserNotifications();assert.match(h.s().browserLabel,/blocked/);
});
test('pending native prompts deduplicate and pending local theme changes win over stale storage events',async t=>{
  const write=deferred(),h=harness(t,()=>write.promise),font=deferred(),permission=deferred();let fonts=0,permissions=0;
  h.host.queryFonts=()=>{fonts++;return font.promise;};h.host.requestNotificationPermission=()=>{permissions++;return permission.promise;};
  const first=h.s().enableFonts(),second=h.s().enableBrowserNotifications();void h.s().enableFonts();void h.s().enableBrowserNotifications();assert.equal(fonts,1);assert.equal(permissions,1);
  font.resolve([]);permission.resolve('granted');await first;await second;
  h.s().selectTheme('light');h.s().storageTheme('dark');assert.equal(h.s().theme,'light');h.s().stop();write.resolve(new Response(null,{status:204}));await tick();
});
test('forced canonical refresh accepts later server changes after saved edits but retains an unsaved intent',async t=>{
  const h=harness(t,(url,init)=>url.endsWith('notification-prefs')&&!init.method?Response.json({prefs:{'email.product_tips':true,'email.comments.global.everything':true}}):null);
  h.s().hydrate({settings:{}});h.s().toggle('productTips',false);h.s().choose('fileComments','none');await h.s().flush();await h.s().load(true);
  assert.equal(h.s().settings.productTips,true);assert.equal(h.s().settings.notificationPreferences.fileComments,'all');
  h.s().toggle('productTips',false);await h.s().load(true);assert.equal(h.s().settings.productTips,false);assert.equal(h.s().prefs['email.product_tips'],false);
});
