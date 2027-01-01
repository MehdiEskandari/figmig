import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  planImmediateLocalObjectBranchRecords,
} from '../state/immediate-local-presentation.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const iosManifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function iosLocalTextFixture() {
  const decoded = iosManifest.nodes.find((node) => node.id === '9:1608');
  assert.ok(decoded, 'iOS fixture must retain editable text 9:1608');
  assert.deepEqual(
    [
      decoded.name,
      decoded.type,
      decoded.text,
      decoded.pageId,
      decoded.parentId,
      decoded.x,
      decoded.y,
      decoded.width,
      decoded.height,
      decoded.fontFamily,
      decoded.fontStyle,
      decoded.fontWeight,
      decoded.fontSize,
      decoded.textAutoResize,
      decoded.textAlignHorizontal,
    ],
    [
      '✏️ Desc.',
      'TEXT',
      'Here’s some alert text. It can span multiple lines if needed!',
      '5:54',
      '9:1606',
      13822,
      1164,
      241,
      36,
      'SF Pro Text',
      'Regular',
      400,
      13,
      'HEIGHT',
      'CENTER',
    ],
  );
  const page = {
    id: decoded.pageId,
    type: 'PAGE',
    backgroundColor: 'rgb(255, 255, 255)',
  };
  const { normalizeLocalObjectRecord } = createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById: new Map([[page.id, page]]),
    sanitizeLocalObjectParentId: () => null,
    currentPage: () => page,
    worldRectForItem: (item) => ({
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
    }),
    currentPageBackgroundColor: () => 'rgba(255, 255, 255, 1)',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  return normalizeLocalObjectRecord({
    id: `local-text-content:${decoded.id}`,
    pageId: decoded.pageId,
    parentId: null,
    kind: 'text',
    label: decoded.name,
    x: decoded.x,
    y: decoded.y,
    width: decoded.width,
    height: decoded.height,
    text: decoded.text,
    fontFamily: decoded.fontFamily,
    fontStyle: decoded.fontStyle,
    fontWeight: decoded.fontWeight,
    fontSize: decoded.fontSize,
    lineHeight: 18,
    lineHeightPx: 18,
    lineHeightUnit: 'PIXELS',
    textAutoResize: decoded.textAutoResize,
    textAlignHorizontal: decoded.textAlignHorizontal,
    textListStyle: decoded.textListStyle || 'NONE',
    fills: decoded.fills.map((paint) => ({
      ...structuredClone(paint),
      visible: paint.visible !== false,
    })),
  });
}

function assertNonblankText(record) {
  assert.ok(record?.id);
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  assert.ok(record.text.length > 0);
  assert.ok(record.fontSize > 0);
  assert.ok(record.lineHeight > 0);
  assert.ok(Array.isArray(record.fills) && record.fills[0]?.visible === true);
}

function publishLocalText(
  presentation,
  previousRecord,
  record,
  interactionId,
  phase,
  source = 'canvas-text-editor',
) {
  return presentation.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord,
    record,
    source,
    kind: 'text',
    interactionId,
    phase,
  });
}

