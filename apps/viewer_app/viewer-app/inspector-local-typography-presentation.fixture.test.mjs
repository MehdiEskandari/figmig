import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';
import { computeAutoLayoutReflow } from './auto-layout-reflow-utils.js';
import { createTextInspectorPresentationLifecycle } from './text-inspector-presentation-lifecycle.js';
import { nodeWithTypographyMetricValue } from './typography-mutation-utils.js';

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

function iosLocalTypographyFixture() {
  const decoded = iosManifest.nodes.find((node) => node.id === '9:1608');
  const decodedParent = iosManifest.nodes.find((node) => node.id === decoded?.parentId);
  assert.deepEqual({
    id: decoded?.id,
    pageId: decoded?.pageId,
    parentId: decoded?.parentId,
    name: decoded?.name,
    type: decoded?.type,
    text: decoded?.text,
    fontFamily: decoded?.fontFamily,
    fontSize: decoded?.fontSize,
    lineHeight: decoded?.lineHeight,
    lineHeightUnit: decoded?.lineHeightUnit,
    letterSpacing: decoded?.letterSpacing,
    letterSpacingUnit: decoded?.letterSpacingUnit,
    textAutoResize: decoded?.textAutoResize,
    width: decoded?.width,
    height: decoded?.height,
  }, {
    id: '9:1608',
    pageId: '5:54',
    parentId: '9:1606',
    name: '✏️ Desc.',
    type: 'TEXT',
    text: 'Here’s some alert text. It can span multiple lines if needed!',
    fontFamily: 'SF Pro Text',
    fontSize: 13,
    lineHeight: 18,
    lineHeightUnit: 'PIXELS',
    letterSpacing: -0.08,
    letterSpacingUnit: 'PIXELS',
    textAutoResize: 'HEIGHT',
    width: 241,
    height: 36,
  });
  assert.deepEqual({
    id: decodedParent?.id,
    name: decodedParent?.name,
    type: decodedParent?.type,
    layoutMode: decodedParent?.layoutMode,
    itemSpacing: decodedParent?.itemSpacing,
    width: decodedParent?.width,
    height: decodedParent?.height,
  }, {
    id: '9:1606',
    name: 'Content',
    type: 'FRAME',
    layoutMode: 'VERTICAL',
    itemSpacing: 2,
    width: 273,
    height: 92,
  });
  return {
    parent: Object.freeze({
      id: `local-typography-parent:${decodedParent.id}`,
      pageId: decodedParent.pageId,
      parentId: null,
      kind: 'frame',
      label: decodedParent.name,
      x: decodedParent.x,
      y: decodedParent.y,
      width: decodedParent.width,
      height: decodedParent.height,
      layoutMode: decodedParent.layoutMode,
      itemSpacing: decodedParent.itemSpacing,
      locked: false,
      visible: true,
    }),
    text: Object.freeze({
      id: `local-typography:${decoded.id}`,
      pageId: decoded.pageId,
      parentId: `local-typography-parent:${decodedParent.id}`,
      kind: 'text',
      label: decoded.name,
      x: decoded.x,
      y: decoded.y,
      width: decoded.width,
      height: decoded.height,
      text: decoded.text,
      fontFamily: decoded.fontFamily,
      fontSize: decoded.fontSize,
      lineHeight: decoded.lineHeight,
      lineHeightPx: decoded.lineHeight,
      lineHeightUnit: decoded.lineHeightUnit,
      letterSpacing: decoded.letterSpacing,
      letterSpacingUnit: decoded.letterSpacingUnit,
      textAutoResize: decoded.textAutoResize,
      locked: false,
      visible: true,
    }),
  };
}

