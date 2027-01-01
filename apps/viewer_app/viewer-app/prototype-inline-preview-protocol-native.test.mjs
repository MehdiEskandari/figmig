import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseAst } from 'rolldown/parseAst';
import { viewerFunctionSource, viewerFactoryPortSource } from './viewer-function-test-support.mjs';
import { prototypeInlinePreviewGeometry } from './prototype-inline-preview-geometry.js';
import { prototypePresentationNavigation } from './prototype-presentation-history.js';
import { trapPrototypeInlinePreviewTab } from './prototype-playback-a11y.js';
import { createPrototypeInlinePreviewRuntime } from './prototype-inline-preview-runtime.js';
// An explicit immutable input root lets a concurrent main integration proceed without
// changing the protocol checkpoint under this test. Ordinary registered runs use live inputs.
const inputRoot = process.env.FIGMIG_PREVIEW_PROTOCOL_NATIVE_INPUTS
  ? pathToFileURL(`${resolve(process.env.FIGMIG_PREVIEW_PROTOCOL_NATIVE_INPUTS)}/`)
  : new URL('../', import.meta.url);
const { prototypeFlowPreviewSession, prototypeFlowPreviewStartup, prototypeEditorHref,
  prototypePresentFrameHref } = await import(new URL('viewer-app/prototype-flow-preview.js', inputRoot));
const { PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM, prototypeInlinePreviewNonceHref, prototypeInlinePreviewNonceFromHref, prototypeInlinePreviewCommandMessage,
  readPrototypeInlinePreviewChildMessage, readPrototypeInlinePreviewParentCommand }
  = await import(new URL('viewer-app/prototype-inline-preview-protocol.js', inputRoot));
const { createPrototypeFlowPreviewBootstrapController, waitForPrototypeFlowPreviewFramePaint,
  PROTOTYPE_FLOW_PREVIEW_LOAD_MESSAGE } = await import(new URL('viewer-app/prototype-flow-preview-load.js', inputRoot));
const source = await readFile(new URL('viewer-app.js', inputRoot), 'utf8');
const ast = parseAst(source);
function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(child => walk(child, visit));
    else if (value && typeof value === 'object') walk(value, visit);
  }
}
function installedMessageSource() {
  const matches = [];
  walk(ast, node => {
    if (node.type !== 'CallExpression' || node.callee?.type !== 'MemberExpression'
      || node.callee.object?.name !== 'window' || node.callee.property?.name !== 'addEventListener'
      || node.arguments[0]?.value !== 'message') return;
    let actualParser = ['handlePrototypeInlinePreviewParentMessage','handlePrototypeInlinePreviewChildCommand'].includes(node.arguments[1]?.name);
    walk(node.arguments[1], child => { if (child.type === 'CallExpression'
      && child.callee?.name === 'readPrototypeInlinePreviewParentCommand') actualParser = true; });
    if (actualParser) matches.push(node);
  });
  assert.equal(matches.length, 2, 'actual separate parent observations and child commands are installed once');
  return matches.map(match => source.slice(match.start, match.end)).join('\n');
}
function childStateBranchSource() {
  const functionSource = viewerFunctionSource(source, 'renderPrototypePlaybackChrome');
  const program = parseAst(functionSource), matches = [];
  walk(program, node => {
    if (node.type !== 'IfStatement') return;
    let sends = false;
    walk(node.consequent, child => {
      if (child.type === 'CallExpression' && child.callee?.type === 'MemberExpression'
        && child.callee.property?.name === 'postMessage' && child.callee.object?.type === 'MemberExpression'
        && child.callee.object.object?.name === 'window' && child.callee.object.property?.name === 'parent') sends = true;
    });
    if (sends && functionSource.slice(node.test.start, node.test.end).includes('prototypeFlowStartup')) matches.push(node);
  });
  assert.equal(matches.length, 1, 'one exact native child state publication branch');
  return functionSource.slice(matches[0].start, matches[0].end);
}

// Injected DOM/service boundaries below qualify dispatch/filter/echo only. Actual main function
// and listener bodies are executed; neither fake DOM nor service observations prove browser paint,
// native navigation acceptance, fullscreen, history, access or Player mount completion.
class ElementFixture {
  constructor() { this.dataset = {}; this.attributes = new Map(); this.hidden = true; this.disabled = false; this.src = ''; this.textContent = ''; this.isConnected = true;
    this.style = { values: new Map(), setProperty(name,value) { this.values.set(name,value); }, removeProperty(name) { this.values.delete(name); }, transform: '' }; }
  setAttribute(name,value) { this.attributes.set(name,String(value)); }
  removeAttribute(name) { this.attributes.delete(name); if (name === 'src') this.src = ''; }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  focus() { this.focusCount = (this.focusCount || 0) + 1; this.onFocus?.(); }
}
// Exact explicit interface used by the real native keyboard binder. This is not a
// browser Document; retained callbacks let tests invoke a retired listener deliberately.
class FrameDocumentFixture {
  constructor(href) { this.location={href};this.body=new ElementFixture();this.listeners=[];this.added=[];this.removed=[]; }
  addEventListener(name,callback,capture) { const entry={name,callback,capture};this.listeners.push(entry);this.added.push(entry); }
  removeEventListener(name,callback,capture) { this.removed.push({name,callback,capture});this.listeners=this.listeners.filter(entry=>entry.name!==name||entry.callback!==callback||entry.capture!==capture); }
  dispatch(event) { for(const entry of [...this.listeners])if(entry.name==='keydown')entry.callback(event); }
}
const origin = 'https://private.test';
const node = { id: 'frame:1', pageId: 'page:1', type: 'FRAME', name: 'Start', width: 360, height: 800,
  prototypeStartingPoint: { name: 'Flow' }, sentinel: { preserve: true } };
const href = `${origin}/design/?doc=private&keep=literal#page=page-1&selection=frame-1`;
const frameSession = () => prototypeFlowPreviewSession(href, node);