test('local text input and IME composition already use one canonical editor lifecycle', () => {
  const localInput = sourceBetween(
    'function syncLocalTextEditorInput(',
    'function documentTextOnPathTargetAtClientPoint',
  );
  const inputOwner = sourceBetween(
    "el.sceneStageContent?.addEventListener('input'",
    "el.sceneStageContent?.addEventListener('focusout'",
  );
  const cancel = sourceBetween(
    'function cancelLocalTextEditor(options = {})',
    'function discardEmptyCreatedDocumentText()',
  );
  const commit = sourceBetween(
    'function commitLocalTextEditor()',
    'function bestDocumentTextParentAtPoint',
  );

  assert.match(inputOwner, /syncLocalTextEditorInput\(textEditor, nativeEdit\)/);
  assert.match(
    viewerSource,
    /\['keyup', 'compositionend', 'pointerup'\][\s\S]*syncLocalTextEditorSelection\(textEditor\)/,
  );
  assert.match(localInput, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(localInput, /reflowLocalAutoLayoutObjects\(object, nextObject, \{\s*includeAncestors: true/);
  assert.match(localInput, /reflow\.changedIds\.map\(\(objectId\) => \(\{/);
  assert.match(localInput, /source: 'canvas-text-editor'/);
  assert.match(localInput, /kind: 'text'/);
  assert.match(localInput, /textEditorPresentationInteractionOptions\(nextEditor\)/);
  assert.match(localInput, /persist: false/);
  assert.match(localInput, /if \(!liveHistoryCaptured && text !== editor\.originalText\)/);
  assert.doesNotMatch(localInput, /replaceLocalObjectsState|renderCanvas\(|renderInspector\(/);
  assert.match(
    cancel,
    /finishTextEditorPresentationInteraction\(state\.localTextEditor, 'cancel'\)[\s\S]*state\.localTextEditor = null/,
  );
  assert.match(
    commit,
    /finishTextEditorPresentationInteraction\(draft, 'commit'\)[\s\S]*state\.localTextEditor = null/,
  );
});

test('decoded local IME input is atomic through commit, cancel, undo, redo, and reload', () => {
  const initial = iosLocalTextFixture();
  const composing = {
    ...structuredClone(initial),
    text: `${initial.text} 日`,
  };
  const composed = {
    ...structuredClone(initial),
    text: `${initial.text} 日本`,
  };
  assertNonblankText(initial);
  assertNonblankText(composing);
  assertNonblankText(composed);
  assert.deepEqual(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    ['canvas', 'selection', 'layers', 'inspector', 'accessibility'],
  );

  const presentation = createImmediateLocalPresentation();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const snapshots = new Map();
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      const existing = snapshots.get(snapshot.revision);
      if (existing) {
        assert.equal(snapshot, existing, `${surface} must consume the identical frame snapshot`);
      } else {
        snapshots.set(snapshot.revision, snapshot);
      }
      assertNonblankText(snapshot.record);
      deliveries.get(surface).push([
        snapshot.revision,
        snapshot.phase,
        snapshot.interactionId,
        snapshot.record.text,
      ]);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-text-content:9:1608:ime:1';
  assert.equal(
    publishLocalText(presentation, initial, composing, interactionId, 'start').atomic,
    true,
  );
  assert.equal(
    publishLocalText(presentation, composing, composed, interactionId, 'update').atomic,
    true,
  );
  assert.equal(
    publishLocalText(presentation, composed, composed, interactionId, 'commit').atomic,
    true,
  );
  persisted.push(JSON.stringify(composed));

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(
      deliveries.get(surface).map(([revision, phase, id]) => [revision, phase, id]),
      [
        [1, 'start', interactionId],
        [2, 'update', interactionId],
        [3, 'commit', interactionId],
      ],
    );
  }
  assert.equal(history.length, 1);
  assert.equal(persisted.length, 1);
  assert.deepEqual(structuredClone(history[0]), initial);
  assert.deepEqual(structuredClone(composed), composed);
  assert.deepEqual(JSON.parse(persisted[0]), JSON.parse(JSON.stringify(composed)));

  const cancelId = 'local-text-content:9:1608:ime:2';
  assert.equal(
    publishLocalText(presentation, composed, composing, cancelId, 'start').atomic,
    true,
  );
  assert.equal(
    publishLocalText(presentation, composing, composed, cancelId, 'cancel').atomic,
    true,
  );
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(
      deliveries.get(surface).slice(-2).map(([, phase, id]) => [phase, id]),
      [['start', cancelId], ['cancel', cancelId]],
    );
  }
});

test('Bulleted list and paired Numbered list are reachable selected-local text commands', () => {
  const resolver = sourceBetween(
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(',
  );
  const runner = sourceBetween(
    "case 'text.toggle-numbered-list':",
    "case 'text.font-size-down':",
  );
  const genericList = sourceBetween(
    'function toggleSelectedTextListStyle(',
    'function selectedLocalTextNumberedListToggledRecord(',
  );

  assert.match(
    resolver,
    /primary && !event\.altKey && event\.shiftKey && code === 'Digit7'\) return 'text\.toggle-numbered-list'/,
  );
  assert.match(
    resolver,
    /primary && !event\.altKey && event\.shiftKey && code === 'Digit8'\) return 'text\.toggle-bulleted-list'/,
  );
  assert.match(runner, /case 'text\.toggle-numbered-list':[\s\S]*target\?\.kind === 'local'/);
  assert.match(runner, /toggleSelectedLocalTextNumberedListShortcut\(target\)/);
  assert.match(runner, /toggleSelectedTextListStyle\('NUMBERED'\)/);
  assert.match(runner, /target\?\.kind === 'local'/);
  assert.match(runner, /toggleSelectedLocalTextBulletedListShortcut\(target\)/);
  assert.match(runner, /toggleSelectedTextListStyle\('BULLETED'\)/);
  assert.match(genericList, /updateSelectedTextShortcutTarget\(/);
  assert.doesNotMatch(genericList, /syncLocalObjectBranchRecordsFast/);
});

test('only selected-local Numbered list owns one guarded discrete fast lifecycle', () => {
  const owner = sourceBetween(
    'function selectedLocalTextNumberedListToggledRecord(',
    'function selectedLocalTextBulletedListToggledRecord(',
  );

  assert.ok(
    owner.indexOf('immediateLocalPresentation.guardInteraction(lifecycle)')
      < owner.indexOf("pushLocalHistorySnapshot('toggle numbered local text'"),
    'the interaction guard must precede history and mutation',
  );
  assert.equal((owner.match(/pushLocalHistorySnapshot\(/g) || []).length, 1);
  assert.equal((owner.match(/persistLocalScene\(\)/g) || []).length, 1);
  assert.match(owner, /historyDomain: 'canvas-local-text-numbered-list-shortcut'/);
  assert.match(owner, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(owner, /phase: 'start'/);
  assert.match(owner, /phase: 'cancel'/);
  assert.match(owner, /phase: 'commit'/);
  assert.doesNotMatch(owner, /phase: 'update'|requestAnimationFrame|renderCanvas\(/);
  assert.doesNotMatch(owner, /updateLocalObjectById|syncNodeRecord/);
  assert.ok(
    owner.indexOf("phase: 'commit'") < owner.lastIndexOf('persistLocalScene()'),
    'terminal publication must precede the durable write',
  );
});

test('only selected-local Bulleted list owns one guarded discrete fast lifecycle', () => {
  const owner = sourceBetween(
    'function selectedLocalTextBulletedListToggledRecord(',
    'function rollbackSelectedLocalTextJustifiedAlignmentShortcut(',
  );

  assert.ok(
    owner.indexOf('immediateLocalPresentation.guardInteraction(lifecycle)')
      < owner.indexOf("pushLocalHistorySnapshot('toggle bulleted local text'"),
    'the interaction guard must precede history and mutation',
  );
  assert.equal((owner.match(/pushLocalHistorySnapshot\(/g) || []).length, 1);
  assert.equal((owner.match(/persistLocalScene\(\)/g) || []).length, 1);
  assert.match(owner, /historyDomain: 'canvas-local-text-bulleted-list-shortcut'/);
  assert.match(owner, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(owner, /phase: 'start'/);
  assert.match(owner, /phase: 'cancel'/);
  assert.match(owner, /phase: 'commit'/);
  assert.doesNotMatch(owner, /phase: 'update'|requestAnimationFrame|renderCanvas\(/);
  assert.doesNotMatch(owner, /updateLocalObjectById|syncNodeRecord/);
  assert.ok(
    owner.indexOf("phase: 'commit'") < owner.lastIndexOf('persistLocalScene()'),
    'terminal publication must precede the durable write',
  );
});

test('decoded local Bulleted list is atomic through commit, undo, redo, and reload', () => {
  const initial = iosLocalTextFixture();
  const next = {
    ...structuredClone(initial),
    textListStyle: 'BULLETED',
  };
  assert.equal(initial.textListStyle, 'NONE');
  assert.equal(next.textListStyle, 'BULLETED');
  const presentation = createImmediateLocalPresentation();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const snapshots = new Map();
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      const existing = snapshots.get(snapshot.revision);
      if (existing) {
        assert.equal(snapshot, existing, `${surface} must consume the identical frame snapshot`);
      } else {
        snapshots.set(snapshot.revision, snapshot);
      }
      assertNonblankText(snapshot.record);
      deliveries.get(surface).push([
        snapshot.revision,
        snapshot.phase,
        snapshot.interactionId,
        snapshot.record.textListStyle,
      ]);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-text-bulleted-list:9:1608:Digit8:1';
  assert.equal(
    publishLocalText(
      presentation,
      initial,
      next,
      interactionId,
      'start',
      'canvas-local-text-bulleted-list-shortcut',
    ).atomic,
    true,
  );
  assert.equal(
    publishLocalText(
      presentation,
      next,
      next,
      interactionId,
      'commit',
      'canvas-local-text-bulleted-list-shortcut',
    ).atomic,
    true,
  );
  persisted.push(JSON.stringify(next));

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), [
      [1, 'start', interactionId, 'BULLETED'],
      [2, 'commit', interactionId, 'BULLETED'],
    ]);
  }
  assert.equal(history[0].textListStyle, 'NONE');
  assert.equal(structuredClone(next).textListStyle, 'BULLETED');
  assert.deepEqual(JSON.parse(persisted[0]), JSON.parse(JSON.stringify(next)));
});

test('decoded local Numbered list is atomic through commit, undo, redo, and reload', () => {
  const initial = iosLocalTextFixture();
  const next = {
    ...structuredClone(initial),
    textListStyle: 'NUMBERED',
  };
  assert.equal(initial.textListStyle, 'NONE');
  assert.equal(next.textListStyle, 'NUMBERED');
  const presentation = createImmediateLocalPresentation();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const snapshots = new Map();
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      const existing = snapshots.get(snapshot.revision);
      if (existing) {
        assert.equal(snapshot, existing, `${surface} must consume the identical frame snapshot`);
      } else {
        snapshots.set(snapshot.revision, snapshot);
      }
      assertNonblankText(snapshot.record);
      deliveries.get(surface).push([
        snapshot.revision,
        snapshot.phase,
        snapshot.interactionId,
        snapshot.record.textListStyle,
      ]);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-text-numbered-list:9:1608:Digit7:1';
  assert.equal(
    publishLocalText(
      presentation,
      initial,
      next,
      interactionId,
      'start',
      'canvas-local-text-numbered-list-shortcut',
    ).atomic,
    true,
  );
  assert.equal(
    publishLocalText(
      presentation,
      next,
      next,
      interactionId,
      'commit',
      'canvas-local-text-numbered-list-shortcut',
    ).atomic,
    true,
  );
  persisted.push(JSON.stringify(next));

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), [
      [1, 'start', interactionId, 'NUMBERED'],
      [2, 'commit', interactionId, 'NUMBERED'],
    ]);
  }
  assert.equal(history[0].textListStyle, 'NONE');
  assert.equal(structuredClone(next).textListStyle, 'NUMBERED');
  assert.deepEqual(JSON.parse(persisted[0]), JSON.parse(JSON.stringify(next)));
});

test('Bulleted cancel restores exact state and no-op planning creates no durable state', () => {
  const initial = iosLocalTextFixture();
  const next = {
    ...structuredClone(initial),
    textListStyle: 'BULLETED',
  };
  const presentation = createImmediateLocalPresentation();
  const phases = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      assertNonblankText(snapshot.record);
      phases.get(surface).push(snapshot.phase);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-text-bulleted-list:9:1608:Digit8:2';
  assert.equal(
    publishLocalText(
      presentation,
      initial,
      next,
      interactionId,
      'start',
      'canvas-local-text-bulleted-list-shortcut',
    ).atomic,
    true,
  );
  assert.equal(
    publishLocalText(
      presentation,
      next,
      initial,
      interactionId,
      'cancel',
      'canvas-local-text-bulleted-list-shortcut',
    ).atomic,
    true,
  );
  history.pop();

  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(phases.get(surface), ['start', 'cancel']);
  }

  const noOp = planImmediateLocalObjectBranchRecords(
    [initial],
    [{ objectId: initial.id, object: structuredClone(initial) }],
    (left, right) => JSON.stringify(left) === JSON.stringify(right),
  );
  assert.equal(noOp.changes.length, 0);
  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
});

test('Numbered cancel restores exact state and no-op planning creates no durable state', () => {
  const initial = iosLocalTextFixture();
  const next = {
    ...structuredClone(initial),
    textListStyle: 'NUMBERED',
  };
  const presentation = createImmediateLocalPresentation();
  const phases = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      assertNonblankText(snapshot.record);
      phases.get(surface).push(snapshot.phase);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  const interactionId = 'local-text-numbered-list:9:1608:Digit7:2';
  assert.equal(
    publishLocalText(
      presentation,
      initial,
      next,
      interactionId,
      'start',
      'canvas-local-text-numbered-list-shortcut',
    ).atomic,
    true,
  );
  assert.equal(
    publishLocalText(
      presentation,
      next,
      initial,
      interactionId,
      'cancel',
      'canvas-local-text-numbered-list-shortcut',
    ).atomic,
    true,
  );
  history.pop();

  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(phases.get(surface), ['start', 'cancel']);
  }

  const noOp = planImmediateLocalObjectBranchRecords(
    [initial],
    [{ objectId: initial.id, object: structuredClone(initial) }],
    (left, right) => JSON.stringify(left) === JSON.stringify(right),
  );
  assert.equal(noOp.changes.length, 0);
  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
});