function iosMixedTypographyFixture() {
  const documentText = iosManifest.nodes.find((node) => node.id === '6:807');
  const localSource = iosManifest.nodes.find((node) => node.id === '9:1608');
  assert.deepEqual({
    id: documentText?.id,
    pageId: documentText?.pageId,
    type: documentText?.type,
    text: documentText?.text,
    lineHeight: documentText?.lineHeight,
    lineHeightUnit: documentText?.lineHeightUnit,
    letterSpacing: documentText?.letterSpacing,
    letterSpacingUnit: documentText?.letterSpacingUnit,
  }, {
    id: '6:807',
    pageId: '5:54',
    type: 'TEXT',
    text: 'Value',
    lineHeight: 20,
    lineHeightUnit: 'PIXELS',
    letterSpacing: -0.08,
    letterSpacingUnit: 'PIXELS',
  });
  assert.deepEqual({
    id: localSource?.id,
    pageId: localSource?.pageId,
    type: localSource?.type,
    lineHeight: localSource?.lineHeight,
    lineHeightUnit: localSource?.lineHeightUnit,
    letterSpacing: localSource?.letterSpacing,
    letterSpacingUnit: localSource?.letterSpacingUnit,
  }, {
    id: '9:1608',
    pageId: '5:54',
    type: 'TEXT',
    lineHeight: 18,
    lineHeightUnit: 'PIXELS',
    letterSpacing: -0.08,
    letterSpacingUnit: 'PIXELS',
  });
  return {
    documentText: Object.freeze(structuredClone(documentText)),
    localText: Object.freeze({
      ...structuredClone(localSource),
      id: `local-mixed-typography:${localSource.id}`,
      kind: 'text',
      sourceLocalObjectId: `local-mixed-typography:${localSource.id}`,
      visible: true,
      locked: false,
    }),
  };
}

function assertNonblankTypographyRecord(record) {
  assert.ok(record?.id);
  assert.equal(record.visible, true);
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  if (record.kind === 'text') {
    assert.ok(record.text.length > 0);
    assert.ok(record.fontSize > 0);
    assert.ok(record.lineHeightPx > 0);
  }
}

test('decoded iOS local and mixed eligible TEXT expose line-height and letter-spacing controls', () => {
  iosLocalTypographyFixture();
  const singleTypography = sourceBetween(
    'function designTypographySectionMarkup(node)',
    'function designMixedTextTypographySectionMarkup(nodes)',
    typographySource,
  );
  const mixedTypography = sourceBetween(
    'function designMixedTextTypographySectionMarkup(nodes)',
    'return {',
    typographySource,
  );

  for (const property of ['fontSize', 'lineHeight', 'letterSpacing']) {
    assert.match(singleTypography, new RegExp(`property: '${property}'`));
  }
  assert.match(singleTypography, /designTypographySelectFieldMarkup/);
  assert.match(singleTypography, /designTypographyCompactFieldMarkup/);
  assert.match(typographySource, /design-typography-input-icon is-scrubbable/);
  assert.doesNotMatch(typographySource, /design-input is-scrubbable/);
  assert.doesNotMatch(mixedTypography, /property: 'fontSize'/);
  assert.match(mixedTypography, /property: 'lineHeight'/);
  assert.match(mixedTypography, /property: 'letterSpacing'/);
  assert.match(mixedTypography, /design-typography-mixed-helper/);
});

