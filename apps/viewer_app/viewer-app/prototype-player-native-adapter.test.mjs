import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrototypePlayerNativeAdapter, capturePlayerCommand, capturePlayerHrefIntent } from './prototype-player-native-adapter.js';
import { createPrototypeInlinePreviewNativeAdapter, captureInlinePreviewCommand } from './prototype-inline-preview-native-adapter.js';
import { readPrototypePlayerPresentation } from './prototype-player-presentation.js';
import { readPrototypeInlinePreviewPresentation } from './prototype-inline-preview-presentation.js';

// These are private-port policy fixtures, not native main integration/effect acceptance.
// Completion receipts are registered against the actual fixture invocation and observed source;
// raw true/unregistered/foreign receipts never count as an achieved browser/native effect.
function harness(preview = false) {
  const state = { context: { scopeKey: 'scope', actorKey: 'actor', accessEpoch: 1, documentKey: 'doc',
    pageKey: 'page', sessionKey: 'session', frameEpoch: 1, available: true },
    page: { id: 'page', sentinel: { retained: true } }, record: { id: 'frame', sentinel: { retained: true } },
    pageVersion: 1, version: 1, members: ['frame', 'next'], missing: null, iframeWindow: {},
    offline: { phase: 'preparing', requestKey: 'request' }, offlineAvailable: true,
    filesHref: '/files/', description: [{ key: 'paragraph', kind: 'p', children: [
      { key: 'description-link', kind: 'a', href: 'https://example.test/help', children: [{key:'description-text',kind:'text',text:'Help'}] },
    ] }], counts: { read: 0, capture: 0, project: 0 },
    receipts: new WeakMap(), log: [], mode: 'dispatched', change: null, hook: null, staged: null, pending: null };
  const captureSource = () => ({ context: { ...state.context }, page: state.page, pageVersion: state.pageVersion,
    pageFingerprint: JSON.stringify(state.page), record: state.record, version: state.version,
    fingerprint: JSON.stringify(state.record), members: [...state.members], missing: state.missing, iframeWindow: state.iframeWindow,
    offline: state.offline, offlineFingerprint: JSON.stringify(state.offline), offlineAvailable: state.offlineAvailable,
    filesHref: state.filesHref, description: state.description, descriptionFingerprint: JSON.stringify(state.description) });
  const sourceCurrent = source => !!source && JSON.stringify(source.context) === JSON.stringify(state.context)
    && source.page === state.page && source.pageVersion === state.pageVersion && source.pageFingerprint === JSON.stringify(state.page)
    && source.record === state.record && source.version === state.version && source.fingerprint === JSON.stringify(state.record)
    && JSON.stringify(source.members) === JSON.stringify(state.members) && source.missing === state.missing
    && source.offline === state.offline && source.offlineFingerprint === JSON.stringify(state.offline) && source.offlineAvailable === state.offlineAvailable
    && source.filesHref === state.filesHref && source.description === state.description && source.descriptionFingerprint === JSON.stringify(state.description)
    && (!preview || source.iframeWindow === state.iframeWindow);
  const project = () => preview ? readPrototypeInlinePreviewPresentation({ version: 1, available: state.context.available,
    scopeKey: state.context.scopeKey, openingKey: state.context.sessionKey, childKey: `child-${state.context.frameEpoch}`,
    session: { nodeId: 'frame', pageId: 'page', name: 'Flow', previewHref: 'http://localhost/design/?prototype-flow-session=frame', presentHref: 'http://localhost/proto/' },
    load: { phase: 'ready' }, navigation: { frameId: 'frame', previousEnabled: true, nextEnabled: true }, geometry: null,
    capabilities: { restart: true, retry: true, present: true, close: true } })
    : readPrototypePlayerPresentation({ version: 1, available: state.context.available,
      context: { scopeKey: state.context.scopeKey, sessionKey: state.context.sessionKey, surface: 'prototype', mode: 'present' },
      state: { prototypePlaybackActive: true, prototypePlaybackAccessibilitySettings: { screenReaders: true } },
      frame: state.record, frames: [state.record, { id: 'next' }], frameKey: `frame-${state.context.frameEpoch}`,
      flowCatalogKey: 'catalog', flowModel: { flows: [{ nodeId: 'frame', name: 'Flow' }] },
      filesHref: state.filesHref, descriptionNodes: state.description,
      semanticKey: 'semantic', semanticModel: { key: 'action', kind: 'interaction', role: 'button', node: state.record, children: [] },
      navigation: { previousEnabled: true, nextEnabled: true }, capabilities: { restart: true, exit: true, share: true,
        comments: true, fullscreen: true, offline: state.offlineAvailable }, offline: state.offline });
  const ports = {
    getContext: () => ({ ...state.context }), readSource: () => { state.counts.read++; return captureSource(); }, sourceCurrent,
    project: source => { state.counts.project++; state.hook?.('project', source); return project(); },
    captureSource: (source, command) => { state.counts.capture++; state.hook?.('capture', source, command); return sourceCurrent(source) ? captureSource() : null; },
    captureCurrent: (observed, captured) => sourceCurrent(observed) && sourceCurrent(captured)
      && observed.page === captured.page && observed.record === captured.record,
    run: (source, command, operation) => {
      state.log.push(['run', command.kind]);
      if (!operation.isCurrent()) return false;
      if (state.mode === 'boolean') return true;
      if (state.mode === 'unregistered') return {};
      if (state.mode === 'throw') throw new Error('native denial');
      if (state.change) state.change();
      const after = captureSource(), receipt = Object.freeze({ nativeCompletion: true });
      state.receipts.set(receipt, { source, after, command, invocationId: operation.invocationId,
        effect: state.mode === 'noop' ? 'noop' : 'dispatched' });
      state.staged = { source, after, command, invocationId: operation.invocationId, receipt };
      state.hook?.('run', source, command, operation);
      if (state.mode === 'async') return new Promise(resolve => { state.pending = () => resolve(receipt); });
      return receipt;
    },
    acknowledge: (source, command, receipt, invocationId) => {
      const registered = state.receipts.get(receipt);
      if (!registered || registered.source !== source || registered.command !== command || registered.invocationId !== invocationId
        || !sourceCurrent(registered.after)) return null;
      state.hook?.('ack', source, command);
      return { effect: registered.effect, successor: sourceCurrent(source) ? null : registered.after };
    },
    successorCurrent: (source, after, command, receipt) => {
      const proof = state.receipts.get(receipt);
      return !!proof && proof.source === source && proof.after === after && proof.command === command && sourceCurrent(after);
    },
    successorContextCurrent: (before, after, command, receipt) => {
      const proof = state.receipts.get(receipt);
      return !!proof && proof.command === command && JSON.stringify(proof.after.context) === JSON.stringify(after)
        && Object.keys(before).every(key => key === 'frameEpoch' || Object.is(before[key], after[key]));
    },
    writingCurrent: (source, command, invocationId) => state.staged?.source === source && state.staged.command === command
      && state.staged.invocationId === invocationId && sourceCurrent(state.staged.after),
    writingContextCurrent: (before, after, command, invocationId) => state.staged?.command === command
      && state.staged.invocationId === invocationId
      && Object.keys(before).every(key => key === 'frameEpoch' || Object.is(before[key], after[key])),
    release: () => state.log.push(['release']), onCancel: () => state.log.push(['cancel-notify']),
  };
  const engine = preview ? createPrototypeInlinePreviewNativeAdapter(ports) : createPrototypePlayerNativeAdapter(ports);
  const abort = new AbortController(), operation = { signal: abort.signal, isCurrent: () => true };
  const begin = command => { const read = engine.read(); return { read, token: engine.capture(read.view, command) }; };
  return { state, ports, engine, operation, abort, begin, captureSource };
}

