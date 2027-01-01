import { projectPrototypeInteractionFixture, renderPrototypeInteraction, prototypeInteractionActionFixture } from './prototype-react-render-test-support.mjs';
import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeActionResetsScrollPosition,
  prototypeActionWithResetScrollPosition,
  prototypeResetScrollPositionAuthoringAvailable,
  prototypeResetScrollPositionAvailable,
  resetPrototypeScrollOffsetsForContainers,
} from './prototype-state-management.js';
import {
  createPrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const fixtureUrl = new URL(
  '../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json',
  import.meta.url,
);
const viewerSourceUrl = new URL('../viewer-app.js', import.meta.url);

async function fixture() {
  const manifest = JSON.parse(await readFile(fixtureUrl, 'utf8'));
  return new Map(manifest.nodes.map((node) => [String(node.id), node]));
}

test('Community current-state navigation defaults to Figma Reset scroll position', { skip: !hasFixture(new URL('../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const nodeById = await fixture();
  const source = nodeById.get('94:1499');
  const interaction = source?.prototypeInteractions?.[0];
  const action = interaction?.actions?.[0];
  const destination = nodeById.get(action?.destinationId);
  const returningSource = nodeById.get('94:1891');
  const returningAction = returningSource?.prototypeInteractions?.[0]?.actions?.[0];
  const horizontalContainer = nodeById.get('94:1607');

  assert.deepEqual({
    source: source?.name,
    sourceId: source?.id,
    interactionId: interaction?.id,
    stateManagementVersion: interaction?.stateManagementVersion,
    destinationId: action?.destinationId,
    destination: destination?.name,
    navigationType: action?.navigationType,
    preserveScroll: action?.preserveScroll,
    returnDestinationId: returningAction?.destinationId,
    returnStateManagementVersion:
      returningSource?.prototypeInteractions?.[0]?.stateManagementVersion,
    scrollContainerId: horizontalContainer?.id,
    scrollDirection: horizontalContainer?.scrollDirection,
  }, {
    source: 'Card',
    sourceId: '94:1499',
    interactionId: '51:1695',
    stateManagementVersion: 1,
    destinationId: '94:1872',
    destination: 'Full view',
    navigationType: 'NAVIGATE',
    preserveScroll: undefined,
    returnDestinationId: '94:1498',
    returnStateManagementVersion: 1,
    scrollContainerId: '94:1607',
    scrollDirection: 'HORIZONTAL',
  });
  assert.equal(prototypeResetScrollPositionAvailable(action), true);
  assert.equal(prototypeActionResetsScrollPosition(action), true);
  assert.equal(prototypeActionResetsScrollPosition(returningAction), true);
});

test('Reset scroll authoring stores the inverse preserve flag without mutating decoded data', { skip: !hasFixture(new URL('../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const nodeById = await fixture();
  const decodedAction = nodeById.get('94:1499').prototypeInteractions[0].actions[0];
  const before = structuredClone(decodedAction);

  const preserve = prototypeActionWithResetScrollPosition(decodedAction, false);
  assert.equal(preserve.preserveScroll, true);
  assert.equal(prototypeActionResetsScrollPosition(preserve), false);
  assert.deepEqual(decodedAction, before);

  const reset = prototypeActionWithResetScrollPosition(preserve, true);
  assert.equal(reset.preserveScroll, false);
  assert.equal(prototypeActionResetsScrollPosition(reset), true);
  assert.deepEqual(JSON.parse(JSON.stringify(reset)), reset);

  const unsupported = { navigationType: 'SCROLL_TO' };
  assert.equal(prototypeResetScrollPositionAvailable(unsupported), false);
  assert.equal(
    prototypeActionWithResetScrollPosition(unsupported, true),
    unsupported,
  );
});

test('legacy Change-to state authoring omits the unrelated reset-scroll row', () => {
  const swapState = { navigationType: 'SWAP_STATE', preserveScroll: false };
  const navigate = { navigationType: 'NAVIGATE', preserveScroll: false };

  assert.equal(prototypeResetScrollPositionAvailable(swapState), true);
  assert.equal(prototypeResetScrollPositionAuthoringAvailable(swapState, {
    legacyStateManagement: true,
  }), false);
  assert.equal(prototypeResetScrollPositionAuthoringAvailable(swapState, {
    legacyStateManagement: false,
  }), true);
  assert.equal(prototypeResetScrollPositionAuthoringAvailable(navigate, {
    legacyStateManagement: true,
  }), true);
});

test('frame-scoped reset clears direct and matching shared offsets before reload', () => {
  const directOffsets = new Map([
    ['94:1607', { x: -120, y: 0 }],
    ['another-frame-scroll', { x: -40, y: 0 }],
  ]);
  const sharedOffsets = new Map([
    ['Login/Banners[0]', { x: -120, y: 0 }],
    ['Another/Banners[0]', { x: -40, y: 0 }],
  ]);
  const cleared = resetPrototypeScrollOffsetsForContainers({
    directOffsets,
    sharedOffsets,
    containers: [{ id: '94:1607' }],
    getStateKey: () => 'Login/Banners[0]',
  });

  assert.deepEqual(cleared, { direct: 1, shared: 1 });
  assert.deepEqual(Array.from(directOffsets.entries()), [
    ['another-frame-scroll', { x: -40, y: 0 }],
  ]);
  assert.deepEqual(Array.from(sharedOffsets.entries()), [
    ['Another/Banners[0]', { x: -40, y: 0 }],
  ]);

  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '94:1498',
      prototypePlaybackFrameId: '94:1498',
      prototypePlaybackHistory: ['94:1498', '94:1872', '94:1498'],
      prototypePlaybackSwaps: new Map(),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: directOffsets,
    sharedScrollOffsets: sharedOffsets,
    mediaRuntimeState: new Map(),
  });
  assert.deepEqual(snapshot.scrollOffsets, [
    ['another-frame-scroll', { x: -40, y: 0 }],
  ]);
  assert.deepEqual(snapshot.sharedScrollOffsets, [
    ['Another/Banners[0]', { x: -40, y: 0 }],
  ]);
});

test('Inspector, navigation, history, reload, and Restart share the reset-scroll flag', async () => {
  const viewerSource = await readFile(viewerSourceUrl, 'utf8');

  assert.match(
    viewerSource,
    /function setPrototypeInteractionResetScrollPosition\([\s\S]*?'change prototype reset scroll position'[\s\S]*?prototypeActionWithResetScrollPosition\(action, enabled\)/,
  );
  for (const enabled of [true, false]) {
    const action = prototypeActionWithResetScrollPosition(prototypeInteractionActionFixture('NAVIGATE'), enabled);
    const snapshot = projectPrototypeInteractionFixture({ actions: [action] });
    assert.equal(snapshot.activeAction.resetState.resetScroll, enabled);
    const html = renderPrototypeInteraction(snapshot, { stateExpanded: true });
    const checkbox = html.match(/<input[^>]*aria-label="Reset scroll position"[^>]*data-prototype-interaction-reset-scroll-position[^>]*>/);
    assert.ok(checkbox);
    assert.equal(checkbox[0].includes('checked=""'), enabled);
  }
  const commands = await readFile(new URL('./inspector-prototype-interaction-native-commands.js', import.meta.url), 'utf8');
  assert.match(commands, /'reset-scroll-position': 'setPrototypeInteractionResetScrollPosition'/);
  assert.match(
    viewerSource,
    /function resetPrototypePlaybackFrameScrollOffsets\(frame\)[\s\S]*?resetPrototypeScrollOffsetsForContainers\([\s\S]*?prototypePlaybackScrollStateKey/,
  );
  assert.match(
    viewerSource,
    /navigatePrototypePlaybackToFrame\(navigationFrame, \{[\s\S]*?resetScrollPosition: prototypeActionResetsScrollPosition\(action\)/,
  );
  assert.match(
    viewerSource,
    /function navigatePrototypePlaybackToFrame\(frame, options = \{\}\)[\s\S]*?options\.resetScrollPosition === true[\s\S]*?resetPrototypePlaybackFrameScrollOffsets\(frame\)/,
  );
  assert.match(
    viewerSource,
    /function mutatePrototypeInteractions\([\s\S]*?pushLocalHistorySnapshot\([\s\S]*?persistLocalScene\(\)/,
  );
  const host = await readFile(new URL('../src/features/inspector-prototype/InteractionHost.tsx', import.meta.url), 'utf8');
  assert.match(host, /const outside = [\s\S]*?if \(dialog\.current\?\.contains\(target\)\) return;[\s\S]*?data-prototype-interaction-edit[\s\S]*?reason: 'outside'/);
  assert.match(
    viewerSource,
    /function restartPrototypePlayback\(\)[\s\S]*?resetPrototypePlaybackScrollOffsets\(\)/,
  );
});