test('local Typography metrics own a guarded preview, Auto Layout reflow, exact terminal, and deferred persistence', () => {
  const action = sourceBetween(
    'function inspectorLocalTypographyPresentationAction(target)',
    'function beginLocalTypographyInspectorPresentationPreview(',
  );
  const preview = sourceBetween(
    'function beginLocalTypographyInspectorPresentationPreview(',
    'function activeLocalTypographyInspectorPresentation(',
  );
  const localMutation = sourceBetween(
    'function updateSelectedLocalObjectFromInspector(mutator, target = null, options = {})',
    'function renameLocalObject(objectId, nextName)',
  );
  const terminal = sourceBetween(
    'function finishNumericInspectorPresentationInteraction(',
    'async function commitNumericScrubValue(',
  );
  const numericCommit = sourceBetween(
    'async function commitNumericScrubValue(target, nextValue, options = {})',
    'function designInlineFieldLiveCommitKind(field)',
  );
  const inlineCommit = sourceBetween(
    'function commitLiveInlineDesignField(editor)',
    'function designInlineFieldLiveCommitsMutation(field)',
  );
  const inlineClose = sourceBetween(
    'function closeInlineFieldEditor(field, shouldCommit)',
    'function closeActiveDesignFlyouts()',
  );

  assert.match(action, /\['fontSize', 'lineHeight', 'letterSpacing'\]/);
  assert.match(action, /const entries = selection\.isMulti[\s\S]*selection\.entries/);
  assert.match(action, /entries\.some\(\(entry\) =>/);
  assert.match(action, /entry\?\.locked === true/);
  assert.match(action, /entry\?\.inspectorNode\?\.type[\s\S]*'TEXT'/);
  assert.match(preview, /beginInspectorMultiSelectionMutationPreview\(/);
  assert.match(preview, /const documentRecords = new Map\(\)/);
  assert.match(preview, /const localRecords = new Map\(\)/);
  assert.match(preview, /textNodeWithInspectorMutationAutoSize\(inspectorNode, directDraft\)/);
  assert.match(preview, /autoLayoutReflowEntriesForDraft\(stableDraft/);
  assert.match(preview, /includeAncestors:\s*true/);
  assert.match(preview, /source:\s*'inspector-local-typography-continuous'/);
  assert.match(preview, /kind:\s*'text'/);

  assert.match(localMutation, /options\.source === 'inspector-local-typography-continuous'/);
  assert.match(localMutation, /state\.numericScrub\.historyCaptured = true[\s\S]*localSelectionPreview\.historyCaptured = true/);
  assert.match(localMutation, /Array\.isArray\(localReflow\.changedIds\)/);
  assert.match(localMutation, /localSelectionPreview\.records\.push\(\{/);
  assert.match(localMutation, /relatedTargetIds:\s*localReflow\.changedIds/);
  assert.match(localMutation, /interactionId:\s*localInspectorLifecycle \? options\.interactionId/);
  assert.match(localMutation, /phase:\s*localInspectorLifecycle \? options\.phase/);

  assert.match(numericCommit, /const localTypographyPresentation =/);
  assert.match(numericCommit, /\|\| !!localTypographyPresentation/);
  assert.match(numericCommit, /const mixedTypographyMutator = \(node\) =>/);
  assert.match(
    numericCommit,
    /beginLocalTypographyInspectorPresentationPreview\([\s\S]*localTypographyPresentation\.selection\.isMulti[\s\S]*mixedTypographyMutator/,
  );
  assert.match(numericCommit, /localTypographyPresentation\?\.selection\.isMulti/);
  assert.match(numericCommit, /commitSelectedNodeMutation\(\(node\) =>/);
  assert.match(numericCommit, /reflowAutoLayoutSelectionRoots:\s*true/);
  assert.match(numericCommit, /multiPreview\.historyCaptured = true/);
  assert.match(numericCommit, /reflowAutoLayoutAncestors:\s*localTypographyPresentation[\s\S]*\? true/);
  assert.match(numericCommit, /localTypographyPresentation[\s\S]*\? 'local-objects'/);
  assert.match(numericCommit, /localTypographyPresentation \? 'change typography'/);
  assert.match(numericCommit, /'inspector-local-typography-continuous'/);
  assert.match(numericCommit, /persist:\s*strokeWeightPresentation \|\| localTypographyPresentation \? false/);

  assert.match(inlineCommit, /rawValue\.toLowerCase\(\) === 'auto'/);
  assert.match(inlineCommit, /beginLocalTypographyInspectorPresentationPreview\(/);
  assert.match(inlineCommit, /interactive:\s*!!localTypographyPresentation/);
  assert.match(inlineCommit, /reflowAutoLayout:\s*!!localTypographyPresentation/);
  assert.match(inlineCommit, /persist:\s*localTypographyPresentation \? false/);

  assert.match(terminal, /const localTypographyNoop = localTypographyPreview/);
  assert.match(terminal, /phase === 'cancel' \|\| localTypographyNoop/);
  assert.match(terminal, /const localTextPreview = localTypographyPreview \|\| localTextDecorationPreview/);
  assert.match(terminal, /phase:\s*'cancel'[\s\S]*persist:\s*false/);
  assert.match(terminal, /restoreLocalHistoryCursor\(multiPreview\.historyCursor\);[\s\S]*if \(!localTextPreview\) persistLocalScene\(\)/);
  assert.match(terminal, /restoreLocalHistoryCursor\(multiPreview\.historyCursor\)/);
  assert.match(terminal, /phase:\s*'commit'[\s\S]*persist:\s*true/);
  assert.match(inlineClose, /activeLocalTypographyInspectorPresentation\(\)/);
  assert.match(inlineClose, /if \(!localTypographyPresentation\)[\s\S]*persistLocalScene\(\)/);
});

test('decoded iOS text height change reflows its local Hug ancestor before publication', () => {
  const decodedParent = iosManifest.nodes.find((node) => node.id === '9:1606');
  const decodedTitle = iosManifest.nodes.find((node) => node.id === '9:1607');
  const decodedText = iosManifest.nodes.find((node) => node.id === '9:1608');
  assert.deepEqual(
    [decodedTitle?.height, decodedText?.height, decodedParent?.height],
    [22, 36, 92],
  );

  const parentId = `local-typography-parent:${decodedParent.id}`;
  const titleId = `local-typography:${decodedTitle.id}`;
  const textId = `local-typography:${decodedText.id}`;
  const parent = {
    ...structuredClone(decodedParent),
    id: parentId,
    parentId: null,
    layoutSizingHorizontal: 'FIXED',
    layoutSizingVertical: 'HUG',
  };
  const title = {
    ...structuredClone(decodedTitle),
    id: titleId,
    parentId,
  };
  const textRecord = {
    ...structuredClone(decodedText),
    id: textId,
    parentId,
  };
  const records = new Map([
    [parentId, parent],
    [titleId, title],
    [textId, textRecord],
  ]);
  const result = computeAutoLayoutReflow({
    rootKey: textId,
    rootDraft: { ...textRecord, height: 44 },
    getRecord: (key) => records.get(key),
    getChildKeys: (key) => key === parentId ? [titleId, textId] : [],
    resolveLayout: (record) => record,
    includeAncestors: true,
  });

  assert.deepEqual(
    [
      result.drafts.get(textId)?.height,
      result.drafts.get(parentId)?.height,
      result.drafts.get(titleId)?.y,
    ],
    [44, 100, 1140],
  );
});

test('local Typography publishes one nonblank five-surface snapshot through reflow, cancel, history, and reload', () => {
  const fixture = iosLocalTypographyFixture();
  // Model synchronous sink cost without treating test-runner CPU contention
  // as typography latency. The presenter suite owns the budget-breach cases.
  let clock = 0;
  const presenter = createImmediateLocalPresentation({ now: () => clock });
  const frames = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      clock += 1;
      frames.push({ snapshot, surface });
      return true;
    });
  }

  let textRecord = fixture.text;
  let parentRecord = fixture.parent;
  let history = null;
  let persisted = '';
  let persistCount = 0;
  const lifecycle = createTextInspectorPresentationLifecycle({
    idPrefix: 'local-typography',
  });
  const key = `${textRecord.id}:fontSize`;
  const publish = (nextText, nextParent, metadata, options = {}) => {
    const previousText = textRecord;
    const previousParent = parentRecord;
    if (!history && metadata.phase === 'start' && options.captureHistory !== false) {
      history = [textRecord, parentRecord];
    }
    textRecord = Object.freeze(nextText);
    parentRecord = Object.freeze(nextParent);
    if (options.persist === true) {
      persisted = JSON.stringify([textRecord, parentRecord]);
      persistCount += 1;
    }
    const publication = presenter.publish({
      owner: 'local',
      targetId: textRecord.id,
      previousRecord: previousText,
      record: textRecord,
      relatedChanges: [
        {
          owner: 'local',
          targetId: textRecord.id,
          previousRecord: previousText,
          record: textRecord,
        },
        {
          owner: 'local',
          targetId: parentRecord.id,
          previousRecord: previousParent,
          record: parentRecord,
        },
      ],
      source: 'inspector-local-typography-continuous',
      kind: 'text',
      ...metadata,
    });
    assert.equal(publication.atomic, true);
    assert.equal(publication.timing.durationMs, IMMEDIATE_LOCAL_PRESENTATION_SURFACES.length);
    assert.equal(publication.timing.withinBudget, true);
  };

  const start = lifecycle.update(key);
  const update = lifecycle.update(key);
  const commit = lifecycle.finish(key);
  assert.equal(start.interactionId, update.interactionId);
  assert.equal(update.interactionId, commit.interactionId);
  publish(
    { ...textRecord, fontSize: 14, lineHeightPx: 19.38, height: 38 },
    { ...parentRecord, height: 94 },
    start,
  );
  publish(
    { ...textRecord, fontSize: 16, lineHeightPx: 22.15, height: 44 },
    { ...parentRecord, height: 100 },
    update,
  );
  publish(textRecord, parentRecord, commit, { persist: true });

  assert.equal(persistCount, 1, 'start/update defer local persistence to the terminal commit');
  assert.deepEqual(JSON.parse(persisted), [textRecord, parentRecord]);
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
        assertNonblankTypographyRecord(record);
        return true;
      })
    )));
  }

  const committed = [textRecord, parentRecord];
  [textRecord, parentRecord] = history;
  assert.deepEqual(
    [textRecord.fontSize, textRecord.height, parentRecord.height],
    [13, 36, 92],
    'undo restores the one branch snapshot',
  );
  [textRecord, parentRecord] = committed;
  assert.deepEqual(
    [textRecord.fontSize, textRecord.height, parentRecord.height],
    [16, 44, 100],
    'redo restores the complete reflowed branch',
  );

  const cancelOriginal = [textRecord, parentRecord];
  const cancelStart = lifecycle.update(`${textRecord.id}:letterSpacing`);
  publish(
    { ...textRecord, letterSpacing: 1.25, width: 245 },
    { ...parentRecord, width: 277 },
    cancelStart,
  );
  const changed = [textRecord, parentRecord];
  const cancel = lifecycle.finish(`${textRecord.id}:letterSpacing`, 'cancel');
  publish(cancelOriginal[0], cancelOriginal[1], cancel);
  assert.notDeepEqual(changed, [textRecord, parentRecord]);
  assert.deepEqual([textRecord, parentRecord], cancelOriginal);
  assert.equal(persistCount, 1, 'cancel restores the unpersisted branch without another write');

  const noopStart = lifecycle.update(`${textRecord.id}:lineHeight`);
  publish(textRecord, parentRecord, noopStart, { captureHistory: false });
  const noopCancel = lifecycle.finish(`${textRecord.id}:lineHeight`, 'cancel');
  publish(textRecord, parentRecord, noopCancel, { captureHistory: false });
  assert.equal(persistCount, 1, 'no-op start/cancel creates no history persistence boundary');
});

