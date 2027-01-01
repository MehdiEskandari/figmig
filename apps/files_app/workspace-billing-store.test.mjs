import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { billingData, billingInvoices } from '../../scripts/files-react-billing-checks.mjs';
import { dashboardData } from '../../scripts/files-react-dashboard-checks.mjs';
const { outputFiles }=await build({stdin:{contents:"export * from './src/features/workspace-billing/store'; export * from './src/features/workspace-billing/api'; export * from './src/features/workspace-billing/presentation';",resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,write:false,platform:'node',format:'esm'});
const {createBillingStore,fetchBillingOverview,fetchBillingInvoices,fetchBillingLimits,createBillingPortal,portalUrl,billingDate,billingPrice,daysUntilReset}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const tick=()=>new Promise(setImmediate),deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return{promise,resolve};};
function harness(respond) {
 const scope={id:'workspace-a',identity:'account-a',route:'admin/billing'},calls=[],navigations=[],notifications=[];let modalChanges=0;
 const store=createBillingStore({request:async(url,init)=>{calls.push({url,...init});if(respond)return respond(url,init);if(url.endsWith('customer-portal'))return Response.json({portal_url:'https://billing.stripe.com/p/session/example'});return Response.json(url.endsWith('/overview')?billingData(scope.id):url.endsWith('/plan-limits')?dashboardData(scope.id).plan_limits:{invoices:billingInvoices()});},identity:()=>scope.identity,workspace:()=>({id:scope.id,label:'Billing'}),route:()=>scope.route,origin:'https://figmig.test',navigate:url=>navigations.push(url),notify:message=>notifications.push(message),modalChanged:()=>modalChanges++});
 store.getState().present();return{store,scope,calls,navigations,notifications,modalChanges:()=>modalChanges};
}
test('billing overview validates scope, signed amounts, counts, currency and real optional dates',async()=>{
 const read=body=>fetchBillingOverview(async()=>Response.json(body),'workspace-a',new AbortController().signal),data=billingData('workspace-a');
 assert.equal((await read(data)).seats.annual_assigned,8);assert.equal((await read({...data,billing:{...data.billing,next_invoice_amount_cents:-100,renews_at:null,next_invoice_due_at:null}})).billing.next_invoice_amount_cents,-100);
 for(const body of [billingData('other'),{...data,seats:{...data.seats,assigned:-1}},{...data,billing:{...data.billing,next_invoice_currency:'bad currency'}},{...data,billing:{...data.billing,renews_at:'invalid'}},{...data,ai_credits:{...data.ai_credits,paid_credits_purchased:'yes'}}])await assert.rejects(read(body));
});
test('invoices reject duplicate IDs, unknown status, invalid periods and unsafe monetary values',async()=>{
 const read=invoices=>fetchBillingInvoices(async()=>Response.json({invoices}),'workspace-a',new AbortController().signal),rows=billingInvoices();assert.equal((await read(rows)).length,4);assert.deepEqual(await read([]),[]);
 for(const invoices of [[rows[0],rows[0]],[{...rows[0],status:'draft'}],[{...rows[0],period_end:'2020-01-01'}],[{...rows[0],amount_cents:1.1}],[{...rows[0],paid_at:'wrong'}]])await assert.rejects(read(invoices));
});
test('missing optional plan limits stay unknown while other failures are surfaced',async()=>{
 for(const status of [404,403,503]){const read=fetchBillingLimits(async()=>Response.json({}, {status}),'workspace-a',new AbortController().signal);if(status===404)assert.equal(await read,null);else await assert.rejects(read);}
});
test('present and refresh deduplicate reads while invoices load on demand and tabs retain cached data',async()=>{
 const h=harness(),s=h.store.getState;s().load();s().load();await tick();assert.equal(h.calls.length,2);s().selectView('invoices');await tick();assert.equal(h.calls.length,3);s().selectView('overview');s().selectView('invoices');await tick();assert.equal(h.calls.length,3);
 s().refresh();s().refresh();await tick();assert.equal(h.calls.length,6);assert.equal(s().invoices.data.length,4);s().togglePanel('annual');assert.deepEqual(s().panels,['annual']);s().selectView('overview');assert.deepEqual(s().panels,[]);
});
test('Dashboard AI handoff survives first workspace presentation and route exit resets local navigation',()=>{
 const h=harness(),s=h.store.getState;s().leave();h.scope.id='workspace-b';s().selectView('ai-credits');s().present();assert.equal(s().view,'ai-credits');s().leave();s().present();assert.equal(s().view,'overview');s().selectView('invoices');s().resetNavigation();s().present();assert.equal(s().view,'overview');
});
test('resource failures stop loading and retain independent retry paths without fabricated invoices',async()=>{
 let failed=true;const h=harness(url=>url.endsWith('/invoices')&&failed?Response.json({}, {status:503}):Response.json(url.endsWith('/overview')?billingData('workspace-a'):url.endsWith('/plan-limits')?dashboardData('workspace-a').plan_limits:{invoices:billingInvoices()})),s=h.store.getState;s().load();s().selectView('invoices');await tick();assert.ok(s().overview.data);assert.equal(s().invoices.data,null);assert.equal(s().invoices.error,'failed');assert.equal(s().invoices.loading,false);await s().loadInvoices();assert.equal(h.calls.length,3);failed=false;await s().loadInvoices(true);assert.equal(s().invoices.data.length,4);
});
test('permission denial clears all private billing resources and retires an open invoice',async()=>{
 let deny=false;const h=harness(url=>deny?Response.json({}, {status:403}):Response.json(url.endsWith('/overview')?billingData('workspace-a'):url.endsWith('/plan-limits')?dashboardData('workspace-a').plan_limits:{invoices:billingInvoices()})),s=h.store.getState;s().load();s().selectView('invoices');await tick();s().selectInvoice('invoice-0');deny=true;s().refresh();await tick();assert.equal(s().invoiceId,null);assert.equal(s().overview.error,'no_access');assert.equal(s().overview.data,null);assert.equal(s().invoices.data,null);assert.equal(s().limits.data,null);assert.equal(h.modalChanges(),2);
});
test('workspace replacement keeps only its own pending read and late results cannot clear the new loading gate',async()=>{
 const first=deferred(),second=deferred(),h=harness(url=>url.includes('workspace-a')?first.promise:second.promise),s=h.store.getState;const a=s().loadOverview();h.scope.id='workspace-b';s().present();const b=s().loadOverview();first.resolve(Response.json(billingData('workspace-a')));await a;assert.equal(s().overview.loading,true);await s().loadOverview();assert.equal(h.calls.length,2);second.resolve(Response.json(billingData('workspace-b')));await b;assert.equal(s().overview.data.workspace_id,'workspace-b');assert.equal(h.calls[0].signal.aborted,true);
});
test('account changes during decoding hide metrics, close invoice details and reject late publication',async()=>{
 const body=deferred(),h=harness(async()=>({ok:true,status:200,json:()=>body.promise})),s=h.store.getState;const pending=s().loadOverview();await tick();h.scope.identity='other';body.resolve(billingData('workspace-a'));await pending;assert.equal(s().overview.data,null);assert.equal(s().overview.error,'identity');assert.equal(s().overview.loading,false);
});
test('invalidation is workspace-scoped and refreshes active resources without reusing obsolete invoice selection',async()=>{
 const h=harness(),s=h.store.getState;s().load();s().selectView('invoices');await tick();s().selectInvoice('invoice-1');s().invalidate('other');assert.equal(s().invoiceId,'invoice-1');s().invalidate('workspace-a');assert.equal(s().invoiceId,null);await tick();assert.equal(h.calls.length,6);s().leave();s().invalidate('workspace-a');await tick();assert.equal(h.calls.length,6);assert.equal(s().overview.data,null);
});
test('hosted portal validates safe URLs and sends exact workspace and return route with JSON content type',async()=>{
 for(const url of ['javascript:alert(1)','http://billing.stripe.com/x','https://user@billing.stripe.com/x','/relative',''])assert.throws(()=>portalUrl(url));assert.equal(portalUrl('https://billing.example.test/p?a=1'),'https://billing.example.test/p?a=1');
 let calls=[];const result=await createBillingPortal(async(url,init)=>{calls.push({url,...init});return Response.json({portal_url:'https://billing.stripe.com/p/test'});},'workspace/a','https://figmig.test',new AbortController().signal);assert.equal(result,'https://billing.stripe.com/p/test');assert.deepEqual(JSON.parse(calls[0].body),{workspace_id:'workspace/a',return_url:'https://figmig.test/files/?billing=managed#admin/billing'});assert.equal(calls[0].headers['Content-Type'],'application/json');
});
test('portal requests serialize and remain busy until the validated external handoff',async()=>{
 const gate=deferred(),h=harness(()=>gate.promise),s=h.store.getState;const pending=s().openPortal();await s().openPortal();assert.equal(h.calls.length,1);gate.resolve(Response.json({portal_url:'https://billing.stripe.com/p/test'}));await pending;assert.deepEqual(h.navigations,['https://billing.stripe.com/p/test']);assert.equal(s().portalBusy,true);await s().openPortal();assert.equal(h.calls.length,1);
});
test('portal failure keeps the page open with retry and legacy Settings receives a notification',async()=>{
 for(const [status,message] of [[503,'Billing not configured'],[403,'Admin access required'],[400,'No active Stripe subscription'],[500,'Server error']]){
  const h=harness(()=>Response.json({message:'Server error'},{status})),s=h.store.getState;await s().openPortal();assert.ok(s().portalError.startsWith(message));assert.equal(s().portalBusy,false);assert.deepEqual(h.navigations,[]);h.scope.route='admin/settings';s().leave();await s().openPortal();assert.equal(h.notifications.length,1);assert.equal(h.calls.length,2);
 }
});
test('leaving, workspace/account replacement and invoice dismissal cancel late portal navigation',async()=>{
 for(const mode of ['route','workspace','account','invoice']){
  const gate=deferred(),h=harness(url=>url.endsWith('/invoices')?Response.json({invoices:billingInvoices()}):gate.promise),s=h.store.getState;
  if(mode==='invoice'){await s().loadInvoices();s().selectInvoice('invoice-0');}
  const pending=s().openPortal();if(mode==='route'){h.scope.route='recents/dashboard';s().leave();}else if(mode==='workspace')h.scope.id='b';else if(mode==='account')h.scope.identity='b';else s().selectInvoice(null);
  gate.resolve(Response.json({portal_url:'https://billing.stripe.com/p/test'}));await pending;assert.deepEqual(h.navigations,[]);assert.equal(s().portalBusy,false);assert.equal(h.calls.at(-1).signal.aborted,true);
 }
});
test('billing dates, signed minor units and reset countdown never fabricate missing dates or negative days',()=>{
 assert.equal(billingDate(null),'Not available');assert.equal(billingDate('bad'),'Not available');assert.equal(daysUntilReset(null),null);assert.equal(daysUntilReset('2030-02-02T00:00:00Z',Date.parse('2030-02-01T12:00:00Z')),1);assert.equal(daysUntilReset('2030-01-01',Date.parse('2030-02-01')),0);assert.match(billingPrice(-125,'USD'),/1\.25/);
});


test('retiring the account or workspace while a read is pending shows a terminal identity state', async () => {
  for (const missing of ['id', 'identity']) {
    const gate = deferred(); let first = true;
    const h = harness(url => { if (first) { first = false; return gate.promise; } return Response.json(billingData('workspace-a')); });
    const pending = h.store.getState().loadOverview();
    h.scope[missing] = ''; h.store.getState().present(); h.store.getState().present();
    await h.store.getState().loadOverview();
    assert.equal(h.calls.length, 1); assert.equal(h.calls[0].signal.aborted, true);
    for (const resource of [h.store.getState().overview, h.store.getState().limits, h.store.getState().invoices]) { assert.equal(resource.error, 'identity'); assert.equal(resource.loading, false); }
    gate.resolve(Response.json(billingData('workspace-a'))); await pending;
    assert.equal(h.store.getState().overview.data, null);
    for (const resource of [h.store.getState().overview, h.store.getState().limits, h.store.getState().invoices]) assert.equal(resource.error, 'identity');
    h.scope.id = 'workspace-a'; h.scope.identity = 'account-a'; h.store.getState().present();
    await h.store.getState().loadOverview();
    await new Promise(setImmediate);
    assert.equal(h.calls.length, 2);
  }
});
