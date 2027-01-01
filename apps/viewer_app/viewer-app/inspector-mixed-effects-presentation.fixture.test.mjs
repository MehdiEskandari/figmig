import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';
import { createTextInspectorPresentationLifecycle } from './text-inspector-presentation-lifecycle.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const effectsSource = readFileSync(new URL('../inspector/effects-section.js', import.meta.url), 'utf8');
const iosManifest = JSON.parse(readFileSync(new URL(
  '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
  import.meta.url,
), 'utf8'));

function sourceBetween(startMarker, endMarker, source = viewerSource) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing source boundary ${endMarker}`);
  return source.slice(start, end);
}

function mixedEffectsFixture() {
  const decoded = iosManifest.nodes.find((node) => node.id === '6:804');
  assert.deepEqual({
    id: decoded?.id,
    pageId: decoded?.pageId,
    name: decoded?.name,
    type: decoded?.type,
    visible: decoded?.visible,
    locked: decoded?.locked,
    width: decoded?.width,
    height: decoded?.height,
    effects: decoded?.effects?.map((effect) => ({
      type: effect.type,
      color: effect.color,
      offset: effect.offset,
      radius: effect.radius,
      spread: effect.spread,
      showShadowBehindNode: effect.showShadowBehindNode,
    })),
  }, {
    id: '6:804',
    pageId: '5:54',
    name: 'Dark Mode=False, Selected=True, Icon=False',
    type: 'SYMBOL',
    visible: true,
    locked: false,
    width: 174,
    height: 28,
    effects: [
      {
        type: 'DROP_SHADOW',
        color: 'rgba(0, 0, 0, 0.04)',
        offset: { x: 0, y: 3 },
        radius: 1,
        spread: 0,
        showShadowBehindNode: true,
      },
      {
        type: 'DROP_SHADOW',
        color: 'rgba(0, 0, 0, 0.12)',
        offset: { x: 0, y: 3 },
        radius: 8,
        spread: 0,
        showShadowBehindNode: true,
      },
    ],
  });
  return {
    documentRecord: Object.freeze(structuredClone(decoded)),
    localRecord: Object.freeze({
      ...structuredClone(decoded),
      id: `local-mixed-effects:${decoded.id}`,
      kind: 'frame',
      sourceLocalObjectId: `local-mixed-effects:${decoded.id}`,
      x: decoded.x + decoded.width + 24,
      locked: false,
    }),
  };
}

function effectWithField(record, index, field, value) {
  const effects = structuredClone(record.effects);
  if (field === 'offset.x' || field === 'offset.y') {
    const axis = field.split('.')[1];
    effects[index] = {
      ...effects[index],
      offset: {
        ...(effects[index].offset || {}),
        [axis]: value,
      },
    };
  } else if (field === 'opacity') {
    effects[index] = {
      ...effects[index],
      color: String(effects[index].color || '').replace(
        /rgba\(([^,]+),\s*([^,]+),\s*([^,]+),\s*[^)]+\)/,
        `rgba($1, $2, $3, ${value})`,
      ),
    };
  } else {
    effects[index] = { ...effects[index], [field]: value };
  }
  return Object.freeze({ ...record, effects });
}

function assertNonblankEffectRecord(record) {
  assert.ok(record?.id);
  assert.notEqual(record.visible, false);
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  assert.ok(Array.isArray(record.effects));
  assert.ok(record.effects.length > 0);
}

test('decoded iOS shadow and controlled local mirror lock the compatible mixed Effects route', () => {
  const fixture = mixedEffectsFixture();
  assert.deepEqual(
    fixture.localRecord.effects.map((effect) => effect.type),
    fixture.documentRecord.effects.map((effect) => effect.type),
  );
  assert.equal(fixture.documentRecord.effects[0].radius, 1);
  assert.equal(fixture.documentRecord.effects[0].offset.y, 3);
  assert.match(fixture.documentRecord.effects[0].color, /0\.04\)$/);
});

test('mixed Effects owns compatibility, full-record preview, terminal persistence, and cancel', () => {
  const action = sourceBetween(
    'function inspectorMixedEffectsPresentationAction(index = null)',
    'function effectInspectorPresentationKey(input, index)',
  );
  const key = sourceBetween(
    'function effectInspectorPresentationKey(input, index)',
    'function effectInspectorPresentationOptions(input, index, interactive, phase = \'commit\')',
  );
  const preview = sourceBetween(
    'function beginMixedEffectInspectorPresentationPreview(',
    'function finishMixedEffectInspectorPresentationPreview(',
  );
  const terminal = sourceBetween(
    'function finishMixedEffectInspectorPresentationPreview(',
    'function beginLocalPaintEffectPresentationPreview(',
  );
  const mutation = sourceBetween(
    'function updateEffectLayer(index, mutator, options = {})',
    'function syncActiveEffectMenuIndex(',
  );
  const numeric = sourceBetween(
    'function commitEffectPopoverField(input, options = {})',
    'function cancelEffectPopoverFieldPreview(input)',
  );
  const cancel = sourceBetween(
    'function cancelEffectPopoverFieldPreview(input)',
    'function commitEffectColorField(input, options = {})',
  );
  const mixedPanel = viewerFunctionSource(viewerSource, 'designMultiSelectionPanelMarkup');
  const pointerCancel = sourceBetween(
    "el.designFlyoutRoot?.addEventListener('pointercancel', (event) => {",
    "el.designFlyoutRoot?.addEventListener('focusout', (event) => {",
  );
  const mixedRows = sourceBetween(
    'function designEffectsSectionMarkup(node, options = {})',
    'function inspectEffectsSectionMarkup(selectionTarget)',
    effectsSource,
  );

  assert.match(action, /selection\.entries\.some\(\(entry\) => entry\?\.locked === true\)/);
  assert.match(action, /nodes\.some\(\(node\) => node\?\.effectStyleRef\)/);
  assert.match(action, /effects\.length !== effectCount/);
  assert.match(action, /effectTypeValue\(effect\) === effectTypeValue\(effectLists\[0\]\[effectIndex\]\)/);
  assert.match(key, /multi:\$\{selectionKey\}:effects:\$\{index\}:\$\{field\}/);
  assert.match(preview, /const documentRecords = new Map\(\)/);
  assert.match(preview, /const localRecords = new Map\(\)/);
  assert.match(preview, /beginInspectorMultiSelectionMutationPreview\(/);
  assert.match(terminal, /preview\.historyCaptured !== true/);
  assert.match(terminal, /persist:\s*!cancel/);
  assert.match(terminal, /publishWhenUnchanged:\s*true/);
  assert.match(terminal, /restoreLocalHistoryCursor\(preview\.historyCursor\)/);
  assert.match(mutation, /beginMixedEffectInspectorPresentationPreview\(/);
  assert.match(mutation, /persist:\s*mixedPresentation && options\.interactionId[\s\S]*\? false/);
  assert.match(mutation, /multiPreview\.historyCaptured = true/);
  assert.match(numeric, /finishMixedEffectInspectorPresentationPreview\(presentation\)/);
  assert.match(cancel, /source:\s*'inspector-effect-field-cancel'/);
  assert.match(
    mixedPanel,
    /const mixedEffectsMarkup = sharedEffectStyle[\s\S]*inspectorMixedEffectsPresentationAction\(\)[\s\S]*designEffectsSectionMarkup\(aggregate,\s*\{[\s\S]*mixedNumericOnly:\s*true/,
  );
  assert.match(pointerCancel, /cancelEffectPopoverFieldPreview\(effectField\)/);
  assert.match(mixedRows, /const mixedNumericOnly = options\.mixedNumericOnly === true/);
  assert.match(mixedRows, /mixedNumericOnly \? '' :/);
  assert.match(mixedRows, /!mixedNumericOnly && effects\.length > 1/);
});

test('mixed Effects publishes one five-surface snapshot through update, commit, cancel, undo, redo, and reload', () => {
  const fixture = mixedEffectsFixture();
  const presenter = createImmediateLocalPresentation();
  const frames = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      frames.push({ snapshot, surface });
      return true;
    });
  }

  let documentRecord = fixture.documentRecord;
  let localRecord = fixture.localRecord;
  let history = null;
  let historyCount = 0;
  let persistCount = 0;
  let persisted = '';
  const lifecycle = createTextInspectorPresentationLifecycle({
    idPrefix: 'mixed-effects',
  });
  const selectionKey = [
    `document:${documentRecord.id}`,
    `local:${localRecord.id}`,
  ].sort().join(',');
  const publish = (nextDocument, nextLocal, metadata, options = {}) => {
    const previousDocument = documentRecord;
    const previousLocal = localRecord;
    const changed = (
      JSON.stringify(previousDocument) !== JSON.stringify(nextDocument)
      || JSON.stringify(previousLocal) !== JSON.stringify(nextLocal)
    );
    if (changed && !history) {
      history = [previousDocument, previousLocal];
      historyCount += 1;
    }
    documentRecord = Object.freeze(nextDocument);
    localRecord = Object.freeze(nextLocal);
    if (options.persist === true) {
      persisted = JSON.stringify([documentRecord, localRecord]);
      persistCount += 1;
    }
    const publication = presenter.publish({
      owner: 'document',
      targetId: documentRecord.id,
      previousRecord: previousDocument,
      record: documentRecord,
      relatedChanges: [
        {
          owner: 'document',
          targetId: documentRecord.id,
          previousRecord: previousDocument,
          record: documentRecord,
        },
        {
          owner: 'local',
          targetId: localRecord.id,
          previousRecord: previousLocal,
          record: localRecord,
        },
      ],
      source: 'inspector-effect-field',
      kind: 'effects',
      ...metadata,
    });
    assert.equal(publication.atomic, true);
    assert.equal(publication.timing.withinBudget, true);
  };

  const radiusKey = `${selectionKey}:effects:0:radius`;
  const start = lifecycle.update(radiusKey);
  const update = lifecycle.update(radiusKey);
  const commit = lifecycle.finish(radiusKey);
  assert.equal(start.interactionId, update.interactionId);
  assert.equal(update.interactionId, commit.interactionId);
  publish(
    effectWithField(documentRecord, 0, 'radius', 4),
    effectWithField(localRecord, 0, 'radius', 4),
    start,
  );
  publish(
    effectWithField(documentRecord, 0, 'radius', 6),
    effectWithField(localRecord, 0, 'radius', 6),
    update,
  );
  publish(documentRecord, localRecord, commit, { persist: true });

  assert.equal(historyCount, 1);
  assert.equal(persistCount, 1);
  assert.equal(persisted, JSON.stringify([documentRecord, localRecord]));
  for (const [revision, phase] of [[1, 'start'], [2, 'update'], [3, 'commit']]) {
    const revisionFrames = frames.filter(({ snapshot }) => snapshot.revision === revision);
    assert.deepEqual(
      revisionFrames.map(({ surface }) => surface),
      IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    );
    assert.equal(new Set(revisionFrames.map(({ snapshot }) => snapshot)).size, 1);
    assert.ok(revisionFrames.every(({ snapshot }) => (
      snapshot.phase === phase
      && snapshot.recordChanges.length === 2
      && snapshot.recordChanges.every(({ record }) => {
        assertNonblankEffectRecord(record);
        return true;
      })
    )));
  }

  const committed = [documentRecord, localRecord];
  [documentRecord, localRecord] = history;
  assert.deepEqual(
    [documentRecord.effects[0].radius, localRecord.effects[0].radius],
    [1, 1],
  );
  [documentRecord, localRecord] = committed;
  assert.deepEqual(
    [documentRecord.effects[0].radius, localRecord.effects[0].radius],
    [6, 6],
  );
  [documentRecord, localRecord] = JSON.parse(persisted);
  assert.deepEqual(
    [documentRecord.effects[0].radius, localRecord.effects[0].radius],
    [6, 6],
  );

  const cancelOriginal = [documentRecord, localRecord];
  const offsetKey = `${selectionKey}:effects:0:offset.y`;
  const cancelStart = lifecycle.update(offsetKey);
  publish(
    effectWithField(documentRecord, 0, 'offset.y', 12),
    effectWithField(localRecord, 0, 'offset.y', 12),
    cancelStart,
  );
  const cancel = lifecycle.finish(offsetKey, 'cancel');
  publish(cancelOriginal[0], cancelOriginal[1], cancel);
  assert.deepEqual([documentRecord, localRecord], cancelOriginal);
  assert.equal(historyCount, 1);
  assert.equal(persistCount, 1);

  const noopKey = `${selectionKey}:effects:0:opacity`;
  const noopStart = lifecycle.update(noopKey);
  publish(documentRecord, localRecord, noopStart);
  const noopCancel = lifecycle.finish(noopKey, 'cancel');
  publish(documentRecord, localRecord, noopCancel);
  assert.equal(historyCount, 1);
  assert.equal(persistCount, 1);
});
