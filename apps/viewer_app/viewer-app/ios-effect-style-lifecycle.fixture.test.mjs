import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
} from '../state/immediate-local-presentation.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const localObjectRecordSource = await readFile(
  new URL('./local-object-record-utils.js', import.meta.url),
  'utf8',
);
const mixedUtilitySource = await readFile(
  new URL('./mixed-inspector-utility-sections.js', import.meta.url),
  'utf8',
);
const fixtureManifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('iOS Wallpaper locks a real attached effect style and its authoritative definition', () => {
  const style = fixtureManifest.nodes.find((node) => node.id === '1103:6162');
  const wallpaper = fixtureManifest.nodes.find((node) => node.id === '5:231');

  assert.deepEqual(
    [style?.name, style?.styleType, style?.type],
    ['[Helper] Frame Shadow', 'EFFECT', 'ROUNDED_RECTANGLE'],
  );
  assert.deepEqual(
    style.effects?.map((effect) => [effect.type, effect.radius, effect.offset]),
    [
      ['DROP_SHADOW', 40, { x: 0, y: 4 }],
      ['DROP_SHADOW', 8, { x: 0, y: 4 }],
      ['DROP_SHADOW', 0.5, { x: 0, y: 0 }],
    ],
  );
  assert.deepEqual(
    [wallpaper?.name, wallpaper?.pageId, wallpaper?.effectStyleRef],
    ['Wallpaper', '5:54', { nodeId: '1103:6162' }],
  );
  assert.deepEqual(wallpaper.effects, style.effects);
});

