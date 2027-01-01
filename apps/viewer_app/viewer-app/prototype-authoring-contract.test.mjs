import { renderPlayer } from './react-chrome-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build, transform } from 'esbuild';
import { parseAst } from 'rolldown/parseAst';
import { PROTOTYPE_DEVICE_GROUPS } from './inspector-options-data.js';
import { projectCommentsPanel, projectCommentsCanvas } from './comments-react-adapter.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { prototypePageWithDeviceValue, prototypePageWithPresetDeviceSetting } from './prototype-device-settings.js';
import { projectPrototypeFixture, prototypeTestUi, renderPrototypeComponent, renderPrototypeSnapshot, projectPrototypeInteractionFixture, prototypeInteractionActionFixture, renderPrototypeInteraction, prototypeInteractionContext } from './prototype-react-render-test-support.mjs';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const stateSource = fs.readFileSync(new URL('../state/create-state.js', import.meta.url), 'utf8');
const cssSource = fs.readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');
const indexSource = renderPlayer({}, {accessibilityOpen: true});
const interactionHostSource = fs.readFileSync(new URL('../src/features/inspector-prototype/InteractionHost.tsx', import.meta.url), 'utf8');
const interactionStackSource = fs.readFileSync(new URL('../src/components/molecules/PrototypeInteractionActionStack.tsx', import.meta.url), 'utf8');
const interactionPresentationSource = fs.readFileSync(new URL('./inspector-prototype-interaction-presentation.js', import.meta.url), 'utf8');
const commentsDomainSource = fs.readFileSync(new URL('./comments-domain-controller.js', import.meta.url), 'utf8');
const { outputFiles: commentsOutput } = await build({
  stdin: {
    contents: "export {commentsStore} from './src/features/comments/store';export {sharingStore} from './src/features/sharing/store';export {CommentsPanel} from './src/components/organisms/CommentsPanel';export {SharingDialog} from './src/components/organisms/SharingDialog';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';",
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
  },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
});
const { commentsStore, sharingStore, CommentsPanel, SharingDialog, createElement, renderToStaticMarkup } = await import(
  `data:text/javascript;base64,${Buffer.from(commentsOutput[0].contents).toString('base64')}`,
);
const native = name => viewerFunctionSource(viewerSource, name);
const noop = () => {};
const interactionTypes = ['NONE','NAVIGATE','SWAP_STATE','BACK','SCROLL_TO','URL','SET_VARIABLE','SET_VARIABLE_MODE','CONDITIONAL','OVERLAY','SWAP_OVERLAY','CLOSE_OVERLAY','PLAY_PAUSE_MEDIA','MUTE_UNMUTE_MEDIA','SET_MEDIA_TIME','JUMP_MEDIA_TIME','PLAY_PAUSE_ANIMATION','SET_PLAYHEAD'];
const interactionActions = interactionTypes.map(prototypeInteractionActionFixture);
const interactionSnapshots = interactionTypes.map((_, actionIndex) => projectPrototypeInteractionFixture({ actions: interactionActions, actionIndex }));
const interactionMarkup = [...interactionSnapshots.map(snapshot => renderPrototypeInteraction(snapshot, { stateExpanded: true })),
  ...interactionSnapshots.flatMap(snapshot => Object.values(snapshot.activeAction.menus).filter(menu => ['action','destination','transition','easing'].includes(menu.kind)).map(menu => renderPrototypeInteraction(snapshot, { menu: { kind: menu.kind, address: snapshot.activeAction.address } }))),
  renderPrototypeInteraction(projectPrototypeInteractionFixture({ actions: [prototypeInteractionActionFixture('NAVIGATE')], stateManagementVersion: null, editor: { canvasAnchor: { x: 420, y: 310 } } })),
  renderPrototypeInteraction(projectPrototypeInteractionFixture({ interactionType: 'ON_MEDIA_HIT', event: { mediaHitTime: 2.5 } })),
].join('\n');
function elementWith(root, property, value) {
  const pending = [root];
  while (pending.length) {
    const element = pending.pop();
    if (Array.isArray(element)) { pending.push(...element);continue; }
    if (!element || typeof element !== 'object' || !element.props) continue;
    if (element.props[property] === value) return element;
    pending.push(element.props.children);
  }
  assert.fail(`Missing actual React element: ${property}=${value}`);
}
function actualCallbackSource(source, select, description) {
  const matches = [], pending = [parseAst(source)];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== 'object') continue;
    const callback = select(node);
    if (callback) matches.push(callback);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) pending.push(...value);
      else if (value && typeof value === 'object') pending.push(value);
    }
  }
  assert.equal(matches.length, 1, `One actual ${description}`);
  return source.slice(matches[0].start, matches[0].end);
}
const prototypeConnectionAuthoringSource = fs.readFileSync(
  new URL('./prototype-connection-authoring.js', import.meta.url),
  'utf8',
);

