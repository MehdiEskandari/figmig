import { inspectorSessionHarnessSource } from './inspector-session-test-support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseAst } from 'rolldown/parseAst';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import {createInspectorCore} from '../modules/inspector/inspector-core.js';
import {createInspectorFrameStore,inspectorFrameStore,InspectorFrameTabs,createElement,renderToStaticMarkup} from '../inspector-frame-test-support.mjs';

import {
  prototypeInspectorTabAfterToggle,
  prototypeModeShortcutMatches,
} from './prototype-mode-visibility.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const loaderSource = readFileSync(new URL('../viewer-loader.js', import.meta.url), 'utf8');
const viewerCssSource = readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');
const stateSource = readFileSync(new URL('../state/create-state.js', import.meta.url), 'utf8');

test('Shift+E is the exact unmodified Prototype-mode toggle shortcut', () => {
  assert.equal(prototypeModeShortcutMatches({ code: 'KeyE', shiftKey: true }), true);
  assert.equal(prototypeModeShortcutMatches({ code: 'KeyE', shiftKey: true, altKey: true }), false);
  assert.equal(prototypeModeShortcutMatches({ code: 'KeyE', shiftKey: true, ctrlKey: true }), false);
  assert.equal(prototypeModeShortcutMatches({ code: 'KeyE', shiftKey: true, metaKey: true }), false);
  assert.equal(prototypeModeShortcutMatches({ code: 'KeyE' }), false);
  assert.equal(prototypeModeShortcutMatches({ code: 'KeyD', shiftKey: true }), false);
});

test('mode toggle enters Prototype and returns to Design without inventing another tab', () => {
  assert.equal(prototypeInspectorTabAfterToggle('design'), 'prototype');
  assert.equal(prototypeInspectorTabAfterToggle('prototype'), 'design');
  assert.equal(prototypeInspectorTabAfterToggle('comments'), 'prototype');
  assert.equal(prototypeInspectorTabAfterToggle('motion'), 'prototype');
});

test('editor shortcut dispatch uses the same tab owner as menu and tab activation', () => {
  assert.match(
    viewerSource,
    /if \(prototypeModeShortcutMatches\(event\)\) return 'panel\.toggle-prototype';/,
  );
  assert.match(
    viewerSource,
    /case 'panel\.toggle-prototype':\s*setInspectorTab\(prototypeInspectorTabAfterToggle\(inspectorUiValue\(\)\.tab\)\);\s*return true;/,
  );
  assert.match(
    viewerSource,
    /case 'panel\.prototype':\s*setInspectorTab\('prototype'\);\s*return true;/,
  );
});

test('view-only mode can reveal connections without acquiring an authoring capability', () => {
  const panelCommands = viewerSource.match(
    /case 'panel\.design':([\s\S]*?)case 'text\.create-link':/,
  )?.[1] || '';
  assert.notEqual(panelCommands, '');
  assert.match(panelCommands, /case 'panel\.prototype'/);
  assert.match(panelCommands, /case 'panel\.toggle-prototype'/);
  assert.doesNotMatch(panelCommands, /isPublicViewer/);
});

test('viewer and commenter roles fail closed into an announced readonly session', () => {
  const accessOwner = loaderSource.match(
    /function normalizeDocumentRole\(value\) \{([\s\S]*?)\n  \}\n\n  function isMobileTouchViewport/,
  )?.[0] || '';
  assert.notEqual(accessOwner, '');
  assert.match(accessOwner, /\['owner', 'editor', 'commenter', 'viewer'\]/);
  assert.match(accessOwner, /return role === 'owner' \|\| role === 'editor'/);

  const applyOwner = loaderSource.match(
    /function applyViewerSessionAccess\(rawAccess\) \{([\s\S]*?)\n    return access;\n  \}/,
  )?.[1] || '';
  assert.notEqual(applyOwner, '');
  assert.match(applyOwner, /classList\.toggle\('viewer-mode-readonly', !access\.canEdit\)/);
  assert.match(applyOwner, /dataset\.viewerSessionMode = access\.mode/);
  assert.match(applyOwner, /dataset\.viewerDocumentRole = access\.role/);
  assert.match(applyOwner, /FigmaViewerRealtime\.canEdit = \(\) => access\.canEdit/);
  assert.match(applyOwner, /banner\.setAttribute\('role', 'status'\)/);
  assert.match(applyOwner, /banner\.setAttribute\('aria-live', 'polite'\)/);
});