function nativeHarness({ startup = null, uuid = true, ownParent = false, constantUuid = false } = {}) {
  const calls = [], posts = [], events = new Map(), raf = [], timers = new Map(), timerCalls = [], publications = [];
  const childWindow = { postMessage(data, targetOrigin) { posts.push({ data, targetOrigin }); } }, parentWindow = {};
  let uuidIndex = 0, timerIndex = 0, engine = null, compiledNative = null;
  const window = { location: { origin, href, search: '' }, innerWidth: 1200, innerHeight: 800,
    crypto: uuid ? { randomUUID: () => constantUuid ? 'same-uuid' : `load-${++uuidIndex}` } : {}, parent: parentWindow,
    setTimeout(callback, delay) { const id = ++timerIndex;timers.set(id, callback);timerCalls.push({ id, callback, delay });return id; },
    clearTimeout(id) { timers.delete(id); }, requestAnimationFrame(callback) { raf.push(callback);return raf.length; },
    open(target, name, features) { calls.push(['open-window', target, name, features]);return null; },
    addEventListener(name, callback) { const list = events.get(name) || [];list.push(callback);events.set(name, list); },
    removeEventListener(name, callback) { events.set(name, (events.get(name) || []).filter(item => item !== callback)); },
  };
  if (ownParent) window.parent = window;
  const document = { activeElement: new ElementFixture(), body: { dataset: {} },
    addEventListener() {}, removeEventListener() {}, getElementById: id => id === 'editor-prototype-inline-preview-root' ? root : null };
  const root = new ElementFixture(), el = Object.fromEntries(['prototypeInlinePreview','prototypeInlinePreviewFrame','prototypeInlinePreviewDeviceFrame',
    'prototypeInlinePreviewPrevious','prototypeInlinePreviewNext','prototypeInlinePreviewRestart','prototypeInlinePreviewStatus',
    'prototypeInlinePreviewStatusMessage'].map(key => [key,new ElementFixture()]));
  for (const item of Object.values(el)) { item.ownerDocument = document;item.onFocus = () => { document.activeElement = item; }; }
  el.prototypeInlinePreviewFrame.contentWindow = childWindow;el.prototypeInlinePreviewFrame.contentDocument = null;
  const state = { pageId: node.pageId }, page = { id: node.pageId, prototypeDeviceValue: 'Presentation' },
    pageById = new Map([[node.pageId, page]]), nodeById = new Map([[node.id, structuredClone(node)]]), recordVersions = new Map();
  // This is an explicit UI transport fixture, not a second native renderer.
  // It observes a real paired adapter read and simulates only the iframe src
  // prop/navigation needed by exact Document protocol guards. JSX/a11y/focus
  // ownership is exercised by the actual component/controller suites.
  const publish = () => {
    const read = engine?.read();if (!read) return;
    publications.push(read.snapshot);
    const nextHref = read.snapshot.open ? read.snapshot.previewHref : '';
    const frame = el.prototypeInlinePreviewFrame;
    if (frame.src !== nextHref) { frame.src = nextHref;frame.contentDocument = nextHref ? new FrameDocumentFixture(nextHref) : null; }
    engine.releaseView(read.view);
  };
  window.FigmigEditorUI = {
    connectPrototypePlayer(value, slot) { assert.equal(slot, 'inline');engine = value;publish(); },
    publishPrototypePlayer(_snapshot, slot) { assert.equal(slot, 'inline');publish(); },
    settlePrototypePlayerBeforeTransition(slot) { assert.equal(slot, 'inline');engine?.cancel();return true; },
    disconnectPrototypePlayer() { engine?.dispose(); },
    handlePrototypePlayerKeyboard(event, slot) {
      assert.equal(slot, 'inline');calls.push(['react-keyboard', event.key]);
      // This boundary deliberately does not pretend to implement React focus.
      // It dispatches the actual native close protocol and records consumption;
      // controller focus/lifecycle assertions live in the actual TS suite.
      if (event.key === 'Escape') {
        const read = engine.read(), command = { kind: 'close' }, token = read && engine.capture(read.view, command);
        if (!token) return false;
        const outcome = engine.execute(token, command, { signal: new AbortController().signal, isCurrent: () => true });
        engine.release(token);engine.releaseView(read.view);
        if (outcome.status !== 'accepted') return false;
        event.preventDefault();event.stopImmediatePropagation();return true;
      }
      return false;
    },
  };
  const viewerContext = { me: { id: 'private-actor' }, documentId: 'private', manifestUrl: '/jobs/private/manifest.json' };
  const identities = new WeakMap();let identity = 0;
  const deps = { window, document, el, state, viewerContext, initialNodeById: nodeById,
    prototypePlayerSurface: false, HTMLElement: ElementFixture, createPrototypeInlinePreviewRuntime,
    PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM, prototypeInlinePreviewNonceHref, prototypeInlinePreviewNonceFromHref,
    readPrototypeInlinePreviewChildMessage, readPrototypeInlinePreviewParentCommand, prototypeFlowPreviewSession,
    prototypeInlinePreviewGeometry, pageById, nodeById, pageSwitchSettleToken: 0,
    currentPage: () => pageById.get(state.pageId), fileHeaderContextKey: () => 'private:actor:manifest',
    paintAuxiliaryRecordVersion: () => 0,
    readInspectorPositionTarget: (_owner, id) => ({ record: nodeById.get(id), version: recordVersions.get(id) || 0 }),
    contextMenuIdentity: value => { if (!value || typeof value !== 'object') return 0;if (!identities.has(value)) identities.set(value, ++identity);return identities.get(value); },
    closePrototypeViewMenu: () => calls.push(['view-menu-close']), renderPrototypeViewMenu: () => calls.push(['view-menu-render']),
    backPrototypePlayback: () => calls.push(['back']), navigatePrototypePlaybackToAdjacentFrame: offset => calls.push(['adjacent',offset]),
    restartPrototypePlayback: () => calls.push(['restart']), initialStartup: startup };
  const names = ['setPrototypeInlinePreviewLoadState','setPrototypeInlinePreviewNavigation','prototypeInlinePreviewSessionForLoad',
    'retryPrototypeInlinePreviewLoad','applyPrototypeInlinePreviewGeometry','renderPrototypeInlinePreview','openPrototypeInlinePreview',
    'closePrototypeInlinePreview','prototypeInlinePreviewReturnFocusTarget','readPrototypeInlinePreviewScope',
    'samePrototypeInlinePreviewScope','prototypeInlinePreviewOpeningScopeCurrent','getPrototypeInlinePreviewContext',
    'capturePrototypeInlinePreviewSource','prototypeInlinePreviewSourceScopeCurrent','prototypeInlinePreviewSourceCurrent',
    'prototypeInlinePreviewCommandCurrent','publishPrototypeInlinePreviewReact','commitPrototypeInlinePreviewReact',
    'handlePrototypeInlinePreviewReactFrameEvent','retirePrototypeInlinePreviewBeforeTransition','connectPrototypeInlinePreviewReact',
    'handlePrototypeInlinePreviewKeydown','unbindPrototypeInlinePreviewFrameKeyboard','prototypeInlinePreviewFrameDocumentCurrent',
    'bindPrototypeInlinePreviewFrameKeyboard','handlePrototypeInlinePreviewParentMessage','handlePrototypeInlinePreviewDocumentKeydown',
    'handlePrototypeInlinePreviewChildCommand'];
  const declarations = names.map(name => viewerFunctionSource(source, name)).join('\n');
  compiledNative = new Function('deps', `const {${Object.keys(deps).join(',')}}=deps;
    let prototypeInlinePreviewSession=null,prototypeInlinePreviewReturnFocus=null,prototypeInlinePreviewLoadTimer=0,
      prototypeInlinePreviewNonceSequence=0,prototypeInlinePreviewFrameKeyboardCleanup=null,prototypeInlinePreviewReadyDocument=null,
      prototypeInlinePreviewOpeningScope=null,prototypeInlinePreviewReactEngine=null,prototypeInlinePreviewReactReady=false,
      prototypeInlinePreviewScopeDisposed=false,prototypeInlinePreviewScopeEpoch=0,prototypeInlinePreviewPresentationRevision=0,
      prototypeInlinePreviewPublication=null,
      prototypeInlinePreviewLoad=Object.freeze({phase:'idle',message:''}),
      prototypeInlinePreviewNavigation=Object.freeze({frameId:'',previousEnabled:false,nextEnabled:false}),
      prototypeInlinePreviewScopeCleanup=null,prototypePlayerDisposed=false,prototypeFlowStartup=initialStartup;
    ${declarations}
    ${installedMessageSource()}
    connectPrototypeInlinePreviewReact();
    return { open:openPrototypeInlinePreview,retry:retryPrototypeInlinePreviewLoad,close:closePrototypeInlinePreview,
      sessionForLoad:prototypeInlinePreviewSessionForLoad,render:renderPrototypeInlinePreview,bind:bindPrototypeInlinePreviewFrameKeyboard,
      unbind:unbindPrototypeInlinePreviewFrameKeyboard,frameDocumentCurrent:prototypeInlinePreviewFrameDocumentCurrent,
      keydown:handlePrototypeInlinePreviewKeydown,session:()=>prototypeInlinePreviewSession,startup:()=>prototypeFlowStartup,
      frameEvent:handlePrototypeInlinePreviewReactFrameEvent,
      setStartup:value=>{prototypeFlowStartup=value;},load:()=>prototypeInlinePreviewLoad,navigation:()=>prototypeInlinePreviewNavigation,
      disposeChildScope:()=>{prototypePlayerDisposed=true;},
      retire:retirePrototypeInlinePreviewBeforeTransition,cleanup:()=>prototypeInlinePreviewScopeCleanup?.() };`)(deps);
  const native = { ...compiledNative,
    snapshot() { const read = engine.read();if (!read) return null;const value = read.snapshot;engine.releaseView(read.view);return value; },
    command(kind) {
      if (!['previous','next','restart'].includes(kind)) return false;
      const read = engine.read(), command = { kind }, token = read && engine.capture(read.view, command);
      if (!token) { if (read) engine.releaseView(read.view);return false; }
      const result = engine.execute(token, command, { signal: new AbortController().signal, isCurrent: () => true });
      engine.release(token);engine.releaseView(read.view);return result.status === 'accepted';
    } };
  const dispatch = value => { assert.equal(events.get('message').length, 2);for (const listener of events.get('message')) listener(value); };
  return { native, window, document, el, calls, posts, childWindow, parentWindow, dispatch, raf, timers, timerCalls,
    publications, state, viewerContext, nodeById, pageById, recordVersions, events, engine: () => engine };
}

