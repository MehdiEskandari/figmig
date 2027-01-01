import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { prototypePageWithDeviceValue } from './prototype-device-settings.js';
import { projectPrototypeFixture, renderPrototypeComponent, renderPrototypeSnapshot, projectPrototypeInteractionFixture, prototypeInteractionActionFixture, renderPrototypeInteraction } from './prototype-react-render-test-support.mjs';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const stateSource = fs.readFileSync(new URL('../state/create-state.js', import.meta.url), 'utf8');
const cssSource = fs.readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');
const iconSource = fs.readFileSync(new URL('./figma-icon-markup.js', import.meta.url), 'utf8');
const native = name => viewerFunctionSource(viewerSource, name);
const noop = () => {};
const interaction = projectPrototypeInteractionFixture({actions:[prototypeInteractionActionFixture('NAVIGATE')]});
const interactionMarkup = ['trigger','action'].map(kind => renderPrototypeInteraction(interaction,{menu:{kind,address:kind==='trigger'?null:interaction.activeAction.address}})).join('\n');
const menuSource = fs.readFileSync(new URL('../src/components/molecules/PrototypeInteractionMenu.tsx', import.meta.url), 'utf8');

test('Atomic Flow starting point controls and description dialog retain the native mutation owners', () => {
  const page = { id: 'page' }, node = { id: 'frame', pageId: page.id, parentId: page.id, type: 'FRAME', name: 'Screen', prototypeStartingPoint: { name: 'Authored flow', description: 'Authored description' } };
  const snapshot = projectPrototypeFixture({ page, node, nodes: [node] });
  const markup = renderPrototypeSnapshot(snapshot);
  const description = renderPrototypeComponent('InspectorPrototypeDescription', { start: snapshot.startingPoint, placement: {}, dialogRef: null, contentRef: null, current: () => true, update: noop, finish: noop, composition: noop });
  for (const label of ['Copy flow link', 'Remove flow starting point', 'Edit flow title', 'Flow starting point', 'Edit flow description']) assert.match(markup, new RegExp(label));
  for (const label of ['Enter a description for your starting point', 'Bold', 'Bulleted list', 'Ordered list', 'Link']) assert.match(description, new RegExp(label));
  assert.match(description, /role="dialog"[^>]*aria-label="Description"/);
  assert.match(description, /contentEditable="true"|contenteditable="true"/);
  assert.match(description, /aria-label="Flow description"[^>]*aria-multiline="true"/);
  assert.match(description, /data-prototype-flow-description-close/);
  assert.match(renderPrototypeSnapshot(snapshot, { titleEditing: true, titleDraft: 'Private draft' }), /data-prototype-flow-title-input="frame"/);
  assert.match(native('renamePrototypeFlowStartingPoint'), /historyLabel: 'rename prototype flow starting point'/);
  assert.match(native('movePrototypeFlowStartingPoint'), /pushDocumentNodeChangesHistorySnapshot\('move prototype flow starting point'/);
  assert.match(native('movePrototypeFlowStartingPoint'), /applyMixedAutoLayoutEntries\(/);
  assert.match(native('setPrototypeFlowDescription'), /historyLabel: 'edit prototype flow description'/);
  assert.match(native('setPrototypeFlowDescription'), /sanitizePrototypeFlowDescriptionMarkup\(rawHtml\)/);
  for (const field of ['prototypeFlowTitleEditing', 'prototypeFlowDestinationMenuOpen', 'prototypeFlowDescriptionEditor']) assert.doesNotMatch(stateSource, new RegExp(`${field}:`));
  assert.match(cssSource, /\.prototype-flow-starting-point-fields[\s\S]*?grid-template-columns: 88px minmax\(0, 1fr\) 24px/);
});

test('Trigger and Action menus preserve Figma grouping, wording, and contextual disabled states', () => {
  assert.match(viewerSource, /\['NONE', 'None'\]/);
  for (const [type, label] of [
    ['ON_CLICK', 'Click'],
    ['DRAG', 'Drag'],
    ['ON_HOVER', 'Hover'],
    ['ON_PRESS', 'Press'],
    ['ON_KEY_DOWN', 'Key'],
    ['AFTER_TIMEOUT', 'Delay'],
    ['ON_MEDIA_HIT', 'Video hits'],
    ['ON_MEDIA_END', 'Video ends'],
  ]) {
    assert.match(viewerSource, new RegExp(`\\['${type}', '${label}'\\]`));
  }
  for (const [type, label] of [
    ['ON_CLICK', 'On click'],
    ['DRAG', 'On drag'],
    ['ON_HOVER', 'While hovering'],
    ['ON_PRESS', 'While pressing'],
    ['ON_KEY_DOWN', 'Key/Gamepad'],
    ['AFTER_TIMEOUT', 'After delay'],
    ['ON_MEDIA_HIT', 'When video hits'],
    ['ON_MEDIA_END', 'When video ends'],
  ]) {
    assert.match(viewerSource, new RegExp(`\\['${type}', '${label}'\\]`));
  }
  assert.match(viewerSource, /label: prototypeTriggerEditorLabelForType\(value\)/);
  assert.equal(interaction.trigger.label, 'On click');assert.equal(interaction.activeAction.label, 'Navigate to');
  assert.match(
    viewerSource,
    /!prototypeTriggerCanAssign\([\s\S]*?editingInteractionId: activeInteractionId,[\s\S]*?sourceIsVideo,[\s\S]*?\) \? \{ disabled: true \}/,
  );
  assert.match(viewerSource, /value === 'SWAP_STATE' && !changeToEnabled \? \{ disabled: true \}/);
  assert.match(viewerSource, /groups\.flatMap\(\(group, groupIndex\) =>/);
  assert.match(viewerSource, /groupIndex > 0 && options\.length \? \[\{ divider: true \}\]/);
});

test('Trigger and Action menus own the current live icon vectors and UI3 panel geometry', () => {
  for (const icon of [
    'prototypeTriggerNone',
    'prototypeTriggerClick',
    'prototypeTriggerDrag',
    'prototypeTriggerHover',
    'prototypeTriggerPress',
    'prototypeTriggerKey',
    'prototypeTriggerMouseEnter',
    'prototypeTriggerMouseLeave',
    'prototypeTriggerMouseDown',
    'prototypeTriggerMouseUp',
    'prototypeTriggerDelay',
    'prototypeTriggerVideoHits',
    'prototypeTriggerVideoEnds',
  ]) {
    assert.match(iconSource, new RegExp(`${icon}: '<svg width="24" height="24"`));
    assert.match(viewerSource, new RegExp(`'${icon}'`));
  }
  assert.match(iconSource, /prototypeTriggerClick:[\s\S]*?M9\.321 5\.532/);
  assert.match(iconSource, /prototypeTriggerDrag:[\s\S]*?M17 9\.5/);
  assert.match(iconSource, /prototypeTriggerVideoHits:[\s\S]*?M13\.646 5\.146/);
  assert.match(iconSource, /prototypeTriggerVideoEnds:[\s\S]*?M16 7h1v10h-1/);
  for (const icon of [
    'prototypeActionNavigate',
    'prototypeChangeTo',
    'prototypeActionBack',
    'prototypeActionScrollTo',
    'prototypeActionOpenLink',
    'prototypeActionSetVariable',
    'prototypeActionSetVariableMode',
    'prototypeActionConditional',
    'prototypeActionOpenOverlay',
    'prototypeActionSwapOverlay',
    'prototypeActionCloseOverlay',
    'prototypeActionPlayPause',
    'prototypeActionMuteUnmute',
    'prototypeActionSetTime',
    'prototypeActionJumpTime',
  ]) {
    assert.match(iconSource, new RegExp(`${icon}: '<svg width="24" height="24"`));
    assert.match(viewerSource, new RegExp(`'${icon}'`));
  }
  assert.match(iconSource, /prototypeActionNavigate:[\s\S]*?M13\.146 7\.146/);
  assert.match(iconSource, /prototypeActionOpenOverlay:[\s\S]*?M15 7H8/);
  assert.match(iconSource, /prototypeActionJumpTime:[\s\S]*?M12 7h-1v10h1/);
  for (const kind of ['trigger','action']) assert.match(interactionMarkup, new RegExp(`class="prototype-interaction-icon-option prototype-interaction-${kind}-option"`));
  assert.match(interactionMarkup, /prototype-interaction-icon-option-check/);
  assert.match(interactionMarkup, /prototype-interaction-icon-option-icon/);
  assert.match(interactionMarkup, /class="prototype-interaction-icon-select"/);
  assert.equal(interaction.trigger.icon, 'prototypeTriggerClick');assert.match(interactionMarkup, /M9\.321 5\.532/);
  assert.equal(interaction.activeAction.icon, 'prototypeActionNavigate');assert.match(interactionMarkup, /M13\.146 7\.146/);
  assert.match(cssSource, /\.prototype-interaction-editor \{[\s\S]*?border-radius: 13px/);
  assert.match(cssSource, /\.prototype-interaction-summary \{[^}]*border: 1px solid var\(--ui-border, #444444\);[^}]*border-radius: 5px/);
  assert.match(cssSource, /\.prototype-interaction-row\.is-active:not\(:hover\) \{[\s\S]*?background: transparent/);
  assert.match(cssSource, /\.prototype-interaction-editor-header \+ \.prototype-interaction-editor-row \{[\s\S]*?margin-top: 8px/);
  assert.match(cssSource, /\.prototype-interaction-editor-header > span \{[\s\S]*?translateY\(0\.5px\)/);
  assert.match(cssSource, /\.prototype-interaction-editor-header button svg \{[\s\S]*?width: 22px/);
  assert.match(cssSource, /\.prototype-interaction-editor-row > button\[role="combobox"\],[^{]*\{[^}]*font-weight: 450/);
  assert.match(cssSource, /\.prototype-interaction-editor-row > button\[data-prototype-interaction-menu="media-target"\] > svg \{[^}]*color: rgba\(var\(--ui-neutral-channel, 255, 255, 255\), 0\.4\)/);
  assert.match(cssSource, /\.prototype-interaction-editor-row--action \{[\s\S]*?margin-top: 17px/);
  assert.match(cssSource, /\.prototype-interaction-option-menu--trigger \{[\s\S]*?right: 6px;[\s\S]*?width: 156px;[\s\S]*?max-height: 388px/);
  assert.match(cssSource, /\.prototype-interaction-option-menu--action \{[\s\S]*?top: -64px;[\s\S]*?right: -39px;[\s\S]*?width: 200px;[\s\S]*?max-height: min\(490px/);
  assert.match(interactionMarkup, /data-prototype-interaction-option-scroll="up"[\s\S]*?data-prototype-interaction-option-scroll="down"/);
  assert.match(menuSource, /element\.dataset\.prototypeInteractionOptionMenuScroll = max <= 1 \? 'none'[\s\S]*?'start'[\s\S]*?'end'[\s\S]*?'middle'/);
  assert.match(menuSource, /menuRef\.current\?\.scrollBy\(\{ top: direction === 'up' \? -96 : 96, behavior: 'smooth' \}\)/);
  assert.match(cssSource, /\.prototype-interaction-option-scroll-arrow \{[\s\S]*?position: absolute;[\s\S]*?height: 24px/);
  assert.match(cssSource, /\.prototype-interaction-option-divider \{[\s\S]*?margin: 7px 0/);
  assert.match(cssSource, /\.prototype-interaction-option-menu \.prototype-interaction-icon-option \{[\s\S]*?grid-template-columns: 16px minmax\(0, 1fr\);[\s\S]*?padding: 0 32px 0 12px/);
  assert.match(cssSource, /\.prototype-interaction-icon-select-leading \{[\s\S]*?width: 24px;[\s\S]*?margin-left: -8px/);
  assert.match(cssSource, /\.prototype-interaction-overlay-state \{[\s\S]*?min-height: 32px/);
  assert.match(interactionMarkup, /prototype-interaction-overlay-state-caret[\s\S]*?<svg[\s\S]*?prototype-interaction-overlay-state-label">State/);
  assert.match(cssSource, /\.prototype-interaction-overlay-state-label \{[^}]*color: rgba\(var\(--ui-neutral-channel, 255, 255, 255\), 0\.7\)/);
  assert.match(cssSource, /\.prototype-interaction-overlay-state \+ \.prototype-interaction-legacy-state-panel \{[\s\S]*?margin-top: 8px/);
});

test('matching interactions use the exact Figma header control and one batch mutation lifecycle', () => {
  assert.match(
    iconSource,
    /prototypeSelectMatchingInteractions:[\s\S]*?M12 18a6 6 0 1 0 0-12[\s\S]*?m1-4a1 1 0 1 1-2 0/,
  );
  assert.equal(interaction.matching.label, 'Select 2 matching interactions');
  assert.match(interactionMarkup, /aria-label="Select 2 matching interactions"[\s\S]*?data-prototype-interaction-select-matching=""[\s\S]*?M12 18a6 6 0 1 0 0-12/);
  const selectMatching = native('selectPrototypeMatchingInteractions');
  assert.match(selectMatching, /function selectPrototypeMatchingInteractions\(mutationMetadata = null\)/);
  assert.match(selectMatching, /deferPrototypeInteractionUi\(mutationMetadata, \(\) => \{[\s\S]*?setDocumentCommandSelection\([\s\S]*?scroll: false,[\s\S]*?center: false/);
  assert.match(selectMatching, /matchingTargets: targets\.map\(\(target\) => \(\{ \.\.\.target \}\)\)/);
  assert.match(viewerSource, /prototypeMatchingInteractions: true/);
  assert.match(stateSource, /prototypeMatchingInteractionSelection: null/);
  assert.match(viewerSource, /options\?\.prototypeMatchingInteractions !== true[\s\S]*?state\.prototypeMatchingInteractionSelection = null/);
  assert.match(viewerSource, /state\.prototypeMatchingInteractionSelection = \{[\s\S]*?targets: targets\.map/);
  assert.match(viewerSource, /function selectedDocumentUsesPrototypeInteractionPeerChrome\([\s\S]*?prototypeInteractionById\([\s\S]*?targetIds\.has\(nodeId\)/);
  assert.match(viewerSource, /kind: prototypeInteractionPeerChrome\s*\? 'selected-prototype-interaction'\s*: \(peerChrome \? 'selected-peer' : 'selected-member'\)/);
  assert.match(viewerSource, /prototypeInteractionPeerChrome[\s\S]*?\? ''[\s\S]*?: selectedDocumentPeerSelectionSizeText/);
  assert.match(viewerSource, /entry\.kind === 'selected-prototype-interaction'[\s\S]*?CONST\.FIGMA_COMPONENT_CHROME_COLOR[\s\S]*?ctx\.setLineDash\(\[1, 2\]\)/);
  assert.match(viewerSource, /flashToolHint\(`Selected \$\{targets\.length\} matching interactions`, 1800\)/);
  assert.match(native('prototypeInteractionMutationTargets'), /editor\.matchingTargets\.length < 2/);
  assert.match(native('mutatePrototypeInteractions'), /history: !historyCaptured,[\s\S]*?historyCaptured = true/);
  assert.match(native('mutatePrototypeInteractionAction'), /mutatePrototypeInteractions\(nodeId, historyLabel,[\s\S]*?\{ interactionId, inspectorMutationMetadata: mutationMetadata \}\)/);
});

test('retained Interaction State controls and Atomic Video, Fixed, and Device controls consume their native contracts', () => {
  assert.equal(interaction.activeAction.resetState.canExpand, true);assert.match(interactionMarkup, /data-prototype-interaction-state-toggle/);
  assert.equal(interaction.activeAction.resetState.videoControl.visible, true);assert.equal(interaction.activeAction.resetState.legacy, false);
  assert.match(renderPrototypeInteraction(interaction,{stateExpanded:true}), /aria-label="Reset video states"/);
  const page = { id: 'page' }, parent = { id: 'parent', pageId: page.id, parentId: page.id, type: 'FRAME', width: 100, height: 100 };
  const nested = { id: 'video', pageId: page.id, parentId: parent.id, type: 'RECTANGLE', width: 20, height: 20, fills: [{ type: 'VIDEO' }] };
  const snapshot = projectPrototypeFixture({ page, node: nested, nodes: [parent, nested] });
  const markup = renderPrototypeSnapshot(snapshot);
  assert.match(markup, /aria-label="Loop"[^>]*data-prototype-video-loop/);
  assert.match(markup, /aria-label="Sound"[^>]*data-prototype-video-sound/);
  assert.equal(snapshot.node.positionOptions.find(option => option.value === 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME').disabled, false);
  const deep = { ...nested, id: 'deep', parentId: nested.id };
  const deepSnapshot = projectPrototypeFixture({ page, node: deep, nodes: [parent, nested, deep] });
  assert.equal(deepSnapshot.node.positionOptions.find(option => option.value === 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME').disabled, true);
  assert.match(native('createNativeInspectorPrototype'), /command\.field === 'sound' \? 'muted' : command\.field/);
  assert.match(native('createNativeInspectorPrototype'), /command\.field === 'sound' \? !command\.value : command\.value/);
  const device = projectPrototypeFixture({ page: prototypePageWithDeviceValue(page, 'Android Large') });
  const menu = renderPrototypeComponent('InspectorPrototypeDeviceMenu', { menu: 'device', settings: device.settings, placement: {}, menuRef: null, choose: noop, keydown: noop });
  const active = menu.match(/<button[^>]*aria-selected="true"[^>]*data-prototype-device-value="Android Large"[^>]*>/)?.[0];
  assert.ok(active);
  assert.match(active, /tabindex="0"/);
  assert.equal((menu.match(/role="option"/g) || []).length, 57);
  assert.match(cssSource, /max-height: calc\(100vh - 129px\)/);
  assert.match(cssSource, /max-height: min\(766px, calc\(100vh - 145px\)\)/);
});