test('the actual Atomic Prototype inspector renders native interaction and scroll capabilities', () => {
  const page = { id: 'page', topLevelIds: ['outer', 'other'] };
  const outer = { id: 'outer', pageId: page.id, parentId: page.id, type: 'FRAME', name: 'Parent screen', width: 200, height: 200 };
  const destination = { id: 'other', pageId: page.id, parentId: page.id, type: 'FRAME', name: 'Destination', width: 100, height: 100 };
  const node = { id: 'frame', pageId: page.id, parentId: outer.id, type: 'FRAME', name: 'Screen', width: 100, height: 100,
    scrollDirection: 'VERTICAL', prototypeInteractions: [{ id: 'interaction', event: { interactionType: 'ON_CLICK' }, actions: [{ connectionType: 'NODE', navigationType: 'NAVIGATE', destinationId: destination.id }] }] };
  const child = { id: 'child', pageId: page.id, parentId: node.id, type: 'RECTANGLE', x: 0, y: 150, width: 20, height: 20 };
  const snapshot = projectPrototypeFixture({ page, node, nodes: [outer, destination, node, child] });
  const markup = renderPrototypeSnapshot(snapshot);
  for (const label of ['Interactions', 'Scroll behavior', 'Scroll with parent', 'Vertical', 'Send to Figmig Make', 'Show prototype settings']) assert.match(markup, new RegExp(label));
  assert.match(markup, /aria-label="Add action"[^>]*data-prototype-interaction-add/);
  assert.doesNotMatch(markup, /Reset interactions|Add interactivity with Make|data-prototype-make-dismiss/);
  assert.match(markup, /data-prototype-scroll-menu="position"/);
  assert.match(markup, /data-prototype-scroll-menu="overflow"/);
  assert.match(markup, /aria-controls="prototype-scroll-position-options"/);
  assert.match(markup, /aria-controls="prototype-scroll-overflow-options"/);
  assert.equal(snapshot.node.overflowEnabled, true);
  assert.equal(snapshot.node.positionVisible, true);
  assert.equal(snapshot.node.interactions[0].actionLabel, 'Destination');
  assert.equal(snapshot.node.makeVisible, true);
  assert.equal(snapshot.node.interactionsVisible, true);
  assert.ok(snapshot.node.positionOptions.some(option => option.value === 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME' && option.label === 'Fixed (stay in place)'));
  assert.ok(snapshot.node.positionOptions.some(option => option.value === 'STICKY_SCROLLS' && option.label === 'Sticky (stop at top edge)'));
  const rootSnapshot = projectPrototypeFixture({ page, node: outer, nodes: [outer, node, child] });
  assert.equal(rootSnapshot.node.positionVisible, false);
  assert.doesNotMatch(renderPrototypeSnapshot(rootSnapshot), /data-prototype-scroll-menu="position"/);

  const componentSet = { ...node, id: 'component-set', type: 'FRAME', kind: 'COMPONENT_SET' };
  const setSnapshot = projectPrototypeFixture({ page, node: componentSet, nodes: [componentSet] });
  const setMarkup = renderPrototypeSnapshot(setSnapshot);
  assert.equal(setSnapshot.node.makeVisible, false);
  assert.equal(setSnapshot.node.interactionsVisible, false);
  assert.doesNotMatch(setMarkup, /data-prototype-make-action|data-prototype-interaction-add/);

  for (const pattern of [
    /\.prototype-interactions-section\.is-empty\s*\{\s*padding-bottom:\s*0/,
    /\.prototype-section-header\.prototype-interactions-header\s*\{\s*display:\s*flex/,
    /\.prototype-interaction-row[\s\S]*?min-height:\s*32px[\s\S]*?column-gap:\s*8px/,
    /\.prototype-interaction-summary[\s\S]*?height:\s*26px[\s\S]*?grid-template-columns:\s*minmax\(0, 56px\) 16px minmax\(0, 1fr\)/,
    /\.prototype-make-action-section[\s\S]*?height:\s*57px[\s\S]*?padding:\s*12px 8px 12px 16px/,
    /\.prototype-make-action \{[^}]*height:\s*24px[^}]*outline:\s*1px solid rgba\(var\(--ui-neutral-channel, 255, 255, 255\), 0\.1\)/,
  ]) assert.match(cssSource, pattern);
});

test('Atomic settings replace selected-node controls and consume the native device, flow and background projection', () => {
  const devices = PROTOTYPE_DEVICE_GROUPS.flat();
  assert.equal(PROTOTYPE_DEVICE_GROUPS.length, 7);
  assert.equal(devices.length, 57);
  assert.deepEqual(devices[0], ['No device', '']);
  assert.deepEqual(devices[1], ['iPhone 17', '402 × 874']);
  assert.deepEqual(devices[18], ['Android Medium', '700 × 840']);
  assert.deepEqual(devices[19], ['iPad mini 8.3', '744 × 1133']);
  assert.deepEqual(devices.at(-1), ['Macintosh 128k', '512 × 342']);
  const page = prototypePageWithPresetDeviceSetting(prototypePageWithDeviceValue({ id: 'page', prototypeBackgroundColor: '#ABCDEF' }, 'Android Large'), 'rotation', 'LANDSCAPE');
  const node = { id: 'frame', pageId: page.id, parentId: page.id, type: 'FRAME', name: 'Screen', width: 100, height: 100, prototypeStartingPoint: { name: 'Authored flow' } };
  const snapshot = projectPrototypeFixture({ page, node, nodes: [node] });
  const selectedSettings = renderPrototypeSnapshot(snapshot, { settingsExpanded: true });
  assert.match(selectedSettings, /Prototype settings/);
  assert.match(selectedSettings, /role="combobox"[^>]*aria-label="Device"[^>]*aria-haspopup="listbox"/);
  assert.match(selectedSettings, /role="combobox"[^>]*aria-label="Model"[^>]*aria-haspopup="listbox"/);
  assert.match(selectedSettings, /role="radiogroup"[^>]*aria-label="Rotation"/);
  assert.match(selectedSettings, /data-prototype-preset-device-rotation/);
  assert.match(selectedSettings, /data-prototype-device-preview-image/);
  assert.match(selectedSettings, /data-prototype-background-input/);
  assert.match(selectedSettings, /value="ABCDEF"/);
  assert.doesNotMatch(selectedSettings, /data-prototype-interaction-add|data-prototype-scroll-menu|data-prototype-flow-select/);
  const deviceMenu = renderPrototypeComponent('InspectorPrototypeDeviceMenu', { menu: 'device', settings: snapshot.settings, placement: {}, menuRef: null, choose: noop, keydown: noop });
  assert.match(deviceMenu, /role="listbox"[^>]*aria-label="Device options"/);
  assert.equal((deviceMenu.match(/role="option"/g) || []).length, 57);
  assert.equal((deviceMenu.match(/role="group"/g) || []).length, 7);
  const modelMenu = renderPrototypeComponent('InspectorPrototypeDeviceMenu', { menu: 'model', settings: snapshot.settings, placement: {}, menuRef: null, choose: noop, keydown: noop });
  assert.match(modelMenu, /role="listbox"[^>]*aria-label="Model options"/);
  assert.match(modelMenu, /data-prototype-device-model="Silver"/);
  assert.match(modelMenu, /data-prototype-device-model="Grey"/);
  const custom = projectPrototypeFixture({ page: { id: 'custom-page', prototypeDeviceValue: 'CUSTOM', prototypeDeviceWidth: 834, prototypeDeviceHeight: 1194, prototypeDeviceOrientation: 'PORTRAIT' } });
  const customMarkup = renderPrototypeSnapshot(custom);
  assert.match(customMarkup, /data-prototype-custom-device-orientation/);
  assert.match(customMarkup, /data-prototype-custom-device-dimension="width"/);
  assert.match(customMarkup, /data-prototype-custom-device-dimension="height"/);
  assert.match(customMarkup, /value="834"/);
  assert.match(customMarkup, /value="1194"/);
  const pageSnapshot = projectPrototypeFixture({ page, nodes: [node] });
  assert.match(renderPrototypeSnapshot(pageSnapshot), /data-prototype-flow-select="frame"/);
  assert.match(renderPrototypeSnapshot(pageSnapshot), /Authored flow/);
  assert.match(renderPrototypeSnapshot(pageSnapshot), /Use the play button in the toolbar to play your prototype\./);
  assert.doesNotMatch(customMarkup, /Hide prototype settings/);

  for (const [name, history] of [
    ['commitPrototypeBackgroundColor', 'change prototype background color'],
    ['setPrototypeFlowStartingPoint', 'add prototype flow starting point'],
    ['removePrototypeFlowStartingPoint', 'remove prototype flow starting point'],
    ['setPrototypeDeviceValue', 'change prototype device'],
  ]) {
    assert.match(native(name), new RegExp(history));
    assert.match(native(name), /(?:persistLocalScene|updateCurrentPageRecord)\(/);
  }
  assert.match(native('updatePageRecord'), /persistLocalScene\(/);
  assert.match(native('setPrototypePresetDeviceSetting'), /historyLabel: `change prototype device \$\{field\}`/);
  assert.match(native('setPrototypeCustomDeviceSetting'), /historyLabel: `change prototype device \$\{field\}`/);
  assert.match(viewerSource, /prototypePageWithNormalizedDeviceSettings\(clone\)/);
  assert.match(viewerSource, /cloneHistoryValue\(snapshot\.pages \|\| \[\]\)[\s\S]*?prototypePageWithNormalizedDeviceSettings/);
  assert.match(viewerSource, /prototypeDeviceValue: typeof normalizedPrototypePage\.prototypeDeviceValue === 'string'/);
  assert.match(viewerSource, /prototypeDeviceOrientation: typeof normalizedPrototypePage\.prototypeDeviceOrientation === 'string'/);
  assert.match(viewerSource, /prototypeDeviceWidth: Number\.isFinite\(normalizedPrototypePage\.prototypeDeviceWidth\)/);
  assert.match(viewerSource, /prototypeDeviceHeight: Number\.isFinite\(normalizedPrototypePage\.prototypeDeviceHeight\)/);
  assert.match(viewerSource, /prototypeBackgroundColor: typeof page\.prototypeBackgroundColor === 'string'/);
  assert.match(viewerSource, /persistenceSignature\(snapshot\.pages\) !== persistenceSignature\(data\.pages \|\| \[\]\)/);
  for (const pattern of [
    /\.prototype-settings-field[\s\S]*?min-height:\s*32px[\s\S]*?padding:\s*0 16px/,
    /\.prototype-background-field[\s\S]*?min-height:\s*24px[\s\S]*?margin:\s*4px 16px[\s\S]*?grid-template-columns:\s*24px minmax\(0, 1fr\)/,
    /\.prototype-background-swatch[\s\S]*?width:\s*14px[\s\S]*?height:\s*14px[\s\S]*?border-radius:\s*2px/,
    /\.prototype-preset-device-row[\s\S]*?grid-template-columns:\s*minmax\(0, 100px\) minmax\(0, 100px\)/,
    /\.prototype-device-preview[\s\S]*?height:\s*130px[\s\S]*?margin:\s*4px 16px 0/,
  ]) assert.match(cssSource, pattern);
});

test('interaction add, edit, remove, and reset use node history and persistence', () => {
  assert.match(viewerSource, /function mutatePrototypeInteractions\(nodeId, historyLabel, mutator, options = \{\}\)/);
  assert.match(viewerSource, /prototypeInteractions: next/);
  assert.match(viewerSource, /historyLabel,/);
  assert.match(viewerSource, /persistLocalScene\(\)/);
  assert.match(viewerSource, /function addPrototypeInteraction/);
  assert.match(viewerSource, /function removePrototypeInteraction/);
  assert.match(viewerSource, /function resetPrototypeInteractions/);
});

test('Prototype canvas connections render and author through retained interaction mutations', async () => {
  assert.match(stateSource, /prototypeConnectionDrag: null/);
  assert.match(stateSource, /prototypeConnectionSelection: null/);
  assert.match(viewerSource, /function prototypeCanvasConnectionOverlayMarkup\(sceneBounds\)/);
  assert.match(viewerSource, /function prototypeCanvasConnectionSourceNodes\(rootNode\)/);
  assert.match(viewerSource, /for \(const childId of childrenById\.get\(node\.id\) \|\| \[\]\)/);
  assert.match(viewerSource, /function prototypeCanvasIncidentConnections\(rootNode\)/);
  assert.match(viewerSource, /prototypeConnectionActionPaintsOnCanvas\(connectionSourceNode, entry\.action\)/);
  assert.match(viewerSource, /prototypeIncidentConnectionEntries\(\s*candidates,\s*rootNode\.id,\s*selectedNodeIds/);
  assert.match(viewerSource, /incidentConnections\s*\.map\(\(\{ connectionSourceNode, relationship, \.\.\.entry \}\)/);
  assert.match(viewerSource, /function prototypeNodeHasCanvasConnection\(node\) \{\s*return prototypeCanvasConnectionSourceNodes\(node\)\.length > 0;/);
  assert.match(viewerSource, /state\.prototypeConnectionSelection\?\.nodeId[\s\S]*?state\.prototypeConnectionSelection\.nodeId !== node\.id[\s\S]*?state\.prototypeConnectionSelection = null;/);
  assert.match(viewerSource, /function renderPrototypeCanvasAfterInspectorTabChange\(previousTab\)/);
  assert.match(native('renderPrototypeCanvasAfterInspectorTabChange'), /const wasPrototype = previousTab === 'prototype';[\s\S]*?const isPrototype = inspectorUiValue\(\)\.tab === 'prototype';/);
  assert.match(native('inspectorRouteChanged'), /renderPrototypeCanvasAfterInspectorTabChange\(previous\.tab\)/);
  assert.match(viewerSource, /prototypeConnectionAnchors\(sourceRect, targetRect\)/);
  assert.match(viewerSource, /prototypeConnectionGeometryWithReciprocalLane\(/);
  assert.match(viewerSource, /reciprocalVariantConnection/);
  assert.match(viewerSource, /laneOffset:\s*14 \* inverseScale/);
  assert.match(cssSource, /\.prototype-canvas-connection--variant\s*\{\s*color:\s*#d9b8ff/);
  assert.match(viewerSource, /prototypeInteractionDestinationLabel\(destination, type\)/);
  const variantPage = { id: 'variant-page', topLevelIds: ['source', 'destination'] };
  const variantSource = { id: 'source', pageId: variantPage.id, parentId: variantPage.id, type: 'FRAME', name: 'Default', width: 100, height: 100,
    prototypeInteractions: [{ id: 'change-to', event: { interactionType: 'ON_CLICK' }, actions: [{ connectionType: 'NODE', navigationType: 'SWAP_STATE', destinationId: 'destination' }] }] };
  const variantDestination = { ...variantSource, id: 'destination', name: 'Active', prototypeInteractions: [] };
  const variantSnapshot = projectPrototypeFixture({ page: variantPage, node: variantSource, nodes: [variantSource, variantDestination] });
  assert.equal(variantSnapshot.node.interactions[0].changeTo, true);
  assert.match(renderPrototypeSnapshot(variantSnapshot), /class="prototype-interaction-direction"[^>]*><svg[^>]*><path[^>]*d="M15\.862 8\.824/);
  assert.ok(native('closePrototypeInteractionEditorFromControl'));
  assert.match(viewerSource, /closePrototypeInteractionEditorStateFromControl\(state\)/);
  assert.match(native('prepareInspectorPrototypeSelectionCommit'), /if \(!inspectorPrototypeReady \|\| !nativeInspectorPrototype \|\| !getInspectorPrototypeContext\(\)\.available\) \{\s*return closePrototypeInteractionEditorFromControl\(\);/);
  assert.match(native('prepareInspectorPrototypeSelectionCommit'), /owner\.closeTransient\(token, operation\)/);
  const snapshot = projectPrototypeInteractionFixture(), commands = [], intents = [];
  const props = ui => ({ snapshot, ...prototypeInteractionContext(snapshot, ui, { onCommand: value => commands.push(value), onUi: value => intents.push(value) }) });
  const event = () => ({ key: 'Escape', nativeEvent: { isComposing: false }, keyCode: 27, preventDefault: noop, stopPropagation: noop });
  const closed = prototypeTestUi.PrototypeInteractionEditor(props({}));
  elementWith(closed, 'aria-label', 'Close').props.onClick();
  elementWith(closed, 'role', 'dialog').props.onKeyDown(event());
  elementWith(prototypeTestUi.PrototypeInteractionEditor(props({ menu: { kind: 'trigger', address: null } })), 'role', 'dialog').props.onKeyDown(event());
  elementWith(prototypeTestUi.PrototypeInteractionEditor(props({ drag: { sourceIndex: 0, overIndex: null, placement: null }, menu: { kind: 'trigger', address: null } })), 'role', 'dialog').props.onKeyDown(event());
  assert.deepEqual(commands, [{ kind: 'interaction-close', authorityKey: snapshot.authorityKey, reason: 'close-button' }, { kind: 'interaction-close', authorityKey: snapshot.authorityKey, reason: 'escape' }]);
  assert.deepEqual(intents, [{ kind: 'menu-close', authorityKey: snapshot.authorityKey, restoreFocus: true }, { kind: 'drag-cancel', authorityKey: snapshot.authorityKey }]);
  assert.match(viewerSource, /prototypeConnectionBoundaryArrowAnchor\(worldGeometry, sourceRect\)/);
  assert.match(viewerSource, /data-prototype-connection-boundary=/);
  assert.match(viewerSource, /const ownsOnlyDescendantConnections = \(/);
  assert.match(viewerSource, /const ownsOnlyInspectorConnections = \(/);
  assert.match(viewerSource, /prototypeCanvasCreateHandleShouldRender\(\{/);
  assert.match(viewerSource, /sourceCanvasConnectionCount/);
  assert.match(viewerSource, /ownsOnlyDescendantConnections/);
  assert.match(viewerSource, /ownsOnlyInspectorConnections/);
  assert.match(viewerSource, /componentSetAddVariantAnchorNode\(selected, owner/);
  assert.match(viewerSource, /data-prototype-canvas-connections="true"/);
  assert.match(viewerSource, /data-prototype-connection-create=/);
  assert.match(viewerSource, /data-prototype-connection-endpoint="source"/);
  assert.match(viewerSource, /data-prototype-connection-endpoint="destination"/);
  assert.match(viewerSource, /data-prototype-connection-select="true"/);
  assert.match(viewerSource, /const prototypeCanvasConnections = prototypeCanvasConnectionOverlayMarkup\(bounds\)/);
  assert.match(viewerSource, /\$\{prototypeCanvasConnections\}\s*\$\{documentSelectionFrame\}/);
  assert.match(viewerSource, /function createPrototypeCanvasConnection\(sourceNodeId, destinationId\)/);
  assert.match(viewerSource, /'create prototype connection'/);
  assert.match(
    prototypeConnectionAuthoringSource,
    /navigationType: 'NAVIGATE',[\s\S]*?connectionType: 'INTERNAL_NODE'/,
  );
  assert.match(viewerSource, /function beginPrototypeCanvasConnectionDrag\(handle, event\)/);
  assert.match(viewerSource, /function updatePrototypeCanvasConnectionDrag\(event\)/);
  assert.match(viewerSource, /function finishPrototypeCanvasConnectionDrag\(event, options = \{\}\)/);
  assert.match(viewerSource, /setPrototypeInteractionDestination\(\s*drag\.sourceNodeId,[\s\S]*?drag\.actionIndex/);
  assert.match(
    viewerSource,
    /function movePrototypeInteractionSource\(\s*sourceNodeId,\s*destinationSourceNodeId,\s*interactionId,\s*actionIndex,/,
  );
  assert.match(viewerSource, /pushDocumentNodeChangesHistorySnapshot\('reconnect prototype source'/);
  assert.match(viewerSource, /applyMixedAutoLayoutEntries\(\[\s*\{ nodeId: sourceNode\.id, node: nextSourceNode \},\s*\{ nodeId: destinationSourceNode\.id, node: nextDestinationSourceNode \},\s*\]\)/);
  assert.match(viewerSource, /movePrototypeInteractionSource[\s\S]*?refreshAfterNodeMutation\([\s\S]*?persistLocalScene\(\)/);
  assert.match(viewerSource, /drag\.mode === 'reconnect-source'[\s\S]*?movePrototypeInteractionSource\(/);
  assert.match(viewerSource, /function deleteSelectedPrototypeCanvasConnection\(\)/);
  assert.match(viewerSource, /prototypeInteractionsAfterConnectionDelete\(/);
  assert.match(viewerSource, /'delete prototype connection'/);
  assert.match(
    prototypeConnectionAuthoringSource,
    /function prototypeInteractionsAfterConnectionDelete\(/,
  );
  // React closes its captured opening on a canvas pointer without consuming the
  // event; the retained native connection handlers still own selection/drag.
  const compiledHost = (await transform(interactionHostSource, { loader: 'tsx', jsx: 'automatic' })).code;
  const outsideSource = actualCallbackSource(compiledHost, node => node.type === 'VariableDeclarator'
    && node.id?.name === 'outside' && node.init?.type === 'ArrowFunctionExpression' ? node.init : null,
  'React Interaction outside-pointer callback');
  const outsideCommands = [], outsideMenus = [], openingToken = {}, outsideState = { menu: null };
  let currentOpening = true, panelOwnsTarget = false, dialogOwnsTarget = false;
  const outsidePorts = {
    token: openingToken, snapshot,
    current: (receipt, authorityKey) => { assert.equal(receipt, openingToken);assert.equal(authorityKey, snapshot.authorityKey);return currentOpening; },
    store: { getState: () => ({ interactionUi: outsideState }) },
    dialog: { current: { contains: () => dialogOwnsTarget, querySelector: () => null } },
    panelRef: { current: { contains: () => panelOwnsTarget } },
    menuTrigger: () => null, closeMenu: (...args) => outsideMenus.push(args),
    command: value => outsideCommands.push(value),
  };
  const outside = new Function(...Object.keys(outsidePorts), `return (${outsideSource});`)(...Object.values(outsidePorts));
  const pointer = (attribute, defaultPrevented = false) => ({ defaultPrevented,
    target: { closest: selector => selector.includes(`[${attribute}]`) ? {} : null },
    preventDefault: () => assert.fail('React Close must leave the canvas pointer available'),
    stopPropagation: () => assert.fail('React Close must leave the native connection handler available'),
  });
  for (const attribute of ['data-prototype-connection-select', 'data-prototype-connection-endpoint']) outside(pointer(attribute));
  assert.deepEqual(outsideCommands, Array.from({ length: 2 }, () => ({ kind: 'interaction-close', authorityKey: snapshot.authorityKey, reason: 'outside' })));
  outsideCommands.length = 0;panelOwnsTarget = true;
  for (const attribute of ['data-prototype-interaction-edit', 'data-prototype-interaction-add', 'data-prototype-interaction-remove',
    'data-prototype-flow-title-edit', 'data-prototype-flow-description-open', 'data-prototype-flow-destination-toggle',
    'data-prototype-control="device"', 'data-prototype-control="device-model"', 'data-prototype-scroll-menu', 'data-prototype-show-settings']) outside(pointer(attribute));
  assert.deepEqual(outsideCommands, [], 'Declared main-panel controls retain their own exact successor handoff');
  panelOwnsTarget = false;dialogOwnsTarget = true;outside(pointer('data-prototype-connection-select'));
  dialogOwnsTarget = false;outside(pointer('data-prototype-connection-select', true));
  currentOpening = false;outside(pointer('data-prototype-connection-endpoint'));
  assert.deepEqual(outsideCommands, [], 'Inside, prevented and stale pointers cannot close the opening');
  assert.deepEqual(outsideMenus, []);
  assert.match(interactionHostSource, /doc\.addEventListener\('pointerdown', outside, true\)/);
  assert.match(viewerSource, /prototypeConnectionSelect[\s\S]*?state\.suppressSceneClick = true;[\s\S]*?selectPrototypeCanvasConnection/);
  assert.match(viewerSource, /\{ x: event\.clientX, y: event\.clientY \}/);
  assert.match(viewerSource, /function selectPrototypeCanvasConnection[\s\S]*?const selectionChanged = state\.selectedId !== sourceNode\.id[\s\S]*?focusDocumentSelection\(sourceNode\.id,[\s\S]*?render: false,[\s\S]*?renderSidebarPanel\(\)/);
  assert.match(viewerSource, /canvasAnchor: \{ x: anchorX, y: anchorY \}/);
  assert.equal(prototypeTestUi.prototypeInteractionPlacement(projectPrototypeInteractionFixture({ editor: { canvasAnchor: { x: 420, y: 310 } } }), prototypeInteractionContext(interactionSnapshots[0]).ui, { width: 1200, height: 800, anchor: { left: 900, top: 200 }, inspectorLeft: 920 }).dialog.left, 299);
  assert.equal(prototypeTestUi.prototypeInteractionPlacement(projectPrototypeInteractionFixture({ editor: { canvasAnchor: { x: 420, y: 310 } } }), prototypeInteractionContext(interactionSnapshots[0]).ui, { width: 1200, height: 800, anchor: { left: 900, top: 200 }, inspectorLeft: 920 }).dialog.top, 340);
  assert.match(interactionMarkup, /data-prototype-interaction-editor-canvas-anchor/);
  assert.match(cssSource, /\.prototype-interaction-editor-canvas-anchor[\s\S]*?border-bottom:\s*8px solid var\(--ui-border, #2c2c2c\)/);
  assert.match(viewerSource, /const createMarkup = prototypeCanvasCreateHandleShouldRender\(\{[\s\S]*?dragging:\s*!!drag,[\s\S]*?connectionSelected:\s*!!state\.prototypeConnectionSelection/);
  assert.match(viewerSource, /document-selection-frame--connection-selected/);
  assert.match(cssSource, /\.document-selection-frame--connection-selected\s*\{\s*box-shadow:\s*none/);
  assert.match(viewerSource, /function documentVideoSelectionControlMarkup\(node\)[\s\S]*?prototypeVideoPaint\(node\)/);
  assert.match(viewerSource, /data-document-video-selection-control="true"/);
  assert.match(cssSource, /\.document-video-selection-control[\s\S]*?width:\s*48px;[\s\S]*?height:\s*48px;[\s\S]*?scale\(var\(--local-chrome-inverse-scale, 1\)\)/);
  const sceneClickSource = actualCallbackSource(viewerSource, node => node.type === 'CallExpression'
    && node.callee?.type === 'MemberExpression' && node.callee.property?.name === 'addEventListener'
    && viewerSource.slice(node.callee.object.start, node.callee.object.end) === 'el.sceneStage'
    && node.arguments[0]?.value === 'click' ? node.arguments[1] : null, 'native scene-stage click callback');
  const suppressedState = { suppressSceneClick: true }, suppressionEvents = [];
  const canvasPrototypeFlowEventOwnsTarget = new Function('document', `return (${viewerFunctionSource(viewerSource, 'canvasPrototypeFlowEventOwnsTarget')});`)({ getElementById: () => null });
  const sceneClick = new Function('state', 'gradientEditSceneInteractionSuppressed', 'canvasPrototypeFlowEventOwnsTarget', `return (${sceneClickSource});`)(suppressedState, () => false, canvasPrototypeFlowEventOwnsTarget);
  sceneClick({ preventDefault: () => suppressionEvents.push('prevent'), stopPropagation: () => suppressionEvents.push('stop') });
  assert.equal(suppressedState.suppressSceneClick, false, 'The canonical scene-stage owner consumes the compatibility click once');
  assert.deepEqual(suppressionEvents, ['prevent', 'stop']);
  assert.match(viewerSource, /document\.addEventListener\('pointermove', \(event\) => \{[\s\S]*?updatePrototypeCanvasConnectionDrag\(event\)/);
  assert.match(viewerSource, /event\.key === 'Delete' \|\| event\.key === 'Backspace'/);
  assert.match(cssSource, /\.prototype-canvas-connections[\s\S]*?pointer-events:\s*none[\s\S]*?z-index:\s*3/);
  assert.match(cssSource, /\.prototype-canvas-connection--descendant,\s*\.prototype-canvas-connection--incident\s*\{\s*color:\s*#a9d6f7/);
  assert.match(cssSource, /\.prototype-canvas-connection-endpoint-hit[\s\S]*?pointer-events:\s*all/);
  assert.match(cssSource, /\.prototype-canvas-connection-create[\s\S]*?cursor:\s*crosshair/);
});

test('trigger and action authoring maps directly to the playback contract', () => {
  for (const token of ['ON_CLICK', 'DRAG', 'ON_HOVER', 'ON_PRESS', 'MOUSE_OUT', 'MOUSE_DOWN', 'MOUSE_UP', 'AFTER_TIMEOUT', 'ON_KEY_DOWN']) {
    assert.match(viewerSource, new RegExp(`'${token}'`));
  }
  for (const token of ['NAVIGATE', 'SWAP_STATE', 'SCROLL_TO', 'BACK', 'URL', 'SET_VARIABLE', 'SET_VARIABLE_MODE', 'CONDITIONAL', 'OVERLAY', 'SWAP_OVERLAY', 'CLOSE_OVERLAY', 'PLAY_PAUSE_ANIMATION', 'SET_PLAYHEAD']) {
    assert.match(viewerSource, new RegExp(`'${token}'`));
  }
  assert.match(viewerSource, /connectionType: 'BACK'/);
  assert.match(viewerSource, /connectionType: 'CLOSE'/);
  assert.match(viewerSource, /connectionType: 'INTERNAL_NODE'/);
  assert.match(viewerSource, /connectionType: 'URL'/);
  assert.match(viewerSource, /existing\.transitionType[\s\S]*?\|\| 'INSTANT_TRANSITION'/);
  assert.match(viewerSource, /if \(type === 'ON_KEY_DOWN'\) \{[\s\S]*?prototypeKeyboardTriggerLabel\(interaction\?\.event\)/);
  assert.match(viewerSource, /const eventTypes = normalizedEventType === 'MOUSE_OUT'\s*\? \['MOUSE_OUT', 'NONE'\]/);
  assert.match(viewerSource, /const hoverExitCarrier = previousHover && !authoredNextHover[\s\S]*?prototypePlaybackEventSourceAtClientPoint\(event\.clientX, event\.clientY, 'NONE'\)/);
  assert.match(viewerSource, /previousHoverOwnerId === exitCarrierOwnerId[\s\S]*?\? previousHover[\s\S]*?: authoredNextHover/);
});

test('navigate interactions preserve decoded Smart animate and legacy state editor details', () => {
  assert.match(viewerSource, /if \(normalized === 'NAVIGATE'\) \{\s*return PROTOTYPE_NAVIGATE_TRANSITION_OPTIONS;/);
  assert.match(viewerSource, /if \(normalized === 'SWAP_STATE'\) \{\s*return PROTOTYPE_CHANGE_TRANSITION_OPTIONS;/);
  assert.match(viewerSource, /\['DISSOLVE', 'SMART_ANIMATE'\]\.includes\(transitionType\)[\s\S]*?actionType === 'NAVIGATE' && transitionType\.startsWith\('PUSH_FROM_'\)/);
  assert.equal(interactionSnapshots[1].activeAction.transition.duration.visible, true);
  const changeAction = { ...prototypeInteractionActionFixture('SWAP_STATE'), transitionType: 'SMART_ANIMATE' };
  const changeSnapshot = projectPrototypeInteractionFixture({ actions: [changeAction] });
  assert.equal(changeSnapshot.activeAction.type, 'SWAP_STATE');
  assert.equal(changeSnapshot.activeAction.transition.type, 'SMART_ANIMATE');
  assert.equal(changeSnapshot.activeAction.transition.animated, true);
  assert.equal(changeSnapshot.activeAction.transition.duration.visible, true);
  assert.equal(changeSnapshot.activeAction.transition.duration.milliseconds, 450);
  assert.match(renderPrototypeInteraction(changeSnapshot), /Smart animate[\s\S]*?aria-label="Easing duration"[\s\S]*?data-prototype-interaction-duration[^>]*value="450ms"/);
  assert.equal(interactionSnapshots[1].activeAction.resetState.visible, true);
  assert.match(interactionMarkup, /class="prototype-interaction-overlay-state"[\s\S]*?>State</);
  assert.match(interactionMarkup, /Old state management in use\.[\s\S]*?data-prototype-interaction-state-update/);
  assert.match(
    interactionMarkup,
    /aria-label="Reset scroll position"[\s\S]*?data-prototype-interaction-reset-scroll-position/,
  );
});

test('Motion prototype actions retain Figma target, behavior, timestamp, and runtime contracts', () => {
  assert.match(viewerSource, /\['PLAY_PAUSE_ANIMATION', 'Play\/Pause animation'\]/);
  assert.match(viewerSource, /\['SET_PLAYHEAD', 'Set playhead'\]/);
  assert.match(viewerSource, /animationTimelineAction: 'TOGGLE_PLAY_PAUSE'/);
  assert.match(viewerSource, /animationTimelineAction: 'SET_PLAYHEAD'/);
  assert.match(viewerSource, /function prototypeAnimationTargetOptions\(sourceNode = null, includeId = ''\)/);
  assert.match(viewerSource, /function prototypeAnimationBehaviorOptions\(\)/);
  for (const name of ['setPrototypeInteractionAnimationTarget', 'setPrototypeInteractionAnimationBehavior', 'setPrototypeInteractionPlayheadTime']) {
    assert.match(native(name), /actionIndex = prototypeEditorActionIndex\(nodeId, interactionId\),\s*mutationMetadata = null/);
  }
  assert.match(interactionMarkup, /data-prototype-interaction-menu="animation-target"/);
  assert.match(interactionMarkup, /data-prototype-interaction-menu="animation-behavior"/);
  assert.match(interactionMarkup, /data-prototype-interaction-playhead-time/);
  assert.match(interactionMarkup, /data-prototype-conditional-branch-animation-target/);
  assert.match(interactionMarkup, /data-prototype-conditional-branch-animation-behavior/);
  assert.match(interactionMarkup, /data-prototype-conditional-branch-playhead-time/);
  assert.match(viewerSource, /motionTimelineController\?\.applyPrototypeAction\?\.\(action\)/);
  assert.match(viewerSource, /function createMotionPrototypeRetainedPreview\(node\)/);
  assert.match(viewerSource, /owner: 'prototype-document'/);
  assert.match(viewerSource, /motionTimelineController\?\.endPrototypePlayback\?\.\(\)/);
  assert.doesNotMatch(viewerSource, /function stagePrototypePlayheadDraft\(/);
  assert.doesNotMatch(viewerSource, /function commitPrototypePlayheadDraft\(/);assert.match(native('setPrototypeInteractionPlayheadTime'), /parseMotionPrototypeTimestamp\(\s*timestamp,\s*action\.animationSkipToTime,?\s*\)/);
  assert.equal(interactionSnapshots[17].activeAction.animation.playhead.value, '01:05.123456');
});

test('Video prototype actions retain Figma triggers, targets, behaviors, time controls, and runtime owners', () => {
  for (const token of ['ON_MEDIA_HIT', 'ON_MEDIA_END', 'PLAY_PAUSE_MEDIA', 'MUTE_UNMUTE_MEDIA', 'SET_MEDIA_TIME', 'JUMP_MEDIA_TIME']) {
    assert.match(viewerSource, new RegExp(`'${token}'`));
  }
  assert.match(viewerSource, /function prototypeVideoPaint\(node\)[\s\S]*?prototypeTopVisibleVideoPaint\(node\?\.fills\)/);
  assert.doesNotMatch(viewerSource, /function prototypeVideoPaint\(node\)\s*\{[^}]*videoPreviewUrlForPaint/);
  assert.match(viewerSource, /function prototypeVideoTargetOptions\(sourceNode = null, includeId = ''\)/);
  assert.match(viewerSource, /function prototypePlaybackFrameForNode\(node\)[\s\S]*?prototypePresentationFrameForNode\(node, \{[\s\S]*?getParentNode: prototypePlaybackParentNode/);
  assert.match(viewerSource, /function setPrototypeInteractionMediaTarget\(/);
  assert.match(viewerSource, /function setPrototypeInteractionMediaBehavior\(/);
  assert.match(viewerSource, /function setPrototypeInteractionMediaTime\(/);
  assert.match(viewerSource, /function setPrototypeInteractionMediaSkipAmount\(/);
  assert.match(viewerSource, /function setPrototypeInteractionMediaHitTime\(/);
  assert.match(interactionMarkup, /data-prototype-interaction-menu="media-target"/);
  for (const kind of ['media-playback-behavior','media-audio-behavior']) assert.match(interactionMarkup, new RegExp(`data-prototype-interaction-menu="${kind}"`));
  assert.match(renderPrototypeComponent('PrototypeInteractionIcon', { name: 'timestamp' }), /<svg/);
  assert.match(renderPrototypeComponent('PrototypeInteractionIcon', { name: 'timestamp' }), /M18 12a6 6 0 1 1-12 0/);
  assert.match(interactionMarkup, /class="prototype-interaction-timestamp-control" aria-label="Timestamp to set to"/);
  assert.match(interactionMarkup, /data-prototype-interaction-media-time/);
  assert.match(interactionMarkup, /data-prototype-interaction-media-skip-amount/);
  assert.match(viewerSource, /function renderPrototypePlaybackMediaOwnersMarkup\(sceneBounds\)/);
  const frameLabelStart = viewerSource.indexOf('if (!state.prototypePlaybackActive) {', viewerSource.indexOf('const appendChromeFrameLabel'));
  const frameLabelEnd = viewerSource.indexOf('const layerPeerChromeNodeIds', frameLabelStart);
  assert.ok(frameLabelStart >= 0 && frameLabelEnd > frameLabelStart);
  const frameLabels = viewerSource.slice(frameLabelStart, frameLabelEnd);
  assert.match(frameLabels, /frameLabelEntries\(page, null\)/);
  assert.match(
    frameLabels,
    /restingFrameLabelEntries\s*\.filter\(\(\{ worldRect \}\) => !viewportWorldBounds \|\| intersectRects\(worldRect, viewportWorldBounds\)\)\s*\.slice\(0, CONST\.MAX_VISIBLE_FRAME_LABELS\)/,
  );
  assert.match(frameLabels, /appendChromeFrameLabel\(node, worldRect\)/);
  assert.match(viewerSource, /const frameLabelCandidates = \(state\.prototypePlaybackActive \? \[\] :/);
  assert.match(viewerSource, /selectionBadge:[^\n]*!state\.prototypePlaybackActive/);
  assert.match(viewerSource, /function prototypeVideoOwnerPaint\(node\)[\s\S]*?videoPreviewUrlForPaint\(paint\)/);
  assert.match(viewerSource, /function buildPrototypePlaybackDocumentSceneNodes\(page\)[\s\S]*?filter\(\(node\) => !prototypeVideoOwnerPaint\(node\)\)/);
  assert.match(viewerSource, /function nodeUsesFillPathStrokeFallback\(node(?:, auditTimings = null)?\)[\s\S]*?strokeVectorPathsAreInflated\(node, node\?\.strokeVectorPaths \|\| \[\]\)/);
  assert.match(viewerSource, /function regularPolygonUsesAuthoredInsideStrokeFallback\(node\)[\s\S]*?node\.vectorPaths\.some\(\(path\) => path\?\.svgPath\)[\s\S]*?const explicitSideCount = Number\(node\?\.pointCount \?\? node\?\.sides\)/);
  assert.match(viewerSource, /node\?\.type === 'REGULAR_POLYGON' && normalizedStrokeAlign\(node\) === 'INSIDE'[\s\S]*?regularPolygonUsesAuthoredInsideStrokeFallback\(node\)[\s\S]*?return \[\]/);
  assert.match(viewerSource, /const useInflatedInsideFallback = \([\s\S]*?stroke-width="\$\{useInflatedInsideFallback \? strokeWidth \* 2 : strokeWidth\}"/);
  assert.match(viewerSource, /data-prototype-video-node-id/);
  assert.match(viewerSource, /applyPrototypeMediaAction\(\s*owner\?\.element \|\| null,\s*action,\s*owner\?\.retainedRuntime \|\| null,\s*\)/);
  assert.match(viewerSource, /prototypeMediaInteractionsCrossed\(/);
  assert.match(viewerSource, /function resetPrototypePlaybackMediaOwners\(\)/);
  assert.match(viewerSource, /function preservePrototypePlaybackMediaElementsAcrossStageRender\(previousBoard\)[\s\S]*?data-prototype-video-node-id[\s\S]*?preserved\.set\(nodeId, video\)/);
  assert.match(viewerSource, /function restorePrototypePlaybackMediaElementsAfterStageRender\(nextBoard, preserved\)[\s\S]*?previousVideo\.getAttribute\('src'\) !== nextVideo\.getAttribute\('src'\)[\s\S]*?nextVideo\.replaceWith\(previousVideo\)/);
  assert.match(viewerSource, /const preservedPrototypePlaybackMediaElements =[\s\S]*?preservePrototypePlaybackMediaElementsAcrossStageRender\(previousBoard\)[\s\S]*?restorePrototypePlaybackMediaElementsAfterStageRender\([\s\S]*?nextBoard,[\s\S]*?preservedPrototypePlaybackMediaElements/);
  assert.match(viewerSource, /element\.addEventListener\('timeupdate', \(\) => \{[\s\S]*?prototypePlaybackMediaOwners\.get\(nodeId\) !== owner[\s\S]*?return/);
  assert.match(viewerSource, /if \(!liveIds\.has\(nodeId\)\) \{\s*rememberPrototypePlaybackMediaRuntimeState\(owner\);\s*owner\.element\?\.pause\?\.\(\);\s*prototypePlaybackMediaOwners\.delete\(nodeId\)/);
  assert.doesNotMatch(viewerSource, /if \(!liveIds\.has\(nodeId\)\) \{[\s\S]*?prototypePlaybackMediaRuntimeState\.delete\(nodeId\)/);
  assert.match(viewerSource, /element\.currentTime = startTime/);
  assert.match(viewerSource, /if \(action\.resetVideoPosition === true\)/);
  assert.match(viewerSource, /function restartPrototypePlayback\(\)[\s\S]*?resetPrototypePlaybackMediaOwners\(\)/);
  assert.match(viewerSource, /function preparePrototypePlaybackVideoStateHandoff\(action, instanceId = ''\)/);
  assert.match(viewerSource, /function prototypePlaybackNodeBelongsToInstance\(node, instanceId\)[\s\S]*?cursor\.originInstanceId[\s\S]*?cursor\.prototypePlaybackInstanceId/);
  assert.match(viewerSource, /prototypePlaybackPendingVideoState\.set\(matchKey,/);
  assert.match(viewerSource, /if \(navigationType === 'SWAP_STATE' && destination\)[\s\S]*?state\.prototypePlaybackSwaps\.get\(instanceId\) === destination\.id[\s\S]*?preparePrototypePlaybackVideoStateHandoff\(action, instanceId\);\s*state\.prototypePlaybackSwaps\.set/);
  assert.match(viewerSource, /function prototypePlaybackVideoMatchKey\(node\)[\s\S]*?const renderableNodes = prototypePlaybackRenderableNodes\(\);[\s\S]*?renderableChildrenByParentId[\s\S]*?highest node with that owner/);
  assert.match(viewerSource, /prototypePlaybackTransitionReadyAt = performance\.now\(\) \+ transition\.durationMs/);
  assert.match(viewerSource, /const incomingTransitionRemainder = Math\.max\([\s\S]*?prototypePlaybackTransitionReadyAt - performance\.now\(\)[\s\S]*?const incomingTransitionDelay = incomingTransitionRemainder > 0[\s\S]*?incomingTransitionRemainder \+ 50[\s\S]*?const delay = incomingTransitionDelay \+ Math\.max/);
  assert.match(viewerSource, /prototypePlaybackPendingVideoState\.set\(matchKey,\s*\{[\s\S]*?paused: element\.paused !== false,[\s\S]*?muted: element\.muted === true,[\s\S]*?playbackRate: Math\.max/);
  assert.match(viewerSource, /const playback = normalizedPrototypeVideoPlayback\(node\) \|\| \{\};[\s\S]*?prototypeVideoRuntimeForDestination\(\{[\s\S]*?handoff,[\s\S]*?retainedRuntime: activeRetainedRuntime,[\s\S]*?playback,[\s\S]*?\}\)[\s\S]*?prototypeVideoRuntimePlaybackState\([\s\S]*?restoredRuntime,[\s\S]*?playback/);
  assert.match(viewerSource, /if \(!owner\.runtimeActionApplied\) \{\s*element\.muted = runtimePlayback\.muted/);
  assert.match(viewerSource, /const shouldPlay = owner\.runtimeActionApplied[\s\S]*?: runtimePlayback\.paused === false/);
  assert.doesNotMatch(viewerSource, /recordPrototypePlaybackMediaAudit\('settle'/);
  assert.doesNotMatch(viewerSource, /transitionSettleTimer/);
  assert.match(viewerSource, /if \(!activeRetainedRuntime \|\| element\.readyState >= 1 \|\| owner\.runtimeActionApplied\) \{[\s\S]*?rememberPrototypePlaybackMediaRuntimeState\(owner\)/);
  assert.match(viewerSource, /if \(element\.readyState >= 1 \|\| owner\.runtimeActionApplied\) \{[\s\S]*?owner\.retainedRuntime = null/);
  assert.match(viewerSource, /initializedAfterMetadata: false/);
  assert.match(viewerSource, /const initialize = \(\) => \{[\s\S]*?if \(owner\.initializedAfterMetadata\) \{[\s\S]*?return;[\s\S]*?owner\.initializedAfterMetadata = true/);
  assert.match(viewerSource, /Apply the swap handoff while the triggering click is still on the[\s\S]*?initialize\(\);/);
  assert.match(viewerSource, /prototypeVideoHandoffTime\(/);
  assert.match(viewerSource, /prototypeMediaPaintStack\(/);
  assert.match(viewerSource, /const derivedRootOwnsGeometry = \([\s\S]*?clone\.virtualSymbolRoot[\s\S]*?targetNode\?\.type === 'INSTANCE'[\s\S]*?!playbackSwappedVariantRoot/);
  assert.match(viewerSource, /derivedEntry\?\.width \?\? derivedEntry\?\.textLayoutWidth \?\? overrideEntry\?\.width/);
  assert.match(viewerSource, /const inheritedLocalScaleX = \([\s\S]*?parentClone\.width[\s\S]*?parentSource\.width/);
  assert.match(viewerSource, /source\.width \* inheritedLocalScaleX/);
  assert.match(viewerSource, /targetHasBoxPaint,\s*preserveLocalMetrics(?:,\s*auditTimings,?)?\s*\)/);
  assert.match(viewerSource, /const outlinedStroke = dashArray \? null : outlineVectorGeometryForNode\(node\)/);
  assert.match(viewerSource, /function prototypeVideoAncestorStrokeNode\(node, renderableNodeMap\)/);
  assert.match(viewerSource, /function prototypeVideoAncestorStrokeOverlayMarkup\(node, sceneBounds, layer, renderableNodeMap\)/);
  assert.match(viewerSource, /return `\$\{mediaMarkup\}\$\{ancestorStrokeMarkup\}`/);
  assert.match(viewerSource, /function collectFocusNodeIds\(nodeId, pageId, focusIds, options = \{\}\)/);
  assert.match(viewerSource, /includeEffectivelyHidden: rootIndex > 0/);
  assert.match(viewerSource, /nodeEffectivelyVisible\(node\)[\s\S]*?\|\| prototypePlaybackOverlayEntryForNode\(node\)/);
  assert.match(viewerSource, /prototypePlaybackOverlayRenderAudit/);
  assert.match(viewerSource, /const fallbackVectorRotationCenter = nativeLineRotationCenter[\s\S]*?\|\| sceneDocumentNodeRotationCenter\(node, origin, width, height\)/);
  assert.match(viewerSource, /const vectorVisualRotation = authoredDegenerateVectorRotation[\s\S]*?roundMetric\(Number\(node\.rotation\) \|\| 0\)[\s\S]*?: sceneDocumentVisualRotation\(node\.rotation\)/);
  assert.match(viewerSource, /el\.prototypePlaybackChrome\?\.contains\(activeElement\)[\s\S]*?activeElement\.blur\(\)/);
  assert.match(viewerSource, /class="prototype-video-document-overlay"/);
  assert.match(cssSource, /\.prototype-video-document-overlay[\s\S]*?pointer-events: none/);
  assert.match(viewerSource, /const prototypePlaybackMediaRuntimeState = new Map\(\)/);
  assert.match(viewerSource, /function capturePrototypePlaybackMediaRuntimeState\(\)/);
  assert.match(viewerSource, /if \(sceneStageHtmlChanged\) \{\s*capturePrototypePlaybackMediaRuntimeState\(\)/);
  assert.match(viewerSource, /owner\.runtimeActionApplied = true/);
});

test('Atomic Video controls consume native default playback and dispatch explicit loop/sound values', () => {
  const page = { id: 'page' }, node = { id: 'video', pageId: page.id, parentId: page.id, type: 'RECTANGLE', fills: [{ type: 'VIDEO' }] };
  const snapshot = projectPrototypeFixture({ page, node, nodes: [node] });
  assert.deepEqual(snapshot.node.video, { autoplay: true, loop: true, sound: true });
  const markup = renderPrototypeSnapshot(snapshot);
  assert.match(markup, /<h2 class="prototype-section-title">Video<\/h2>/);
  for (const [label, selector] of [['Autoplay', 'autoplay'], ['Loop', 'loop'], ['Sound', 'sound']]) {
    const input = markup.match(new RegExp(`<input[^>]*aria-label="${label}"[^>]*>`))?.[0];
    assert.ok(input);assert.match(input, new RegExp(`data-prototype-video-${selector}=""`));assert.match(input, /checked=""/);
  }
  const commands = [], tree = prototypeTestUi.InspectorPrototypeVideo({ node: snapshot.node, editable: true, command: command => commands.push(command) });
  for (const field of ['autoplay', 'loop', 'sound']) elementWith(tree, `data-prototype-video-${field}`, '').props.onChange({ currentTarget: { checked: false } });
  assert.deepEqual(commands, ['autoplay', 'loop', 'sound'].map(field => ({ kind: 'video', field, value: false })));
  const readonly = renderPrototypeComponent('InspectorPrototypeVideo', { node: snapshot.node, editable: false, command: noop });
  assert.equal((readonly.match(/disabled=""/g) || []).length, 3);
  assert.match(native('normalizedPrototypeVideoPlayback'), /autoplay: booleanValue\('autoplay', paint\.autoplay, true\)/);
  assert.match(native('normalizedPrototypeVideoPlayback'), /loop: booleanValue\([\s\S]*?paint\.loop,\s*true,\s*\)/);
  assert.match(native('normalizedPrototypeVideoPlayback'), /muted: booleanValue\('muted', paint\.muted, false\)/);
  assert.match(native('setPrototypeVideoPlaybackField'), /videoPlayback: nextPlayback/);
  assert.match(native('createNativeInspectorPrototype'), /command\.field === 'sound' \? 'muted' : command\.field/);
  assert.match(native('createNativeInspectorPrototype'), /command\.field === 'sound' \? !command\.value : command\.value/);
  assert.match(viewerSource, /const playback = normalizedPrototypeVideoPlayback\(node\) \|\| \{\};[\s\S]*?const autoplay = playback\.autoplay === true/);
  assert.match(cssSource, /\.prototype-video-row[\s\S]*?min-height: 32px/);
  assert.match(cssSource, /\.prototype-video-actions label:has\(input:focus-visible\)/);
});

test('Swapped interactive components project current-variant and instance-owned actions into the actual Atomic rows', () => {
  assert.match(viewerSource, /const baselineInteractionsById = new Map\(/);
  assert.match(viewerSource, /sourceNode === decodedInstance/);
  assert.match(viewerSource, /documentRecordsEquivalent\(interaction, baselineInteraction\)/);
  assert.match(viewerSource, /run the[\s\S]*?current variant's counterpart[\s\S]*?instance's own extra[\s\S]*?actions/);
  const page = { id: 'page' };
  const old = { id: 'inherited', event: { interactionType: 'ON_CLICK' }, actions: [{ connectionType: 'NODE', navigationType: 'SWAP_STATE', destinationId: 'old-variant' }] };
  const updated = { ...old, actions: [{ connectionType: 'NODE', navigationType: 'SWAP_STATE', destinationId: 'new-variant' }] };
  const own = { id: 'media', event: { interactionType: 'ON_MEDIA_END' }, actions: [{ mediaAction: 'TOGGLE_PLAY_PAUSE', mediaTargetId: 'video' }] };
  const master = { id: 'master', pageId: page.id, parentId: page.id, type: 'COMPONENT', prototypeInteractions: [updated] };
  const instance = { id: 'instance', pageId: page.id, parentId: page.id, type: 'INSTANCE', symbolId: master.id, prototypeInteractions: [old, own] };
  const snapshot = projectPrototypeFixture({ page, node: instance, nodes: [master, instance], initialNodes: [{ ...master, prototypeInteractions: [old] }] });
  assert.deepEqual(snapshot.node.interactions.map(row => [row.id, row.inherited]), [['media', false], ['inherited', true]]);
  assert.equal(snapshot.node.interactions[1].actionLabel, 'Change to…');
  const markup = renderPrototypeComponent('InspectorPrototypeInteractions', { node: snapshot.node, editable: true, command: noop });
  assert.match(markup, /<span>Variant interactions<\/span>/);
  assert.ok(markup.indexOf('data-prototype-interaction-row="media"') < markup.indexOf('Variant interactions'));
  assert.ok(markup.indexOf('Variant interactions') < markup.indexOf('data-prototype-interaction-row="inherited"'));
  assert.match(markup, /Change to…/);assert.match(markup, /Play\/Pause/);
  assert.match(cssSource, /\.prototype-interaction-category-row[\s\S]*?height: 32px[\s\S]*?padding: 8px 8px 8px 16px/);
});

test('Prototype playback ancestry retains virtual descendants through their originating instance', () => {
  assert.match(viewerSource, /function prototypePlaybackParentNode\(node\)/);
  assert.match(viewerSource, /node\.originInstanceId \|\| node\.prototypePlaybackInstanceId/);
  assert.match(viewerSource, /function prototypePlaybackNodeBelongsToCurrentFrame\(node\)[\s\S]*?prototypePlaybackParentNode\(cursor\)/);
  assert.match(viewerSource, /function prototypePlaybackOverlayEntryForNode\(node\)[\s\S]*?prototypePlaybackParentNode\(cursor\)/);
  assert.match(viewerSource, /function prototypePlaybackFrameForNode\(node\)[\s\S]*?prototypePlaybackParentNode\(cursor\)/);
});

test('Prototype presentation uses Figma fixed-surface gutters and auto-hiding controls', () => {
  assert.match(viewerSource, /const paddingX = state\.prototypePlaybackActive \? 48 : 25/);
  assert.match(viewerSource, /const paddingTop = state\.prototypePlaybackActive \? 60 : 25/);
  assert.match(viewerSource, /const paddingBottom = state\.prototypePlaybackActive \? 60 : 85/);
  assert.match(viewerSource, /page\?\.prototypeBackgroundColor \|\| '#000000'/);
  assert.match(viewerSource, /function setPrototypePlaybackChromeVisible\(visible, options = \{\}\)/);
  assert.match(viewerSource, /function prototypePlaybackFrames\(\)/);
  assert.match(viewerSource, /function navigatePrototypePlaybackToAdjacentFrame\(offset\)/);
  assert.match(viewerSource, /event\.key\.toLowerCase\(\) === 'n'[\s\S]*?navigatePrototypePlaybackToAdjacentFrame\(event\.shiftKey \? -1 : 1\)/);
  assert.match(indexSource, /id="prototype-playback-frame-counter">2 \/ 3<\/span>/);
  assert.match(viewerSource, /function togglePrototypePlaybackOptionsMenu\(options = \{\}\)/);
  assert.match(viewerSource, /function togglePrototypePlaybackTitleMenu\(\)/);
  assert.match(viewerSource, /function togglePrototypePlaybackAdvancedOptionsMenu\(options = \{\}\)/);
  assert.match(viewerSource, /function togglePrototypePlaybackAdvancedOption\(option\)/);
  assert.match(viewerSource, /function setPrototypePlaybackScaleMode\(mode, options = \{\}\)/);
  assert.match(viewerSource, /function togglePrototypePlaybackUiHidden\(\)/);
  assert.match(stateSource, /prototypePlaybackScaleMode: 'fill'/);
  assert.match(stateSource, /prototypePlaybackOptionsOpen: false/);
  assert.match(stateSource, /prototypePlaybackAdvancedOptionsOpen: false/);
  assert.match(stateSource, /prototypePlaybackTitleMenuOpen: false/);
  assert.match(viewerSource, /setPrototypePlaybackChromeVisible\(false\);[\s\S]*?state\.showPreview = false/);
  assert.match(viewerSource, /targetsChromeRevealEdge[\s\S]*?event\.clientY <= viewportRect\.top \+ 56[\s\S]*?event\.clientY >= viewportRect\.bottom - 56/);
  assert.match(viewerSource, /\}, 2000\);/);
  assert.match(cssSource, /\.prototype-playback-header,[\s\S]*?\.prototype-playback-footer \{[\s\S]*?opacity: 0;[\s\S]*?pointer-events: none;[\s\S]*?transition: opacity 350ms ease-in-out/);
  assert.match(cssSource, /\.prototype-playback-chrome\.is-visible \.prototype-playback-header,[\s\S]*?\.prototype-playback-chrome\.is-visible \.prototype-playback-footer,[\s\S]*?opacity: 1;[\s\S]*?pointer-events: auto/);
  assert.match(cssSource, /\.prototype-playback-header \{[\s\S]*?height: 49px;[\s\S]*?background: #2c2c2c/);
  assert.match(cssSource, /\.prototype-playback-footer \{[\s\S]*?bottom: 8px;[\s\S]*?height: 48px/);
  assert.match(cssSource, /\.prototype-playback-stepper \{[\s\S]*?height: 40px;[\s\S]*?border-radius: 13px;[\s\S]*?background: #2c2c2c/);
  assert.match(cssSource, /\.prototype-playback-options-menu \{[\s\S]*?top: 51px;[\s\S]*?right: 48px;[\s\S]*?width: 170\.625px;[\s\S]*?border-radius: 13px;[\s\S]*?background: #1e1e1e/);
  assert.match(cssSource, /\.prototype-playback-advanced-menu \{[\s\S]*?top: 138px;[\s\S]*?right: 222\.83px;[\s\S]*?width: 172\.17px;[\s\S]*?border-radius: 13px;[\s\S]*?background: #1e1e1e/);
  assert.match(cssSource, /\.prototype-playback-title-menu \{[\s\S]*?top: 54px;[\s\S]*?width: 136px;[\s\S]*?height: 40px;[\s\S]*?border-radius: 13px;[\s\S]*?background: #1e1e1e/);
});

test('Prototype playback is read-only and owns previous/next arrow navigation', () => {
  assert.match(
    viewerSource,
    /event\.key === 'ArrowLeft' \|\| event\.key === 'ArrowRight'[\s\S]*?event\.preventDefault\(\);[\s\S]*?event\.stopImmediatePropagation\(\);[\s\S]*?navigatePrototypePlaybackToAdjacentFrame\([\s\S]*?event\.key === 'ArrowLeft' \? -1 : 1/,
  );
  assert.match(
    viewerSource,
    /function handleEditorShortcutKeydown\(event\) \{\s*if \(state\.prototypePlaybackActive\) \{\s*return;\s*\}/,
  );
  assert.match(
    viewerSource,
    /el\.viewport\.addEventListener\('pointerdown', \(event\) => \{\s*if \(canvasPrototypeFlowEventOwnsTarget\(event\)\) return;\s*if \(state\.prototypePlaybackActive\) \{\s*return;\s*\}[\s\S]*?beginCanvasScrollbarDrag\(event\)/,
  );
  assert.match(
    viewerSource,
    /function renderDocumentSelectionFrameMarkup\(sceneBounds, options = \{\}\) \{[\s\S]*?state\.prototypePlaybackActive[\s\S]*?return '';/,
  );
});

test('Prototype Advanced settings owns the recursive Figma accessibility dialog', () => {
  assert.match(stateSource, /prototypePlaybackAccessibilityOpen: false/);
  assert.match(stateSource, /prototypePlaybackAccessibilitySettings: \{/);
  assert.match(indexSource, /role="dialog" aria-modal="true" aria-labelledby="prototype-playback-accessibility-title"/);
  for (const label of [
    'Adapt content for screen readers',
    'Underline links in UI',
    'Simplify focus navigation in Actions menu',
    'Enhanced contrast mode',
    'Ignore Figmig shortcuts in text fields',
    'Rotate layers with a keyboard shortcut',
    'Automatically follow a spotlight',
  ]) {
    assert.match(indexSource, new RegExp(label));
  }
  assert.match(viewerSource, /function openPrototypePlaybackAccessibilitySettings\(\)/);
  assert.match(viewerSource, /function closePrototypePlaybackAccessibilitySettings\(options = \{\}\)/);
  assert.match(viewerSource, /function togglePrototypePlaybackAccessibilitySetting\(option\)/);
  assert.match(viewerSource, /advancedOption === 'accessibility'/);
  assert.match(viewerSource, /state\.prototypePlaybackAccessibilityOpen === true[\s\S]*?closePrototypePlaybackAccessibilitySettings/);
  assert.match(viewerSource, /ignoreTextFieldShortcuts === true[\s\S]*?input, textarea, select/);
  assert.match(cssSource, /\.prototype-playback-accessibility-card \{[\s\S]*?width: 320px;[\s\S]*?height: 540px;[\s\S]*?max-height: calc\(100vh - 32px\);[\s\S]*?border-radius: 13px;[\s\S]*?background: #2c2c2c/);
  assert.match(cssSource, /\.prototype-playback-accessibility-backdrop \{[\s\S]*?background: rgba\(0, 0, 0, 0\.5\)/);
  assert.match(cssSource, /\.prototype-playback-accessibility-switch-visual::before[\s\S]*?background: #383838/);
  assert.match(cssSource, /input:checked[\s\S]*?background: #7cc4f8/);
});

test('Prototype comments use the actual React sidebar, native overlay, nested Escape owner and captured delete confirmation', async () => {
  assert.match(stateSource, /prototypePlaybackCommentsOpen: false/);
  const overlay = native('setPrototypePlaybackCommentOverlayHost');
  assert.match(overlay, /const target = open === true \? el\.viewport : el\.sceneStage/);
  assert.match(overlay, /target\.appendChild\(commentsCarrier\)/);
  assert.match(overlay, /commentsCarrier\.classList\.toggle\('prototype-playback-comment-overlay-host', open === true\)/);
  assert.match(native('setPrototypePlaybackCommentsOpen'), /setPrototypePlaybackCommentOverlayHost\(open\)/);
  assert.match(viewerSource, /prototypePlaybackPointInsideFrame\(event\.clientX, event\.clientY\)/);
  assert.match(viewerSource, /target\.closest\('#editor-comments-carrier, #viewer-comments-shell/);
  assert.match(viewerSource, /else if \(commentsUi\.handleEscape\(\)\) \{[^}]*\}\s*else if \(state\.prototypePlaybackCommentsOpen === true\)\s*setPrototypePlaybackCommentsOpen\(false\)/);
  for (const mode of ['local', 'account']) {
    const context = { scopeKey: `${mode}:doc`, pageId: 'page', permissionKey: 'owner', available: true, panelVisible: true, player: true, canCompose: true, canAttach: mode === 'account' };
    const commands = [];
    let active = true;
    commentsStore.getState().connect({
      context: () => context,
      readPanel: () => projectCommentsPanel({ mode, threads: [{ id: 'thread', revision: 'r1', pageId: 'page', text: 'Review this frame', filterPolicy: mode,
        searchEntries: [{ fields: ['Review this frame'], pageId: 'page' }] }] }),
      readCanvas: () => projectCommentsCanvas({ pins: [{ id: 'thread', revision: 'r1', active }] }),
      targetCurrent: target => target.id === 'thread' && target.revision === 'r1',
      execute: command => { commands.push(command); if (command.kind === 'close-thread') active = false; return true; },
      measureSurface: () => null, typing: noop, clearTyping: noop, rememberEmoji: noop,
      uploadAttachment: async () => { throw new Error('No attachment fixture'); },
    });
    commentsStore.getInitialState = commentsStore.getState;
    const markup = () => renderToStaticMarkup(createElement(CommentsPanel));
    try {
      assert.match(markup(), /data-editor-comments="react"/);
      assert.match(markup(), /aria-label="Comments panel"/);
      assert.match(markup(), /data-vc-thread-id="thread"/);
      commentsStore.getState().setFilter('query', 'missing phrase');
      assert.match(markup(), /No comments matched your search\./);
      assert.match(markup(), /<button(?=[^>]*data-vc-clear-search="")(?=[^>]*aria-label="Clear search")(?![^>]*hidden)[^>]*>/);
      commentsStore.getState().setFilter('query', '');
      assert.match(markup(), /data-vc-thread-id="thread"/);
      commentsStore.getState().setReactionPicker('thread');
      assert.equal(commentsStore.getState().handleEscape(), true);
      assert.equal(commentsStore.getState().reactionPicker, '');
      assert.equal(commands.length, 0);
      commentsStore.getState().openMenu('canvas-thread:thread');
      assert.equal(commentsStore.getState().handleEscape(), true);
      assert.equal(commentsStore.getState().menu, '');
      assert.equal(commands.length, 0);
      assert.equal(commentsStore.getState().handleEscape(), true);
      assert.deepEqual(commands, [{ kind: 'close-thread', target: { id: 'thread', revision: 'r1', kind: 'thread' } }]);
      commentsStore.getState().publishCanvas();
      assert.equal(commentsStore.getState().handleEscape(), false, 'The native player may close the panel only after its current Comments owner is consumed');
    } finally { commentsStore.getState().disconnect(); }
  }
  assert.match(commentsDomainSource, /async delete\(command, tx\) \{[\s\S]*?if \(!parent\)[\s\S]*?confirmDelete\(command\.target\.id\)/);
  assert.match(viewerSource, /confirmDelete: id => openShareModal\(\{ view: 'comment-delete', commentId: id, returnFocus: document\.activeElement \}\)/);
  assert.match(viewerSource, /deleteComment: \(id, operation\) => deleteComment\(id, operation\)/);
  const deletions = [], sharingContext = { scopeKey: 'actor:doc', pageId: 'page', permissionKey: 'owner', available: true,
    prototype: true, documentId: 'doc', workspaceId: '', projectId: '', canInvite: false, canReview: false, canManagePublic: false };
  sharingStore.getState().connect({ context: () => sharingContext,
    snapshot: () => ({ fileName: 'Prototype', identity: { name: 'Owner', avatar: '', userId: 'me', prototypeName: 'Owner' }, role: 'owner', links: { main: '', dev: '', prototype: '', embed: '' } }),
    beforeOpen: noop, deleteComment: async (id, operation) => { assert.equal(operation.isCurrent(), true); deletions.push(id); },
    requestsChanged: noop, focusTrigger: noop,
  });
  sharingStore.getInitialState = sharingStore.getState;
  try {
    sharingStore.getState().show({ view: 'comment-delete', commentId: 'thread' });
    const dialog = renderToStaticMarkup(createElement(SharingDialog));
    assert.match(dialog, /Deleting this comment will also remove all its replies\./);
    assert.match(dialog, /data-share-modal-action="comment-delete-cancel"/);
    assert.match(dialog, /data-share-modal-action="comment-delete-confirm"/);
    assert.deepEqual(deletions, []);
    sharingStore.getState().close();
    assert.deepEqual(deletions, []);
    sharingStore.getState().show({ view: 'comment-delete', commentId: 'thread' });
    assert.equal(await sharingStore.getState().confirmDelete(), true);
    assert.deepEqual(deletions, ['thread']);
    assert.equal(sharingStore.getState().open, false);
  } finally { sharingStore.getState().disconnect(); }
  assert.match(cssSource, /\.app\.prototype-playback-active \.scene-stage-content\.prototype-playback-comment-overlay-host \{\s*z-index: 97/);
  assert.match(cssSource, /\.prototype-playback-comment-overlay-host \.comment-layer-root \{\s*z-index: 40/);
  assert.match(cssSource, /\.share-modal-root--comment-delete \{\s*z-index: 110/);
  assert.match(cssSource, /\.share-modal-overlay--comment-delete[\s\S]*?background: rgba\(0, 0, 0, 0\.5\)[\s\S]*?pointer-events: auto/);
  assert.match(cssSource, /\.comment-delete-confirm[\s\S]*?min-height: 128px/);
  assert.match(cssSource, /\.app\.prototype-playback-active\.prototype-playback-comments-open \[data-vc-filter-toggle="page"\] \{\s*display: none !important/);
});

test('Nested component shells preserve instance-authored actions and route state swaps to the owning component set', () => {
  assert.match(viewerSource, /prototypePlaybackInstanceSymbolId: targetNode\.symbolId \|\| source\.id/);
  assert.match(viewerSource, /prototypeInteractions: isSymbolRoot[\s\S]*?prototypeResolvedInteractions\(targetNode, source\)/);
  assert.match(viewerSource, /const instanceId = prototypeSwapInstanceId\(\{[\s\S]*?sourceNode,[\s\S]*?destination,/);
});

test('Playback variant swaps preserve matching-layer instance overrides', () => {
  assert.match(viewerSource, /function remapPrototypePlaybackInstanceData\(instanceData, sourceSymbolId, destinationSymbolId\)/);
  assert.match(viewerSource, /prototypeMatchingVariantNodeIds\(\{/);
  assert.match(viewerSource, /remapPrototypeInstanceEntryMap\(/);
  assert.match(viewerSource, /const activeInstanceData = playbackSymbolId[\s\S]*?remapPrototypePlaybackInstanceData\(instanceData, sourceSymbolId, effectiveSymbolId\)/);
  assert.match(viewerSource, /const overrideEntry = activeInstanceData\.overrideByPath\.get\(pathKey\)/);
  assert.match(viewerSource, /composeNestedInstanceData\(\s*source,\s*activeInstanceData,\s*fullOverridePath,\s*auditTimings,?\s*\)/);
  assert.match(viewerSource, /for \(const entry of inheritedInstanceData\?\.derivedByPath\?\.values\(\) \|\| \[\]\)[\s\S]*?addInstanceEntryToMap\(combined\.derivedByPath, entry\);[\s\S]*?addInstanceEntryToMap\(combined\.overrideByPath, entry\);[\s\S]*?for \(const entry of inheritedInstanceData\?\.overrideByPath\?\.values\(\) \|\| \[\]\)/);
  assert.match(viewerSource, /function applyRootInstanceVisualFields\(clone, targetNode\)[\s\S]*?state\.prototypePlaybackSwaps\.has\(String\(targetNode\.id \|\| ''\)\)[\s\S]*?return clone;/);
  assert.match(viewerSource, /function applyInstanceAncestorOpacity\(clone, parentClone = null\)[\s\S]*?parentClone\?\.instanceEffectiveOpacity[\s\S]*?clone\.instanceEffectiveOpacity = effectiveOpacity/);
  assert.match(viewerSource, /clone = resolveNodeVariablePaints\(clone\);\s*materializedVariableLayoutImpact\([\s\S]*?\)\.forEach\(\(rootId\) => variableLayoutReflowRootIds\.add\(rootId\)\);\s*clone = applyInstanceAncestorOpacity\(clone, parentClone\);/);
});

test('Keyboard triggers prefer decoded instances so variant and media actions fire together', () => {
  assert.match(viewerSource, /const decodedSource = prototypePlaybackDecodedInteractionNodes\([\s\S]*?'ON_KEY_DOWN'/);
  assert.match(viewerSource, /const renderableSource = prototypePlaybackRenderableNodes\(\)\.find/);
  assert.match(viewerSource, /const source = decodedSource \|\| renderableSource/);
});

test('Open-link authoring mirrors the live URL field and checked-by-default tab target', () => {
  assert.match(viewerSource, /\['URL', 'Open link'\]/);
  assert.match(viewerSource, /if \(connectionType === 'URL'\) return 'URL'/);
  assert.match(viewerSource, /prototypeOpenLinkLabel\(action\.url\) \|\| 'None'/);
  assert.match(native('setPrototypeInteractionLink'), /actionIndex = prototypeEditorActionIndex\(nodeId, interactionId\),\s*mutationMetadata = null/);
  assert.match(viewerSource, /'change prototype link'/);
  assert.match(native('setPrototypeInteractionOpenInNewTab'), /actionIndex = prototypeEditorActionIndex\(nodeId, interactionId\),\s*mutationMetadata = null/);
  assert.match(viewerSource, /'change prototype link target'/);
  assert.match(viewerSource, /openInNewTab: existingConnectionType === 'URL'[\s\S]*?: true/);
  assert.match(interactionMarkup, /placeholder="example\.com"/);
  assert.match(interactionMarkup, /aria-label="Open in new tab"/);
  assert.match(interactionMarkup, /data-prototype-interaction-link/);
  assert.match(interactionMarkup, /data-prototype-interaction-open-in-new-tab/);
  assert.match(cssSource, /\.prototype-interaction-editor-row--link[\s\S]*?min-height: 40px/);
  assert.match(cssSource, /\.prototype-interaction-link-target-row[\s\S]*?min-height: 32px/);
});

test('Open-link playback dispatches before scene transition work', () => {
  assert.match(viewerSource, /if \(connectionType === 'URL'\) \{\s*return openPrototypeLink\(action\);\s*\}[\s\S]*?if \(navigationType === 'NAVIGATE' \|\| navigationType === 'SWAP_STATE'\) \{[\s\S]*?applyPrototypePlaybackTransition\(action, \{[\s\S]*?animateViewport: navigationType === 'NAVIGATE'/);
});

test('Set variable and Set variable mode authoring retain typed targets and page-scoped playback state', () => {
  assert.match(viewerSource, /\['SET_VARIABLE', 'Set variable'\]/);
  assert.match(viewerSource, /\['SET_VARIABLE_MODE', 'Set variable mode'\]/);
  assert.match(viewerSource, /function prototypeSettableVariables\(resolvedType = ''\)/);
  for (const name of ['setPrototypeInteractionVariableTarget', 'setPrototypeInteractionVariableValue',
    'setPrototypeInteractionVariableCollection', 'setPrototypeInteractionVariableMode']) {
    assert.match(native(name), /actionIndex = prototypeEditorActionIndex\(nodeId, interactionId\),\s*mutationMetadata = null/);
  }
  assert.match(interactionMarkup, /data-prototype-interaction-menu="variable"/);
  assert.match(interactionMarkup, /data-prototype-interaction-menu="variable-collection"/);
  assert.match(interactionMarkup, /data-prototype-interaction-menu="variable-mode"/);
  assert.match(interactionMarkup, /data-prototype-interaction-variable-value/);
  assert.match(stateSource, /prototypePlaybackVariableValues: new Map\(\)/);
  assert.match(stateSource, /prototypePlaybackVariableModes: new Map\(\)/);
  assert.match(viewerSource, /function setPrototypePlaybackVariable\(action, sourceNode\)/);
  assert.match(viewerSource, /function setPrototypePlaybackVariableMode\(action, sourceNode\)/);
  assert.match(viewerSource, /state\.prototypePlaybackVariableModes\.get\(pageId\)/);
  assert.match(viewerSource, /prototypePlaybackVariableRecord\(aliasId, activeModes\)/);
  assert.match(cssSource, /\.prototype-interaction-editor-row--variable-value/);
});

test('Conditional playback evaluates ordered nested action blocks before transition work', () => {
  assert.match(viewerSource, /\['CONDITIONAL', 'Conditional'\]/);
  assert.match(viewerSource, /connectionType: 'CONDITIONAL'/);
  assert.match(viewerSource, /if \(connectionType === 'CONDITIONAL'\)/);
  assert.match(viewerSource, /prototypeConditionalBranchActions\(/);
  assert.match(viewerSource, /prototypeConditionalPlaybackAction\(action, nestedAction\)/);
  assert.match(viewerSource, /applyPrototypePlaybackAction\([\s\S]*?effectiveNestedAction,[\s\S]*?sourceNode,[\s\S]*?depth \+ 1/);
});

test('Conditional authoring retains an if expression and independently editable then/else actions', () => {
  assert.match(viewerSource, /function prototypeConditionalConditionForVariable\(variable, operator = 'EQUALS'/);
  assert.match(native('mutatePrototypeConditional'), /actionIndex = prototypeEditorActionIndex\(nodeId, interactionId\),\s*mutationMetadata = null/);
  for (const [name, value] of [['setPrototypeConditionalVariable', 'variableId'],
    ['setPrototypeConditionalOperator', 'operator'], ['setPrototypeConditionalValue', 'value']]) {
    assert.match(native(name), new RegExp(`function ${name}\\(nodeId, interactionId, ${value},\\s*rootActionIndex = prototypeEditorActionIndex\\(nodeId, interactionId\\),\\s*mutationMetadata = null\\)`));
    assert.match(native(name), /rootActionIndex,\s*mutationMetadata\);/);
  }
  assert.match(native('mutatePrototypeConditionalBranch'), /branchIndex,[\s\S]*?actionIndex,[\s\S]*?historyLabel,[\s\S]*?mutator,\s*mutationMetadata = null,\s*rootActionIndex = prototypeEditorActionIndex\(nodeId, interactionId\)/);
  for (const [name, value] of [['setPrototypeConditionalBranchAction', 'actionType'], ['setPrototypeConditionalBranchVariable', 'variableId'],
    ['setPrototypeConditionalBranchVariableValue', 'value'], ['setPrototypeConditionalBranchCollection', 'collectionId'],
    ['setPrototypeConditionalBranchMode', 'modeId'], ['setPrototypeConditionalBranchDestination', 'destinationId'], ['setPrototypeConditionalBranchLink', 'url']]) {
    assert.match(native(name), new RegExp(`branchIndex,[\\s\\S]*?actionIndex,[\\s\\S]*?${value},\\s*mutationMetadata = null,\\s*rootActionIndex = prototypeEditorActionIndex\\(nodeId, interactionId\\)`));
  }
  assert.match(interactionMarkup, /data-prototype-conditional-variable/);
  assert.match(interactionMarkup, /data-prototype-conditional-operator/);
  assert.match(interactionMarkup, /data-prototype-conditional-value/);
  assert.match(interactionMarkup, /data-prototype-conditional-branch-action/);
  assert.match(interactionMarkup, /data-prototype-conditional-branch-variable/);
  assert.match(interactionMarkup, /data-prototype-conditional-branch-variable-value/);
  assert.match(interactionMarkup, /data-prototype-conditional-branch-collection/);
  assert.match(interactionMarkup, /data-prototype-conditional-branch-mode/);
  assert.match(interactionMarkup, /data-prototype-conditional-branch-destination/);
  assert.match(interactionMarkup, /data-prototype-conditional-branch-link/);
  assert.match(interactionMarkup, /data-prototype-conditional-branch-action-index/);
  assert.match(interactionMarkup, /data-prototype-conditional-branch-add/);
  assert.match(interactionMarkup, /data-prototype-conditional-branch-action-move/);
  assert.match(interactionMarkup, /data-prototype-conditional-branch-action-remove/);
  assert.match(cssSource, /\.prototype-conditional-expression-row/);
  assert.match(cssSource, /\.prototype-conditional-branch/);
  assert.match(cssSource, /\.prototype-conditional-branch-action-control/);
});

test('Interactions author unlimited ordered root actions with retained indexed mutations', () => {
  assert.match(viewerSource, /function prototypeInteractionActionAt\(interaction, actionIndex = 0\)/);
  assert.match(viewerSource, /function mutatePrototypeInteractionAction\([\s\S]*?actionIndex,[\s\S]*?historyLabel,[\s\S]*?mutator/);
  assert.match(viewerSource, /actions\.splice\(index, 1\)/);
  assert.match(viewerSource, /actions\.push\(nextAction\)/);
  assert.match(native('beginPrototypeInteractionAction'), /function beginPrototypeInteractionAction\(nodeId, interactionId, mutationMetadata = null\)/);
  assert.match(native('selectPrototypeInteractionAction'), /function selectPrototypeInteractionAction\(nodeId, interactionId, actionIndex, mutationMetadata = null\)/);
  assert.match(native('movePrototypeInteractionAction'), /function movePrototypeInteractionAction\(nodeId, interactionId, actionIndex, direction, mutationMetadata = null\)/);
  assert.match(native('reorderPrototypeInteractionAction'), /destinationActionIndex,\s*mutationMetadata = null/);
  assert.match(native('removePrototypeInteractionAction'), /function removePrototypeInteractionAction\(nodeId, interactionId, actionIndex, mutationMetadata = null\)/);
  assert.match(interactionMarkup, /aria-label="Create action"/);
  assert.match(interactionMarkup, /aria-label="Ordered actions"/);
  assert.match(interactionMarkup, /data-prototype-interaction-action-select/);
  assert.match(interactionMarkup, /data-prototype-interaction-action-move/);
  assert.match(interactionMarkup, /draggable="true" data-prototype-interaction-action-drag/);
  assert.match(interactionMarkup, /data-prototype-interaction-action-drop-index/);
  assert.match(interactionMarkup, /data-prototype-interaction-action-remove/);
  assert.match(cssSource, /\.prototype-interaction-action-stack/);
  assert.match(cssSource, /\.prototype-interaction-action-drag-handle/);
  assert.match(cssSource, /\.prototype-interaction-action-stack-row\.is-drop-before::before/);
  assert.match(cssSource, /\.prototype-interaction-action-order-controls/);
});

test('Root action drag reuses the ordered mutation, history, persistence, and active-index owner', () => {
  assert.match(viewerSource, /prototypeReorderedActions\(actions, index, destinationIndex\)/);
  assert.match(viewerSource, /mutatePrototypeInteractions\(nodeId, 'reorder prototype actions'/);
  assert.match(viewerSource, /function mutatePrototypeInteractions\([\s\S]*?updateNodeById\(node\.id,[\s\S]*?historyLabel,/);
  assert.match(viewerSource, /function applyMixedAutoLayoutEntries\([\s\S]*?mirrorNodeMutationBatchToRealtime\(documentEntries, previousNodesById\)/);
  assert.match(viewerSource, /persistLocalScene\(\);[\s\S]*?renderInspector\(\);[\s\S]*?renderDesignFlyouts\(\);/);
  assert.match(interactionStackSource, /onCommand\(\{ kind: 'action-reorder', authorityKey: captured\.authorityKey, address: captured\.address, targetIndex \}\)/);
  assert.match(viewerSource, /state\.prototypeInteractionEditor = prototypeInteractionEditorState\(\s*nodeId,\s*interactionId,\s*\{ actionIndex: nextIndex \},?\s*\)/);
  assert.match(interactionStackSource, /onDragEnd[\s\S]*?dragRef\.current = null;[\s\S]*?kind: 'drag-end'/);
});

test('Root action keyboard reorder keeps semantic focus on the moved action after rerender', () => {
  assert.match(interactionMarkup, /aria-label="Edit action 1: None"/);
  assert.match(interactionMarkup, /aria-label="Move action 2 up"/);
  assert.match(interactionMarkup, /aria-label="Move action 1 down"/);
  assert.doesNotMatch(viewerSource, /function restorePrototypeInteractionActionFocus\(/);assert.match(interactionHostSource, /next\.kind === 'action-move'[\s\S]*?scheduleFocus\(token, next\.authorityKey, \(\) => actionFocus\(dialog\.current, address\)\)/);
  assert.match(native('movePrototypeInteractionAction'), /const changed = reorderPrototypeInteractionAction\([\s\S]*?destinationIndex,\s*mutationMetadata,\s*\);\s*return changed;/);
  assert.match(native('reorderPrototypeInteractionAction'), /deferPrototypeInteractionUi\(mutationMetadata,[\s\S]*?\{ preserveOpening: true \}\)/);
  assert.match(interactionMarkup, /prototype-interaction-action-drag-handle[\s\S]*?draggable="true"[\s\S]*?aria-hidden="true"/);
});

test('Ordered playback skips invalid action entries and continues later actions', () => {
  assert.match(viewerSource, /if \(!state\.prototypePlaybackActive \|\| !action \|\| depth > 32\) \{\s*return false;\s*\}/);
  assert.match(viewerSource, /for \(const action of interaction\.actions \|\| \[\]\) \{\s*handled = applyPrototypePlaybackAction\(action, sourceNode\) \|\| handled;\s*\}/);
  assert.match(viewerSource, /return handledVariableAction;/);
});

test('Conditional branches author multiple ordered actions instead of replacing one slot', () => {
  const mutateBranch = native('mutatePrototypeConditionalBranch');
  assert.match(mutateBranch, /const actions = Array\.isArray\(branch\.actions\)[\s\S]*?branch\.actions\.map/);
  assert.match(mutateBranch, /actions\.splice\(nestedIndex, 1\)/);assert.match(mutateBranch, /actions\.push\(next\)/);
  assert.match(native('beginPrototypeConditionalBranchAction'), /function beginPrototypeConditionalBranchAction\(nodeId, interactionId, branchIndex,\s*rootActionIndex = prototypeEditorActionIndex\(nodeId, interactionId\), mutationMetadata = null\)/);
  assert.match(native('beginPrototypeConditionalBranchAction'), /deferPrototypeInteractionUi\(mutationMetadata,[\s\S]*?actionIndex: Number\(rootActionIndex\), conditionalBranchIndex: index, conditionalBranchActionIndex: actionIndex/);
  assert.match(native('movePrototypeConditionalBranchAction'), /branchIndex,\s*actionIndex,\s*direction,\s*mutationMetadata = null,\s*rootActionIndex = prototypeEditorActionIndex\(nodeId, interactionId\)/);
  assert.match(native('removePrototypeConditionalBranchAction'), /branchIndex,\s*actionIndex,\s*mutationMetadata = null,\s*rootActionIndex = prototypeEditorActionIndex\(nodeId, interactionId\)/);
  assert.match(interactionMarkup, /data-prototype-conditional-branch-action="[01]"/);
  assert.deepEqual(interactionSnapshots[8].activeAction.condition.branches.map(branch => branch.actions.length), [7,7]);
  assert.match(viewerSource, /conditionalBranchActionIndex: actionIndex/);
  assert.match(cssSource, /\.prototype-conditional-branch-order-controls/);
});

test('Interaction editor mirrors the live 242px modal and current 32px row cadence', () => {
  assert.match(stateSource, /prototypeInteractionEditor: null/);
  assert.doesNotMatch(stateSource, /prototypeInteractionMenu:/);
  assert.equal(interactionSnapshots[0].layout.width, 242);
  assert.match(interactionMarkup, /role="dialog" aria-label="Interaction" tabindex="-1"/);
  assert.match(interactionHostSource, /row\.getAttribute\('data-prototype-interaction-row'\) === snapshot\.interactionId[\s\S]*?row\.getAttribute\('data-prototype-node-id'\) === snapshot\.sourceId/);
  assert.match(interactionMarkup, /<label>Trigger<\/label>/);
  assert.match(interactionMarkup, /<label>Action<\/label>/);
  assert.match(viewerSource, /\['ON_MEDIA_HIT', 'Video hits'\]/);
  assert.match(viewerSource, /\['ON_MEDIA_END', 'Video ends'\]/);
  assert.match(interactionMarkup, />Time<\/span>[\s\S]*?aria-label="Video hit time"/);
  assert.match(interactionMarkup, /class="prototype-interaction-icon-select" role="combobox" aria-label="Trigger" aria-expanded=/);
  assert.match(interactionMarkup, /role="combobox" aria-label="Action" aria-expanded=/);
  for (const label of ['State','Destination']) assert.match(interactionMarkup, new RegExp(`role="combobox" aria-label="${label}"`));
  assert.match(interactionMarkup, /role="combobox" aria-label="Animation"/);
  assert.match(interactionMarkup, /aria-label="Timestamp to set to"/);
  assert.match(viewerSource, /\{ value: 'SKIP_FORWARD', label: 'Forward', menuLabel: 'Jump forward' \}/);
  assert.match(viewerSource, /\{ value: 'SKIP_BACKWARD', label: 'Backward', menuLabel: 'Jump backward' \}/);
  assert.match(cssSource, /\.prototype-interaction-editor[\s\S]*?width: 242px/);
  assert.match(cssSource, /\.prototype-interaction-editor \{[\s\S]*?padding: 0 0 8px/);
  assert.match(cssSource, /\.prototype-interaction-editor-header[\s\S]*?height: 40px/);
  assert.match(cssSource, /\.prototype-interaction-editor-header[\s\S]*?padding: 0 8px 0 24px/);
  assert.match(cssSource, /\.prototype-interaction-editor-header-actions[\s\S]*?gap: 0/);
  assert.match(cssSource, /\.prototype-interaction-editor-row[\s\S]*?min-height: 32px/);
  assert.match(cssSource, /\.prototype-interaction-editor-row[\s\S]*?grid-template-columns: 64\.65625px minmax\(0, 1fr\)/);
  assert.match(cssSource, /\.prototype-interaction-timestamp-control[\s\S]*?height: 24px/);
  assert.match(cssSource, /\.prototype-interaction-editor-row--action[\s\S]*?min-height: 32px/);
  assert.match(cssSource, /\.prototype-interaction-editor-row--destination[\s\S]*?min-height: 32px/);
  assert.match(cssSource, /\.prototype-interaction-state-row[\s\S]*?min-height: 49px/);
});

test('Navigate-to authoring uses current-page frames and disables the source frame', () => {
  assert.match(viewerSource, /function prototypeTopLevelFrameId\(node\)/);
  assert.match(viewerSource, /function prototypeNavigateDestinationOptions\(sourceNode\)/);
  assert.match(viewerSource, /page\?\.topLevelIds \|\| \[\]/);
  assert.match(viewerSource, /\['FRAME', 'SECTION', 'SYMBOL', 'COMPONENT'\]/);
  assert.match(viewerSource, /disabled: node\.id === sourceFrameId \|\| !nodeEffectivelyVisible\(node\)/);
  assert.match(interactionMarkup, /data-prototype-interaction-menu="destination"/);
  assert.match(interactionMarkup, /prototype-interaction-option-menu--destination/);
  assert.match(cssSource, /\.prototype-interaction-option-menu--destination[\s\S]*?width: 268px/);
});

test('destination and animation commits share retained history and playback fields', () => {
  assert.match(viewerSource, /function setPrototypeInteractionDestination\([\s\S]*?actionIndex = prototypeEditorActionIndex\(nodeId, interactionId\)/);
  assert.match(viewerSource, /'change prototype destination'/);
  assert.match(viewerSource, /destinationId: destination\.id/);
  assert.match(viewerSource, /connectionType: 'INTERNAL_NODE'/);
  assert.match(viewerSource, /transitionType: action\.transitionType \|\| 'INSTANT_TRANSITION'/);
  assert.match(viewerSource, /function setPrototypeInteractionTransition\([\s\S]*?actionIndex = prototypeEditorActionIndex\(nodeId, interactionId\)/);
  assert.match(viewerSource, /\['SCROLL_ANIMATE', 'Animate'\]/);
  assert.match(viewerSource, /function setPrototypeInteractionEasing\([\s\S]*?actionIndex = prototypeEditorActionIndex\(nodeId, interactionId\)/);
  assert.match(viewerSource, /function setPrototypeInteractionDuration\([\s\S]*?actionIndex = prototypeEditorActionIndex\(nodeId, interactionId\)/);
  assert.match(viewerSource, /Math\.round\(Number\.parseFloat\(String\(durationMs \?\? ''\)\) \|\| 0\)/);
  assert.match(renderPrototypeComponent('PrototypeInteractionIcon', { name: 'duration' }), /<svg/);
  assert.match(renderPrototypeComponent('PrototypeInteractionIcon', { name: 'bezier' }), /<svg/);
  assert.match(interactionMarkup, /prototype-interaction-duration-control prototype-interaction-duration-control--easing/);
  assert.match(interactionMarkup, /value="450ms"/);
  assert.match(cssSource, /\.prototype-interaction-easing-function-control[\s\S]*?display:\s*flex/);
  assert.match(viewerSource, /'change prototype easing'/);
  assert.match(viewerSource, /'change prototype duration'/);
  assert.match(interactionMarkup, /data-prototype-interaction-menu="transition"/);
  assert.match(interactionMarkup, /data-prototype-interaction-menu="easing"/);
  assert.match(interactionMarkup, /data-prototype-interaction-duration/);
  assert.match(interactionMarkup, />Animation<\/span>/);
  assert.match(interactionMarkup, />Curve<\/span>/);
  assert.match(interactionMarkup, />Duration<\/span>/);
  assert.match(interactionMarkup, />State<\/span>/);
});

test('Scroll-to Animate owns clipped-frame offsets with an eased camera fallback', () => {
  assert.match(viewerSource, /transition\.type === 'SCROLL_ANIMATE'/);
  assert.match(viewerSource, /function scrollPrototypePlaybackToNode\(destination, action\)/);
  assert.match(viewerSource, /const prototypePlaybackScrollOffsets = new Map\(\)/);
  assert.match(viewerSource, /\['HORIZONTAL', 'VERTICAL', 'BOTH'\][\s\S]*?scrollContainer\.scrollDirection/);
  assert.match(viewerSource, /prototypePlaybackScrollOffsets\.set\(String\(scrollContainer\.id\)/);
  assert.match(viewerSource, /function translatePrototypePlaybackScrolledNode\(node, transform, renderableNodeMap\)/);
  assert.match(viewerSource, /prototypePlaybackScrollTransformForNode\(node, renderableNodeMap\)/);
  assert.match(viewerSource, /nodeClipsChildren\(cursor\) \? childClipRectFromNode\(cursor\) : null/);
  assert.match(viewerSource, /function restartPrototypePlayback\(\)[\s\S]*?resetPrototypePlaybackScrollOffsets\(\)/);
  assert.match(viewerSource, /prototypeEasingProgress\(action, progress\)/);
  assert.match(viewerSource, /window\.requestAnimationFrame\(step\)/);
  assert.match(viewerSource, /scrollPrototypePlaybackToNode\(destination, action\)/);
});

test('Present routes wheel gestures into the deepest authored overflow frame', () => {
  assert.match(viewerSource, /function scrollPrototypePlaybackAtClientPoint\(clientX, clientY, wheelEvent\)/);
  assert.match(viewerSource, /function prototypePlaybackScrollableContainerAtClientPoint/);
  assert.match(viewerSource, /prototypePlaybackScrollContainerDepth/);
  assert.match(viewerSource, /function prototypePlaybackScrollRange/);
  assert.match(viewerSource, /extentUsesStaticGeometry/);
  assert.match(viewerSource, /const viewportAperture = \([\s\S]*?container\.prototypePlaybackDeviceViewport === true[\s\S]*?\|\| container\.prototypePlaybackViewportAperture === true[\s\S]*?\);[\s\S]*?const extentContainerRect = viewportAperture[\s\S]*?\? containerRect[\s\S]*?: clipRectFromNode\(extentContainer\) \|\| containerRect/);
  assert.match(viewerSource, /prototypeScrollRangeFromRects\(\s*extentContainerRect,/);
  assert.match(viewerSource, /container\.originInstanceId[\s\S]*container\.prototypePlaybackInstanceId/);
  assert.match(viewerSource, /materializeSymbolTree\(\s*instanceNode,/);
  assert.match(viewerSource, /translatePrototypePlaybackScrolledNode[\s\S]*nodeEffectivelyVisible/);
  assert.match(viewerSource, /function prototypePlaybackClipOwnerForRect\(node, clipRect, renderableNodeMap\)/);
  assert.match(viewerSource, /prototypePlaybackScrollTransformForNode\(clipOwner, renderableNodeMap\)/);
  assert.match(viewerSource, /prototypeScrollOffsetAfterDelta\(\{/);
  assert.match(viewerSource, /prototypePlaybackManualScrollContainerId/);
  assert.match(viewerSource, /function resetPrototypePlaybackScrollOffsets\(\)/);
  assert.match(viewerSource, /delete el\.prototypePlaybackChrome\.dataset\.prototypePlaybackScrollOffset/);
  assert.match(viewerSource, /delete el\.prototypePlaybackChrome\.dataset\.prototypePlaybackManualScrollOffset/);
  assert.match(viewerSource, /state\.prototypePlaybackActive[\s\S]*!explicitZoomModifier[\s\S]*scrollPrototypePlaybackAtClientPoint/);
  assert.match(viewerSource, /authored overflow frame still owns the gesture at either bound/);
});

test('Present gives Fixed and Sticky branches Figma scroll geometry and stacking', () => {
  assert.match(viewerSource, /scrollBehavior: isSymbolRoot[\s\S]*?targetNode\.scrollBehavior \?\? source\.scrollBehavior/);
  assert.match(viewerSource, /function prototypePlaybackPositionOwnerForContainer\(path, containerIndex\)/);
  assert.match(viewerSource, /normalizedPrototypeScrollDirection\(candidate\) !== 'NONE'/);
  assert.match(viewerSource, /prototypeScrollPositionTranslation\(\{/);
  assert.match(viewerSource, /behavior === 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME'/);
  assert.match(viewerSource, /prototypePlaybackScrollAncestorIds: transform\.scrollAncestorIds/);
  assert.match(viewerSource, /prototypePlaybackFixedContainerIds: transform\.fixedContainerIds/);
  assert.match(viewerSource, /prototypePlaybackPositionedNodes = JSON\.stringify/);
  assert.match(viewerSource, /function comparePrototypePlaybackFixedStack\(left, right\)/);
  assert.match(viewerSource, /comparePrototypePlaybackFixedStack\(left, right\)/);
  assert.match(viewerSource, /function prototypePlaybackAncestorClipRectsForNode\(node, renderableNodeMap\)/);
  assert.match(viewerSource, /prototypePlaybackAncestorClipRectsForNode\(node, renderableNodeMap\)/);
  assert.match(viewerSource, /node\?\.prototypePlaybackScrollTranslated === true[\s\S]*?Array\.isArray\(node\.clipRects\)/);
});

test('Change-to authoring is constrained to sibling variants in one component set', () => {
  assert.match(viewerSource, /function prototypeChangeDestinationContext\(sourceNode\)/);
  assert.match(viewerSource, /isVariantNode\(sourceNode\)[\s\S]*?findMatchingAncestor\(sourceNode\.parentId, isVariantNode\)/);
  assert.match(viewerSource, /isComponentSetNode\(componentSet\) \? \{ componentSet, variant \} : null/);
  assert.match(viewerSource, /function prototypeChangeDestinationOptions\(sourceNode\)/);
  assert.match(viewerSource, /symbolChildIds\(context\.componentSet\.id\)/);
  assert.match(viewerSource, /filter\(\(node\) => node && isVariantNode\(node\)\)/);
  assert.match(viewerSource, /disabled: node\.id === context\.variant\.id \|\| !nodeEffectivelyVisible\(node\)/);
});

test('Change-to destinations retain the SWAP_STATE playback contract and animation row', () => {
  assert.match(viewerSource, /normalized === 'SWAP_STATE'[\s\S]*?!prototypeChangeDestinationOptions\(sourceNode\)\.some/);
  assert.match(viewerSource, /\['NAVIGATE', 'SWAP_STATE', 'SCROLL_TO', 'OVERLAY', 'SWAP'\]\.includes\(actionType\)/);
  assert.match(viewerSource, /prototypeDestinationOptions\(sourceNode, actionType\)/);
  assert.equal(interactionSnapshots[2].activeAction.destination.visible, true);assert.equal(interactionSnapshots[2].activeAction.destination.rowLabel, 'State');
  assert.match(renderPrototypeInteraction(interactionSnapshots[2], { menu: { kind: 'destination', address: interactionSnapshots[2].activeAction.address } }), /prototype-interaction-option-menu--destination/);
  assert.equal(interactionSnapshots[1].activeAction.resetState.visible, true);
});

test('Scroll-to authoring uses the shared nested scroll-destination resolver', () => {
  assert.match(viewerSource, /function prototypeScrollableAncestor\(node\)/);
  assert.match(viewerSource, /normalizedPrototypeScrollDirection\(cursor\) !== 'NONE'/);
  assert.match(viewerSource, /function prototypeScrollDestinationOptions\(sourceNode\)/);
  assert.match(viewerSource, /prototypeScrollDestinationNodes\(\{[\s\S]*?sourceNode,[\s\S]*?getChildrenById: \(id\) => childrenById\.get\(id\) \|\| \[\]/);
  assert.match(viewerSource, /normalized === 'SCROLL_TO'[\s\S]*?!prototypeScrollDestinationOptions\(sourceNode\)\.some/);
  assert.match(viewerSource, /\['NAVIGATE', 'SWAP_STATE', 'SCROLL_TO', 'OVERLAY', 'SWAP'\]\.includes\(actionType\)/);
  const scroll = interactionSnapshots[4];
  assert.equal(scroll.activeAction.type, 'SCROLL_TO');
  assert.equal(scroll.activeAction.transition.type, 'SCROLL_ANIMATE');
  assert.equal(scroll.activeAction.transition.scrollAnimated, true);
  assert.equal(scroll.activeAction.transition.easingControl.visible, true);
  assert.equal(scroll.activeAction.transition.easingControl.label, 'Curve');
  assert.equal(scroll.activeAction.transition.duration.visible, true);
  assert.equal(scroll.activeAction.transition.duration.milliseconds, 450);
  assert.match(renderPrototypeInteraction(scroll), />Curve<[\s\S]*?aria-label="Duration"[\s\S]*?data-prototype-interaction-duration[^>]*value="450ms"/);
});

test('Overlay authoring separates action-relative placement from destination-owned settings', () => {
  assert.match(viewerSource, /\['OVERLAY', 'Open overlay'\]/);
  assert.match(viewerSource, /\['SWAP_OVERLAY', 'Swap overlay'\]/);
  assert.match(viewerSource, /\['CLOSE_OVERLAY', 'Close overlay'\]/);
  for (const token of ['CENTER', 'TOP_LEFT', 'TOP_CENTER', 'TOP_RIGHT', 'BOTTOM_LEFT', 'BOTTOM_CENTER', 'BOTTOM_RIGHT', 'MANUAL']) {
    assert.match(viewerSource, new RegExp(`\\['${token}',`));
  }
  const mutateOverlay = native('mutatePrototypeOverlayDestination');
  assert.match(mutateOverlay, /function mutatePrototypeOverlayDestination\(nodeId, historyLabel, mutator, mutationMetadata = null\)/);
  assert.match(mutateOverlay, /if \(mutationMetadata && !mutationMetadata\.isCurrent\(\)\) return false;/);
  assert.match(mutateOverlay, /nodeEffectivelyLocked\(node\)/);assert.match(mutateOverlay, /prototypeInspectorMutationOptions\(mutationMetadata\)/);
  assert.match(native('setPrototypeOverlayPositionType'), /function setPrototypeOverlayPositionType\(nodeId, positionType, mutationMetadata = null\)/);
  assert.match(native('setPrototypeOverlayCloseOnOutside'), /function setPrototypeOverlayCloseOnOutside\(nodeId, enabled, mutationMetadata = null\)/);
  assert.match(native('setPrototypeOverlayBackgroundEnabled'), /function setPrototypeOverlayBackgroundEnabled\(nodeId, enabled, mutationMetadata = null\)/);
  assert.match(native('setPrototypeOverlayBackgroundColor'), /function setPrototypeOverlayBackgroundColor\(nodeId, colorValue, opacityValue = null, mutationMetadata = null\)/);
  for (const name of ['setPrototypeOverlayPositionType', 'setPrototypeOverlayCloseOnOutside',
    'setPrototypeOverlayBackgroundEnabled', 'setPrototypeOverlayBackgroundColor']) {
    assert.match(native(name), /mutatePrototypeOverlayDestination\([\s\S]*?\},?\)?[,\s]+mutationMetadata\);/);
  }
  assert.match(interactionMarkup, /data-prototype-interaction-menu="overlay-position"/);
  assert.match(interactionMarkup, /aria-label="Close when clicking outside"/);
  assert.match(interactionMarkup, /aria-label="Overlay background color"/);
  assert.doesNotMatch(viewerSource, /data-prototype-overlay-offset=/);
  assert.match(cssSource, /\.prototype-interaction-overlay-toggle-row/);
  assert.match(cssSource, /\.prototype-interaction-overlay-background-row/);
});

test('Legacy overlay authoring mirrors the decoded state-management migration and transition preview', () => {
  assert.match(viewerSource, /function prototypeInteractionUsesLegacyStateManagement\(interaction\)/);
  assert.match(viewerSource, /!Number\.isInteger\(interaction\?\.stateManagementVersion\)/);
  assert.match(
    prototypeConnectionAuthoringSource,
    /stateManagementVersion: 1,[\s\S]*?event: \{ interactionType: 'ON_CLICK' \}/,
  );
  const updateState = native('updatePrototypeInteractionStateManagement');
  assert.match(updateState, /function updatePrototypeInteractionStateManagement\(nodeId, interactionId,\s*mutationMetadata = null\)/);
  assert.match(updateState, /'update prototype state management'/);assert.match(updateState, /stateManagementVersion: 1/);
  assert.match(updateState, /\{ interactionId, inspectorMutationMetadata: mutationMetadata \}/);
  assert.match(updateState, /deferPrototypeInteractionUi\(mutationMetadata,[\s\S]*?\(\) => true,[\s\S]*?\{ preserveOpening: true \}\)/);assert.doesNotMatch(updateState, /stateManagementExpanded/);
  assert.match(interactionMarkup, /data-prototype-transition-preview="PUSH_FROM_RIGHT"/);
  assert.match(interactionMarkup, />Old state management in use\.<\/span>/);
  assert.match(interactionMarkup, /href="https:\/\/help\.figma\.com\/hc\/articles\/14397859494295"/);
  assert.match(interactionMarkup, /data-prototype-interaction-state-update="">Update<\/button>/);
  assert.match(cssSource, /\.prototype-interaction-transition-preview[\s\S]*?width: 212px[\s\S]*?height: 96px/);
  assert.match(cssSource, /\.prototype-interaction-transition-preview-frame[\s\S]*?width: 54px[\s\S]*?height: 60px/);
  assert.match(cssSource, /\.prototype-interaction-legacy-state-panel[\s\S]*?min-height: 97px/);
});

test('Overlay playback owns an ordered stack, translated scene nodes, backdrops, and outside-close blocking', () => {
  assert.match(stateSource, /prototypePlaybackOverlays: \[\]/);
  assert.match(viewerSource, /function prototypePlaybackOverlayStack\(\)/);
  assert.match(viewerSource, /function prototypePlaybackOverlayPlacement\(entry\)/);
  assert.match(viewerSource, /function translatePrototypePlaybackOverlayNode\(node, entry, overlayIndex\)/);
  assert.match(viewerSource, /function prototypePlaybackOverlayBackdropNode\(entry, overlayIndex\)/);
  assert.match(viewerSource, /fixedPosition: swappedPlacement[\s\S]*?x: swappedPlacement\.x, y: swappedPlacement\.y/);
  assert.match(viewerSource, /fixedPosition: entry\.fixedPosition/);
  assert.match(viewerSource, /function openPrototypePlaybackOverlay\(destination, action, sourceNode, options = \{\}\)/);
  assert.match(viewerSource, /options\.swap === true && overlays\.length/);
  assert.match(viewerSource, /function closePrototypePlaybackOverlay\(\)/);
  assert.match(viewerSource, /navigationType === 'OVERLAY'/);
  assert.match(viewerSource, /navigationType === 'SWAP'/);
  assert.match(viewerSource, /connectionType === 'CLOSE'/);
  assert.match(viewerSource, /prototypeOverlayContainsPoint\(overlayRect, point\)/);
  assert.match(viewerSource, /topOverlay\.settings\?\.closeOnClickOutside/);
  assert.match(viewerSource, /function prototypePlaybackOverlayTransitionSceneReady\(entry, contentRevision\)/);
  assert.match(viewerSource, /releasePrototypePlaybackOverlayTransitionWhenReady\(entry, documentContentRevision\)/);
  assert.match(viewerSource, /--prototype-overlay-move-from-left:\$\{moveFromLeft\}px/);
  assert.match(cssSource, /translateX\(var\(--prototype-overlay-move-from-left, -100%\)\)/);
});

test('Atomic Scroll menus preserve native capability decisions while native setters own history and persistence', () => {
  assert.match(native('mutatePrototypeScrollField'), /updateNodeById\([\s\S]*?historyLabel,[\s\S]*?persistLocalScene\(\);[\s\S]*?renderInspector\(\);/);
  assert.match(native('setPrototypeScrollDirection'), /'change prototype overflow', 'scrollDirection'/);
  assert.match(native('setPrototypeScrollDirection'), /if \(!prototypeNodeCanOwnOverflow\(node\)\) \{\s*return false;\s*\}/);
  assert.match(native('setPrototypeScrollBehavior'), /'change prototype scroll position', 'scrollBehavior'/);
  const page = { id: 'page' }, parent = { id: 'parent', pageId: page.id, parentId: page.id, type: 'FRAME', width: 100, height: 100 };
  const child = { id: 'child', pageId: page.id, parentId: parent.id, type: 'FRAME', width: 20, height: 20, scrollDirection: 'VERTICAL', scrollBehavior: 'STICKY' };
  const snapshot = projectPrototypeFixture({ page, node: child, nodes: [parent, child] });
  assert.equal(snapshot.node.positionValue, 'STICKY_SCROLLS');
  assert.equal(snapshot.node.overflowVisible, true);
  assert.equal(snapshot.node.overflowEnabled, false);
  assert.equal(snapshot.node.overflowValue, 'NONE');
  assert.deepEqual(snapshot.node.overflowOptions.map(option => option.disabled), [false, true, true, true]);
  assert.equal(snapshot.node.positionOptions.find(option => option.value === 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME').disabled, false);
  const markup = renderPrototypeSnapshot(snapshot, { menu: 'position' });
  assert.match(markup, /data-prototype-scroll-option="position"/);
  assert.match(markup, /Sticky \(stop at top edge\)/);
  const overflowButton = markup.match(/<button[^>]*aria-label="Overflow"[^>]*>/)?.[0];
  assert.ok(overflowButton);
  assert.match(overflowButton, /disabled=""/);
  assert.doesNotMatch(overflowButton, /aria-controls|data-prototype-scroll-menu/);
  const choices = [], options = prototypeTestUi.InspectorPrototypeOptionMenu({ menu: 'position', options: snapshot.node.positionOptions, value: snapshot.node.positionValue, menuRef: null,
    choose: (menu, value) => choices.push({ menu, value }), keydown: noop });
  elementWith(options, 'data-prototype-scroll-value', 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME').props.onClick();
  assert.deepEqual(choices, [{ menu: 'position', value: 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME' }]);
  assert.match(cssSource, /\.prototype-scroll-row > button\[role="combobox"\] > svg[\s\S]*?width:\s*24px[\s\S]*?pointer-events:\s*none/);
  assert.match(cssSource, /\.prototype-scroll-option-menu[\s\S]*?border-radius:\s*13px[\s\S]*?background:\s*var\(--ui-surface, #1e1e1e\)/);
  assert.match(cssSource, /\.prototype-scroll-option-menu--position[\s\S]*?width:\s*195px/);
  assert.match(cssSource, /\.prototype-scroll-option-menu button[\s\S]*?height:\s*24px[\s\S]*?grid-template-columns:\s*16px minmax\(0, 1fr\)/);
});
