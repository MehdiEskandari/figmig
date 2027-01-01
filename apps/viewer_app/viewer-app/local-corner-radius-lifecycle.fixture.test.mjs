import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createInstalledAppearanceHarness, installedNative, installedRegistration, observeInstalledAppearancePresentation } from './inspector-appearance-native-test-support.mjs';
import { smoothedRectPathData, smoothedRectPathSegmentCount } from './corner-smoothing-geometry.js';

import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
  immediateLocalPresentationAccessibilityHint,
} from '../state/immediate-local-presentation.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/333ff5678878/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const decodedFixture = manifest.nodes.find((node) => node.id === '4917:8509');
const iosManifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/30e2eb6936be4fc99413837db6a934d2/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const iosRadiusFixture = iosManifest.nodes.find((node) => node.id === '1:20245');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function frozenCornerRadii(radius) {
  return Object.freeze({
    topLeft: radius,
    topRight: radius,
    bottomRight: radius,
    bottomLeft: radius,
  });
}

function localFixtureRecord() {
  assert.ok(decodedFixture);
  return Object.freeze({
    id: `local-corner-radius:${decodedFixture.id}`,
    pageId: decodedFixture.pageId,
    kind: 'rectangle',
    name: `${decodedFixture.name} local corner-radius fixture`,
    x: decodedFixture.x,
    y: decodedFixture.y,
    width: decodedFixture.width,
    height: decodedFixture.height,
    strokeWeight: decodedFixture.strokeWeight,
    cornerRadius: 2.67,
    cornerRadii: frozenCornerRadii(2.67),
  });
}

function recordWithRadius(record, radius) {
  return Object.freeze({
    ...record,
    cornerRadius: radius,
    cornerRadii: frozenCornerRadii(radius),
  });
}

function roundedRectPath(record) {
  const width = Number(record.width);
  const height = Number(record.height);
  const radii = record.cornerRadii;
  const topLeft = Math.min(Math.max(Number(radii?.topLeft) || 0, 0), width / 2, height / 2);
  const topRight = Math.min(Math.max(Number(radii?.topRight) || 0, 0), width / 2, height / 2);
  const bottomRight = Math.min(Math.max(Number(radii?.bottomRight) || 0, 0), width / 2, height / 2);
  const bottomLeft = Math.min(Math.max(Number(radii?.bottomLeft) || 0, 0), width / 2, height / 2);
  return [
    `M ${topLeft} 0`,
    `H ${width - topRight}`,
    `Q ${width} 0 ${width} ${topRight}`,
    `V ${height - bottomRight}`,
    `Q ${width} ${height} ${width - bottomRight} ${height}`,
    `H ${bottomLeft}`,
    `Q 0 ${height} 0 ${height - bottomLeft}`,
    `V ${topLeft}`,
    `Q 0 0 ${topLeft} 0`,
    'Z',
  ].join(' ');
}

function assertNonblankRadiusRecord(record) {
  assert.equal(record.kind, 'rectangle');
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  assert.ok(record.cornerRadius >= 0);
  assert.ok(record.cornerRadius <= Math.min(record.width, record.height) / 2);
  assert.deepEqual(
    Object.values(record.cornerRadii),
    Array(4).fill(record.cornerRadius),
  );
  assert.match(roundedRectPath(record), /^M [\s\S]+Q [\s\S]+Z$/);
}

test('decoded rounded Variables vector locks the local radius fixture', () => {
  const localRecord = localFixtureRecord();
  assert.deepEqual(
    [
      decodedFixture.id,
      decodedFixture.name,
      decodedFixture.type,
      decodedFixture.pageId,
      decodedFixture.parentId,
      decodedFixture.x,
      decodedFixture.y,
      decodedFixture.width,
      decodedFixture.height,
      decodedFixture.strokeWeight,
      decodedFixture.visible,
    ],
    [
      '4917:8509',
      'Rectangle',
      'VECTOR',
      '4917:8493',
      '4917:8508',
      -1254,
      994,
      25,
      13,
      1,
      true,
    ],
  );
  assert.equal(
    decodedFixture.vectorPaths[0].svgPath,
    'M 0 2.67 C 0 1.19 1.19 0 2.67 0 L 22.33 0 C 23.81 0 25 1.19 25 2.67 L 25 10.33 C 25 11.81 23.81 13 22.33 13 L 2.67 13 C 1.19 13 0 11.81 0 10.33 L 0 2.67 Z',
  );
  assert.deepEqual(
    [
      localRecord.id,
      localRecord.pageId,
      localRecord.width,
      localRecord.height,
      localRecord.cornerRadius,
    ],
    ['local-corner-radius:4917:8509', '4917:8493', 25, 13, 2.67],
  );
  assertNonblankRadiusRecord(localRecord);
});

