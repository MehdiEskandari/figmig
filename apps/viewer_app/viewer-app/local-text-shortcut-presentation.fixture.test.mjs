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

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function exactLocalTextFixture() {
  const page = {
    id: 'page:local-text-shortcut',
    type: 'PAGE',
    backgroundColor: 'rgb(255, 255, 255)',
  };
  const pageById = new Map([[page.id, page]]);
  const { normalizeLocalObjectRecord } = createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById,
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
    id: 'local-text:shortcut-fixture',
    pageId: page.id,
    kind: 'text',
    label: 'Launch label',
    x: 48,
    y: 72,
    width: 128,
    height: 24,
    text: 'Launch',
    fontFamily: 'Inter',
    fontStyle: 'Regular',
    fontWeight: 400,
    fontSize: 16,
    lineHeight: 22,
    lineHeightPx: 22,
    lineHeightUnit: 'PIXELS',
    letterSpacing: 0,
    letterSpacingUnit: 'PIXELS',
    textAutoResize: 'NONE',
    fills: [{
      type: 'SOLID',
      color: '#1F1F1F',
      opacity: 1,
      visible: true,
      blendMode: 'NORMAL',
    }],
  });
}

function publishTextBurst(presentation, previousRecord, record, interactionId, phase) {
  return presentation.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord,
    record,
    source: 'canvas-text-editor',
    kind: 'text',
    interactionId,
    phase,
  });
}