const commands = [
  { kind: 'adjacent', offset: -1 }, { kind: 'adjacent', offset: 1 }, ...['back', 'restart', 'open-share', 'prepare-offline', 'copy-link', 'open-editor', 'exit'].map(kind => ({kind})),
  { kind: 'start-flow', entryKey: 'frame', nodeId: 'frame', catalogKey: 'catalog' },
  ...['fit', 'fill', 'actual', 'width', 'responsive'].map(mode => ({kind:'set-scale',mode,showStatus:true})),
  ...['fixed','responsive'].map(mode=>({kind:'set-content-scaling',mode})),
  { kind:'set-ui-hidden',hidden:true }, { kind:'set-policy',option:'shortcuts',enabled:false },
  { kind:'set-policy',option:'hints',enabled:true },
  ...['screenReaders','underlineLinks','simplifyActionsFocus','enhancedContrast','ignoreTextFieldShortcuts','rotateLayersShortcut','autoFollowSpotlight']
    .map(option=>({kind:'set-accessibility',option,enabled:true})),
  { kind:'activate-semantic',entryKey:'action',semanticKey:'semantic' }, { kind:'set-comments',open:true },
  { kind:'fullscreen',enabled:true }, { kind:'cancel-offline',requestKey:'request' },
];
for (const command of commands) test(`closed command ${JSON.stringify(command)} uses one actual registered policy receipt`, () => {
  const h = harness(); if (command.kind === 'prepare-offline') h.state.offline.phase = 'idle';
  const {token,read} = h.begin(command);
  assert.ok(token); assert.deepEqual(Object.keys(token), ['id']); assert.deepEqual(Object.keys(read.view), ['id']);
  const result = h.engine.execute(token, command, h.operation);
  assert.equal(result.status, 'accepted'); assert.equal(result.effect, 'dispatched'); assert.equal(result.successor, null);
  assert.equal(h.engine.execute(token, command, h.operation).status, 'rejected');
  assert.equal(h.state.log.filter(row=>row[0]==='run').length, 1); h.engine.release(token);
});
test('device-frame requires actual projected capability, never imported preset ID alone', () => {
  const h = harness(); const read = h.engine.read();
  assert.equal(h.engine.capture(read.view, {kind:'set-device-frame',shown:false}), null);
});
for (const value of [null, {}, {kind:'restart',extra:true}, {kind:'adjacent',offset:0}, {kind:'set-scale',mode:'bogus',showStatus:true},
  {kind:'set-accessibility',option:'unknown',enabled:true}, {kind:'fullscreen',enabled:'true'}]) test(`invalid command ${JSON.stringify(value)} denied before capture/run`, () => {
  const h = harness(); assert.equal(capturePlayerCommand(value), null); assert.equal(h.engine.capture(h.engine.read().view,value),null);
  assert.equal(h.state.log.length,0);
});
test('command/address substitution consumes the terminal without calling native run', () => {
  const h = harness(), {token} = h.begin({kind:'restart'});
  assert.equal(h.engine.execute(token,{kind:'back'},h.operation).reason,'invalid');
  assert.equal(h.engine.execute(token,{kind:'restart'},h.operation).reason,'stale'); assert.equal(h.state.log.length,0);
});
for (const mode of ['boolean','unregistered','throw']) test(`${mode} is not an actual completion receipt/noop`, () => {
  const h = harness(); h.state.mode = mode; const {token}=h.begin({kind:'restart'});
  assert.equal(h.engine.execute(token,{kind:'restart'},h.operation).status,'rejected');
});
test('a registered exact no-op is distinct from failure and cannot be repeated', () => {
  const h=harness();h.state.mode='noop';const {token}=h.begin({kind:'restart'});
  assert.equal(h.engine.execute(token,{kind:'restart'},h.operation).effect,'noop');
  assert.equal(h.engine.execute(token,{kind:'restart'},h.operation).status,'rejected');
});
const changes = {
  actor: h=>{h.state.context.actorKey='foreign';}, access: h=>{h.state.context.accessEpoch++;},
  page: h=>{h.state.page={...h.state.page};}, pageVersion:h=>{h.state.pageVersion++;},
  recordABA:h=>{h.state.record={...h.state.record};}, version:h=>{h.state.version++;},
  fullFingerprint:h=>{h.state.record.sentinel.retained=false;}, topology:h=>{h.state.members.reverse();},
  negativeDependency:h=>{h.state.missing={id:'formerly-missing'};}, sameIdRestart:h=>{h.state.context.frameEpoch++;},
  permission:h=>{h.state.context.available=false;}, contextKeySet:h=>{h.state.context.foreign=true;},
};
for (const [name,change] of Object.entries(changes)) test(`${name} invalidates exact view/token without publication`, () => {
  const h=harness(),{read,token}=h.begin({kind:'restart'});change(h);
  assert.equal(h.engine.current(read.view),false);assert.equal(h.engine.tokenCurrent(token),false);
  assert.equal(h.engine.execute(token,{kind:'restart'},h.operation).status,'rejected');assert.equal(h.state.log.length,0);
});
test('same-id own frame transition yields only an explicitly proven registered successor', () => {
  const h=harness(),{read,token}=h.begin({kind:'restart'});h.state.change=()=>h.state.context.frameEpoch++;
  const result=h.engine.execute(token,{kind:'restart'},h.operation);
  assert.equal(result.status,'accepted');assert.ok(result.successor);assert.equal(h.engine.current(read.view),false);
  assert.equal(h.engine.current(result.successor),true);assert.equal(h.engine.tokenCurrent(token),false);
  const next=h.engine.read();assert.ok(next);assert.notEqual(next.view,result.successor);
  assert.equal(h.engine.current(result.successor),true);
});
for (const port of ['successorCurrent','successorContextCurrent']) test(`missing ${port} denies scope retirement despite native registered receipt`, () => {
  const h=harness();delete h.ports[port];const {token}=h.begin({kind:'restart'});h.state.change=()=>h.state.context.frameEpoch++;
  assert.equal(h.engine.execute(token,{kind:'restart'},h.operation).status,'rejected');
});
test('registered frame transition cannot carry foreign actor context', () => {
  const h=harness(),{token}=h.begin({kind:'restart'});h.state.change=()=>{h.state.context.frameEpoch++;h.state.context.actorKey='foreign';};
  assert.equal(h.engine.execute(token,{kind:'restart'},h.operation).status,'rejected');
});
test('capture/projection reentrancy cannot mint authority after cancellation', () => {
  for (const phase of ['project','capture']) {
    const h=harness();const read=h.engine.read();h.state.hook=p=>{if(p===phase)h.engine.cancel();};
    if(phase==='project') assert.equal(h.engine.read(),null);
    else assert.equal(h.engine.capture(read.view,{kind:'restart'}),null);
  }
});
test('ACK reentrancy denies accepted result and never returns a foreign successor', () => {
  const h=harness(),{token}=h.begin({kind:'restart'});h.state.hook=p=>{if(p==='ack')h.engine.cancel();};
  assert.equal(h.engine.execute(token,{kind:'restart'},h.operation).status,'rejected');
});
test('native side effect starts in the initiating stack; Promise completion is later and fenced', async () => {
  const h=harness();h.state.mode='async';const {token}=h.begin({kind:'fullscreen',enabled:true});
  const result=h.engine.execute(token,{kind:'fullscreen',enabled:true},h.operation);
  assert.equal(h.state.log[0][0],'run');assert.ok(result instanceof Promise);
  h.state.pending();assert.equal((await result).status,'accepted');
});
for (const cancellation of ['cancel','abort','operation','release','foreign']) test(`pending ${cancellation} denies late completion`, async () => {
  const h=harness();h.state.mode='async';const {token,read}=h.begin({kind:'fullscreen',enabled:true});
  let valid=true;h.operation.isCurrent=()=>valid;
  const pending=h.engine.execute(token,{kind:'fullscreen',enabled:true},h.operation);
  if(cancellation==='cancel')h.engine.cancel();else if(cancellation==='abort')h.abort.abort();
  else if(cancellation==='operation')valid=false;else if(cancellation==='release')h.engine.release(token);
  else h.state.context.actorKey='foreign';
  h.state.pending();assert.equal((await pending).status,'rejected');
  if(cancellation==='cancel')assert.equal(h.engine.current(read.view),false);
});
test('cancel during held writer retires immediately, defers native release/notification until unwind', () => {
  const h=harness(),{token,read}=h.begin({kind:'restart'});h.state.hook=p=>{
    if(p!=='run')return;h.engine.cancel();assert.equal(h.engine.current(read.view),false);
    assert.deepEqual(h.state.log,[['run','restart']]);
  };
  assert.equal(h.engine.execute(token,{kind:'restart'},h.operation).status,'rejected');
  assert.deepEqual(h.state.log,[['run','restart'],['release'],['cancel-notify']]);
});
test('exact staged own writer check permits own publication only; absent/foreign ports deny it', () => {
  for(const variant of ['own','absent','foreign']){
    const h=harness(),{token}=h.begin({kind:'restart'});h.state.change=()=>h.state.context.frameEpoch++;
    if(variant==='absent')delete h.ports.writingCurrent;
    h.state.hook=(p,source,command,operation)=>{if(p==='run'){
      if(variant==='foreign')h.state.context.actorKey='foreign';
      assert.equal(h.engine.tokenCurrent(token),variant==='own');
      assert.equal(operation.isCurrent(),variant==='own');
    }};
    const result=h.engine.execute(token,{kind:'restart'},h.operation);
    assert.equal(result.status,variant==='foreign'?'rejected':'accepted');
  }
});
test('absent/invalid scope context fails closed, rather than defaulting to a writable session',()=>{
  for(const bad of [{},{scopeKey:'scope'},{scopeKey:'',available:true},{scopeKey:'scope',available:true,record:{id:'private'}},
    {scopeKey:'scope',available:true,epoch:NaN}]){
    const h=harness();h.ports.getContext=()=>bad;assert.equal(h.engine.read(),null);
  }
});
test('cross-engine or same-string fake views/tokens cannot be adopted', () => {
  const a=harness(),b=harness(),{read,token}=a.begin({kind:'restart'});
  assert.equal(b.engine.current(read.view),false);assert.equal(a.engine.current({...read.view}),false);
  assert.equal(b.engine.execute(token,{kind:'restart'},b.operation).status,'rejected');
  assert.equal(a.engine.execute({...token},{kind:'restart'},a.operation).status,'rejected');
});
test('release and dispose permanently retire exact members while sibling view remains exact-current', () => {
  const h=harness(),a=h.engine.read(),b=h.engine.read();h.engine.releaseView(a.view);
  assert.equal(h.engine.current(a.view),false);assert.equal(h.engine.current(b.view),true);
  h.engine.dispose();assert.equal(h.engine.read(),null);assert.equal(h.engine.current(b.view),false);
});
for(const kind of ['previous','next','restart','present','close'])test(`Preview ${kind} has independent exact opening/window authority`,()=>{
  const h=harness(true),{token}=h.begin({kind});assert.ok(token);
  assert.equal(h.engine.execute(token,{kind},h.operation).effect,'dispatched');
  assert.equal(h.engine.execute(token,{kind},h.operation).status,'rejected');
});
test('Preview restart/retry is captured from actual ready observation and never silently substituted',()=>{
  const h=harness(true),read=h.engine.read();assert.equal(h.engine.capture(read.view,{kind:'retry'}),null);
  assert.equal(captureInlinePreviewCommand({kind:'retry',openingKey:'fake'}),null);
});
test('same-ID Preview Window replacement invalidates view and command without presentation publication',()=>{
  const h=harness(true),{read,token}=h.begin({kind:'next'});h.state.iframeWindow={};
  assert.equal(h.engine.current(read.view),false);assert.equal(h.engine.tokenCurrent(token),false);
  assert.equal(h.engine.execute(token,{kind:'next'},h.operation).status,'rejected');assert.equal(h.state.log.length,0);
});
test('private source records and iframe cannot escape scalar projection or token objects',()=>{
  const h=harness(true),read=h.engine.read();
  assert.equal('page' in read,false);assert.equal('iframeWindow' in read.snapshot,false);
  assert.equal('source' in read.view,false);assert.equal(Object.isFrozen(read.snapshot),true);
});
test('native current read that reentrantly cancels cannot mint a seemingly usable read',()=>{
  const h=harness(),original=h.ports.sourceCurrent;let reads=0;
  h.ports.sourceCurrent=source=>{const result=original(source);if(++reads===2)h.engine.cancel();return result;};
  assert.equal(h.engine.read(),null);
});
test('native second successor proof cannot hide a foreign context before accepted result',()=>{
  const h=harness(),{token}=h.begin({kind:'restart'});h.state.change=()=>h.state.context.frameEpoch++;
  const original=h.ports.successorCurrent;let reads=0;
  h.ports.successorCurrent=(...args)=>{const result=original(...args);if(++reads===2)h.state.context.actorKey='foreign';return result;};
  assert.equal(h.engine.execute(token,{kind:'restart'},h.operation).status,'rejected');
});