test('local radius lifecycle has one canonical publication path and balanced pointer/history terminals', () => {
  const start = sourceBetween(
    'function startLocalRadiusDrag(objectId, corner, event)',
    'function documentTextPathControlElements(nodeId = selectedNode()?.id)',
  );
  const cancel = sourceBetween(
    'function cancelLocalRadiusDrag(event = null)',
    'function updateLocalRadiusDrag(event)',
  );
  const update = sourceBetween(
    'function updateLocalRadiusDrag(event)',
    'function finishLocalRadiusDrag(event)',
  );
  const finish = sourceBetween(
    'function finishLocalRadiusDrag(event)',
    'function cancelLocalResize(event = null)',
  );
  const radiusMath = sourceBetween(
    'function updateLocalObjectCornerRadius(item, corner, point, radiusState)',
    'function startLocalPointDrag(objectId, pointIndex, event)',
  );

  assert.match(start, /pushLocalMutationHistorySnapshot\('edit local corner radius'\)/);
  assert.match(start, /interactionId: nextImmediatePointerInteractionId\(\s*'local-corner-radius'/);
  assert.ok(
    start.indexOf('beginLocalScenePaintPreview([object.id])')
      < start.indexOf('publishImmediateLocalObjectPresentation('),
  );
  assert.match(start, /interactionId: state\.localRadiusDrag\.interactionId/);
  assert.match(start, /phase: 'start'/);
  assert.match(start, /setPointerCaptureSafe\(el\.sceneStage, event\.pointerId\)/);
  assert.doesNotMatch(
    start,
    /state\.localObjects\s*=|syncLocalObjectsDom\(|syncLocalRadiusDragTooltip\(|renderCanvas\(|requestAnimationFrame/,
  );

  assert.match(update, /updateLocalObjectCornerRadius\(/);
  assert.match(update, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(update, /interactionId: radiusState\.interactionId/);
  assert.match(update, /phase: 'update'/);
  assert.doesNotMatch(
    update,
    /state\.localObjects\s*=|syncLocalObjectsDom\(|syncLocalCornerRadiusInspectorDom\(|renderCanvas\(|requestAnimationFrame/,
  );

  assert.match(cancel, /releasePointerCaptureSafe\(el\.sceneStage, radiusState\.pointerId\)/);
  assert.match(cancel, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(cancel, /interactionId: radiusState\.interactionId/);
  assert.match(cancel, /phase: 'cancel'/);
  assert.match(cancel, /restoreLocalHistoryCursor\(radiusState\.historyCursor\)/);
  assert.ok(
    cancel.indexOf("phase: 'cancel'")
      < cancel.indexOf('scheduleLocalScenePaintPreviewRelease()'),
  );
  assert.doesNotMatch(
    cancel,
    /state\.localObjects\s*=|syncLocalObjectsDom\(|syncLocalCornerRadiusInspectorDom\(|renderCanvas\(|requestAnimationFrame/,
  );

  assert.match(finish, /const changed =/);
  assert.match(finish, /releasePointerCaptureSafe\(el\.sceneStage, radiusState\.pointerId\)/);
  assert.match(finish, /clearRadiusDragTooltips\(\)/);
  assert.match(finish, /publishImmediateLocalObjectPresentation\(/);
  assert.match(finish, /interactionId: radiusState\.interactionId/);
  assert.match(finish, /phase: 'commit'/);
  assert.match(
    finish,
    /if \(changed\) \{\s*persistLocalScene\(\);\s*\} else \{\s*restoreLocalHistoryCursor\(radiusState\.historyCursor\)/,
  );
  assert.ok(finish.indexOf("phase: 'commit'") < finish.indexOf('persistLocalScene()'));
  assert.ok(
    finish.indexOf("phase: 'commit'")
      < finish.indexOf('scheduleLocalScenePaintPreviewRelease()'),
  );
  assert.doesNotMatch(
    finish,
    /state\.localObjects\s*=|syncLocalObjectsDom\(|syncLocalCornerRadiusInspectorDom\(|syncRadiusDragTooltip\(|renderCanvas\(|requestAnimationFrame/,
  );

  assert.match(radiusMath, /signedLocalCornerRadiusDistance\(item, corner, point\)/);
  assert.match(radiusMath, /utils\.clamp\(currentDistance, 0, maxLocalCornerRadius\(item\)\)/);
  for (const corner of ['topLeft', 'topRight', 'bottomRight', 'bottomLeft']) {
    assert.match(radiusMath, new RegExp(`${corner}: roundedRadius`));
  }
});

function installedRadiusHarness(entries) {
  const h = createInstalledAppearanceHarness({ fixtureEntries: entries }), { env } = h;
  env.utils.clamp = (value, min, max) => Math.max(min, Math.min(value, max));
  Object.assign(env, { smoothedRectPathData, smoothedRectPathSegmentCount,
    roundedRectPathNodeTypes: new Set(['FRAME', 'RECTANGLE', 'ROUNDED_RECTANGLE', 'SYMBOL', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE']),
    authoredVectorPathMatchesCurrentBox: () => true });
  for (const name of ['figmaCornerRadiiValues', 'nativeVectorPathRecord', 'clampCornerRadiusMetric',
    'normalizedCornerRadiiForSize', 'roundedRectPathData', 'roundedRectPathDataForNode', 'nodeWithGeneratedRoundedRectPath']) {
    env[name] = installedNative(name, env);
  }
  env.inspectorAppearanceCommands = installedRegistration('inspectorAppearanceCommands', env);
  env.inspectorAppearanceUi.readUi = () => ({ individualCornersOpen: true });
  return h;
}

test('installed local and mixed radius inputs capture complete owners and cancel before releasing their history', () => {
  assert.deepEqual([iosRadiusFixture?.id, iosRadiusFixture?.name, iosRadiusFixture?.type,
    iosRadiusFixture?.layoutMode, iosRadiusFixture?.cornerRadius, iosRadiusFixture?.width, iosRadiusFixture?.height],
  ['1:20245', 'Metric item', 'FRAME', 'HORIZONTAL', 4, 346.67, 90]);
  const local = localFixtureRecord();
  for (const mixed of [false, true]) for (const target of ['cornerRadius', 'topLeft']) {
    const entries = [
      ...(mixed ? [{ owner: 'document', sourceId: iosRadiusFixture.id, pageId: local.pageId,
        record: { ...structuredClone(iosRadiusFixture), pageId: local.pageId } }] : []),
      { owner: 'local', sourceId: local.id, pageId: local.pageId, record: local },
    ];
    const h = installedRadiusHarness(entries), transport = observeInstalledAppearancePresentation(h);
    const before = structuredClone({ nodes: [...h.documents.values()], locals: h.state.localObjects });
    const initialRedo = { fixture: 'existing redo' };h.localHistory.redo.push(initialRedo);
    const operation = h.operation(), token = h.owner.begin(target, 'input', operation);assert.ok(token);
    assert.equal(h.owner.preview(token, { kind: 'value', value: 4 }, operation), true);
    assert.equal(h.owner.preview(token, { kind: 'value', value: 5.5 }, operation), true);
    assert.equal(h.localHistory.undo.length, 1);
    assert.deepEqual(h.localHistory.undo[0].localObjects, before.locals);
    if (mixed) assert.deepEqual(h.localHistory.undo[0].nodes, before.nodes);
    const localDraft = h.state.localObjects[0];
    assert.equal(localDraft.cornerRadii.topLeft, 5.5);
    assert.equal(localDraft.cornerRadii.topRight, target === 'cornerRadius' ? 5.5 : 2.67);
    const documentDraft = [...h.documents.values()][0];
    if (documentDraft) assert.ok(documentDraft.vectorPaths[0].svgPath, 'actual rounded-path generator');
    assert.equal(h.owner.finish(token, 'cancel', operation), true);
    assert.deepEqual([...h.documents.values()], before.nodes);
    assert.deepEqual(h.state.localObjects, before.locals);
    assert.deepEqual(h.localHistory.undo, []);assert.equal(h.localHistory.redo[0], initialRedo);
    assert.equal(h.events.filter(event => event[0] === 'persist').length, 1);
    assert.equal(transport.publications.at(-1).snapshot.phase, 'cancel');
    for (const publication of transport.publications) {
      const snapshot = publication.snapshot;
      assert.deepEqual(transport.deliveries.filter(entry => entry.snapshot === snapshot).map(entry => entry.surface), IMMEDIATE_LOCAL_PRESENTATION_SURFACES);
      assert.ok(snapshot.recordChanges.every(change => change.record.width > 0 && change.record.height > 0));
    }
    const eventCount = h.events.length;
    assert.equal(h.owner.preview(token, { kind: 'value', value: 6 }, operation), false);
    assert.equal(h.events.length, eventCount, 'released token cannot publish or mutate again');
  }
});

test('installed local radius commit preserves one complete history record and rejects inherited locks before writes', () => {
  const record = localFixtureRecord(), entry = { owner: 'local', sourceId: record.id, pageId: record.pageId, record };
  const h = installedRadiusHarness([entry]), original = structuredClone(h.state.localObjects);
  const operation = h.operation(), token = h.owner.begin('cornerRadius', 'input', operation);assert.ok(token);
  assert.equal(h.owner.preview(token, { kind: 'value', value: 4 }, operation), true);
  assert.equal(h.owner.preview(token, { kind: 'value', value: 5 }, operation), true);
  const committed = structuredClone(h.state.localObjects);
  assert.equal(h.owner.finish(token, 'commit', operation), true);
  assert.equal(h.owner.result(token).status, 'committed');assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0].localObjects, original);
  assert.deepEqual(h.state.localObjects, committed);
  const serialized = structuredClone(committed);
  assert.equal(serialized[0].parentId, undefined);delete serialized[0].parentId;
  assert.deepEqual(JSON.parse(JSON.stringify(h.state.localObjects)), serialized, 'complete JSON record preserves every defined field');
  assert.equal(h.events.filter(event => event[0] === 'persist').length, 1);
  const locked = installedRadiusHarness([{ ...entry, locked: true }]);
  assert.equal(locked.owner.begin('cornerRadius', 'input', locked.operation()), null);
  assert.deepEqual(locked.events, []);assert.deepEqual(locked.localHistory.undo, []);
});

test('radius record transport retains atomic five-surface replay and serialization across explicit lifecycle phases', () => {
  const original = localFixtureRecord();
  const cancelledDraft = recordWithRadius(original, 5.5);
  const committed = recordWithRadius(original, 4);
  const persisted = new Map();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation({
    derive: (record) => ({
      inspectorNode: record,
      worldRect: {
        x: record.x,
        y: record.y,
        width: record.width,
        height: record.height,
      },
    }),
  });
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      assertNonblankRadiusRecord(snapshot.record);
      const accessibilityHint = immediateLocalPresentationAccessibilityHint(snapshot);
      deliveries.get(surface).push({
        snapshot,
        revision: snapshot.revision,
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        radius: snapshot.record.cornerRadius,
        path: roundedRectPath(snapshot.record),
        accessibilityHint,
      });
      return accessibilityHint.length > 0;
    });
  }
  const publish = (previousRecord, record, interactionId, phase, persist = false) => {
    const publication = presentation.publish({
      owner: 'local',
      targetId: record.id,
      previousRecord,
      record,
      source: 'canvas-local-corner-radius',
      kind: 'appearance',
      interactionId,
      phase,
    });
    if (persist) {
      persisted.set(record.id, JSON.stringify(record));
    }
    return publication;
  };

  publish(original, original, 'local-radius-cancel', 'start');
  publish(original, cancelledDraft, 'local-radius-cancel', 'update');
  publish(cancelledDraft, original, 'local-radius-cancel', 'cancel');

  publish(original, original, 'local-radius-commit', 'start');
  publish(original, committed, 'local-radius-commit', 'update');
  publish(committed, committed, 'local-radius-commit', 'commit', true);
  publish(committed, original, 'local-radius-commit', 'undo');
  publish(original, committed, 'local-radius-commit', 'redo', true);

  assert.deepEqual(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    ['canvas', 'selection', 'layers', 'inspector', 'accessibility'],
  );
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const frames = deliveries.get(surface);
    assert.deepEqual(
      frames.map(({ revision, phase, radius }) => [revision, phase, radius]),
      [
        [1, 'start', 2.67],
        [2, 'update', 5.5],
        [3, 'cancel', 2.67],
        [4, 'start', 2.67],
        [5, 'update', 4],
        [6, 'commit', 4],
        [7, 'undo', 2.67],
        [8, 'redo', 4],
      ],
    );
    assert.deepEqual(
      frames.slice(0, 3).map(({ interactionId }) => interactionId),
      Array(3).fill('local-radius-cancel'),
    );
    assert.deepEqual(
      frames.slice(3).map(({ interactionId }) => interactionId),
      Array(5).fill('local-radius-commit'),
    );
    for (let index = 0; index < frames.length; index += 1) {
      assert.equal(
        frames[index].snapshot,
        deliveries.get(IMMEDIATE_LOCAL_PRESENTATION_SURFACES[0])[index].snapshot,
      );
      assert.ok(frames[index].path.length > 0);
      assert.ok(frames[index].accessibilityHint.length > 0);
    }
  }

  const reloaded = JSON.parse(persisted.get(original.id));
  assert.deepEqual(
    [
      reloaded.id,
      reloaded.pageId,
      reloaded.width,
      reloaded.height,
      reloaded.cornerRadius,
      reloaded.cornerRadii,
    ],
    [
      'local-corner-radius:4917:8509',
      '4917:8493',
      25,
      13,
      4,
      {
        topLeft: 4,
        topRight: 4,
        bottomRight: 4,
        bottomLeft: 4,
      },
    ],
  );
  assertNonblankRadiusRecord(reloaded);
  assert.equal(presentation.getInstrumentation().publicationCount, 8);
  assert.equal(presentation.getInstrumentation().budgetBreachCount, 0);
});