const event = (window,data,extra={}) => ({ origin, source:window, data, ...extra });
const loadMessage = (session,status='ready',extra={}) => ({ type:PROTOTYPE_FLOW_PREVIEW_LOAD_MESSAGE,
  nodeId:session.nodeId,nonce:session.nonce,status,pageId:session.pageId,frameId:session.nodeId,error:'',...extra });
const ready = h => { h.dispatch(event(h.childWindow,stateMessage(h.native.session(),{previousEnabled:true,nextEnabled:true})));h.dispatch(event(h.childWindow,loadMessage(h.native.session()))); };
const stateMessage = (session,extra={}) => ({ type:'figmig:prototype-flow-preview-state',nodeId:session.nodeId,
  nonce:session.nonce,frameId:'frame:2',previousEnabled:true,nextEnabled:false,...extra });

test('actual native opening installs fresh nonce and URL while retaining full session metadata without mutating input',()=>{
  const h=nativeHarness(),session={...frameSession(),unknown:{keep:'literal'}};
  const before=JSON.stringify(session);
  assert.equal(h.native.open(session),true);
  const installed=h.native.session();
  assert.notEqual(installed,session);assert.equal(installed.nonce,'preview-1-load-1');assert.equal(installed.unknown,session.unknown);
  assert.equal(JSON.stringify(session),before);assert.equal(prototypeInlinePreviewNonceFromHref(installed.previewHref),'preview-1-load-1');
  assert.equal(new URL(installed.previewHref).pathname,'/design/');assert.equal(new URL(installed.previewHref).searchParams.get('keep'),'literal');
  assert.equal(h.el.prototypeInlinePreviewFrame.src,installed.previewHref);assert.equal(h.native.snapshot().open,true);
  assert.equal(h.native.snapshot().load.phase,'loading');
  assert.equal(String(h.native.snapshot().load.phase==='loading'),'true');
});
test('actual retry rotates load authority with the same iframe Window and node; full input survives',()=>{
  const h=nativeHarness();h.native.open(frameSession());const before=h.native.session(),window=h.el.prototypeInlinePreviewFrame.contentWindow;
  assert.equal(h.native.retry(),true);const after=h.native.session();
  assert.equal(after.nodeId,before.nodeId);assert.equal(h.el.prototypeInlinePreviewFrame.contentWindow,window);
  assert.notEqual(after,before);assert.equal(after.nonce,'preview-2-load-2');assert.equal(before.nonce,'preview-1-load-1');
  assert.equal(after.presentHref,before.presentHref);assert.equal(after.editorHref,before.editorHref);
  assert.equal(prototypeInlinePreviewNonceFromHref(after.previewHref),'preview-2-load-2');assert.equal(h.el.prototypeInlinePreviewFrame.src,after.previewHref);
});
test('actual every-load generation prevents same UUID retry authority reuse',()=>{
  const h=nativeHarness({constantUuid:true});h.native.open(frameSession());const first=h.native.session();h.native.retry();const second=h.native.session();
  assert.equal(first.nonce,'preview-1-same-uuid');assert.equal(second.nonce,'preview-2-same-uuid');
  h.dispatch(event(h.childWindow,loadMessage(first)));assert.equal(h.native.snapshot().load.phase,'loading');
  h.dispatch(event(h.childWindow,loadMessage(second)));assert.equal(h.native.snapshot().load.phase,'ready');
});
test('actual fallback nonce is monotonic across same-node openings/retries without crypto',()=>{
  const h=nativeHarness({uuid:false});h.native.open(frameSession());const first=h.native.session().nonce;
  h.native.retry();const second=h.native.session().nonce;h.native.open(frameSession());const third=h.native.session().nonce;
  assert.notEqual(first,second);assert.notEqual(second,third);
  assert.match(first,/^preview-1-/);assert.match(second,/^preview-2-/);assert.match(third,/^preview-3-/);
});
test('actual session installer rejects missing/non-Preview URL and leaves existing opening intact',()=>{
  const h=nativeHarness();h.native.open(frameSession());const current=h.native.session();
  for(const session of [null,{}, {...frameSession(),previewHref:'bad'}, {...frameSession(),previewHref:frameSession().presentHref}]){
    assert.equal(h.native.open(session),false);assert.equal(h.native.session(),current);
  }
  const idle=nativeHarness();assert.equal(idle.native.retry(),false);assert.equal(idle.native.command('next'),false);
});
for(const command of ['previous','next','restart'])test(`actual native sender dispatches exactly one ${command} with current nonce/origin`,()=>{
  const h=nativeHarness();h.native.open(frameSession());ready(h);assert.equal(h.native.command(command),true);
  assert.deepEqual(h.posts,[{targetOrigin:origin,data:{type:'figmig:prototype-flow-preview-command',command,nodeId:node.id,nonce:'preview-1-load-1'}}]);
  assert.equal(h.calls.some(row=>['back','adjacent','restart'].includes(row[0])),false);
});
test('actual native sender denies unknown/unsupported command before postMessage',()=>{
  const h=nativeHarness();h.native.open(frameSession());
  for(const command of ['close','present','retry','unknown','next;exit',null,{},1])assert.equal(h.native.command(command),false);
  assert.deepEqual(h.posts,[]);
});
test('actual native sender after retry carries only new load nonce; close prevents dispatch',()=>{
  const h=nativeHarness();h.native.open(frameSession());h.native.retry();ready(h);h.native.command('next');
  assert.equal(h.posts[0].data.nonce,'preview-2-load-2');h.native.close({restoreFocus:false});
  assert.equal(h.native.command('next'),false);assert.equal(h.posts.length,1);assert.equal(h.el.prototypeInlinePreviewFrame.src,'');
});
for(const status of ['ready','error'])test(`actual parent listener accepts current ${status} scalar observation once`,()=>{
  const h=nativeHarness();h.native.open(frameSession());h.dispatch(event(h.childWindow,loadMessage(h.native.session(),status,{error:'<b>literal</b>'})));
  assert.equal(h.native.snapshot().load.phase,status);
  assert.equal(String(h.native.snapshot().load.phase==='loading'),'false');
  assert.equal(h.native.snapshot().load.message,'<b>literal</b>');
  assert.equal(h.posts.length,0);assert.equal(h.calls.some(row=>row[0]==='restart'),false);
});
test('actual parent listener applies only current state scalars and keeps native records private',()=>{
  const h=nativeHarness();h.native.open(frameSession());h.dispatch(event(h.childWindow,stateMessage(h.native.session(),{secret:{record:true}})));
  assert.equal(h.native.snapshot().navigation.frameId,'frame:2');
  assert.equal(String(!h.native.snapshot().navigation.previousEnabled),'false');
  assert.equal(String(!h.native.snapshot().navigation.nextEnabled),'true');
  assert.equal('secret' in h.native.snapshot(),false);assert.equal(h.posts.length,0);
});
for(const type of ['ready','error','state'])test(`same-proxy same-node retry rejects old ${type} load`,()=>{
  const h=nativeHarness();h.native.open(frameSession());const old=h.native.session();h.native.retry();
  const before=JSON.stringify({dataset:h.native.snapshot(),previous:String(!h.native.snapshot().navigation.previousEnabled)});
  const data=type==='state'?stateMessage(old):loadMessage(old,type);
  h.dispatch(event(h.childWindow,data));
  assert.equal(JSON.stringify({dataset:h.native.snapshot(),previous:String(!h.native.snapshot().navigation.previousEnabled)}),before);
  h.dispatch(event(h.childWindow,type==='state'?stateMessage(h.native.session()):loadMessage(h.native.session(),type)));
  assert.equal(type==='state'?h.native.snapshot().navigation.frameId:h.native.snapshot().load.phase,
    type==='state'?'frame:2':type);
});
const foreignEvents={ origin:(h,data)=>event(h.childWindow,data,{origin:'https://foreign.test'}),
  window:(h,data)=>event({},data), node:(h,data)=>event(h.childWindow,{...data,nodeId:'other'}),
  nonce:(h,data)=>event(h.childWindow,{...data,nonce:'other'}), absentNonce:(h,data)=>event(h.childWindow,{...data,nonce:undefined}),
  unknownType:(h,data)=>event(h.childWindow,{...data,type:'unknown'}) };
