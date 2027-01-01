import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createEditorSettingsFixture } from '../../scripts/editor-react-settings-checks.mjs';
async function load(relative) {
  const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL(relative, import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm' });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
}
const [{ createEditorSettingsStore }, policy, repository] = await Promise.all([load('./src/features/editor-settings/store.ts'), load('./src/features/editor-settings/policy.ts'), load('./src/features/editor-settings/repository.ts')]);
function storage(initial = {}) { const values = new Map(Object.entries(initial)); return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key), values }; }
const owner = (token = 'fixture-owner') => JSON.stringify({ access_token: token, expires_at: Date.now() + 1000000 });
const response = (payload, status = 200) => new Response(JSON.stringify(payload), { status });
const deferred = () => { let resolve; const promise = new Promise(ready => { resolve = ready; }); return { promise, resolve }; };
const settle = () => new Promise(resolve => setImmediate(resolve));
function harness(options = {}) {
  const fixture = createEditorSettingsFixture(), saved = options.storage || storage({ [policy.OWNER_SESSION_KEY]: owner(), ...options.saved });
  const calls = [], notices = [], copies = [];
  const configuration = { storage: saved, apiBase: 'https://fixture.test/', notify: message => notices.push(message), copyText: async value => copies.push(value), fetchFn: async (url, init) => { calls.push({ url, init }); return options.fetchFn ? options.fetchFn(url, init, fixture) : response(fixture); } };
  const store = createEditorSettingsStore(); store.getState().connect(configuration);
  return { store, state: () => store.getState(), fixture, saved, calls, notices, copies, configuration, async open(tab) { store.getState().openModal(tab); await settle(); } };
}
test('owner-session policy rejects expired, malformed and reserved values including invalid expiry/header input', () => {
  const saved = storage();
  for (const value of ['not json', '{}', 'null', '[]', JSON.stringify({access_token: 'x', expires_at: 'soon'}), JSON.stringify({access_token: 'x', expires_at: 0}), JSON.stringify({access_token: '\nx'}), JSON.stringify({access_token: '   '})]) {
    saved.setItem(policy.OWNER_SESSION_KEY, value); assert.equal(policy.readStoredOwnerSession(saved), null);
  }
  saved.setItem(policy.OWNER_SESSION_KEY, owner()); assert.equal(policy.readStoredOwnerSession(saved).access_token, 'fixture-owner');
  assert.equal(policy.readStoredOwnerSession({getItem() {throw Error('blocked');}}), null);
  for (const value of ['__proto__', 'constructor', 'toString']) assert.equal(policy.isSettingsTab(value), false);
});
test('typed settings parser removes unknown secrets and unsafe links while preserving env locks', () => {
  const value = createEditorSettingsFixture(); value.sms.api_key = 'never-expose'; value.billing.secret_key = 'never-expose'; value.sms.docs_url = 'javascript:alert(1)'; value.billing.webhook_path = '//evil.test';
  const parsed = repository.parseProductSettings(value);
  assert.equal(parsed.sms.api_key, undefined); assert.equal(parsed.billing.secret_key, undefined); assert.equal(parsed.sms.docs_url, 'https://sms.ir/rest-api/'); assert.equal(parsed.billing.webhook_path, '/v1/billing/webhook');
  assert.equal(Object.getPrototypeOf(parsed.locks.general), null); assert.equal(parsed.locks.general.SUPPORT_EMAIL, true);
  assert.throws(() => repository.parseProductSettings({general: {}, sms: null}), /invalid response/);
});
test('unconnected and unauthenticated opens are safe and blocked storage performs no request', async () => {
  const bare = createEditorSettingsStore(); bare.getState().openModal(); assert.equal(bare.getState().open, false);
  const h = harness({ storage: {getItem() {throw Error('blocked');},setItem() {throw Error('blocked');},removeItem() {throw Error('blocked');}} });
  await h.open(); assert.equal(h.calls.length, 0); assert.equal(h.state().error.code, 'owner_session_required'); assert.equal(h.state().loading, false);
});
test('settings repository uses exact owner headers, paths and explicit SMS test modes', async () => {
  const h = harness(); await h.open('sms'); await h.state().runTest('sms-credentials'); h.state().change('test_phone', '09123456789'); await h.state().runTest('sms-delivery');
  assert.equal(h.calls[0].url, 'https://fixture.test/v1/app-admin/settings'); assert.equal(h.calls[0].init.headers.get('X-Figma-Admin-Session'), 'fixture-owner');
  assert.deepEqual(h.calls.slice(1).map(call => JSON.parse(call.init.body)), [{mode:'credentials',phone:null},{mode:'delivery',phone:'09123456789'}]);
  h.state().selectTab('billing'); await h.state().runTest('billing-test'); assert.equal(h.calls.at(-1).init.body, undefined); assert.equal(h.calls.at(-1).init.method, 'POST');
});
test('form serialization preserves env-locked values and keeps secret replacement/null/clear semantics separate', () => {
  const data = repository.parseProductSettings(createEditorSettingsFixture());
  const general = policy.settingsPayload('general', {...policy.settingsDraft(data,'general'), support_email:'tampered', extra:'omit'},data);
  assert.equal(general.support_email,'support@example.test'); assert.equal(general.extra, undefined);
  data.locks.sms = { SMSIR_API_KEY:true, SMSIR_TEMPLATE_ID:true };
  const sms = policy.settingsPayload('sms', {...policy.settingsDraft(data,'sms'), api_key:'tampered',clear_api_key:true,template_id:'999',test_phone:'private-phone'}, data);
  assert.equal(sms.api_key,null); assert.equal(sms.clear_api_key,false); assert.equal(sms.template_id,123456); assert.equal(sms.test_phone,undefined);
  const billing = policy.settingsPayload('billing', {...policy.settingsDraft(data,'billing'),secret_key:'replacement',clear_webhook_secret:true},data);
  assert.equal(billing.secret_key,'replacement'); assert.equal(billing.webhook_secret,null); assert.equal(billing.clear_webhook_secret,true);
});
test('fields refuse env-lock/type/unknown writes; sandbox respects locks and tab changes dispose private drafts', async () => {
  const h = harness(); h.fixture.locks.sms = {SMSIR_TEMPLATE_ID:true}; h.fixture.sms.template_id = 777;
  await h.open(); h.state().change('support_email','tampered'); h.state().change('public_signup_enabled','true'); h.state().change('constructor','x');
  assert.equal(h.state().draft.support_email,'support@example.test'); assert.equal(h.state().draft.public_signup_enabled,true); assert.equal(Object.hasOwn(h.state().draft,'constructor'),false);
  h.state().selectTab('sms'); h.state().change('api_key','private'); h.state().change('code_parameter','CUSTOM'); h.state().applySandboxDefaults();
  assert.equal(h.state().draft.template_id,'777'); assert.equal(h.state().draft.code_parameter,'CODE'); assert.equal(h.state().focus.target,'api-key');
  h.state().selectTab('general'); h.state().selectTab('sms'); assert.equal(h.state().draft.api_key,''); assert.equal(h.saved.getItem(policy.ACTIVE_TAB_KEY),'sms');
  h.state().selectTab('__proto__'); assert.equal(h.state().activeTab,'sms');
});
test('closing during fetch aborts transport and a late fulfillment cannot republish data or focus', async () => {
  const pending = deferred(), h = harness({fetchFn:()=>pending.promise}); h.state().openModal(); const focus = h.state().focus.sequence;
  const signal = h.calls[0].init.signal; h.state().close(); const closedFocus = h.state().focus.sequence; assert.equal(signal.aborted,true);
  pending.resolve(response(h.fixture)); await settle();
  assert.equal(h.state().open,false); assert.equal(h.state().data,null); assert.equal(h.state().focus.sequence,closedFocus); assert.ok(closedFocus>focus);
});
test('close/reopen while old response body parses keeps the new session data and request state', async () => {
  const body = deferred(); let count = 0;
  const h = harness({fetchFn: async () => ++count === 1 ? {ok:true,status:200,text:()=>body.promise} : response({...createEditorSettingsFixture(),general:{...createEditorSettingsFixture().general,product_name:'Fresh'}})});
  h.state().openModal(); await settle(); h.state().close(); await h.open(); assert.equal(h.state().data.general.product_name,'Fresh');
  body.resolve(JSON.stringify(h.fixture)); await settle(); assert.equal(h.state().data.general.product_name,'Fresh'); assert.equal(h.state().loading,false);
});
test('new owner session survives late old 401 and old success cannot publish after identity changes', async () => {
  for (const status of [200,401]) {
    const pending = deferred(), h = harness({fetchFn:()=>pending.promise}); h.state().openModal(); h.saved.setItem(policy.OWNER_SESSION_KEY,owner('new-owner'));
    pending.resolve(response(h.fixture,status)); await settle();
    assert.equal(h.state().data,null); assert.equal(h.state().error.code,'session_changed'); assert.equal(JSON.parse(h.saved.getItem(policy.OWNER_SESSION_KEY)).access_token,'new-owner');
  }
});
test('current owner 401 retires only the captured session and exposes the owner gate', async () => {
  const h = harness({fetchFn:()=>response({},401)}); await h.open(); assert.equal(h.saved.getItem(policy.OWNER_SESSION_KEY),null); assert.equal(h.state().error.code,'owner_session_required');
});
test('owner storage changes retire loaded data and discard secrets before further writes', async () => {
  const h = harness(); await h.open('sms'); h.state().change('api_key','private'); h.saved.setItem(policy.OWNER_SESSION_KEY,owner('new-owner'));
  const before = h.calls.length; await h.state().save(); await settle();
  assert.equal(h.calls.length,before+1); assert.equal(h.calls.at(-1).init.method,undefined); assert.equal(h.state().draft.api_key,'');
  h.saved.removeItem(policy.OWNER_SESSION_KEY); h.state().refreshOwner(); await settle(); assert.equal(h.state().data,null); assert.equal(h.state().error.code,'owner_session_required');
});
test('save serializes once while busy, clears private drafts after acknowledgement and distinguishes failed refresh', async () => {
  const pending = deferred(); let count = 0;
  const h = harness({fetchFn:()=> ++count===1 ? response(createEditorSettingsFixture()) : count===2 ? pending.promise : response({message:'refresh failed'},500)});
  await h.open('sms'); h.state().change('api_key','private'); const saving = h.state().save(); await h.state().save();
  assert.equal(h.calls.length,2); assert.equal(h.state().busy,true); h.state().change('api_key','other'); assert.equal(h.state().draft.api_key,'private');
  pending.resolve(response({message:'Saved fixture'})); await saving;
  assert.equal(h.state().busy,false); assert.equal(h.state().draft.api_key,''); assert.match(h.state().status.message,/Settings were saved, but refreshing failed/); assert.deepEqual(h.notices,['Saved fixture']);
});
test('tab switch retires a running test and ignores its late failure/result without losing new draft', async () => {
  const pending = deferred(); let count=0;
  const h = harness({fetchFn:()=>++count===1?response(createEditorSettingsFixture()):pending.promise}); await h.open('sms');
  const testing = h.state().runTest('sms-credentials'); const signal = h.calls.at(-1).init.signal; h.state().selectTab('billing'); h.state().change('team_price_id','price_new');
  assert.equal(signal.aborted,true); pending.resolve(response({message:'obsolete'},500)); await testing;
  assert.equal(h.state().result,null); assert.equal(h.state().draft.team_price_id,'price_new'); assert.equal(h.state().busy,false);
});
test('reconnect/disconnect cancels pending requests and copied-result notifications belong to an open session', async () => {
  const pending = deferred(), h = harness({fetchFn:()=>pending.promise}); h.state().openModal(); h.state().disconnect(); pending.resolve(response(h.fixture)); await settle();
  assert.equal(h.state().ready,false); assert.equal(h.state().open,false); assert.equal(h.state().data,null);
  const ready = harness(); await ready.open('billing'); await ready.state().copyWebhookUrl(); assert.deepEqual(ready.copies,['https://fixture.test/v1/billing/webhook']);
  const copy = deferred(); ready.state().connect({...ready.configuration, copyText:()=>copy.promise}); await ready.open('billing');
  const copying = ready.state().copyWebhookUrl(); ready.state().close(); const count = ready.notices.length; copy.resolve(); await copying; assert.equal(ready.notices.length,count);
});
test('malformed API payload fails closed and test messages retain structured credit/account information', async () => {
  const invalid = harness({fetchFn:()=>new Response('bad-json')}); await invalid.open(); assert.equal(invalid.state().error.code,'invalid_response');
  let count=0; const h=harness({fetchFn:()=>++count===1?response(createEditorSettingsFixture()):response({message:'Connected.',credit:0,account_id:'acct_fixture'})});
  await h.open('sms'); await h.state().runTest('sms-credentials'); assert.equal(h.state().result.message,'Connected. Credit: 0.');
  h.state().selectTab('billing'); await h.state().runTest('billing-test'); assert.equal(h.state().result.message,'Connected. Account acct_fixture.');
});
test('loading takes modal focus before removing content and completion does not steal a later focus choice', async () => {
  const pending = deferred(), h = harness({fetchFn:()=>pending.promise});
  h.state().openModal();
  assert.equal(h.state().loading,true); assert.equal(h.state().focus.target,'dialog');
  const requested = h.state().focus;
  pending.resolve(response(h.fixture)); await settle();
  assert.equal(h.state().loading,false); assert.equal(h.state().focus,requested);
  const beforeRetry = h.state().focus.sequence;
  const retry = h.state().load();
  assert.equal(h.state().loading,true); assert.equal(h.state().focus.target,'dialog'); assert.ok(h.state().focus.sequence>beforeRetry);
  await retry;
});
test('save and connection tests request dialog focus while controls are disabled and preserve close focus after late completion', async () => {
  for (const [tab, action] of [['general','save'],['sms','sms-credentials'],['sms','sms-delivery'],['billing','billing-test']]) {
    const pending = deferred(); let count = 0;
    const h = harness({fetchFn:()=>++count===1?response(createEditorSettingsFixture()):pending.promise});
    await h.open(tab); const before = h.state().focus.sequence;
    const running = action==='save' ? h.state().save() : h.state().runTest(action);
    assert.equal(h.state().busy,true); assert.equal(h.state().focus.target,'dialog'); assert.ok(h.state().focus.sequence>before);
    h.state().close(); const returned = h.state().focus;
    assert.equal(returned.target,'return');
    pending.resolve(response({message:'Obsolete response'})); await running;
    assert.equal(h.state().open,false); assert.equal(h.state().focus,returned);
  }
});
test('owner rejection restores dialog focus when the focused form is replaced by the owner gate', async () => {
  const pending = deferred(); let count = 0;
  const h = harness({fetchFn:()=>++count===1?response(createEditorSettingsFixture()):pending.promise});
  await h.open('billing'); const running = h.state().runTest('billing-test'); const before = h.state().focus.sequence;
  pending.resolve(response({message:'Owner expired'},401)); await running;
  assert.equal(h.state().data,null); assert.equal(h.state().error.code,'owner_session_required');
  assert.equal(h.state().busy,false); assert.equal(h.state().focus.target,'dialog'); assert.ok(h.state().focus.sequence>before);
});