test('Effect Styles menu routes through one guarded owner while retaining detach/remove semantics', () => {
  const inspectorSink = sourceBetween(
    "immediateLocalPresentation.subscribe('inspector'",
    "immediateLocalPresentation.subscribe('accessibility'",
  );
  const historyRestore = sourceBetween(
    'function restoreDocumentNodeChangesHistorySnapshot(snapshot, options = {})',
    'function restoreLocalHistorySnapshot(snapshot)',
  );
  const styleActions = sourceBetween(
    'function discreteEffectStylePresentationOptions(action, nextNode)',
    'function toggleEffectVisibility(index)',
  );
  const styleApplication = sourceBetween(
    'function applyDocumentStyleToSelection(styleId, options = {})',
    'function updateLinkedNodesForStyle(styleNode)',
  );
  const menuOwner = sourceBetween(
    "if (menuOption.dataset.designAction === 'apply-document-style')",
    "if (menuOption.dataset.designAction === 'open-effect-shader')",
  );
  const realtimeIngress = sourceBetween(
    'function applyRealtimeNodeEntry(nodeId, value)',
    'function handleRealtimeDocumentRevisionInvalidated(event)',
  );

  assert.match(menuOwner, /applyDocumentStyleToSelection\(menuOption\.dataset\.designValue \|\| '', \{ collection \}\)/);
  assert.match(styleActions, /publishImmediateDocumentPresentation\(/);
  assert.match(styleActions, /source:\s*'inspector-effect-style'/);
  assert.match(styleActions, /phase:\s*'start'/);
  assert.match(styleActions, /\?\s*'cancel'\s*:\s*'commit'/);
  assert.match(styleActions, /historySnapshotKind:\s*'document-node-changes'/);
  assert.match(styleActions, /historyPresentation:\s*\{[\s\S]*source:\s*'inspector-effect-style'/);

  assert.match(styleActions, /function detachSelectedEffectStyle\(\)[\s\S]*effectStyleRef:\s*null[\s\S]*effectStyleName:\s*''/);
  assert.doesNotMatch(
    sourceBetween('function detachSelectedEffectStyle()', 'function removeSelectedEffectStyle()'),
    /effects:\s*\[\]/,
  );
  assert.match(styleActions, /function removeSelectedEffectStyle\(\)[\s\S]*effects:\s*\[\][\s\S]*effectStyleRef:\s*null/);
  assert.match(styleActions, /\.\.\.\(presentation \|\| \{\}\)/);

  assert.match(styleApplication, /styleKind === 'EFFECT'[\s\S]*discreteEffectStylePresentationOptions\('apply', changed\[0\]\.node\)/);
  assert.match(styleApplication, /\.\.\.\(effectStylePresentation \|\| \{\}\)/);
  assert.match(styleApplication, /if \(styleKind !== 'EFFECT'\) \{\s*persistLocalScene\(\)/);
  assert.match(historyRestore, /snapshot\.presentation\?\.source === 'inspector-effect-style'/);
  assert.match(historyRestore, /'history-inspector-effect-style'/);
  assert.match(inspectorSink, /snapshot\.source === 'inspector-effect-style'/);
  assert.match(inspectorSink, /snapshot\.source === 'history-inspector-effect-style'/);
  assert.match(realtimeIngress, /nextNode = applyNodeStyleRefs\(clone\)/);
  assert.match(realtimeIngress, /syncNodeRecord\(nextNode\.id, nextNode\)/);
});

test('local, ordinary and multi-text Effect Styles use one targeted fast lifecycle', () => {
  const immediateOwner = sourceBetween(
    'function commitImmediateEffectStyleSelectionMutation(action, mutator, options = {})',
    'function detachSelectedEffectStyle()',
  );
  const styleApplication = sourceBetween(
    'function applyDocumentStyleToSelection(styleId, options = {})',
    'function updateLinkedNodesForStyle(styleNode)',
  );
  const historyOwner = sourceBetween(
    'function effectStyleSelectionHistorySnapshot(',
    'function pushDocumentNodeChangesHistorySnapshot(label, changes, options = {})',
  );
  const historyRestore = sourceBetween(
    'function restoreEffectStyleSelectionHistorySnapshot(snapshot, options = {})',
    'function restoreLocalObjectsHistorySnapshot(snapshot, options = {})',
  );

  assert.doesNotMatch(immediateOwner, /mixedTextSelectionNodes\(selection, isTextDesignSelection\)/);
  assert.match(immediateOwner, /\['apply', 'detach', 'remove'\]\.includes\(action\)/);
  assert.match(immediateOwner, /localObjectFromInspectorDraft\(currentObject, draftNode\)/);
  assert.match(immediateOwner, /phase:\s*'start'[\s\S]*publishWhenUnchanged:\s*true/);
  assert.match(immediateOwner, /pushEffectStyleSelectionHistorySnapshot/);
  assert.match(immediateOwner, /phase:\s*'commit'[\s\S]*persist:\s*true/);
  assert.match(immediateOwner, /phase:\s*'cancel'[\s\S]*publishWhenUnchanged:\s*true/);
  assert.equal(
    (immediateOwner.match(/syncInspectorSelectionRecordsFast\(/g) || []).length,
    4,
  );
  assert.doesNotMatch(
    immediateOwner,
    /renderCanvas|renderInspector|renderSidebarPanel|requestAnimationFrame/,
  );

  assert.match(styleApplication, /styleKind === 'EFFECT'[\s\S]*commitImmediateEffectStyleSelectionMutation\(\s*'apply'/);
  assert.match(historyOwner, /kind:\s*'effect-style-selection'/);
  assert.match(historyOwner, /owner:\s*change\.owner === 'local' \? 'local' : 'document'/);
  assert.match(historyRestore, /syncInspectorSelectionRecordsFast\(/);
  assert.match(historyRestore, /source:\s*'history-inspector-effect-style'/);
  assert.match(historyRestore, /phase:\s*applyKey === 'after' \? 'redo' : 'undo'/);
  assert.match(historyRestore, /persist:\s*options\.persist !== false/);

  assert.match(localObjectRecordSource, /effectStyleRef:\s*item\.effectStyleRef/);
  assert.match(localObjectRecordSource, /effectStyleName:\s*item\.effectStyleName \|\| ''/);
  assert.match(
    viewerSource,
    /Object\.prototype\.hasOwnProperty\.call\(draftNode, 'effectStyleRef'\)[\s\S]*nextObject\.effectStyleRef/,
  );
  assert.match(
    mixedUtilitySource,
    /const stylesEnabled = options\.stylesEnabled !== false/,
  );
  assert.match(
    mixedUtilitySource,
    /stylesEnabled \? `data-design-menu-trigger="effects-apply-styles"[\s\S]*: unavailableButtonAttrs\(\)/,
  );
});

test('effect style apply, detach, remove, undo, redo, and reload share every surface revision', () => {
  const style = structuredClone(fixtureManifest.nodes.find((node) => node.id === '1103:6162'));
  const fixture = structuredClone(fixtureManifest.nodes.find((node) => node.id === '5:231'));
  let record = {
    ...fixture,
    effects: [],
    effectStyleRef: null,
    effectStyleName: '',
  };
  const presentation = createImmediateLocalPresentation({
    derive(current) {
      return {
        worldRect: {
          x: Number(current.x),
          y: Number(current.y),
          width: Number(current.width),
          height: Number(current.height),
        },
      };
    },
  });
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const snapshotByRevision = new Map();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      const prior = snapshotByRevision.get(snapshot.revision);
      if (prior) {
        assert.equal(snapshot, prior, `${surface} receives the same frozen snapshot`);
      } else {
        snapshotByRevision.set(snapshot.revision, snapshot);
      }
      deliveries.get(surface).push(snapshot);
      return true;
    });
  });

  const history = [];
  const redo = [];
  const persisted = [];
  let sequence = 0;
  const publish = (previousRecord, interactionId, phase, historySource = false) => presentation.publish({
    owner: 'document',
    targetId: record.id,
    previousRecord,
    record,
    source: historySource ? 'history-inspector-effect-style' : 'inspector-effect-style',
    kind: 'effects',
    interactionId,
    phase,
  });
  const commit = (action, mutate) => {
    const interactionId = `inspector-effect-style:${record.id}:${action}:${++sequence}`;
    publish(record, interactionId, 'start');
    const previousRecord = structuredClone(record);
    const nextRecord = mutate(structuredClone(record));
    if (JSON.stringify(nextRecord) === JSON.stringify(record)) {
      publish(record, interactionId, 'cancel');
      return;
    }
    record = nextRecord;
    history.push({ action, before: previousRecord, after: structuredClone(record), interactionId });
    redo.length = 0;
    publish(previousRecord, interactionId, 'commit');
    persisted.push(JSON.stringify(record));
  };
  const undo = () => {
    const change = history.pop();
    redo.push(change);
    const previousRecord = record;
    record = structuredClone(change.before);
    publish(previousRecord, change.interactionId, 'undo', true);
  };
  const redoLast = () => {
    const change = redo.pop();
    history.push(change);
    const previousRecord = record;
    record = structuredClone(change.after);
    publish(previousRecord, change.interactionId, 'redo', true);
    persisted.push(JSON.stringify(record));
  };
  const applyStyle = (next) => ({
    ...next,
    effects: structuredClone(style.effects),
    effectStyleRef: { nodeId: style.id },
    effectStyleName: style.name,
  });

  commit('apply', applyStyle);
  commit('detach', (next) => ({
    ...next,
    effectStyleRef: null,
    effectStyleName: '',
  }));
  undo();
  redoLast();
  commit('apply', applyStyle);
  commit('remove', (next) => ({
    ...next,
    effects: [],
    effectStyleRef: null,
    effectStyleName: '',
  }));
  undo();
  redoLast();

  const reloaded = JSON.parse(persisted.at(-1));
  assert.equal(history.length, 4, 'Apply, Detach, Apply, and Remove each own one history record');
  assert.equal(persisted.length, 6, 'only successful commits and redo terminals persist');
  assert.deepEqual(reloaded, record);
  assert.deepEqual(record.effects, []);
  assert.equal(record.effectStyleRef, null);
  assert.equal(record.effectStyleName, '');

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const events = deliveries.get(surface);
    assert.deepEqual(events.map(({ revision, phase }) => [revision, phase]), [
      [1, 'start'], [2, 'commit'],
      [3, 'start'], [4, 'commit'],
      [5, 'undo'], [6, 'redo'],
      [7, 'start'], [8, 'commit'],
      [9, 'start'], [10, 'commit'],
      [11, 'undo'], [12, 'redo'],
    ]);
    for (const event of events) {
      assert.equal(event.targetId, fixture.id);
      assert.ok(Number(event.record.width) > 0);
      assert.ok(Number(event.record.height) > 0);
      assert.ok(Number(event.derived.worldRect?.width) > 0);
      assert.ok(Number(event.derived.worldRect?.height) > 0);
    }
  }
});

test('real iOS local and mixed-text fixtures publish atomic nonblank Effect Style terminals', () => {
  const style = structuredClone(fixtureManifest.nodes.find((node) => node.id === '1103:6162'));
  const wallpaper = fixtureManifest.nodes.find((node) => node.id === '5:231');
  const firstText = fixtureManifest.nodes.find((node) => node.id === '5:296');
  const secondText = fixtureManifest.nodes.find((node) => node.id === '5:1252');
  assert.ok(style && wallpaper && firstText && secondText);

  const localWallpaper = {
    ...structuredClone(wallpaper),
    id: 'local:ios:wallpaper',
    kind: 'rectangle',
    type: 'RECTANGLE',
    label: wallpaper.name,
    effectStyleRef: null,
    effectStyleName: '',
    effects: [],
  };
  const localText = {
    ...structuredClone(secondText),
    id: 'local:ios:text',
    kind: 'text',
    type: 'TEXT',
    label: secondText.name,
    effectStyleRef: null,
    effectStyleName: '',
    effects: [],
  };
  assert.deepEqual(
    [localWallpaper.width, localWallpaper.height, firstText.width, firstText.height, localText.width, localText.height],
    [wallpaper.width, wallpaper.height, 172, 24, 41, 34],
  );

  const presentation = createImmediateLocalPresentation({
    derive(record) {
      return {
        worldRect: {
          x: Number(record.x),
          y: Number(record.y),
          width: Number(record.width),
          height: Number(record.height),
        },
      };
    },
  });
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push(snapshot);
      return true;
    });
  });

  let localRecord = structuredClone(localWallpaper);
  let documentText = structuredClone(firstText);
  let localTextRecord = structuredClone(localText);
  const history = [];
  const persisted = [];
  let sequence = 0;
  const stylePatch = (record) => ({
    ...record,
    effects: structuredClone(style.effects),
    effectStyleRef: { nodeId: style.id },
    effectStyleName: style.name,
  });
  const publishChanges = (changes, phase, action) => {
    const primary = changes[0];
    return presentation.publish({
      owner: primary.owner,
      targetId: primary.targetId,
      previousRecord: primary.previousRecord,
      record: primary.record,
      relatedTargetIds: changes.map((change) => change.targetId),
      relatedChanges: changes,
      source: phase === 'undo' || phase === 'redo'
        ? 'history-inspector-effect-style'
        : 'inspector-effect-style',
      kind: 'effects',
      interactionId: `inspector-effect-style:${action}:${++sequence}`,
      phase,
    });
  };
  const commitLocal = (action, mutate) => {
    publishChanges([{
      owner: 'local',
      targetId: localRecord.id,
      previousRecord: localRecord,
      record: localRecord,
    }], 'start', action);
    const before = structuredClone(localRecord);
    const after = mutate(structuredClone(localRecord));
    if (JSON.stringify(before) === JSON.stringify(after)) {
      publishChanges([{
        owner: 'local',
        targetId: localRecord.id,
        previousRecord: localRecord,
        record: localRecord,
      }], 'cancel', action);
      return false;
    }
    localRecord = after;
    history.push({ action, before, after: structuredClone(after) });
    publishChanges([{
      owner: 'local',
      targetId: localRecord.id,
      previousRecord: before,
      record: localRecord,
    }], 'commit', action);
    persisted.push(JSON.stringify(localRecord));
    return true;
  };

  assert.equal(commitLocal('apply', stylePatch), true);
  assert.equal(commitLocal('apply', stylePatch), false, 'reapplying the same style is a cancel');
  assert.equal(commitLocal('detach', (record) => ({
    ...record,
    effectStyleRef: null,
    effectStyleName: '',
  })), true);
  assert.equal(commitLocal('remove', (record) => ({
    ...record,
    effects: [],
    effectStyleRef: null,
    effectStyleName: '',
  })), true);

  const beforeDocumentText = structuredClone(documentText);
  const beforeLocalText = structuredClone(localTextRecord);
  documentText = stylePatch(documentText);
  localTextRecord = stylePatch(localTextRecord);
  const mixedChanges = [
    {
      owner: 'document',
      targetId: documentText.id,
      previousRecord: beforeDocumentText,
      record: documentText,
    },
    {
      owner: 'local',
      targetId: localTextRecord.id,
      previousRecord: beforeLocalText,
      record: localTextRecord,
    },
  ];
  publishChanges(mixedChanges.map((change) => ({
    ...change,
    record: change.previousRecord,
  })), 'start', 'mixed-apply');
  history.push({
    action: 'mixed-apply',
    before: [beforeDocumentText, beforeLocalText],
    after: [structuredClone(documentText), structuredClone(localTextRecord)],
  });
  publishChanges(mixedChanges, 'commit', 'mixed-apply');
  persisted.push(JSON.stringify([documentText, localTextRecord]));
  publishChanges(mixedChanges.map((change) => ({
    ...change,
    previousRecord: change.record,
    record: change.previousRecord,
  })), 'undo', 'mixed-apply');
  publishChanges(mixedChanges, 'redo', 'mixed-apply');

  assert.equal(history.length, 4, 'three local actions and one mixed apply own one entry each');
  assert.equal(JSON.parse(persisted[0]).effectStyleRef.nodeId, style.id);
  assert.deepEqual(JSON.parse(persisted.at(-1)).map((record) => record.effectStyleRef), [
    { nodeId: style.id },
    { nodeId: style.id },
  ]);

  const expectedEventCount = deliveries.get('canvas').length;
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const events = deliveries.get(surface);
    assert.equal(events.length, expectedEventCount);
    events.forEach((event, index) => {
      assert.equal(event, deliveries.get('canvas')[index]);
      assert.ok(Number(event.record.width) > 0);
      assert.ok(Number(event.record.height) > 0);
      assert.ok(Number(event.derived.worldRect?.width) > 0);
      assert.ok(Number(event.derived.worldRect?.height) > 0);
    });
  }
  const mixedTerminals = deliveries.get('canvas').filter((event) => (
    ['undo', 'redo'].includes(event.phase)
  ));
  assert.equal(mixedTerminals.length, 2);
  assert.deepEqual(
    mixedTerminals.map((event) => event.recordChanges.map((change) => change.owner)),
    [['document', 'local'], ['document', 'local']],
  );
});