for(const [name,changed]of Object.entries(foreignEvents))test(`actual parent listener ${name} mismatch has no load/state effect`,()=>{
  const h=nativeHarness();h.native.open(frameSession());const current=h.native.session();
  const before=JSON.stringify(h.native.snapshot());
  h.dispatch(changed(h,loadMessage(current)));h.dispatch(changed(h,stateMessage(current)));
  assert.equal(JSON.stringify(h.native.snapshot()),before);assert.equal(h.posts.length,0);
  assert.equal(String(!h.native.snapshot().navigation.previousEnabled),'true');
});
test('actual parent listener rejects stale same-proxy same-node messages after close/reopen',()=>{
  const h=nativeHarness();h.native.open(frameSession());const first=h.native.session();h.native.close({restoreFocus:false});
  h.dispatch(event(h.childWindow,loadMessage(first)));assert.equal(h.native.snapshot().load.phase,'idle');
  h.native.open(frameSession());h.dispatch(event(h.childWindow,loadMessage(first)));
  assert.equal(h.native.snapshot().load.phase,'loading');
  h.dispatch(event(h.childWindow,loadMessage(h.native.session())));assert.equal(h.native.snapshot().load.phase,'ready');
});
for(const [command,expected]of [['previous',['back']],['next',['adjacent',1]],['restart',['restart']]])test(`actual nonce-bearing child ${command} dispatches exactly once`,()=>{
  const startup=prototypeFlowPreviewStartup(prototypeInlinePreviewNonceHref(frameSession().previewHref,'load-2'),id=>id===node.id?node:null);
  const h=nativeHarness({startup});h.dispatch(event(h.parentWindow,prototypeInlinePreviewCommandMessage(node.id,'load-2',command)));
  assert.deepEqual(h.calls,[expected]);assert.equal(h.posts.length,0);
});
for(const [name,alter]of Object.entries({oldNonce:data=>({...data,nonce:'load-1'}),missingNonce:data=>({...data,nonce:undefined}),
  node:data=>({...data,nodeId:'other'}),unknown:data=>({...data,command:'unknown'}),childState:data=>({...data,type:'figmig:prototype-flow-preview-state'}),
  error:data=>({...data,command:{kind:'next'}})}))test(`actual nonce-bearing child ${name} command is denied before native calls`,()=>{
  const h=nativeHarness({startup:{nodeId:node.id,pageId:node.pageId,mode:'preview',nonce:'load-2'}});
  h.dispatch(event(h.parentWindow,alter(prototypeInlinePreviewCommandMessage(node.id,'load-2','next'))));assert.deepEqual(h.calls,[]);
});
test('actual child requires exact current parent Window and origin, not same node/nonce alone',()=>{
  const h=nativeHarness({startup:{nodeId:node.id,pageId:node.pageId,mode:'preview',nonce:'load-2'}});
  const data=prototypeInlinePreviewCommandMessage(node.id,'load-2','next');
  h.dispatch(event({},data));h.dispatch(event(h.parentWindow,data,{origin:'https://foreign.test'}));assert.deepEqual(h.calls,[]);
});
test('actual named child command receiver cannot invoke a disposed bootstrap even with the exact old parent and nonce',()=>{
  const h=nativeHarness({startup:{nodeId:node.id,pageId:node.pageId,mode:'preview',nonce:'load-2'}});
  h.native.disposeChildScope();
  for(const command of ['previous','next','restart'])h.dispatch(event(h.parentWindow,prototypeInlinePreviewCommandMessage(node.id,'load-2',command)));
  assert.deepEqual(h.calls,[]);assert.deepEqual(h.posts,[]);
});
test('actual standalone nonce-less compatibility is distinct, while Present/top-level modes do not receive commands',()=>{
  const standalone=prototypeFlowPreviewStartup(frameSession().previewHref,id=>id===node.id?node:null);
  assert.equal('nonce'in standalone,false);
  const h=nativeHarness({startup:standalone});h.dispatch(event(h.parentWindow,{type:'figmig:prototype-flow-preview-command',nodeId:node.id,command:'previous'}));
  assert.deepEqual(h.calls,[['back']]);
  const top=nativeHarness({startup:standalone,ownParent:true});top.dispatch(event(top.window,{type:'figmig:prototype-flow-preview-command',nodeId:node.id,command:'next'}));
  assert.deepEqual(top.calls,[]);
  const present=nativeHarness({startup:{...standalone,mode:'present'}});present.dispatch(event(present.parentWindow,{type:'figmig:prototype-flow-preview-command',nodeId:node.id,command:'next'}));
  assert.deepEqual(present.calls,[]);
});
for(const nonce of ['', 'bad nonce', 'x'.repeat(129)])test(`declared invalid nonce ${JSON.stringify(nonce)} cannot downgrade startup to nonce-less compatibility`,()=>{
  const url=new URL(frameSession().previewHref);url.searchParams.set('prototype-flow-preview-nonce',nonce);
  assert.equal(prototypeFlowPreviewStartup(url.href,id=>id===node.id?node:null),null);
});
test('duplicate declared nonce, including identical values, cannot downgrade startup to compatibility',()=>{
  const url=new URL(frameSession().previewHref);url.searchParams.append('prototype-flow-preview-nonce','load-2');
  url.searchParams.append('prototype-flow-preview-nonce','load-2');
  assert.equal(prototypeFlowPreviewStartup(url.href,id=>id===node.id?node:null),null);
});
test('actual native editor and Present links strip old inline load authority',()=>{
  const inline=prototypeInlinePreviewNonceHref(frameSession().previewHref,'load-2');
  const session=prototypeFlowPreviewSession(inline,node);
  for(const next of [prototypeEditorHref(inline),prototypePresentFrameHref(inline,node),session.editorHref,session.presentHref,session.previewHref]){
    assert.equal(new URL(next).searchParams.has('prototype-flow-preview-nonce'),false);
  }
  const present=prototypeFlowPreviewStartup(prototypePresentFrameHref(inline,node),id=>id===node.id?node:null);
  assert.equal(present.mode,'present');assert.equal('nonce'in present,false);
});
test('actual native chrome publication branch echoes current startup nonce, without claiming scene paint',()=>{
  const posts=[],window={parent:{postMessage:(data,targetOrigin)=>posts.push({data,targetOrigin})},location:{origin}};
  const state={prototypePlaybackStartFrameId:node.id,prototypePlaybackFrameId:'frame:2',prototypePlaybackHistory:[node.id,'frame:2'],prototypePlaybackHistoryIndex:1};
  const startup={nodeId:node.id,pageId:node.pageId,mode:'preview',nonce:'load-2'};
  const adjacentNavigation=direction=>prototypePresentationNavigation({direction,hasFlow:true,history:state.prototypePlaybackHistory,
    historyIndex:state.prototypePlaybackHistoryIndex,currentFrameId:state.prototypePlaybackFrameId,frameIds:[node.id,'frame:2']});
  const run=new Function('window','state','prototypeFlowStartup','adjacentNavigation',childStateBranchSource());
  assert.deepEqual(adjacentNavigation(1),{frameId:node.id,historyIndex:0,source:'flow-restart'},'native flow Next at the last frame restarts');
  run(window,state,startup,adjacentNavigation);
  assert.deepEqual(posts,[{targetOrigin:origin,data:{type:'figmig:prototype-flow-preview-state',nodeId:node.id,nonce:'load-2',frameId:'frame:2',previousEnabled:true,nextEnabled:true}}]);
  posts.length=0;run(window,state,{...startup,mode:'present'},adjacentNavigation);assert.deepEqual(posts,[]);
});

