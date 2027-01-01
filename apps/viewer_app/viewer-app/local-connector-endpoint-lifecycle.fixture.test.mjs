import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
  immediateLocalPresentationAccessibilityHint,
} from '../state/immediate-local-presentation.js';
import { nativeLineConstrainedEndpoint } from './native-line-geometry-utils.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/333ff5678878/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const decodedConnector = manifest.nodes.find((node) => node.id === '3169:1357');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function localConnectorFixture() {
  assert.ok(decodedConnector);
  return Object.freeze({
    id: `local-connector-endpoint:${decodedConnector.id}`,
    pageId: decodedConnector.pageId,
    kind: 'arrow',
    name: `${decodedConnector.name} local endpoint fixture`,
    x1: decodedConnector.x,
    y1: decodedConnector.y,
    x2: decodedConnector.x + decodedConnector.width,
    y2: decodedConnector.y + decodedConnector.height,
    strokeWeight: decodedConnector.strokeWeight,
    strokeStartCap: decodedConnector.strokeStartCap,
    strokeEndCap: decodedConnector.strokeEndCap,
  });
}

function connectorWithEndpoint(record, handle, point) {
  if (handle === 'start') {
    return Object.freeze({
      ...record,
      x1: point.x,
      y1: point.y,
    });
  }
  return Object.freeze({
    ...record,
    x2: point.x,
    y2: point.y,
  });
}

