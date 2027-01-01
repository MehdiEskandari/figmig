import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';
import { createTextInspectorPresentationLifecycle } from './text-inspector-presentation-lifecycle.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const typographySource = readFileSync(new URL('../inspector/typography-section.js', import.meta.url), 'utf8');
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

function localUnderlineFixture() {
  const decoded = iosManifest.nodes.find((node) => node?.id === '128:124');
  assert.deepEqual({
    id: decoded?.id,
    parentId: decoded?.parentId,
    pageId: decoded?.pageId,
    type: decoded?.type,
    name: decoded?.name,
    text: decoded?.text,
    textDecoration: decoded?.textDecoration,
    textAutoResize: decoded?.textAutoResize,
    fontFamily: decoded?.fontFamily,
    fontSize: decoded?.fontSize,
    lineHeight: decoded?.lineHeight,
    width: decoded?.width,
    height: decoded?.height,
    decorationRectCount: decoded?.textDecorationRects?.length,
  }, {
    id: '128:124',
    parentId: '128:122',
    pageId: '5:54',
    type: 'TEXT',
    name: 'developer.apple.com/sf-symbols',
    text: 'developer.apple.com/sf-symbols',
    textDecoration: 'UNDERLINE',
    textAutoResize: 'WIDTH_AND_HEIGHT',
    fontFamily: 'SF Mono',
    fontSize: 14,
    lineHeight: 24,
    width: 271,
    height: 24,
    decorationRectCount: 1,
  });
  return Object.freeze({
    ...structuredClone(decoded),
    id: `local-underline:${decoded.id}`,
    kind: 'text',
    label: decoded.name,
    lineHeightPx: decoded.lineHeight,
    visible: true,
    locked: false,
  });
}

function assertNonblankUnderline(record) {
  assert.ok(record?.id);
  assert.equal(record.visible, true);
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  assert.ok(record.text.length > 0);
  assert.equal(record.textDecoration, 'UNDERLINE');
}

test('decoded iOS Underline reaches the continuous thickness and offset detail controls', () => {
  localUnderlineFixture();
  const details = sourceBetween(
    'function designTypographyUnderlineDetailsMarkup(node)',
    'function designTypographyStylePickerPopoverMarkup(node, anchorRect)',
    typographySource,
  );
  assert.match(details, /data-design-typography-underline-range="textDecorationThickness"/);
  assert.match(details, /data-design-typography-underline-range="textDecorationOffset"/);
  assert.match(details, /data-design-typography-field="textDecorationThickness"/);
  assert.match(details, /data-design-typography-field="textDecorationOffset"/);
  assert.match(details, /data-design-typography-underline-color/);
});