function keyEvent(key,extra={}) { return {key,prevented:0,stopped:0,preventDefault(){this.prevented+=1;},stopImmediatePropagation(){this.stopped+=1;},...extra}; }
function installFrameDocument(h,href=h.native.session().previewHref) {
  const frameDocument=new FrameDocumentFixture(href);h.el.prototypeInlinePreviewFrame.contentDocument=frameDocument;return frameDocument;
}
function focusReturnTarget(h) { const target=new ElementFixture();target.onFocus=()=>{h.document.activeElement=target;};return target; }
test('actual current fifteen-second timer updates loading status only for its exact load/frame/timer',()=>{
  const h=nativeHarness();h.native.open(frameSession());const timer=h.timerCalls.at(-1);
  assert.equal(timer.delay,15000);assert.equal(h.timers.has(timer.id),true);timer.callback();
  assert.equal(h.native.snapshot().load.message,'Still loading prototype…');
  assert.equal(h.native.snapshot().load.phase,'loading');assert.equal(h.native.session().nonce,'preview-1-load-1');
});
for(const transition of ['retry','ready','close-reopen','frame-replacement'])test(`actual retired loading timer cannot update status after ${transition}`,()=>{
  const h=nativeHarness();h.native.open(frameSession());const timer=h.timerCalls.at(-1);
  if(transition==='retry')h.native.retry();
  if(transition==='ready')h.dispatch(event(h.childWindow,loadMessage(h.native.session(),'ready',{error:'current ready'})));
  if(transition==='close-reopen'){h.native.close({restoreFocus:false});h.native.open(frameSession());}
  if(transition==='frame-replacement')h.el.prototypeInlinePreviewFrame=new ElementFixture();
  const text=h.native.load().message,status=h.native.load().phase;
  timer.callback();assert.equal(h.native.load().message,text);assert.equal(h.native.load().phase,status);
  if(transition==='frame-replacement')assert.equal(h.native.snapshot(),null,'replacement iframe cannot mint a current native view');
  if(transition==='retry'||transition==='close-reopen'){
    const current=h.timerCalls.at(-1);assert.notEqual(current.id,timer.id);current.callback();
    assert.equal(h.native.snapshot().load.message,'Still loading prototype…');
  }
});
// The 17 current/retired/reentrant focus cases from the native renderer
// are retained under `transferred Inline` in prototype-player-react-lifecycle.test.mjs.
// Actual JSX busy/navigation/status attributes remain in PlayerUi.test.mjs.
test('actual iframe keyboard bind retains one exact Document listener; rebind removes exact predecessor',()=>{
  const h=nativeHarness();h.native.open(frameSession());const child=installFrameDocument(h);
  assert.equal(h.native.bind(),true);const old=child.listeners[0];assert.equal(h.native.bind(),true);
  assert.equal(child.listeners.length,1);assert.equal(child.added.length,2);assert.equal(child.removed.length,1);assert.deepEqual(child.removed[0],old);
  assert.equal(h.native.frameDocumentCurrent(h.native.session(),h.el.prototypeInlinePreviewFrame,child),true);
  const ignored=keyEvent('ArrowLeft');child.dispatch(ignored);assert.equal(ignored.prevented,0);assert.notEqual(h.native.session(),null);
  const escape=keyEvent('Escape');child.dispatch(escape);assert.equal(escape.prevented,1);assert.equal(h.native.session(),null);assert.equal(child.listeners.length,0);
});
test('same-proxy same-node retry immediately unbinds old Document and refuses it until current nonce loads',()=>{
  const h=nativeHarness();h.native.open(frameSession());const frame=h.el.prototypeInlinePreviewFrame,old=installFrameDocument(h);
  assert.equal(h.native.bind(),true);const oldHandler=old.listeners[0].callback;h.native.retry();const current=h.native.session();
  frame.contentDocument=old; // Native src changes before the browser supplies its next Document.
  assert.equal(frame.contentWindow,h.childWindow);assert.equal(old.listeners.length,0);assert.equal(old.removed.length,1);assert.equal(h.native.bind(),false);
  const stale=keyEvent('Escape');oldHandler(stale);assert.equal(stale.prevented,0);assert.equal(h.native.session(),current);
  const next=installFrameDocument(h);assert.equal(h.native.bind(),true);assert.equal(next.listeners.length,1);
  next.dispatch(keyEvent('Escape'));assert.equal(h.native.session(),null);assert.equal(next.listeners.length,0);
});
for(const transition of ['reopen','close','Document-replacement','Document-url','frame-replacement','frame-detach','window-origin'])test(`actual retained iframe handler loses keyboard authority after ${transition}`,()=>{
  const h=nativeHarness();h.native.open(frameSession());const frame=h.el.prototypeInlinePreviewFrame,child=installFrameDocument(h);
  assert.equal(h.native.bind(),true);const handler=child.listeners[0].callback;
  if(transition==='reopen')h.native.open(frameSession());
  if(transition==='close')h.native.close({restoreFocus:false});
  if(transition==='Document-replacement')installFrameDocument(h);
  if(transition==='Document-url')child.location.href=prototypeInlinePreviewNonceHref(frameSession().previewHref,'old-load');
  if(transition==='frame-replacement')h.el.prototypeInlinePreviewFrame=new ElementFixture();
  if(transition==='frame-detach')frame.isConnected=false;
  if(transition==='window-origin')h.window.location.origin='https://foreign.test';
  const current=h.native.session(),key=keyEvent('Escape');handler(key);
  assert.equal(key.prevented,0);assert.equal(key.stopped,0);assert.equal(h.native.session(),current);
  if(transition==='reopen'||transition==='close')assert.equal(child.listeners.length,0);
});
const invalidDocumentUrls={
  absentNonce:url=>{url.searchParams.delete('prototype-flow-preview-nonce');},
  oldNonce:url=>{url.searchParams.set('prototype-flow-preview-nonce','old-load');},
  invalidNonce:url=>{url.searchParams.set('prototype-flow-preview-nonce','bad nonce');},
  duplicateNonce:url=>{url.searchParams.append('prototype-flow-preview-nonce',url.searchParams.get('prototype-flow-preview-nonce'));},
  otherNode:url=>{url.searchParams.set('prototype-flow-session','other');},
  present:url=>{url.searchParams.set('prototype-flow-session-mode','present');},
  foreignOrigin:url=>{url.hostname='foreign.test';},
};
for(const [name,alter]of Object.entries(invalidDocumentUrls))test(`actual iframe bind denies ${name} Document before installing any listener`,()=>{
  const h=nativeHarness();h.native.open(frameSession());const url=new URL(h.native.session().previewHref);alter(url);const child=installFrameDocument(h,url.href);
  if(name==='duplicateNonce')assert.equal(prototypeFlowPreviewStartup(url.href,id=>id===node.id?node:null),null,'actual child startup rejects duplicate declared nonce');
  assert.equal(h.native.bind(),false);assert.equal(child.added.length,0);assert.equal(child.listeners.length,0);
});
test('actual iframe bind denies inaccessible Document, removes old listener and has no keyboard effect',()=>{
  const h=nativeHarness();h.native.open(frameSession());const frame=h.el.prototypeInlinePreviewFrame,child=installFrameDocument(h);h.native.bind();
  Object.defineProperty(frame,'contentDocument',{get(){throw new Error('cross-origin boundary');},configurable:true});
  assert.equal(h.native.bind(),false);assert.equal(child.listeners.length,0);
});