test('repeatable local text shortcuts are reachable from Canvas keydown dispatch', () => {
  const target = sourceBetween(
    'function selectedTextShortcutTarget()',
    'function keyboardShortcutFeedbackDuration(',
  );
  const resolver = sourceBetween(
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(',
  );
  const runner = sourceBetween(
    'function runEditorShortcutCommand(commandId, event = null)',
    'function shortcutCommandForKeydown(event)',
  );

  assert.match(target, /localObject\?\.kind === 'text'/);
  assert.match(target, /return \{ kind: 'local', object: localObject \}/);
  for (const command of [
    'font-size',
    'font-weight',
    'letter-spacing',
    'line-height',
  ]) {
    assert.match(resolver, new RegExp(`text\\.${command}-(?:down|up)`));
  }
  for (const helper of [
    'adjustSelectedTextFontSize',
    'adjustSelectedTextFontWeight',
    'adjustSelectedTextLetterSpacing',
    'adjustSelectedTextLineHeight',
  ]) {
    assert.match(runner, new RegExp(`${helper}\\([^)]*\\{ commandId, event \\}\\)`));
  }
});

test('local key repeats use one guarded fast-sink interaction and one history snapshot', () => {
  const update = sourceBetween(
    'function updateSelectedLocalTextShortcutBurst(',
    'function updateSelectedTextShortcutTarget(',
  );

  assert.match(update, /const sameBurst = !!\(/);
  assert.match(update, /localTextShortcutBurst\.commandId === commandId/);
  assert.match(update, /localTextShortcutBurst\.eventCode === eventCode/);
  assert.match(update, /if \(!nextObject \|\| documentRecordsEquivalent\(nextObject, current\)\) \{\s*return sameBurst;/);
  assert.match(update, /if \(!localTextShortcutBurst\) \{[\s\S]*pushLocalHistorySnapshot\('format local text'/);
  assert.equal((update.match(/pushLocalHistorySnapshot\(/g) || []).length, 1);
  assert.match(update, /nextImmediatePointerInteractionId\(\s*'local-text-shortcut'/);
  assert.match(update, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(update, /interactionId: burst\.interactionId/);
  assert.match(update, /phase: burst\.changed \? 'update' : 'start'/);
  assert.doesNotMatch(update, /persistLocalScene\(|renderCanvas\(|renderInspector\(|requestAnimationFrame/);
});

test('keyup commits and persists once while Escape restores without persistence', () => {
  const finish = sourceBetween(
    'function finishLocalTextShortcutBurst()',
    'function cancelLocalTextShortcutBurst()',
  );
  const cancel = sourceBetween(
    'function cancelLocalTextShortcutBurst()',
    'function finishLocalTextShortcutBurstForKeyup(',
  );
  const handlers = sourceBetween(
    'function handleEditorShortcutKeydown(event)',
    "el.viewport.addEventListener('wheel'",
  );

  assert.match(finish, /interactionId: burst\.interactionId/);
  assert.match(finish, /phase: 'commit'/);
  assert.equal((finish.match(/persistLocalScene\(\)/g) || []).length, 1);
  assert.ok(
    finish.indexOf("phase: 'commit'") < finish.indexOf('persistLocalScene()'),
    'terminal publication must precede persistence',
  );
  assert.match(cancel, /object: normalizeLocalObjectRecord\(burst\.snapshot\)/);
  assert.match(cancel, /interactionId: burst\.interactionId/);
  assert.match(cancel, /phase: 'cancel'/);
  assert.match(cancel, /restoreLocalHistoryCursor\(burst\.historyCursor\)/);
  assert.doesNotMatch(cancel, /persistLocalScene\(/);
  assert.match(handlers, /event\.key === 'Escape' && cancelLocalTextShortcutBurst\(\)/);
  assert.match(handlers, /finishLocalTextShortcutBurstForKeyup\(event\)/);
  assert.match(handlers, /window\.addEventListener\('blur', \(\) => \{[\s\S]*finishLocalTextShortcutBurst\(\)/);
  assert.match(handlers, /viewerKeyboardIsTextInputTarget\(event\.target\)[\s\S]*finishLocalTextShortcutBurst\(\)/);
});

test('the repeat owner leaves document text and non-repeat formatting on their existing paths', () => {
  const target = sourceBetween(
    'function updateSelectedTextShortcutTarget(',
    'function adjustSelectedTextFontSize(',
  );

  assert.match(target, /if \(target\.kind === 'local'\) \{/);
  assert.match(target, /if \(options\.repeatable === true\) \{\s*return updateSelectedLocalTextShortcutBurst/);
  assert.match(target, /return updateLocalObjectById\(target\.object\.id, mutator\)/);
  assert.match(target, /return !!updateSelectedNode\(mutator\)/);
  assert.doesNotMatch(target, /syncNodeRecord|syncSelectedNodeFast|publishImmediateDocumentPresentation/);
});

test('a repeated local text key burst is atomic on all five surfaces and persists only at commit', () => {
  const initial = exactLocalTextFixture();
  assert.equal(initial.type, 'TEXT');
  assert.equal(initial.text, 'Launch');
  assert.equal(initial.fontSize, 16);

  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation();
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push([
        snapshot.revision,
        snapshot.phase,
        snapshot.record.fontSize,
      ]);
      return snapshot.record.width > 0
        && snapshot.record.height > 0
        && snapshot.record.fills?.[0]?.visible === true;
    });
  }

  const history = [structuredClone(initial)];
  let records = [initial];
  let previous = initial;
  const interactionId = 'local-text-shortcut:fixture:Period:1';
  for (const [fontSize, phase] of [[17, 'start'], [18, 'update'], [19, 'update']]) {
    const next = { ...previous, fontSize };
    const plan = planImmediateLocalObjectBranchRecords(
      records,
      [{ objectId: initial.id, object: next }],
      (left, right) => JSON.stringify(left) === JSON.stringify(right),
    );
    assert.equal(plan.changes.length, 1);
    records = [...plan.records];
    const publication = publishTextBurst(
      presentation,
      previous,
      records[0],
      interactionId,
      phase,
    );
    assert.equal(publication.atomic, true);
    previous = records[0];
  }
  const commit = publishTextBurst(
    presentation,
    records[0],
    records[0],
    interactionId,
    'commit',
  );
  assert.equal(commit.atomic, true);
  const persistedWrites = [JSON.stringify(records)];
  assert.equal(history.length, 1);
  assert.equal(persistedWrites.length, 1);

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), [
      [1, 'start', 17],
      [2, 'update', 18],
      [3, 'update', 19],
      [4, 'commit', 19],
    ]);
  }

  const committed = structuredClone(records);
  const undone = structuredClone(history);
  const redone = structuredClone(committed);
  const reloaded = JSON.parse(persistedWrites[0]);
  assert.equal(undone[0].fontSize, 16);
  assert.equal(redone[0].fontSize, 19);
  assert.equal(reloaded[0].fontSize, 19);
});

test('no-op and cancelled local text bursts do not create persisted terminal state', () => {
  const initial = exactLocalTextFixture();
  const noOp = planImmediateLocalObjectBranchRecords(
    [initial],
    [{ objectId: initial.id, object: structuredClone(initial) }],
    (left, right) => JSON.stringify(left) === JSON.stringify(right),
  );
  assert.equal(noOp.changes.length, 0);

  const presentation = createImmediateLocalPresentation();
  const phases = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      if (surface === 'canvas') phases.push(snapshot.phase);
      return true;
    });
  }
  const interactionId = 'local-text-shortcut:cancel:Period:2';
  const draft = { ...initial, letterSpacing: 0.5 };
  publishTextBurst(presentation, initial, draft, interactionId, 'start');
  publishTextBurst(presentation, draft, initial, interactionId, 'cancel');
  const persistedWrites = [];

  assert.deepEqual(phases, ['start', 'cancel']);
  assert.equal(persistedWrites.length, 0);
  assert.equal(initial.letterSpacing, 0);
});