test('local Underline detail owns guarded start/update/commit/cancel while document input remains unchanged', () => {
  const action = sourceBetween(
    'function inspectorLocalTextDecorationPresentationAction(target)',
    'function beginLocalTextDecorationInspectorPresentationPreview(',
  );
  const preview = sourceBetween(
    'function beginLocalTextDecorationInspectorPresentationPreview(',
    'function activeLocalTextDecorationInspectorPresentation(',
  );
  const terminal = sourceBetween(
    'function finishNumericInspectorPresentationInteraction(',
    'async function commitNumericScrubValue(',
  );
  const typedHelper = sourceBetween(
    'function localDiscreteUnderlineDetailPresentationOptions(',
    'function discreteTextChoicePresentationOptions(action, property, value)',
  );
  const typedOwner = viewerFunctionSource(viewerSource, 'commitTypographyPopoverField');
  const inputOwner = sourceBetween(
    "const underlineRange = event.target.closest('[data-design-typography-underline-range]');",
    "const variableSearchInput = event.target.closest('[data-design-variable-search]');",
  );
  const changeOwner = sourceBetween(
    "const underlineColor = event.target.closest('[data-design-typography-underline-color]');",
    "const typographyField = event.target.closest('[data-design-typography-field]');",
  );
  const keyOwner = sourceBetween(
    "const typographyUnderlineRange = event.target.closest('[data-design-typography-underline-range]');",
    "const typographyField = event.target.closest('[data-design-typography-field]');",
  );

  assert.match(action, /\['textDecorationThickness', 'textDecorationOffset'\]/);
  assert.match(action, /const selectedLocal = selection\.isMulti \? null/);
  assert.match(action, /selectedLocal\.object\.locked === true/);
  assert.match(action, /selectedLocal\.node\?\.type[\s\S]*'TEXT'/);
  assert.match(preview, /beginInspectorMultiSelectionMutationPreview\(/);
  assert.match(preview, /source:\s*'inspector-local-text-decoration-continuous'/);
  assert.match(preview, /kind:\s*'text'/);

  assert.match(inputOwner, /beginLocalTextDecorationInspectorPresentationPreview\(/);
  assert.match(inputOwner, /updateSelectedLocalObjectFromInspector\(mutation/);
  assert.match(inputOwner, /historySnapshotKind:\s*'local-objects'/);
  assert.match(inputOwner, /interactive:\s*true/);
  assert.match(inputOwner, /persist:\s*false/);
  assert.match(inputOwner, /source:\s*'inspector-local-text-decoration-continuous'/);
  assert.match(inputOwner, /else \{[\s\S]*updateSelectedNodeInteractive\(mutation/);

  assert.match(terminal, /const localTextDecorationPreview =/);
  assert.match(terminal, /const localTextPreview = localTypographyPreview \|\| localTextDecorationPreview/);
  assert.match(terminal, /const localTextDecorationNoop =/);
  assert.match(terminal, /phase === 'cancel' \|\| localTypographyNoop \|\| localTextDecorationNoop/);
  assert.match(terminal, /phase:\s*'cancel'[\s\S]*persist:\s*false/);
  assert.match(terminal, /restoreLocalHistoryCursor\(multiPreview\.historyCursor\);[\s\S]*if \(!localTextPreview\) persistLocalScene\(\)/);
  assert.match(terminal, /phase:\s*'commit'[\s\S]*persist:\s*true/);
  assert.match(terminal, /restoreLocalHistoryCursor\(multiPreview\.historyCursor\)/);

  assert.match(changeOwner, /activeLocalTextDecorationInspectorPresentation\(\)/);
  assert.match(changeOwner, /finishTextInspectorPresentationInteraction\(underlineRange, 'commit'\)/);
  assert.match(changeOwner, /if \(!localTextDecorationPresentation\)[\s\S]*persistLocalScene\(\)/);
  assert.match(keyOwner, /event\.key === 'Escape'/);
  assert.match(keyOwner, /finishTextInspectorPresentationInteraction\(typographyUnderlineRange, 'cancel'\)/);

  assert.match(typedHelper, /\['textDecorationThickness', 'textDecorationOffset'\]\.includes\(property\)/);
  assert.match(typedHelper, /selectedLocal\.object\.locked === true/);
  assert.match(typedHelper, /publishImmediateLocalObjectPresentation\([\s\S]*phase: 'start'/);
  assert.match(typedHelper, /source:\s*'inspector-local-text-decoration'/);
  assert.match(typedHelper, /historySnapshotKind:\s*'local-objects'/);
  assert.match(typedHelper, /preserveTextGeometry:\s*true/);
  assert.doesNotMatch(typedHelper, /\brenderCanvas\(|\brenderInspector\(|\brequestAnimationFrame\(|\bmirrorNodeMutationBatchToRealtime\(/);
  assert.match(typedOwner, /localDiscreteUnderlineDetailPresentationOptions\(\s*mutation,\s*property/);
  assert.match(typedOwner, /\.\.\.\(localTextDecorationPresentation \|\| \{\}\)/);
});

test('local Underline detail publishes one synchronous five-surface snapshot through commit, cancel, undo, redo, and reload', () => {
  const original = localUnderlineFixture();
  const presenter = createImmediateLocalPresentation();
  const frames = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      frames.push({ snapshot, surface });
      return true;
    });
  }

  let record = original;
  let history = null;
  let persisted = '';
  let persistCount = 0;
  const lifecycle = createTextInspectorPresentationLifecycle({
    idPrefix: 'local-underline-detail',
  });
  const publish = (nextRecord, metadata, options = {}) => {
    const previousRecord = record;
    if (!history && metadata.phase === 'start' && options.captureHistory !== false) {
      history = record;
    }
    record = Object.freeze(nextRecord);
    if (options.persist === true) {
      persisted = JSON.stringify(record);
      persistCount += 1;
    }
    const publication = presenter.publish({
      owner: 'local',
      targetId: record.id,
      previousRecord,
      record,
      source: 'inspector-local-text-decoration-continuous',
      kind: 'text',
      ...metadata,
    });
    assert.equal(publication.atomic, true);
    assert.equal(publication.timing.withinBudget, true);
  };

  const key = `${record.id}:textDecorationThickness`;
  const start = lifecycle.update(key);
  const update = lifecycle.update(key);
  const commit = lifecycle.finish(key);
  assert.equal(start.interactionId, update.interactionId);
  assert.equal(update.interactionId, commit.interactionId);
  publish({ ...record, textDecorationThickness: 0.75 }, start);
  publish({ ...record, textDecorationThickness: 1.25 }, update);
  publish(record, commit, { persist: true });

  assert.equal(persistCount, 1);
  assert.equal(JSON.parse(persisted).textDecorationThickness, 1.25);
  for (const [revision, phase] of [[1, 'start'], [2, 'update'], [3, 'commit']]) {
    const revisionFrames = frames.filter(({ snapshot }) => snapshot.revision === revision);
    assert.deepEqual(
      revisionFrames.map(({ surface }) => surface),
      IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    );
    assert.equal(new Set(revisionFrames.map(({ snapshot }) => snapshot)).size, 1);
    assert.ok(revisionFrames.every(({ snapshot }) => {
      assert.equal(snapshot.phase, phase);
      assertNonblankUnderline(snapshot.record);
      return true;
    }));
  }

  const committed = record;
  record = history;
  assert.equal(record.textDecorationThickness, undefined, 'undo restores decoded automatic thickness');
  record = committed;
  assert.equal(record.textDecorationThickness, 1.25, 'redo restores the committed detail');
  assert.deepEqual(JSON.parse(persisted), record, 'reload restores the one persisted terminal record');

  const cancelOriginal = record;
  const cancelKey = `${record.id}:textDecorationOffset`;
  publish({ ...record, textDecorationOffset: 2 }, lifecycle.update(cancelKey));
  const changed = record;
  publish(cancelOriginal, lifecycle.finish(cancelKey, 'cancel'));
  assert.notDeepEqual(changed, record);
  assert.deepEqual(record, cancelOriginal);
  assert.equal(persistCount, 1, 'cancel never persists the preview');

  const noopKey = `${record.id}:textDecorationOffset:no-op`;
  publish(record, lifecycle.update(noopKey), { captureHistory: false });
  publish(record, lifecycle.finish(noopKey, 'cancel'), { captureHistory: false });
  assert.equal(persistCount, 1, 'no-op start/cancel creates no persistence boundary');

  for (let revision = 4; revision <= 7; revision += 1) {
    const revisionFrames = frames.filter(({ snapshot }) => snapshot.revision === revision);
    assert.deepEqual(
      revisionFrames.map(({ surface }) => surface),
      IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    );
    assert.equal(new Set(revisionFrames.map(({ snapshot }) => snapshot)).size, 1);
    assert.ok(revisionFrames.every(({ snapshot }) => {
      assertNonblankUnderline(snapshot.record);
      return true;
    }));
  }
});