for (const phase of ['idle', 'preparing', 'ready', 'error']) for (const available of [true, false]) {
  test(`desired Offline ${available} at exact ${phase} has distinct checkbox eligibility`, () => {
    const h = harness(); h.state.offline.phase = phase;
    const command = { kind: 'set-offline', available }, allowed = available ? ['idle', 'error'].includes(phase) : ['preparing', 'ready'].includes(phase);
    const { read, token } = h.begin(command);
    assert.equal(!!token, allowed); assert.equal(h.engine.current(read.view), true);
    if (allowed) {
      assert.deepEqual(capturePlayerCommand(command), command); assert.ok(Object.isFrozen(capturePlayerCommand(command)));
      const result = h.engine.execute(token, command, h.operation);
      assert.equal(result.status, 'accepted'); assert.equal(result.effect, 'dispatched');
      assert.equal(h.engine.execute(token, command, h.operation).status, 'rejected');
    }
    assert.equal(h.state.log.filter(row => row[0] === 'run').length, allowed ? 1 : 0);
  });
}
for (const phase of ['idle', 'preparing', 'ready', 'error']) {
  test(`prepare compatibility and modal cancel remain separately addressed at ${phase}`, () => {
    const h = harness(); h.state.offline.phase = phase;
    const view = h.engine.read().view;
    assert.equal(!!h.engine.capture(view, { kind: 'prepare-offline' }), ['idle', 'error'].includes(phase));
    assert.equal(!!h.engine.capture(view, { kind: 'cancel-offline', requestKey: 'request' }), ['preparing', 'error'].includes(phase));
    assert.equal(h.engine.capture(view, { kind: 'cancel-offline', requestKey: 'foreign' }), null);
    assert.equal(h.state.log.length, 0);
  });
}
for (const value of [{ kind: 'set-offline', available: 'true' }, { kind: 'set-offline' },
  { kind: 'set-offline', available: false, requestKey: 'request' }, { kind: 'cancel-offline', requestKey: '' }]) {
  test(`malformed Offline intent ${JSON.stringify(value)} cannot enter native dispatch`, () => {
    const h = harness(); assert.equal(capturePlayerCommand(value), null);
    assert.equal(h.engine.capture(h.engine.read().view, value), null); assert.equal(h.state.log.length, 0);
  });
}
test('Offline checkbox permission is explicit; a request or ready phase grants no capability', () => {
  const h = harness(); h.state.offline.phase = 'ready'; h.state.offlineAvailable = false;
  assert.equal(h.engine.capture(h.engine.read().view, { kind: 'set-offline', available: false }), null);
  h.state.offline.phase = 'idle';
  assert.equal(h.engine.capture(h.engine.read().view, { kind: 'set-offline', available: true }), null);
  assert.equal(h.state.log.length, 0);
});
for (const change of [h => { h.state.offline.phase = 'ready'; }, h => { h.state.offline.requestKey = 'new-request'; },
  h => { h.state.offline = { ...h.state.offline }; }, h => { h.state.offlineAvailable = false; }]) {
  test('captured Offline phase/request/owner/capability change denies the old terminal', () => {
    const h = harness(), command = { kind: 'set-offline', available: false }, { read, token } = h.begin(command);
    change(h); assert.equal(h.engine.current(read.view), false); assert.equal(h.engine.tokenCurrent(token), false);
    assert.equal(h.engine.execute(token, command, h.operation).status, 'rejected'); assert.equal(h.state.log.length, 0);
  });
}
test('desired Offline transition still needs a registered exact own successor; boolean is failure', () => {
  const h = harness(); h.state.offline.phase = 'ready';
  const command = { kind: 'set-offline', available: false }, { read, token } = h.begin(command);
  h.state.change = () => { h.state.offline = { phase: 'idle', requestKey: 'new-request' }; };
  const result = h.engine.execute(token, command, h.operation);
  assert.equal(result.status, 'accepted'); assert.ok(result.successor); assert.equal(h.engine.current(read.view), false);
  assert.equal(h.engine.current(result.successor), true); assert.equal(h.state.record.sentinel.retained, true);
  const rejected = harness(); rejected.state.mode = 'boolean';
  const attempt = rejected.begin(command); assert.equal(rejected.engine.execute(attempt.token, command, rejected.operation).status, 'rejected');
});