for(const change of ['same-ID-frame','frame-ABA','same-ID-actor','access-ref','page'])test(`actual Inline held native command is retired by ${change}`,()=>{
  const h=nativeHarness();h.native.open(frameSession());ready(h);const engine=h.engine(),read=engine.read(),command={kind:'next'},token=engine.capture(read.view,command);assert.ok(token);
  if(change==='same-ID-frame')h.nodeById.set(node.id,{...h.nodeById.get(node.id)});
  if(change==='frame-ABA'){const record=h.nodeById.get(node.id),width=record.width;record.width=width+1;h.recordVersions.set(node.id,1);record.width=width;h.recordVersions.set(node.id,2);}
  if(change==='same-ID-actor')h.viewerContext.me={...h.viewerContext.me};
  if(change==='access-ref')h.window.FigmaViewerSessionAccess={role:'viewer',mode:'readonly'};
  if(change==='page'){h.pageById.set('next-page',{id:'next-page'});h.state.pageId='next-page';}
  assert.equal(engine.current(read.view),false);assert.equal(engine.tokenCurrent(token),false);
  assert.equal(engine.execute(token,command,{signal:new AbortController().signal,isCurrent:()=>true}).status,'rejected');
  assert.deepEqual(h.posts,[]);engine.release(token);
});
test('actual Inline readonly scope remains available; hard revocation clears the opening without reusing its ready view',()=>{
  const h=nativeHarness();h.window.FigmaViewerSessionAccess={role:'viewer',mode:'readonly'};assert.equal(h.native.open(frameSession()),true);ready(h);
  const engine=h.engine(),read=engine.read();assert.equal(read.snapshot.available,true);assert.equal(read.snapshot.controls.close,true);
  h.window.FigmaViewerSessionAccess={role:'viewer',mode:'readonly',reason:'access_revoked'};h.document.body.dataset.documentAccessRevoked='true';
  assert.equal(engine.current(read.view),false);h.native.render();assert.equal(h.native.session(),null);
  assert.equal(h.native.snapshot().open,false);assert.equal(h.native.snapshot().available,false);
});
for(const type of ['figma:session-access-changed','figma:document-access-revoked'])test(`actual installed ${type} listener invalidates same-ID source before clearing presentation`,()=>{
  const h=nativeHarness();h.native.open(frameSession());ready(h);const child=installFrameDocument(h);h.native.bind();const engine=h.engine(),read=engine.read(),token=engine.capture(read.view,{kind:'next'});
  for(const listener of h.events.get(type)||[])listener({type});
  assert.equal(h.native.session(),null);assert.equal(child.listeners.length,0);assert.equal(engine.current(read.view),false);assert.equal(engine.tokenCurrent(token),false);
  assert.equal(h.native.snapshot().open,false);assert.deepEqual(h.posts,[]);engine.release(token);
});
for(const authKey of ['figma.auth','figma.viewer.auth',null])test(`actual auth storage ${JSON.stringify(authKey)} retires Inline while unrelated storage stays current`,()=>{
  const h=nativeHarness();h.native.open(frameSession());const current=h.native.session(),listeners=h.events.get('storage');
  for(const listener of listeners)listener({key:'unrelated-preference'});assert.equal(h.native.session(),current);
  for(const listener of listeners)listener({key:authKey});assert.equal(h.native.session(),null);assert.equal(h.native.snapshot().open,false);
});
test('actual Page retirement clears old Document keyboard and child src before a new Page is installed',()=>{
  const h=nativeHarness();h.native.open(frameSession());const child=installFrameDocument(h);h.native.bind();const engine=h.engine(),read=engine.read();
  h.native.retire();assert.equal(h.state.pageId,node.pageId);assert.equal(h.native.session(),null);assert.equal(child.listeners.length,0);
  assert.equal(h.el.prototypeInlinePreviewFrame.src,'');assert.equal(engine.current(read.view),false);
  h.pageById.set('next-page',{id:'next-page'});h.state.pageId='next-page';assert.equal(h.native.snapshot().open,false);
});
test('actual source publication detects an unannounced actor replacement and cannot reopen the old session',()=>{
  const h=nativeHarness();h.native.open(frameSession());const old=h.native.session();h.viewerContext.me={id:'another-actor'};h.native.render();
  assert.equal(h.native.session(),null);h.dispatch(event(h.childWindow,loadMessage(old)));assert.equal(h.native.snapshot().open,false);
});
test('actual ready Document replacement denies child effects while allowing its real load observation and parent Close',()=>{
  const h=nativeHarness();h.native.open(frameSession());ready(h);const engine=h.engine(),read=engine.read(),frame=h.el.prototypeInlinePreviewFrame;
  const next=installFrameDocument(h);assert.equal(engine.current(read.view),true,'parent opening remains the read-only event owner');
  for(const kind of ['previous','next','restart'])assert.equal(engine.capture(read.view,{kind}),null);
  assert.ok(engine.capture(read.view,{kind:'close'}));
  assert.equal(h.native.frameEvent('load',frame,()=>engine.current(read.view)),true);
  assert.equal(h.native.snapshot().load.phase,'loading');assert.equal(next.listeners.length,1);assert.deepEqual(h.posts,[]);
});
test('actual parent cannot promote a ready echo from a mismatched physical Document',()=>{
  const h=nativeHarness();h.native.open(frameSession());installFrameDocument(h,prototypeInlinePreviewNonceHref(frameSession().previewHref,'old-document'));
  h.dispatch(event(h.childWindow,loadMessage(h.native.session())));assert.equal(h.native.snapshot().load.phase,'loading');
  installFrameDocument(h);h.dispatch(event(h.childWindow,loadMessage(h.native.session())));assert.equal(h.native.snapshot().load.phase,'ready');
});
test('actual unchanged native canvas publication and duplicate child navigation observations do not republish Inline',()=>{
  const h=nativeHarness();h.native.open(frameSession());const before=h.publications.length;h.native.render();h.native.render();assert.equal(h.publications.length,before);
  const message=stateMessage(h.native.session());h.dispatch(event(h.childWindow,message));const updated=h.publications.length;
  h.dispatch(event(h.childWindow,message));assert.equal(h.publications.length,updated);
});
test('actual scope cleanup disposes Native engine, timers and parent listeners without retaining callback authority',()=>{
  const h=nativeHarness();h.native.open(frameSession());const child=installFrameDocument(h);h.native.bind();const read=h.engine().read();
  h.native.cleanup();assert.equal(h.native.session(),null);assert.equal(h.engine().read(),null);assert.equal(child.listeners.length,0);assert.equal(h.timers.size,0);
  assert.equal(h.events.get('message').length,1,'only the separately-owned child command ingress remains');
  assert.equal(h.events.get('storage').length,0);assert.equal(h.events.get('figma:session-access-changed').length,0);assert.equal(h.engine().current(read.view),false);
});