test('mixed decoded iOS TEXT publishes one selection-complete snapshot for line-height and letter-spacing', () => {
  const fixture = iosMixedTypographyFixture();
  let clock = 0;
  const presenter = createImmediateLocalPresentation({ now: () => clock });
  const frames = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      clock += 1;
      frames.push({ snapshot, surface });
      return true;
    });
  }

  let documentText = fixture.documentText;
  let localText = fixture.localText;
  let history = null;
  let historyCount = 0;
  let persisted = '';
  let persistCount = 0;
  const lifecycle = createTextInspectorPresentationLifecycle({
    idPrefix: 'mixed-typography',
  });
  const selectionKey = [
    `document:${documentText.id}`,
    `local:${localText.id}`,
  ].sort().join(',');
  const publish = (nextDocument, nextLocal, metadata, options = {}) => {
    const previousDocument = documentText;
    const previousLocal = localText;
    const changed = (
      JSON.stringify(previousDocument) !== JSON.stringify(nextDocument)
      || JSON.stringify(previousLocal) !== JSON.stringify(nextLocal)
    );
    if (changed && !history) {
      history = [previousDocument, previousLocal];
      historyCount += 1;
    }
    documentText = Object.freeze(nextDocument);
    localText = Object.freeze(nextLocal);
    if (options.persist === true) {
      persisted = JSON.stringify([documentText, localText]);
      persistCount += 1;
    }
    const publication = presenter.publish({
      owner: 'document',
      targetId: documentText.id,
      previousRecord: previousDocument,
      record: documentText,
      relatedChanges: [
        {
          owner: 'document',
          targetId: documentText.id,
          previousRecord: previousDocument,
          record: documentText,
        },
        {
          owner: 'local',
          targetId: localText.id,
          previousRecord: previousLocal,
          record: localText,
        },
      ],
      source: 'inspector-local-typography-continuous',
      kind: 'text',
      ...metadata,
    });
    assert.equal(publication.atomic, true);
    assert.equal(publication.timing.durationMs, IMMEDIATE_LOCAL_PRESENTATION_SURFACES.length);
    assert.equal(publication.timing.withinBudget, true);
  };

  const lineHeightKey = `${selectionKey}:lineHeight`;
  const start = lifecycle.update(lineHeightKey);
  const update = lifecycle.update(lineHeightKey);
  const commit = lifecycle.finish(lineHeightKey);
  assert.equal(start.interactionId, update.interactionId);
  assert.equal(update.interactionId, commit.interactionId);
  publish(
    nodeWithTypographyMetricValue(documentText, 'lineHeight', '22px'),
    nodeWithTypographyMetricValue(localText, 'lineHeight', '22px'),
    start,
  );
  publish(
    nodeWithTypographyMetricValue(documentText, 'lineHeight', '24px'),
    nodeWithTypographyMetricValue(localText, 'lineHeight', '24px'),
    update,
  );
  publish(documentText, localText, commit, { persist: true });

  assert.equal(historyCount, 1);
  assert.equal(persistCount, 1);
  assert.equal(persisted, JSON.stringify([documentText, localText]));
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
        assertNonblankTypographyRecord(record);
        return true;
      })
    )));
  }

  const committed = [documentText, localText];
  [documentText, localText] = history;
  assert.deepEqual([documentText.lineHeight, localText.lineHeight], [20, 18]);
  [documentText, localText] = committed;
  assert.deepEqual([documentText.lineHeight, localText.lineHeight], [24, 24]);
  [documentText, localText] = JSON.parse(persisted);
  assert.deepEqual([documentText.lineHeight, localText.lineHeight], [24, 24]);

  const cancelOriginal = [documentText, localText].map((record) => Object.freeze(record));
  const letterSpacingKey = `${selectionKey}:letterSpacing`;
  const cancelStart = lifecycle.update(letterSpacingKey);
  publish(
    nodeWithTypographyMetricValue(documentText, 'letterSpacing', '1.25px'),
    nodeWithTypographyMetricValue(localText, 'letterSpacing', '1.25px'),
    cancelStart,
  );
  const cancel = lifecycle.finish(letterSpacingKey, 'cancel');
  publish(cancelOriginal[0], cancelOriginal[1], cancel);
  assert.deepEqual([documentText, localText], cancelOriginal);
  assert.equal(historyCount, 1, 'cancel reuses the captured transaction and adds no history');
  assert.equal(persistCount, 1, 'cancel restores exact records without persistence');

  const noopKey = `${selectionKey}:lineHeight`;
  const noopStart = lifecycle.update(noopKey);
  publish(documentText, localText, noopStart);
  const noopCancel = lifecycle.finish(noopKey, 'cancel');
  publish(documentText, localText, noopCancel);
  assert.equal(historyCount, 1);
  assert.equal(persistCount, 1);
});

test('text-range and document Typography owners remain outside the local scalar preview', () => {
  const selectionOwner = sourceBetween(
    'function commitSelectedNodeMutation(mutator, target = null, options = {})',
    'function layoutGuideEntriesForNodeWithWorldRect(node, worldRect)',
  );
  const textTerminal = sourceBetween(
    'function finishTextInspectorPresentationInteraction(target, phase = \'commit\')',
    'function beginLocalGeometryInspectorPresentationPreview(interactionId)',
  );

  assert.match(selectionOwner, /commitActiveTextStyleRangePatch\(/);
  assert.match(selectionOwner, /if \(state\.activeLocalObjectId\)[\s\S]*updateSelectedLocalObjectFromInspector\(/);
  assert.match(textTerminal, /activeLocalTypographyInspectorPresentation\(metadata\.interactionId\)/);
  assert.match(textTerminal, /updateSelectedNodeInteractive\(\(node\) => node/);
  assert.match(textTerminal, /source:\s*'inspector-continuous'/);
});