test('permission transitions revoke queued writes before reconnect and re-authorize from the minted session', () => {
  const failClosedOwner = loaderSource.match(
    /const failClosedPermissionRefresh = \(reason\) => \{([\s\S]*?)\n    \};\n\n    const resumeRealtimeAfterOnline/,
  )?.[1] || '';
  assert.notEqual(failClosedOwner, '');
  assert.match(failClosedOwner, /sessionCanEdit = false/);
  assert.match(failClosedOwner, /mutationQueue\.length = 0/);
  assert.match(failClosedOwner, /mode: 'view'/);
  assert.match(failClosedOwner, /reason: 'permission_refresh'/);
  assert.match(failClosedOwner, /scheduleReconnect\(refreshReason, \{ immediate: true \}\)/);
  assert.match(loaderSource, /failClosedPermissionRefresh\('member-permission-change'\)/);
  assert.match(loaderSource, /failClosedPermissionRefresh\('document-permission-change'\)/);

  const sessionStatusOwner = loaderSource.match(
    /onSessionStatus: \(status\) => \{([\s\S]*?)\n        \},\n        onReady:/,
  )?.[1] || '';
  assert.notEqual(sessionStatusOwner, '');
  assert.match(sessionStatusOwner, /applyViewerSessionAccess\(\{ \.\.\.sessionAccess, \.\.\.status \}\)/);
  assert.match(sessionStatusOwner, /sessionCanEdit = sessionAccess\.canEdit === true/);
  assert.match(sessionStatusOwner, /if \(!sessionCanEdit\) \{\s*mutationQueue\.length = 0/);
});

test('readonly keyboard and document mutation owners deny edits while retaining exploration commands', () => {
  const shortcutOwner = viewerSource.match(
    /function runEditorShortcutCommand\(commandId, event = null\) \{([\s\S]*?)\n    \}\n\n    function runLayerNavigationShortcutCommand/,
  )?.[1] || '';
  assert.notEqual(shortcutOwner, '');
  assert.match(shortcutOwner, /classList\.contains\('viewer-mode-readonly'\)/);
  assert.match(shortcutOwner, /case 'history\.undo': \{\s*if \(isPublicViewer\) return false/);
  assert.match(shortcutOwner, /case 'history\.redo': \{\s*if \(isPublicViewer\) return false/);
  assert.match(shortcutOwner, /case 'selection\.delete': \{\s*if \(isPublicViewer\) return false/);
  assert.match(shortcutOwner, /case 'selection\.nudge-left':\s*return !isPublicViewer/);
  assert.match(shortcutOwner, /case 'selection\.select-all':\s*return selectAllDocumentNodesOnCurrentPage\(\)/);
  assert.match(shortcutOwner, /case 'selection\.select-parent':\s*return selectParentLayerCommand\(\)/);

  assert.match(
    viewerSource,
    /function viewerSessionAllowsMutation\(\) \{\s*return applyingRealtimeUpdate\s*\|\| \(\s*!prototypePlayerSurface\s*&& !document\.body\.classList\.contains\('viewer-mode-readonly'\)/,
  );
  assert.match(
    viewerSource,
    /function prototypeCanvasConnectionSourceEligible\(node\) \{[\s\S]*?viewerSessionAllowsMutation\(\)/,
  );
  const updateOwner = viewerFunctionSource(viewerSource, 'updateNodeById');
  assert.match(updateOwner, /if \(!prepareInspectorSessionMutation\(options\)\) return null;/);
  assert.match(updateOwner, /if \(!viewerSessionAllowsMutation\(\)\) \{\s*return null;/);
  const sessionGuard = updateOwner.indexOf('prepareInspectorSessionMutation(options)');
  const permissionGuard = updateOwner.indexOf('viewerSessionAllowsMutation()');
  const recordRead = updateOwner.indexOf('nodeById.get(nodeId)');
  const mutatorCall = updateOwner.indexOf('mutator(node)');
  assert.ok(sessionGuard < permissionGuard && permissionGuard < recordRead && recordRead < mutatorCall,
    'session retirement and edit permission must precede record reads and mutator invocation');
});

test('readonly toolbar removes authoring affordances and retains explicit navigation controls', () => {
  assert.match(
    viewerCssSource,
    /body\.viewer-mode-readonly \[data-toolbar-group="frame"\],[\s\S]*?body\.viewer-mode-readonly \.quick-toolbar-actions-panel \{\s*display: none !important/,
  );
  assert.match(
    viewerCssSource,
    /body\.viewer-mode-readonly \.quick-toolbar-readonly-navigation \{\s*display: flex/,
  );
  assert.match(
    viewerCssSource,
    /:is\(body\.viewer-mode-public-role-viewer, body\.viewer-mode-readonly\) \.design-panel button:not\(\[data-design-readonly-allowed\]\) \{\s*pointer-events: none/,
  );
});

test('connection visibility remains a transient Prototype-tab canvas concern', () => {
  const overlayOwner = viewerSource.match(
    /function prototypeCanvasConnectionOverlayMarkup\(sceneBounds\) \{([\s\S]*?)\n    \}\n\n    function renderComponentSetCanvasAddVariantMarkup/,
  )?.[1] || '';
  assert.notEqual(overlayOwner, '');
  assert.match(overlayOwner, /inspectorUiValue\(\)\.tab !== 'prototype'/);
  assert.match(overlayOwner, /state\.prototypePlaybackActive/);
  assert.match(overlayOwner, /data-prototype-canvas-connections="true"/);
});

test('canonical/core mode changes repaint canvas without changing selection or document history', () => {
  const renderOwner = viewerSource.match(/function renderPrototypeCanvasAfterInspectorTabChange\(previousTab\) \{([\s\S]*?)\n    \}\n\n    function clearPrototypeInspectorInteraction/)?.[0]?.split('\n\n    function clearPrototypeInspectorInteraction')[0];
  assert.ok(renderOwner);const store=createInspectorFrameStore(),calls=[],state={selectedId:'node'},document={id:'node',x:10};
  store.getState().connect({context:()=>({scopeKey:'doc',pageId:'page',available:true,frameAvailable:false,prototype:false}),initialUi:()=>({}),readFrame(){throw Error('Unexpected projection');},readLayout(){throw Error('Unexpected layout');},routeChanged(){},resize(){},scrolled(){}});
  const render=Function('inspectorUiValue','renderCanvas',`${renderOwner};return renderPrototypeCanvasAfterInspectorTabChange;`)(()=>store.getState().readUi(),(...args)=>calls.push(args));
  const core=createInspectorCore({state,el:{},readInspectorUi:()=>store.getState().readUi(),setInspectorUiTab:tab=>{const previous=store.getState().readUi().tab;store.getState().changeUi({tab},{notify:false});render(previous);},publishInspectorFrame(){}});
  core.setInspectorTab('prototype');assert.equal(core.getInspectorTab(),'prototype');assert.equal(calls.length,1);assert.equal(calls[0][0],false);assert.equal(calls[0][1].preserveSceneDocumentRaster,true);assert.equal(calls[0][1].preserveCurrentCanvasOnPendingRaster,true);
  core.setInspectorTab('prototype');assert.equal(calls.length,1);core.setInspectorTab('design');assert.equal(calls.length,2);assert.deepEqual(state,{selectedId:'node'});assert.deepEqual(document,{id:'node',x:10});
  assert.doesNotMatch(renderOwner,/selectedId\s*=|pushLocalHistory|commitLocalHistory|replaceState/);
});

test('reload defaults to canonical Design while an explicit Prototype deep link restores typed mode', () => {
  const store=createInspectorFrameStore();assert.equal(store.getState().readUi().tab,'design');assert.doesNotMatch(stateSource,/inspectorTab:\s*'design'/);
  assert.match(viewerSource,/if \(locationState\.mode === 'prototype'\) \{\s*inspectorFrameUi\.changeUi\(\{ tab: 'prototype' \}, \{ notify: false \}\);/);
});

test('React Design and Prototype tabs expose accessible selected-state semantics', () => {
  inspectorFrameStore.getState().connect({context:()=>({scopeKey:'doc',pageId:'page',available:true,frameAvailable:true,prototype:false}),initialUi:()=>({tab:'design'}),readFrame:ui=>({route:ui.tab,historyOpen:false,minimized:false,expanded:false,compactSelection:false}),readLayout:()=>({value:280,min:240,max:500,canResize:true}),routeChanged(){},resize(){},scrolled(){}});
  const initial=inspectorFrameStore.getInitialState;inspectorFrameStore.getInitialState=inspectorFrameStore.getState;
  try{let html=renderToStaticMarkup(createElement(InspectorFrameTabs));assert.match(html,/role="tab" aria-selected="true" tabindex="0" data-inspector-tab="design"/);assert.match(html,/role="tab" aria-selected="false" tabindex="-1" data-inspector-tab="prototype"/);inspectorFrameStore.getState().changeUi({tab:'prototype'});html=renderToStaticMarkup(createElement(InspectorFrameTabs));assert.match(html,/role="tab" aria-selected="true" tabindex="0" data-inspector-tab="prototype"/);}finally{inspectorFrameStore.getInitialState=initial;inspectorFrameStore.getState().disconnect();}
  assert.doesNotMatch(viewerSource,/handleInspectorTabKeydown/);
});


test('actual document writer cancels a foreign Position preview before permission checks and never mutates readonly records',()=>{
  const functions=new Map();
  function visit(node){
    if(!node||typeof node!=='object')return;
    if(node.type==='FunctionDeclaration'&&node.id)functions.set(node.id.name,viewerSource.slice(node.start,node.end));
    for(const value of Object.values(node)){
      if(Array.isArray(value))value.forEach(visit);else if(value&&typeof value==='object')visit(value);
    }
  }
  visit(parseAst(viewerSource));
  const native=(name,env)=>Function('env',`with(env){return (${functions.get(name)});}`)(env);
  for(const writing of [false,true]){
    const calls=[],record={id:'node',x:40},nodeById=new Map([['node',record]]);
    const env={nodeById,inspectorPositionInteractionId:'held-position',inspectorPositionWriting:writing,
      inspectorPositionTransitioning:false,inspectorPositionEpoch:0,
      inspectorPositionUi:{cancelInteractions(){calls.push('cancel-ui');}},
      inspectorPositionTransactions:{cancel(){calls.push('cancel-transaction');}},
      viewerSessionAllowsMutation(){calls.push('permission');return false;},
    };
    for(const name of ['cancelInspectorPositionBeforeTransition','updateNodeById'])env[name]=native(name,env);
    Object.assign(env,Function('env',`with(env){${inspectorSessionHarnessSource({positionInteractionDeclared:true})};return {cancelInspectorSessionsBeforeTransition,prepareInspectorSessionMutation};}`)(env));
    const result=env.updateNodeById('node',()=>{calls.push('mutator');throw Error('Readonly mutation');});
    assert.equal(result,null);assert.equal(nodeById.get('node'),record);assert.equal(record.x,40);
    assert.deepEqual(calls,writing?['cancel-transaction']:['cancel-ui','cancel-transaction','permission']);
    assert.equal(env.inspectorPositionEpoch,writing?0:1);
    // A matching Position interaction may bypass cancellation, never permission.
    calls.length=0;
    assert.equal(env.updateNodeById('node',()=>{throw Error('Readonly own mutation');},{interactionId:'held-position'}),null);
    assert.deepEqual(calls,['permission']);assert.equal(nodeById.get('node'),record);
  }
});
