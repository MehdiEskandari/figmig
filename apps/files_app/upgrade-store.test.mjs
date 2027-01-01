import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/upgrade/store'", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createUpgradeStore, upgradePlan } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const tick = () => new Promise(setImmediate);
function harness(respond = async () => Response.json({ checkout_url: 'https://checkout.stripe.com/session' })) {
  const scope = { workspaceId: 'workspace-a', identity: 'account-a', name: 'Studio', role: 'owner', plan: 'starter', navigationWorkspaceId: 'workspace-a' }, calls = [], navigated = [], closed = [];
  const store = createUpgradeStore({ scope: () => ({ ...scope }), origin: 'https://figmig.test', request: (url,init) => { calls.push({url,...init});return respond(url,init); }, checkout: url => navigated.push(url), closed: reason => closed.push(reason) });
  return { scope, calls, navigated, closed, store, s: store.getState };
}
test('upgrade accepts supported tiers and maps existing Organization deep links without pretending to select a billing interval', () => {
  assert.equal(upgradePlan('organization'), 'enterprise'); for(const p of ['professional','team','enterprise']) assert.equal(upgradePlan(p),p);
  for(const p of ['',null,'starter','contact-sales','annual']) assert.equal(upgradePlan(p),null);
  const {s}=harness();s().present('organization');assert.equal(s().selected,'enterprise');s().editCount('7');s().back();s().choose('team');assert.equal(s().count,'7');s().present();assert.equal(s().selected,'team');s().close();s().present();assert.equal(s().count,'1');assert.equal(s().selected,null);
});
test('invalid seat quantities never reach billing; a pending request serializes submissions and preserves its chosen inputs', async () => {
  const gate=deferred(),h=harness(()=>gate.promise),s=h.s;s().present('team');
  for(const count of ['', '0','1001','-1','1.5','1e2','NaN']) {s().editCount(count);await s().submit();assert.match(s().error,/whole number/);}
  assert.equal(h.calls.length,0);s().editCount('27');const pending=s().submit();await s().submit();s().editCount('1');s().choose('enterprise');s().back();assert.equal(s().count,'27');assert.equal(s().selected,'team');assert.equal(h.calls.length,1);
  assert.deepEqual(JSON.parse(h.calls[0].body),{workspace_id:'workspace-a',plan:'team',seats:27,success_url:'https://figmig.test/files/?billing=success',cancel_url:'https://figmig.test/files/?billing=cancelled'});
  gate.resolve(Response.json({checkout_url:'https://checkout.stripe.com/session'}));await pending;assert.deepEqual(h.navigated,['https://checkout.stripe.com/session']);
});
test('checkout retries billing failures without losing quantity or plan and rejects unsafe destinations', async () => {
  for(const [body,status,message] of [[{},503,/Billing not configured/],[{},403,/Admin access/],[{message:'Try later'},409,/Try later/],[{checkout_url:'javascript:alert(1)'},200,/invalid|unsafe/],[{},200,/missing URL/]]) {
    let fail=true;const h=harness(()=>fail?Response.json(body,{status}):Response.json({checkout_url:'https://checkout.stripe.com/retry'})),s=h.s;s().present('professional');s().editCount('8');await s().submit();assert.match(s().error,message);assert.equal(s().busy,false);assert.equal(s().count,'8');assert.equal(h.navigated.length,0);fail=false;await s().submit();assert.deepEqual(h.navigated,['https://checkout.stripe.com/retry']);
  }
});
test('workspace, account and close lifecycles fence pending response decoding and reopen with an empty form', async () => {
  for(const reason of ['workspace','navigation','account','close']) {
    const body=deferred(),h=harness(async()=>({ok:true,status:200,json:()=>body.promise})),s=h.s;s().present('enterprise');const pending=s().submit();await tick();
    if(reason==='workspace')h.scope.workspaceId='b';else if(reason==='navigation')h.scope.navigationWorkspaceId='b';else if(reason==='account')h.scope.identity='b';else s().close();
    body.resolve({checkout_url:'https://checkout.stripe.com/late'});await pending;assert.equal(h.navigated.length,0);assert.equal(s().open,false);assert.equal(h.calls[0].signal.aborted,true);assert.deepEqual(h.closed,[reason==='close'?'dismiss':'scope']);s().present();assert.equal(s().selected,null);
  }
});
test('replacing a dialog aborts the previous checkout without letting it reset the replacement', async () => {
  const gate=deferred(),h=harness(()=>gate.promise),s=h.s;s().present('team');const pending=s().submit();s().close();s().present('professional');s().editCount('5');gate.resolve(Response.json({checkout_url:'https://checkout.stripe.com/late'}));await pending;assert.equal(s().open,true);assert.equal(s().selected,'professional');assert.equal(s().count,'5');assert.equal(h.navigated.length,0);
});
test('read-only, anonymous and missing-workspace callers cannot start checkout even by invoking the store', async () => {
  for(const change of [{role:'viewer'},{role:'editor'},{identity:''},{workspaceId:''}]) {
    const h=harness(),s=h.s;Object.assign(h.scope,change);s().present('team');await s().submit();assert.equal(h.calls.length,0);assert.match(s().error,/Admin access/);
  }
});
test('permission revocation aborts an in-flight checkout and prevents navigation after a successful response', async () => {
  for(const sync of [true,false]) {
    const gate=deferred(),h=harness(()=>gate.promise),s=h.s;s().present('team');const pending=s().submit();h.scope.role='viewer';if(sync)s().sync();gate.resolve(Response.json({checkout_url:'https://checkout.stripe.com/late'}));await pending;assert.equal(h.navigated.length,0);assert.equal(s().busy,false);assert.match(s().error,/Admin access/);assert.equal(s().canCheckout(),false);
  }
});
test('background synchronization keeps drafts; stepping respects the supported seat limits', () => {
  const h=harness(),s=h.s;s().present('team');s().editCount('12');h.scope.name='New name';h.scope.plan='professional';s().sync();assert.equal(s().scope.name,'New name');assert.equal(s().count,'12');s().editCount('1000');s().step(1);assert.equal(s().count,'1000');s().editCount('1');s().step(-1);assert.equal(s().count,'1');s().step(NaN);assert.equal(s().count,'1');
});
