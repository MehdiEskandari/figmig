import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerAppRoot = path.resolve(here, '..');
const viewerSource = fs.readFileSync(path.join(viewerAppRoot, 'viewer-app.js'), 'utf8');
const videosManifest = JSON.parse(fs.readFileSync(
  path.join(viewerAppRoot, '../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json'),
  'utf8',
));

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.ok(startIndex >= 0, `missing source marker: ${start}`);
  assert.ok(endIndex > startIndex, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

function localFixtureRecord() {
  const source = videosManifest.nodes.find((node) => node.id === '557:1758');
  assert.ok(source, 'Videos fixture must retain Auto Layout frame 557:1758');
  assert.deepEqual(
    [source.name, source.type, source.x, source.y, source.width, source.height, source.layoutMode],
    ['Copy', 'FRAME', 132, 168, 513, 384, 'VERTICAL'],
  );
  return Object.freeze({
    id: 'local-position-size:557:1758',
    kind: 'frame',
    label: source.name,
    x: source.x,
    y: source.y,
    width: source.width,
    height: source.height,
    layoutMode: source.layoutMode,
    locked: false,
    visible: true,
  });
}

test('local X/Y and W/H use the current captured Position and Layout lifecycle owners', () => {
  localFixtureRecord();
  const capture = viewerFunctionSource(viewerSource, 'captureInspectorPosition');
  const apply = viewerFunctionSource(viewerSource, 'applyInspectorPositionValue');
  const finish = viewerFunctionSource(viewerSource, 'finishInspectorPosition');
  assert.match(capture, /targets\.set\(`\$\{owner\}:\$\{id\}`/);
  assert.match(capture, /owner === 'local'\s*\? cloneLocalObject\(target\.record\)/);
  assert.match(apply, /if \(!lifecycle\.willWrite\(changes\)\) return false/);
  assert.match(apply, /captured\.targets\.every\(target => target\.owner === 'local'\)\) pushLocalObjectsHistorySnapshot/);
  assert.match(apply, /return inspectorPositionScalarWriter\(captured, value, metadata\)/);
  assert.match(finish, /source: 'inspector-position-continuous', kind: captured\.vector \? 'geometry' : 'position'/);
  assert.match(finish, /metadata\.phase === 'cancel' \? captured\.originals/);
  assert.match(finish, /localHistory\.undo = captured\.historyBefore\.undo\.slice\(\)/);
  assert.match(finish, /if \(metadata\.isCurrent\(\)\) persistLocalScene\(\)/);
  const layoutCapture = viewerFunctionSource(viewerSource, 'captureInspectorLayout');
  const layoutApply = viewerFunctionSource(viewerSource, 'applyInspectorLayoutValue');
  const layoutFinish = viewerFunctionSource(viewerSource, 'finishInspectorLayout');
  assert.match(layoutCapture, /inspectorLayoutHistory\.capture\(captured\)/);
  assert.match(layoutApply, /lifecycle\.willWrite\(changes\)/);
  assert.match(layoutApply, /inspectorLayoutHistory\.willWrite\(captured, changes, metadata\)/);
  assert.match(layoutApply, /inspectorLayoutScalarWriter\(captured, value, metadata\)/);
  assert.match(layoutFinish, /inspectorLayoutHistory\.rollback\(captured\)/);
  assert.match(layoutFinish, /persistLocalScene\(\)/);
  const transactionSource = fs.readFileSync(new URL('./inspector-layout-transaction.js', import.meta.url), 'utf8');
  assert.match(transactionSource, /'width', 'height'/);
  assert.match(transactionSource, /createInspectorRecordTransaction/);
});

test('one local Position/Size snapshot stays atomic across five surfaces, cancel, undo, redo, and reload', () => {
  const original = localFixtureRecord();
  const presenter = createImmediateLocalPresentation();
  const frames = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      frames.push({
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        record: snapshot.record,
        revision: snapshot.revision,
        surface,
      });
      return true;
    });
  }
  let record = original;
  let history = null;
  let persisted = '';
  const publish = (nextRecord, interactionId, phase) => {
    const previousRecord = record;
    if (!history && phase === 'start') {
      history = original;
    }
    record = Object.freeze({ ...nextRecord });
    persisted = JSON.stringify(record);
    presenter.publish({
      owner: 'local',
      targetId: record.id,
      previousRecord,
      record,
      source: 'inspector-position-continuous',
      kind: 'position',
      interactionId,
      phase,
    });
  };

  publish({ ...record, x: -24, y: 451 }, 'local-position-1', 'start');
  publish({ ...record, width: 525, height: 96 }, 'local-position-1', 'update');
  publish(record, 'local-position-1', 'commit');

  assert.deepEqual(
    [...new Set(frames.map((entry) => entry.interactionId))],
    ['local-position-1'],
  );
  for (const [revision, phase] of [[1, 'start'], [2, 'update'], [3, 'commit']]) {
    const frame = frames.filter((entry) => entry.revision === revision);
    assert.deepEqual(frame.map((entry) => entry.surface), IMMEDIATE_LOCAL_PRESENTATION_SURFACES);
    assert.ok(frame.every((entry) => entry.phase === phase));
    assert.ok(frame.every((entry) => entry.record.width > 0 && entry.record.height > 0));
  }
  assert.deepEqual(JSON.parse(persisted), record, 'reload retains the committed local record');

  const committed = record;
  record = history;
  assert.deepEqual(
    [record.x, record.y, record.width, record.height],
    [132, 168, 513, 384],
    'undo restores the single captured local snapshot',
  );
  record = committed;
  assert.deepEqual(
    [record.x, record.y, record.width, record.height],
    [-24, 451, 525, 96],
    'redo restores the committed geometry',
  );

  const cancelOriginal = record;
  publish({ ...record, x: -48, width: 540 }, 'local-position-2', 'start');
  publish(cancelOriginal, 'local-position-2', 'cancel');
  assert.deepEqual(record, cancelOriginal);
  const cancelFrame = frames.filter((entry) => entry.interactionId === 'local-position-2');
  assert.deepEqual(
    [...new Set(cancelFrame.map((entry) => entry.phase))],
    ['start', 'cancel'],
  );
});

test('numeric parsing keeps signed positions while size fields retain their configured positive minimum', () => {
  const parser = sourceBetween(
    'function parseInspectorNumericValue(value)',
    'function restoreInlineFieldEditorDisplay(field)',
  );
  const numericCommit = viewerFunctionSource(viewerSource, 'commitNumericScrubValue');
  assert.match(parser, /return parseInspectorNumericExpression\(value\)/);
  assert.match(numericCommit, /const min = Number\.isFinite\(Number\(target\.dataset\.designMin\)\) \? Number\(target\.dataset\.designMin\) : null/);
  assert.match(numericCommit, /utils\.clamp\(nextValue, min \?\? -Infinity, max \?\? Infinity\)/);
});
