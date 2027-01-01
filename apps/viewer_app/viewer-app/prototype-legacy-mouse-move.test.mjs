import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  LEGACY_MOUSE_MOVE_INSIDE_EVENT,
  LEGACY_MOUSE_MOVE_OUTSIDE_EVENT,
  prototypeLegacyMouseMoveOutsideSources,
  prototypeNodeOwnsLegacyMouseMove,
} from './prototype-legacy-mouse-move.js';
import {
  prototypeInteractionOwnerId,
  prototypeInteractionsForEvent,
} from './prototype-playback-utils.js';
import {
  createPrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const fixture = JSON.parse(fs.readFileSync(
  new URL('./prototype-legacy-mouse-move.fixture.json', import.meta.url),
  'utf8',
));
const nodeById = new Map(
  fixture.nodes.map((node) => [String(node.id), node]),
);

test('registered archive preserves the exact legacy inside and outside enums', () => {
  const baseline = nodeById.get('1:470');
  const hovered = nodeById.get('1:476');
  const instance = nodeById.get('1:705');
  const inside = prototypeInteractionsForEvent(instance, LEGACY_MOUSE_MOVE_INSIDE_EVENT)[0];
  const outside = prototypeInteractionsForEvent(hovered, LEGACY_MOUSE_MOVE_OUTSIDE_EVENT)[0];

  assert.deepEqual({
    archiveJobId: fixture.source.archiveJobId,
    archiveManifest: fixture.source.archiveManifest,
    registeredManifestCount: fixture.source.registeredManifestCount,
    mouseInRecordCount: fixture.source.mouseInRecordCount,
    mouseOutRecordCount: fixture.source.mouseOutRecordCount,
    instance: [instance.id, instance.symbolId, instance.width, instance.height],
    inside: [inside?.event?.interactionType, inside?.actions?.[0]?.destinationId],
    outside: [outside?.event?.interactionType, outside?.actions?.[0]?.destinationId],
    outsideCoexistence: hovered.prototypeInteractions.map(
      (interaction) => interaction.event.interactionType,
    ),
  }, {
    archiveJobId: '30e2eb6936be4fc99413837db6a934d2',
    archiveManifest: 'manifest.json',
    registeredManifestCount: 55,
    mouseInRecordCount: 294,
    mouseOutRecordCount: 515,
    instance: ['1:705', baseline.id, 16, 16],
    inside: ['MOUSE_IN', hovered.id],
    outside: ['MOUSE_OUT', baseline.id],
    outsideCoexistence: ['MOUSE_OUT', 'ON_CLICK'],
  });
});

test('legacy outside selection fires every move outside and deduplicates materialized owners', () => {
  const hovered = {
    ...nodeById.get('1:476'),
    id: 'hovered-master',
    x: 10,
    y: 10,
    width: 20,
    height: 20,
  };
  const materialized = {
    ...hovered,
    id: 'virtual:checkbox:hovered',
    prototypePlaybackInstanceId: 'checkbox-instance',
  };
  const duplicate = {
    ...materialized,
    id: 'virtual:checkbox:hovered-child',
  };
  const another = {
    ...hovered,
    id: 'another-instance',
    x: 40,
  };

  assert.equal(
    prototypeNodeOwnsLegacyMouseMove(
      materialized,
      LEGACY_MOUSE_MOVE_OUTSIDE_EVENT,
    ),
    true,
  );
  assert.deepEqual(
    prototypeLegacyMouseMoveOutsideSources(
      [materialized, duplicate, another],
      { worldX: 15, worldY: 15 },
      (node) => node,
      prototypeInteractionOwnerId,
    ).map((node) => prototypeInteractionOwnerId(node)),
    ['another-instance'],
    'the current owner remains armed while every other outside owner can fire',
  );
  assert.deepEqual(
    prototypeLegacyMouseMoveOutsideSources(
      [materialized, duplicate, another],
      { worldX: 100, worldY: 100 },
      (node) => node,
      prototypeInteractionOwnerId,
      ['checkbox-instance'],
    ).map((node) => prototypeInteractionOwnerId(node)),
    ['another-instance'],
    'modern hover ownership excludes its MOUSE_OUT return from the legacy carrier',
  );
});

test('hard reload drops a swap created by transient legacy mouse movement', () => {
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: 'fixture-frame',
      prototypePlaybackFrameId: 'fixture-frame',
      prototypePlaybackHistory: ['fixture-frame'],
      prototypePlaybackHistoryIndex: 0,
      prototypePlaybackSwaps: new Map([['1:705', '1:476']]),
      prototypePlaybackLegacyMouseMoveSwapInstanceIds: new Set(['1:705']),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  });

  assert.deepEqual(snapshot.swaps, []);
  assert.equal(
    Object.hasOwn(snapshot, 'prototypePlaybackLegacyMouseMoveSwapInstanceIds'),
    false,
  );
});

test('viewer labels imports without making legacy triggers authorable and owns their lifecycle', () => {
  const viewerSource = fs.readFileSync(
    new URL('../viewer-app.js', import.meta.url),
    'utf8',
  );
  const stateSource = fs.readFileSync(
    new URL('../state/create-state.js', import.meta.url),
    'utf8',
  );
  const triggerOptionsBody = viewerSource.match(
    /const PROTOTYPE_TRIGGER_OPTIONS = \[([\s\S]*?)\n    \];/,
  )?.[1] || '';

  assert.match(viewerSource, /if \(type === 'MOUSE_IN'\) return 'Mouse move inside';/);
  assert.match(viewerSource, /if \(type === 'MOUSE_OUT'\) return 'Mouse move outside';/);
  assert.doesNotMatch(triggerOptionsBody, /MOUSE_IN|MOUSE_OUT/);
  assert.match(
    viewerSource,
    /function runPrototypePlaybackLegacyMouseMoveAtClientPoint[\s\S]*?LEGACY_MOUSE_MOVE_OUTSIDE_EVENT[\s\S]*?LEGACY_MOUSE_MOVE_INSIDE_EVENT/,
  );
  assert.match(
    viewerSource,
    /const modernHoverOwnerId = prototypeInteractionOwnerId\(\s*state\.prototypePlaybackHoveredNode,\s*\)/,
  );
  assert.match(
    viewerSource,
    /runPrototypePlaybackLegacyMouseMoveAtClientPoint\(\s*event\.clientX,\s*event\.clientY,\s*\);[\s\S]*?prototypeMouseBoundaryTransition/,
    'legacy movement dispatches before current enter/leave and hover ownership',
  );
  assert.match(
    viewerSource,
    /function restartPrototypePlayback\(\)[\s\S]*?prototypePlaybackLegacyMouseMoveSwapInstanceIds = new Set\(\);/,
  );
  assert.match(
    viewerSource,
    /function restorePrototypePlaybackReloadSessionBeforeInitialRender\(\)[\s\S]*?prototypePlaybackLegacyMouseMoveSwapInstanceIds = new Set\(\);/,
  );
  assert.match(
    stateSource,
    /prototypePlaybackLegacyMouseMoveSwapInstanceIds: new Set\(\)/,
  );
});