function bootstrapHarness({start=true,paint=true,nonce='load-2',manualQueue=false,postState}={}){
  const messages=[],calls=[],queued=[],windowLike=new EventTarget();
  windowLike.parent={postMessage:(data,targetOrigin)=>messages.push({data,targetOrigin})};windowLike.location={origin};
  windowLike.queueMicrotask=manualQueue?callback=>queued.push(callback):queueMicrotask;
  const documentLike={body:{classList:{contains:()=>false}}};
  const controller=createPrototypeFlowPreviewBootstrapController({windowLike,documentLike,
    startPlayback:(mode,options)=>{calls.push(['start',mode,options]);return typeof start==='function'?start(mode,options):start;},
    waitForPaint:startup=>{calls.push(['paint-observation',{...startup}]);return typeof paint==='function'?paint(startup):Promise.resolve(paint);},
    ...(postState?{postState}:{}), });
  const startup={nodeId:node.id,pageId:node.pageId,mode:'preview',...(nonce?{nonce}:{})};
  return {controller,messages,calls,windowLike,startup,queued};
}
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
async function untilCall(h,name){
  for(let index=0;index<16&&!h.calls.some(row=>row[0]===name);index+=1)await Promise.resolve();
  assert.ok(h.calls.some(row=>row[0]===name),`actual ${name} callback reached before transition`);
}
for(const [name,start,paint,status]of [['injected-ready-observation',true,true,'ready'],['native-start-denial',false,true,'error'],
  ['paint-observation-denial',true,false,'error']])test(`actual Bootstrap ${name} echoes exact load nonce under injected service qualification`,async()=>{
  const h=bootstrapHarness({start,paint});assert.equal(h.controller.arm(h.startup),true);await h.controller.run();
  assert.equal(h.messages.length,1);assert.equal(h.messages[0].targetOrigin,origin);assert.equal(h.messages[0].data.nonce,'load-2');
  assert.equal(h.messages[0].data.status,status);assert.equal(h.messages[0].data.nodeId,node.id);
  assert.equal(h.calls.filter(row=>row[0]==='start').length,1);h.controller.dispose();
});
test('actual Bootstrap nonce-less legacy echo stays nonce-less; native ready echo is not an achieved UI receipt',async()=>{
  const h=bootstrapHarness({nonce:''});h.controller.arm(h.startup);await h.controller.run();
  assert.equal('nonce'in h.messages[0].data,false);assert.equal('effect'in h.messages[0].data,false);
  assert.equal('successor'in h.messages[0].data,false);h.controller.dispose();
});
test('late actual old Bootstrap echo after same-proxy retry is filtered by installed parent listener',async()=>{
  const parent=nativeHarness();parent.native.open(frameSession());const old=parent.native.session();
  const paint=deferred(),child=bootstrapHarness({nonce:old.nonce,paint:()=>paint.promise});
  child.controller.arm(child.startup);const pending=child.controller.run();await untilCall(child,'paint-observation');
  parent.native.retry();assert.equal(parent.native.session().nonce,'preview-2-load-2');paint.resolve(true);await pending;
  assert.equal(child.messages[0].data.nonce,old.nonce);parent.dispatch(event(parent.childWindow,child.messages[0].data));
  assert.equal(parent.native.snapshot().load.phase,'loading');child.controller.dispose();
});
for(const stage of ['start','paint-observation'])for(const outcome of ['ready','denied','rejected'])test(`actual same-node rearm retires pending ${stage} ${outcome} before old echo or next service`,async()=>{
  const pending=deferred();let starts=0,paints=0;
  const h=bootstrapHarness({manualQueue:true,nonce:'old-load',
    start:()=>stage==='start'&&++starts===1?pending.promise:true,
    paint:()=>stage==='paint-observation'&&++paints===1?pending.promise:true});
  assert.equal(h.controller.arm(h.startup),true);const oldRun=h.controller.run();await untilCall(h,stage);
  assert.equal(h.controller.arm({...h.startup,nonce:'new-load'}),true);const newRun=h.controller.run();
  assert.notEqual(newRun,oldRun);assert.equal(await newRun,true);
  if(outcome==='rejected')pending.reject(new Error('late old service rejection'));else pending.resolve(outcome==='ready');
  assert.equal(await oldRun,false);assert.deepEqual(h.messages.map(row=>row.data.nonce),['new-load']);
  assert.equal(h.messages[0].data.status,'ready');
  assert.equal(h.calls.filter(row=>row[0]==='paint-observation').length,stage==='start'?1:2);
  assert.equal(h.controller.run(),newRun,'only current rearm owns the completed run cache');h.controller.dispose();
});
for(const stage of ['start','paint-observation'])for(const outcome of ['ready','denied','rejected'])test(`actual Bootstrap dispose retires pending ${stage} ${outcome} without late publication`,async()=>{
  const pending=deferred(),h=bootstrapHarness({manualQueue:true,
    start:stage==='start'?()=>pending.promise:true,paint:stage==='paint-observation'?()=>pending.promise:true});
  h.controller.arm(h.startup);const run=h.controller.run();await untilCall(h,stage);h.controller.dispose();
  if(outcome==='rejected')pending.reject(new Error('disposed service'));else pending.resolve(outcome==='ready');
  assert.equal(await run,false);assert.deepEqual(h.messages,[]);assert.equal(await h.controller.run(),false);
  assert.equal(h.controller.arm({...h.startup,nonce:'later'}),false);
  assert.equal(h.calls.filter(row=>row[0]==='paint-observation').length,stage==='start'?0:1);
});
test('actual old arm queue cannot begin current same-node load or duplicate its services',async()=>{
  const h=bootstrapHarness({manualQueue:true,nonce:'old-load'});
  h.controller.arm(h.startup);h.controller.arm({...h.startup,nonce:'new-load'});assert.equal(h.queued.length,2);
  h.queued.shift()();await Promise.resolve();assert.deepEqual(h.calls,[]);
  h.queued.shift()();assert.equal(await h.controller.run(),true);
  assert.equal(h.calls.filter(row=>row[0]==='start').length,1);assert.deepEqual(h.messages.map(row=>row.data.nonce),['new-load']);h.controller.dispose();
});
test('actual old queued run is denied before native start when rearmed in the same stack',async()=>{
  const h=bootstrapHarness({manualQueue:true,nonce:'old-load'});h.controller.arm(h.startup);const old=h.controller.run();
  h.controller.arm({...h.startup,nonce:'new-load'});assert.equal(await old,false);assert.deepEqual(h.calls,[]);
  assert.equal(await h.controller.run(),true);assert.deepEqual(h.messages.map(row=>row.data.nonce),['new-load']);h.controller.dispose();
});
test('actual disposal before queued arm leaves start and echo completely absent',async()=>{
  const h=bootstrapHarness({manualQueue:true});h.controller.arm(h.startup);h.controller.dispose();h.queued.shift()();
  assert.equal(await h.controller.run(),false);assert.deepEqual(h.calls,[]);assert.deepEqual(h.messages,[]);
});
test('actual arm copies startup scalars; later caller mutation cannot change observed load',async()=>{
  const h=bootstrapHarness({manualQueue:true});h.controller.arm(h.startup);h.startup.nonce='foreign';h.startup.nodeId='foreign';
  assert.equal(await h.controller.run(),true);assert.equal(h.messages[0].data.nonce,'load-2');assert.equal(h.messages[0].data.nodeId,node.id);
  assert.deepEqual(h.calls[0],['start','preview',{startFrameId:node.id}]);h.controller.dispose();
});
for(const nonce of ['', 'bad nonce', undefined, null, 1, 'x'.repeat(129)])test(`actual invalid rearm ${JSON.stringify(nonce)} cannot replace prior current load`,async()=>{
  const h=bootstrapHarness({manualQueue:true});h.controller.arm(h.startup);
  assert.equal(h.controller.arm({...h.startup,nonce}),false);assert.equal(await h.controller.run(),true);
  assert.equal(h.messages[0].data.nonce,'load-2');h.controller.dispose();
});
for(const transition of ['rearm','dispose'])test(`actual reentrant postState ${transition} cannot report old publication as current acceptance`,async()=>{
  const messages=[];let controller;
  const h=bootstrapHarness({manualQueue:true,nonce:'old-load',postState:message=>{
    messages.push(message);
    if(message.nonce==='old-load'){
      if(transition==='rearm')controller.arm({...h.startup,nonce:'new-load'});else controller.dispose();
    }
  }});controller=h.controller;controller.arm(h.startup);const old=controller.run();
  assert.equal(await old,false);assert.deepEqual(messages.map(row=>row.nonce),['old-load']);
  if(transition==='rearm'){
    assert.equal(await controller.run(),true);assert.deepEqual(messages.map(row=>row.nonce),['old-load','new-load']);controller.dispose();
  }else assert.equal(await controller.run(),false);
  assert.deepEqual(h.messages,[],'injected postState is the actual selected observation owner');
});
test('actual main Bootstrap start/paint ports forward their concrete inputs, with native denial preserved',async()=>{
  const calls=[];const window={location:{search:''}},document={documentElement:{dataset:{}}};
  const startPort=new Function('window','document','startPrototypePlayback',`return (${viewerFactoryPortSource(source,'createPrototypeFlowPreviewBootstrapController','startPlayback')});`)
    (window,document,(...args)=>{calls.push(['start',...args]);return false;});
  assert.equal(startPort('preview',{startFrameId:node.id}),false);assert.deepEqual(calls,[['start','preview',{startFrameId:node.id}]]);
  const paintCalls=[];
  const paintPort=new Function('waitForPrototypeFlowPreviewFramePaint','prototypeFlowPreviewFrameSceneReady',
    `return (${viewerFactoryPortSource(source,'createPrototypeFlowPreviewBootstrapController','waitForPaint')});`)
    (waitForPrototypeFlowPreviewFramePaint,frameId=>{paintCalls.push(frameId);return true;});
  // This is an injected committed-frame observation only, not native/browser paint acceptance.
  await paintPort({nodeId:node.id,nonce:'load-2'});assert.deepEqual(paintCalls,[node.id]);
});