const filesIntent = Object.freeze({ kind: 'files', href: '/files/' });
const descriptionIntent = Object.freeze({ kind: 'flow-description', entryKey: 'description-link', href: 'https://example.test/help' });
function navigationHarness() {
  const h = harness(); h.navigationCalls = [];
  h.ports.navigationCurrent = (source, intent, capturedContext, observedContext) => {
    h.navigationCalls.push({ source, intent, capturedContext, observedContext });
    const context = h.state.context;
    const contextExact = Object.keys(capturedContext).sort().join('|') === Object.keys(context).sort().join('|')
      && Object.keys(capturedContext).every(key => key === 'frameEpoch' || Object.is(capturedContext[key], context[key]));
    if (!contextExact || context.available !== true || JSON.stringify(observedContext) !== JSON.stringify(context)
      || source.page !== h.state.page || source.pageVersion !== h.state.pageVersion) return false;
    if (intent.kind === 'files') return source.filesHref === h.state.filesHref && intent.href === h.state.filesHref;
    const contains = node => node.kind !== 'text' && ((node.kind === 'a' && node.key === intent.entryKey && node.href === intent.href)
      || node.children.some(contains));
    return source.description === h.state.description && source.descriptionFingerprint === JSON.stringify(h.state.description)
      && h.state.description.some(contains);
  };
  return h;
}
for (const intent of [filesIntent, descriptionIntent, { kind: 'flow-description', entryKey: 'link', href: 'mailto:hello@example.test' },
  { kind: 'flow-description', entryKey: 'link', href: '#section' }]) {
  test(`href intent ${JSON.stringify(intent)} is closed and detached, not a command receipt`, () => {
    const copied = capturePlayerHrefIntent(intent); assert.deepEqual(copied, intent); assert.notEqual(copied, intent);
    assert.ok(Object.isFrozen(copied)); assert.equal(capturePlayerCommand(intent), null);
  });
}
for (const value of [null, {}, [], { kind: 'files', href: '' }, { kind: 'files', href: 'javascript:alert(1)' },
  { kind: 'files', href: '/files/', entryKey: 'foreign' }, { kind: 'flow-description', href: '/files/' },
  { kind: 'flow-description', entryKey: '', href: '/files/' }, { kind: 'flow-description', entryKey: 'link', href: 'data:text/html,x' },
  { kind: 'flow-description', entryKey: 'link', href: 'tel:+123' }, { kind: 'semantic', entryKey: 'action', href: '/files/' }]) {
  test(`invalid browser href ${JSON.stringify(value)} denies before private native proof`, () => {
    const h = navigationHarness(), view = h.engine.read().view;
    assert.equal(capturePlayerHrefIntent(value), null); assert.equal(h.engine.navigationCurrent(view, value), false);
    assert.equal(h.navigationCalls.length, 0);
  });
}
test('missing navigation port fails closed while ordinary view and command authority are preserved', () => {
  const h = harness(), read = h.engine.read();
  assert.equal(h.engine.current(read.view), true); assert.equal(h.engine.navigationCurrent(read.view, filesIntent), false);
  assert.ok(h.engine.capture(read.view, {kind:'restart'}));
  assert.equal('navigationCurrent' in harness(true).engine, false);
});
test('href normalization observes fields once and denies throwing input accessors', () => {
  let reads = 0;
  const input = { kind:'files', get href() { reads++; return reads === 1 ? '/files/' : 'javascript:alert(1)'; } };
  assert.deepEqual(capturePlayerHrefIntent(input), filesIntent); assert.equal(reads, 1);
  const invalid = { kind:'files', get href() { throw new Error('invalid input'); } };
  const h = navigationHarness(), view = h.engine.read().view;
  assert.equal(capturePlayerHrefIntent(invalid), null); assert.equal(h.engine.navigationCurrent(view, invalid), false);
  assert.equal(h.navigationCalls.length, 0);
});
test('exact declared href check reads no source, projects nothing, issues no token and changes no native state', () => {
  const h = navigationHarness(), read = h.engine.read(), before = JSON.stringify(h.state), counts = { ...h.state.counts };
  assert.equal(h.engine.navigationCurrent(read.view, filesIntent), true);
  assert.equal(h.engine.navigationCurrent(read.view, descriptionIntent), true);
  assert.deepEqual(h.state.counts, counts); assert.equal(JSON.stringify(h.state), before);
  assert.equal(h.navigationCalls.length, 4);
  for (const call of h.navigationCalls) {
    assert.equal(call.source.record, h.state.record); assert.ok(Object.isFrozen(call.intent));
    assert.ok(Object.isFrozen(call.capturedContext)); assert.ok(Object.isFrozen(call.observedContext));
  }
  assert.equal('source' in read.view, false); assert.equal('record' in read.snapshot, false);
  const token = h.engine.capture(read.view, {kind:'restart'}); assert.equal(token.id, 'player-command-2');
});
for (const intent of [{kind:'files',href:'/foreign/'}, {kind:'flow-description',entryKey:'foreign',href:descriptionIntent.href},
  {kind:'flow-description',entryKey:'description-link',href:'https://example.test/other'},
  {kind:'flow-description',entryKey:'action',href:descriptionIntent.href}, {kind:'flow-description',entryKey:'paragraph',href:descriptionIntent.href}]) {
  test(`undeclared href owner ${JSON.stringify(intent)} cannot use a permissive private callback`, () => {
    const h = navigationHarness(), read = h.engine.read(); h.ports.navigationCurrent = () => { throw new Error('must not call'); };
    assert.equal(h.engine.navigationCurrent(read.view, intent), false); assert.equal(h.navigationCalls.length, 0);
  });
}
test('href read permits only native-proven opening continuity across frame/record observations; current and writes remain strict', () => {
  const h = navigationHarness(), {read,token} = h.begin({kind:'restart'});
  h.state.context.frameEpoch++; h.state.record = { id:'next', sentinel:{retained:true} }; h.state.version++;
  assert.equal(h.engine.current(read.view), false); assert.equal(h.engine.tokenCurrent(token), false);
  assert.equal(h.engine.navigationCurrent(read.view, filesIntent), true);
  assert.equal(h.engine.navigationCurrent(read.view, descriptionIntent), true);
  assert.equal(h.engine.capture(read.view, {kind:'restart'}), null);
  assert.equal(h.engine.execute(token, {kind:'restart'}, h.operation).status, 'rejected'); assert.equal(h.state.log.length, 0);
});
for (const [name, change] of Object.entries({ actor:h=>{h.state.context.actorKey='foreign';}, access:h=>{h.state.context.accessEpoch++;},
  session:h=>{h.state.context.sessionKey='other';}, scope:h=>{h.state.context.scopeKey='other';}, unavailable:h=>{h.state.context.available=false;},
  contextKeys:h=>{h.state.context.foreign=1;}, pageABA:h=>{h.state.page={...h.state.page};}, pageVersion:h=>{h.state.pageVersion++;},
  filesOwner:h=>{h.state.filesHref='/other/';}, descriptionOwner:h=>{h.state.description=[...h.state.description];},
  descriptionContent:h=>{h.state.description[0].children[0].href='https://example.test/other';} })) {
  test(`native ${name} invalidates the href's exact scope or sanitized owner without source adoption`, () => {
    const h = navigationHarness(), read = h.engine.read(); change(h);
    const intent = name.startsWith('description') ? descriptionIntent : filesIntent;
    assert.equal(h.engine.navigationCurrent(read.view, intent), false); assert.equal(h.state.counts.read, 1);
  });
}
test('forged, cross-engine, released, cancelled and disposed href views are never adopted', () => {
  const a=navigationHarness(), b=navigationHarness(), read=a.engine.read();
  assert.equal(b.engine.navigationCurrent(read.view,filesIntent),false);
  assert.equal(a.engine.navigationCurrent({...read.view},filesIntent),false);
  a.engine.releaseView(read.view); assert.equal(a.engine.navigationCurrent(read.view,filesIntent),false);
  const next=a.engine.read();a.engine.cancel();assert.equal(a.engine.navigationCurrent(next.view,filesIntent),false);
  const final=a.engine.read();a.engine.dispose();assert.equal(a.engine.navigationCurrent(final.view,filesIntent),false);
});
for (const action of ['cancel', 'release', 'context', 'dispose']) for (const proofNumber of [1, 2]) {
  test(`href proof ${proofNumber} reentrant ${action} cannot return an accepted old opening`, () => {
    const h=navigationHarness(), read=h.engine.read(), native=h.ports.navigationCurrent;let calls=0;
    h.ports.navigationCurrent=(...args)=>{
      const result=native(...args);if(++calls===proofNumber){
        if(action==='cancel')h.engine.cancel();else if(action==='release')h.engine.releaseView(read.view);
        else if(action==='dispose')h.engine.dispose();else h.state.context.actorKey='foreign';
      }return result;
    };
    assert.equal(h.engine.navigationCurrent(read.view,filesIntent),false);assert.equal(h.state.counts.read,1);
  });
}
for (const result of [undefined, null, false, 1, 'true', Promise.resolve(true)]) {
  test(`non-true synchronous href proof ${String(result)} denies routing`, () => {
    const h=navigationHarness(), read=h.engine.read();h.ports.navigationCurrent=()=>result;
    assert.equal(h.engine.navigationCurrent(read.view,filesIntent),false);
  });
}
test('throwing native href proof denies without touching the current command or view', () => {
  const h=navigationHarness(), {read,token}=h.begin({kind:'restart'});h.ports.navigationCurrent=()=>{throw new Error('native denial');};
  assert.equal(h.engine.navigationCurrent(read.view,filesIntent),false);
  assert.equal(h.engine.current(read.view),true);assert.equal(h.engine.tokenCurrent(token),true);
});
test('ordinary href defaults remain independently current during a pending exact native command', async () => {
  const h=navigationHarness();h.state.mode='async';const {read,token}=h.begin({kind:'fullscreen',enabled:true});
  const result=h.engine.execute(token,{kind:'fullscreen',enabled:true},h.operation), counts={...h.state.counts};
  assert.equal(h.engine.tokenCurrent(token),true);assert.equal(h.engine.navigationCurrent(read.view,filesIntent),true);
  assert.deepEqual(h.state.counts,counts);assert.deepEqual(h.state.log,[['run','fullscreen']]);
  h.state.pending();assert.equal((await result).status,'accepted');
  assert.equal(h.engine.current(read.view),true);h.engine.release(token);
});