function localConnectorBounds(record) {
  const strokePadding = Math.max(Number(record.strokeWeight) || 1, 1) / 2;
  const minX = Math.min(record.x1, record.x2) - strokePadding;
  const minY = Math.min(record.y1, record.y2) - strokePadding;
  const maxX = Math.max(record.x1, record.x2) + strokePadding;
  const maxY = Math.max(record.y1, record.y2) + strokePadding;
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

function localConnectorPath(record) {
  return `M ${record.x1} ${record.y1} L ${record.x2} ${record.y2}`;
}

function assertNonblankConnector(record) {
  assert.equal(record.kind, 'arrow');
  assert.ok(Number.isFinite(record.x1));
  assert.ok(Number.isFinite(record.y1));
  assert.ok(Number.isFinite(record.x2));
  assert.ok(Number.isFinite(record.y2));
  assert.notDeepEqual([record.x1, record.y1], [record.x2, record.y2]);
  assert.match(localConnectorPath(record), /^M -?[\d.]+ -?[\d.]+ L -?[\d.]+ -?[\d.]+$/);
  const bounds = localConnectorBounds(record);
  assert.ok(bounds.width > 0);
  assert.ok(bounds.height > 0);
}

test('decoded Variables connector locks a real local endpoint fixture', () => {
  const localConnector = localConnectorFixture();
  assert.deepEqual(
    [
      decodedConnector.id,
      decodedConnector.name,
      decodedConnector.type,
      decodedConnector.pageId,
      decodedConnector.parentId,
      decodedConnector.x,
      decodedConnector.y,
      decodedConnector.width,
      decodedConnector.height,
      decodedConnector.strokeWeight,
      decodedConnector.strokeStartCap,
      decodedConnector.strokeEndCap,
      decodedConnector.connectorLineStyle,
      decodedConnector.cornerRadius,
    ],
    [
      '3169:1357',
      'Connector line',
      'CONNECTOR',
      '3153:1223',
      '3169:1342',
      1875,
      818,
      544.5,
      64,
      3,
      'ROUND',
      'ARROW_LINES',
      'ELBOWED',
      24,
    ],
  );
  assert.deepEqual(
    [
      localConnector.id,
      localConnector.pageId,
      localConnector.x1,
      localConnector.y1,
      localConnector.x2,
      localConnector.y2,
    ],
    [
      'local-connector-endpoint:3169:1357',
      '3153:1223',
      1875,
      818,
      2419.5,
      882,
    ],
  );
  assertNonblankConnector(localConnector);
});

test('local connector endpoint branch owns one canonical lifecycle and preserves endpoint snapping math', () => {
  const resizeMath = sourceBetween(
    'function isLocalConnectorEndpointHandle(item, handle)',
    'function startLocalPointDrag(objectId, pointIndex, event)',
  );
  const start = sourceBetween(
    'function startLocalResize(objectId, handle, event)',
    'function startLocalRadiusDrag(objectId, corner, event)',
  );
  const cancel = sourceBetween(
    'function cancelLocalResize(event = null)',
    'function updateLocalResize(event)',
  );
  const update = sourceBetween(
    'function updateLocalResize(event)',
    'function finishLocalResize(event)',
  );
  const finish = sourceBetween(
    'function finishLocalResize(event)',
    "function pixelSnappedDraftPoint(point, tool, frameTool = '')",
  );
  const handles = sourceBetween(
    'function localResizeHandlesMarkup(item)',
    'function localRadiusHandlesMarkup(item)',
  );

  assert.match(
    resizeMath,
    /\(item\?\.kind === 'line' \|\| item\?\.kind === 'arrow'\)[\s\S]*handle === 'start' \|\| handle === 'end'/,
  );
  assert.match(resizeMath, /if \(item\.kind === 'line' \|\| item\.kind === 'arrow'\)/);
  assert.match(resizeMath, /if \(modifiers\.keepAspect\)/);
  assert.match(resizeMath, /constrainedLineEndpoint\(anchorX, anchorY, point\.worldX, point\.worldY\)/);
  assert.match(resizeMath, /x1: roundMetric\(nextPoint\.x\)/);
  assert.match(resizeMath, /y1: roundMetric\(nextPoint\.y\)/);
  assert.match(resizeMath, /x2: roundMetric\(nextPoint\.x\)/);
  assert.match(resizeMath, /y2: roundMetric\(nextPoint\.y\)/);
  assert.match(handles, /data-local-handle="start"/);
  assert.match(handles, /data-local-handle="end"/);

  assert.match(start, /const connectorEndpoint = isLocalConnectorEndpointHandle\(object, handle\)/);
  assert.match(start, /connectorEndpoint,/);
  assert.match(start, /interactionId: nextImmediatePointerInteractionId\(\s*'local-resize'/);
  assert.ok(
    start.indexOf('beginLocalScenePaintPreview([object.id])')
      < start.indexOf('publishImmediateLocalObjectPresentation('),
  );
  assert.match(start, /interactionId: state\.localResize\.interactionId/);
  assert.match(start, /phase: 'start'/);
  assert.match(
    start,
    /if \(connectorEndpoint\) \{\s*setPointerCaptureSafe\(el\.sceneStage, event\.pointerId\)/,
  );
  assert.match(start, /if \(!connectorEndpoint\) \{\s*syncLocalSelectionDom\(\)/);
  assert.doesNotMatch(start, /state\.localObjects\s*=|syncLocalObjectsDom\(|renderCanvas\(|requestAnimationFrame/);

  assert.match(update, /const resized = resizeLocalObject\(/);
  assert.match(update, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(update, /interactionId: resizeState\.interactionId/);
  assert.match(update, /phase: 'update'/);
  assert.match(update, /publication\.surfaceResults\.canvas === true/);
  assert.ok(
    update.indexOf('syncLocalObjectBranchRecordsFast(')
      < update.indexOf('if (!didPatchScaleObject)'),
  );
  assert.doesNotMatch(update, /state\.localObjects\s*=|syncLocalObjectsDom\(|requestAnimationFrame/);

  assert.match(
    cancel,
    /resizeState\.connectorEndpoint \? el\.sceneStage : el\.viewport/,
  );
  assert.match(cancel, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(cancel, /interactionId: resizeState\.interactionId/);
  assert.match(cancel, /phase: 'cancel'/);
  assert.match(cancel, /restoreLocalHistoryCursor\(resizeState\.historyCursor\)/);
  assert.match(cancel, /if \(!resizeState\.connectorEndpoint\) \{\s*renderCanvas\(/);
  assert.ok(
    cancel.indexOf("phase: 'cancel'")
      < cancel.indexOf('scheduleLocalScenePaintPreviewRelease()'),
  );
  assert.doesNotMatch(cancel, /state\.localObjects\s*=|syncLocalObjectsDom\(|requestAnimationFrame/);

  assert.match(finish, /const changed =/);
  assert.match(
    finish,
    /resizeState\.connectorEndpoint \? el\.sceneStage : el\.viewport/,
  );
  assert.match(finish, /publishImmediateLocalObjectPresentation\(/);
  assert.match(finish, /interactionId: resizeState\.interactionId/);
  assert.match(finish, /phase: 'commit'/);
  assert.match(
    finish,
    /if \(resizeState\.connectorEndpoint && !changed\) \{\s*restoreLocalHistoryCursor\(resizeState\.historyCursor\);\s*\} else \{\s*persistLocalScene\(\)/,
  );
  assert.match(finish, /if \(!resizeState\.connectorEndpoint\) \{\s*renderCanvas\(/);
  assert.ok(finish.indexOf("phase: 'commit'") < finish.indexOf('persistLocalScene()'));
  assert.ok(
    finish.indexOf("phase: 'commit'")
      < finish.indexOf('scheduleLocalScenePaintPreviewRelease()'),
  );
  assert.doesNotMatch(finish, /state\.localObjects\s*=|syncLocalObjectsDom\(|requestAnimationFrame/);
});

test('local endpoint remains atomic and nonblank across five surfaces, cancel, undo, redo, and reload', () => {
  const original = localConnectorFixture();
  const cancelledDraft = connectorWithEndpoint(original, 'end', { x: 2560.25, y: 1010.5 });
  const constrainedPoint = nativeLineConstrainedEndpoint(
    original.x1,
    original.y1,
    2500,
    1150,
  );
  const committed = connectorWithEndpoint(original, 'end', constrainedPoint);
  const persisted = new Map();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation({
    derive: (record) => ({
      inspectorNode: record,
      worldRect: localConnectorBounds(record),
    }),
  });
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      assertNonblankConnector(snapshot.record);
      const accessibilityHint = immediateLocalPresentationAccessibilityHint(snapshot);
      deliveries.get(surface).push({
        snapshot,
        revision: snapshot.revision,
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        start: [snapshot.record.x1, snapshot.record.y1],
        end: [snapshot.record.x2, snapshot.record.y2],
        path: localConnectorPath(snapshot.record),
        bounds: localConnectorBounds(snapshot.record),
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
      source: 'canvas-local-resize',
      kind: 'geometry',
      interactionId,
      phase,
    });
    if (persist) {
      persisted.set(record.id, JSON.stringify(record));
    }
    return publication;
  };

  let historyEntries = 0;
  historyEntries += 1;
  publish(original, original, 'local-endpoint-cancel', 'start');
  publish(original, cancelledDraft, 'local-endpoint-cancel', 'update');
  publish(cancelledDraft, original, 'local-endpoint-cancel', 'cancel');
  historyEntries -= 1;

  historyEntries += 1;
  publish(original, original, 'local-endpoint-commit', 'start');
  publish(original, committed, 'local-endpoint-commit', 'update');
  publish(committed, committed, 'local-endpoint-commit', 'commit', true);
  publish(committed, original, 'local-endpoint-commit', 'undo');
  publish(original, committed, 'local-endpoint-commit', 'redo', true);

  assert.equal(historyEntries, 1);
  assert.deepEqual(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    ['canvas', 'selection', 'layers', 'inspector', 'accessibility'],
  );
  assert.notDeepEqual(constrainedPoint, { x: 2500, y: 1150 });
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const frames = deliveries.get(surface);
    assert.deepEqual(
      frames.map(({ revision, phase }) => [revision, phase]),
      [
        [1, 'start'],
        [2, 'update'],
        [3, 'cancel'],
        [4, 'start'],
        [5, 'update'],
        [6, 'commit'],
        [7, 'undo'],
        [8, 'redo'],
      ],
    );
    assert.deepEqual(
      frames.slice(0, 3).map(({ interactionId }) => interactionId),
      Array(3).fill('local-endpoint-cancel'),
    );
    assert.deepEqual(
      frames.slice(3).map(({ interactionId }) => interactionId),
      Array(5).fill('local-endpoint-commit'),
    );
    assert.deepEqual(frames[2].end, [original.x2, original.y2]);
    assert.deepEqual(frames[5].end, [constrainedPoint.x, constrainedPoint.y]);
    assert.deepEqual(frames[6].end, [original.x2, original.y2]);
    assert.deepEqual(frames[7].end, [constrainedPoint.x, constrainedPoint.y]);
    for (let index = 0; index < frames.length; index += 1) {
      assert.equal(
        frames[index].snapshot,
        deliveries.get(IMMEDIATE_LOCAL_PRESENTATION_SURFACES[0])[index].snapshot,
      );
      assert.ok(frames[index].path.length > 0);
      assert.ok(frames[index].bounds.width > 0);
      assert.ok(frames[index].bounds.height > 0);
      assert.ok(frames[index].accessibilityHint.length > 0);
    }
  }

  const reloaded = JSON.parse(persisted.get(original.id));
  assert.deepEqual(
    [
      reloaded.id,
      reloaded.pageId,
      reloaded.kind,
      reloaded.x1,
      reloaded.y1,
      reloaded.x2,
      reloaded.y2,
      reloaded.strokeStartCap,
      reloaded.strokeEndCap,
    ],
    [
      'local-connector-endpoint:3169:1357',
      '3153:1223',
      'arrow',
      1875,
      818,
      constrainedPoint.x,
      constrainedPoint.y,
      'ROUND',
      'ARROW_LINES',
    ],
  );
  assertNonblankConnector(reloaded);
  assert.equal(presentation.getInstrumentation().publicationCount, 8);
  assert.equal(presentation.getInstrumentation().budgetBreachCount, 0);
});
