import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';
import { computeAutoLayoutReflow } from './auto-layout-reflow-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const typographySource = readFileSync(new URL('../inspector/typography-section.js', import.meta.url), 'utf8');
import { createLayoutTestPresentation, renderLayoutSnapshot } from '../inspector/inspector-layout-react-test-support.mjs';
import { createInspectorLayoutRecordCommand } from './inspector-layout-record-command.js';
import { runInNewContext } from 'node:vm';
const iosManifest = JSON.parse(readFileSync(new URL(
  '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
  import.meta.url,
), 'utf8'));

function sourceBetween(startMarker, endMarker, source = viewerSource) {
  if(startMarker.startsWith('function setNodeChoice('))return viewerFunctionSource(source,'setNodeChoice');
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing source boundary ${endMarker}`);
  return source.slice(start, end);
}

function decodedNode(nodeId) {
  const node = iosManifest.nodes.find((entry) => entry?.id === nodeId);
  assert.ok(node, `missing decoded iOS node ${nodeId}`);
  return node;
}

function localTextLayoutFixture() {
  const decodedParent = decodedNode('9:1606');
  const decodedTitle = decodedNode('9:1607');
  const decodedText = decodedNode('9:1608');
  const decodedFixed = decodedNode('5:17');
  assert.deepEqual({
    id: decodedText.id,
    pageId: decodedText.pageId,
    parentId: decodedText.parentId,
    name: decodedText.name,
    type: decodedText.type,
    text: decodedText.text,
    width: decodedText.width,
    height: decodedText.height,
    textAutoResize: decodedText.textAutoResize,
    textAlignHorizontal: decodedText.textAlignHorizontal,
    textAlignVertical: decodedText.textAlignVertical,
    fontFamily: decodedText.fontFamily,
    fontSize: decodedText.fontSize,
    lineHeight: decodedText.lineHeight,
  }, {
    id: '9:1608',
    pageId: '5:54',
    parentId: '9:1606',
    name: '✏️ Desc.',
    type: 'TEXT',
    text: 'Here’s some alert text. It can span multiple lines if needed!',
    width: 241,
    height: 36,
    textAutoResize: 'HEIGHT',
    textAlignHorizontal: 'CENTER',
    textAlignVertical: 'TOP',
    fontFamily: 'SF Pro Text',
    fontSize: 13,
    lineHeight: 18,
  });
  assert.deepEqual({
    id: decodedParent.id,
    type: decodedParent.type,
    name: decodedParent.name,
    layoutMode: decodedParent.layoutMode,
    itemSpacing: decodedParent.itemSpacing,
    width: decodedParent.width,
    height: decodedParent.height,
  }, {
    id: '9:1606',
    type: 'FRAME',
    name: 'Content',
    layoutMode: 'VERTICAL',
    itemSpacing: 2,
    width: 273,
    height: 92,
  });
  assert.deepEqual({
    id: decodedFixed.id,
    type: decodedFixed.type,
    width: decodedFixed.width,
    height: decodedFixed.height,
    textAutoResize: decodedFixed.textAutoResize,
  }, {
    id: '5:17',
    type: 'TEXT',
    width: 40,
    height: 40,
    textAutoResize: undefined,
  });

  const parentId = `local-text-layout-parent:${decodedParent.id}`;
  const titleId = `local-text-layout:${decodedTitle.id}`;
  const textId = `local-text-layout:${decodedText.id}`;
  return {
    parent: Object.freeze({
      ...structuredClone(decodedParent),
      id: parentId,
      parentId: null,
      kind: 'frame',
      label: decodedParent.name,
      layoutSizingHorizontal: 'FIXED',
      layoutSizingVertical: 'HUG',
      locked: false,
      visible: true,
    }),
    title: Object.freeze({
      ...structuredClone(decodedTitle),
      id: titleId,
      parentId,
      kind: 'text',
      label: decodedTitle.name,
      locked: false,
      visible: true,
    }),
    text: Object.freeze({
      ...structuredClone(decodedText),
      id: textId,
      parentId,
      kind: 'text',
      label: decodedText.name,
      lineHeightPx: decodedText.lineHeight,
      locked: false,
      visible: true,
    }),
  };
}

function assertNonblankTextLayoutRecord(record) {
  assert.ok(record?.id);
  assert.notEqual(record.visible, false);
  assert.ok(Number(record.width) > 0);
  assert.ok(Number(record.height) > 0);
  if (String(record.kind || '').toLowerCase() === 'text') {
    assert.ok(String(record.text || record.characters || '').length > 0);
    assert.ok(Number(record.fontSize) > 0);
  }
}

test('decoded iOS local TEXT reaches alignment, paragraph, and all three resize choices', () => {
  const fixture = localTextLayoutFixture();
  const typography = sourceBetween(
    'function designTypographySectionMarkup(node)',
    'function designMixedTextTypographySectionMarkup(nodes)',
    typographySource,
  );
  const basics = sourceBetween(
    'function designTypographyDetachedBasicsMarkup(node)',
    'function designTypographyStyleDefinitionBasicsMarkup(node)',
    typographySource,
  );
  const details = sourceBetween(
    'function designTypographyDetachedDetailsMarkup(node)',
    'function designTypographyStyledSummaryMarkup',
    typographySource,
  );
  const localNode = { ...fixture.text, sourceLocalObjectId: fixture.text.id };
  const projector = createLayoutTestPresentation({ nodeById: new Map([[fixture.parent.id, fixture.parent]]) });
  const snapshot = projector.read({ node: localNode, route: 'text' });
  const markup = renderLayoutSnapshot(snapshot);


  assert.match(typography, /action: 'set-text-align'/);
  for (const value of ['LEFT', 'CENTER', 'RIGHT']) {
    assert.match(typography, new RegExp(`value: '${value}'`));
  }
  assert.match(basics, /value: 'JUSTIFY'/);
  assert.match(basics, /designTypeSettingsParagraphSpacingMarkup\(node\)/);
  assert.match(typographySource, /data-design-typography-field="paragraphSpacing"/);
  assert.match(details, /data-design-typography-field="paragraphIndent"/);
  for (const value of ['Auto width', 'Auto height', 'Fixed size']) {
    assert.ok(snapshot.textResize.some(choice => choice.value === value));
    assert.match(markup, new RegExp(`role="radio" aria-label="${value}"`));
  }
  assert.equal(projector.read({ node: { ...localNode, textOnPath: true }, route: 'text' }).textResize.length, 0);
  const native = {};
  runInNewContext(sourceBetween('function nodeWithDiscreteTextChoice(', 'function localDiscreteTextLayoutPresentationOptions('), native);
  const recordCommand = createInspectorLayoutRecordCommand({ textChoice: native.nodeWithDiscreteTextChoice });
  for (const [value, mode] of [['Auto width', 'WIDTH_AND_HEIGHT'], ['Auto height', 'HEIGHT'], ['Fixed size', 'NONE']]) {
    const command = recordCommand({ kind: 'text-resize', value });
    assert.equal(command.mutate(localNode).textAutoResize, mode);
    assert.equal(command.options.reflowAutoLayout, true);
    assert.equal(command.options.kind, 'text');
  }

});

test('local alignment, resize, and paragraph owners publish guarded start and exact terminal phases', () => {
  const helper = sourceBetween(
    'function localDiscreteTextLayoutPresentationOptions(mutator, options = {})',
    'function discreteTextChoicePresentationOptions(action, property, value)',
  );
  const choiceOwner = sourceBetween(
    'function setNodeChoice(action, property, value)',
    'function createDefaultLayoutGuide',
  );
  const paragraphOwner = viewerFunctionSource(viewerSource, 'commitTypographyPopoverField');
  const localSink = sourceBetween(
    'function updateSelectedLocalObjectFromInspector(mutator, target = null, options = {})',
    'function renameLocalObject(objectId, nextName)',
  );

  assert.match(helper, /viewerSessionAllowsMutation\(\)/);
  assert.match(helper, /state\.activeLocalObjectId/);
  assert.match(helper, /selectedInspectorSelectionModel\(\)\.isMulti/);
  assert.match(helper, /selectedLocal\.object\.locked === true/);
  assert.match(helper, /toUpperCase\(\) !== 'TEXT'/);
  assert.match(helper, /textNodeWithInspectorMutationAutoSize\(/);
  assert.match(helper, /localObjectFromInspectorDraft\(/);
  assert.match(helper, /documentRecordsEquivalent\([\s\S]*?\?\s*'cancel'\s*:\s*'commit'/);
  assert.match(helper, /publishImmediateLocalObjectPresentation\([\s\S]*?phase: 'start'/);
  assert.match(helper, /source: 'inspector-local-text-layout'/);
  assert.match(helper, /interactive: true/);
  assert.match(helper, /historySnapshotKind: 'local-objects'/);
  assert.match(helper, /reflowAutoLayoutAncestors: options\.reflowAutoLayout === true/);
  assert.doesNotMatch(helper, /\bsyncNodeRecord\(|\brenderCanvas\(|\brenderInspector\(|\bmirrorNodeMutationBatchToRealtime\(/);

  assert.match(choiceOwner, /action === 'set-text-align'[\s\S]*?action === 'set-text-resize'/);
  assert.match(choiceOwner, /localDiscreteTextLayoutPresentationOptions\(/);
  assert.match(choiceOwner, /reflowAutoLayout: action === 'set-text-resize'/);
  assert.match(choiceOwner, /historyLabel: action === 'set-text-resize' \? 'text resize' : 'text alignment'/);
  assert.match(choiceOwner, /\.\.\.\(localTextLayoutPresentation \|\| \{\}\)/);
  assert.doesNotMatch(
    sourceBetween(
      'const localTextLayoutPresentation = (',
      'const textChoicePresentation =',
      choiceOwner,
    ),
    /set-text-truncation/,
  );

  assert.match(paragraphOwner, /property === 'paragraphSpacing'[\s\S]*?localDiscreteTextLayoutPresentationOptions\(/);
  assert.match(paragraphOwner, /preserveTextGeometry: true/);
  assert.match(paragraphOwner, /property === 'paragraphIndent'[\s\S]*?localDiscreteTextLayoutPresentationOptions\(/);
  assert.match(paragraphOwner, /historyLabel: 'paragraph indent'/);
  assert.match(paragraphOwner, /reflowAutoLayout: true/);
  assert.match(localSink, /relatedTargetIds:\s*localReflow\.changedIds/);
  assert.match(localSink, /historySnapshotKind:\s*options\.historySnapshotKind/);
  assert.match(localSink, /immediatePresentation:\s*patchLocalDom/);

  const typographyKeydownStart = viewerSource.lastIndexOf(
    "const typographyField = event.target.closest('[data-design-typography-field]');",
  );
  assert.notEqual(typographyKeydownStart, -1);
  const typographyKeydownEnd = viewerSource.indexOf(
    "const strokeField = event.target.closest('[data-design-stroke-field]');",
    typographyKeydownStart,
  );
  assert.ok(typographyKeydownEnd > typographyKeydownStart);
  const typographyKeydown = viewerSource.slice(typographyKeydownStart, typographyKeydownEnd);
  assert.match(typographyKeydown, /event\.key === 'Enter'[\s\S]*?commitTypographyPopoverField/);
  assert.match(typographyKeydown, /event\.key === 'Escape'[\s\S]*?renderDesignFlyouts\(\)[\s\S]*?blur\(\)/);
});

test('decoded Auto-height text geometry reflows its local Hug ancestor before publication', () => {
  const fixture = localTextLayoutFixture();
  const records = new Map([
    [fixture.parent.id, fixture.parent],
    [fixture.title.id, fixture.title],
    [fixture.text.id, fixture.text],
  ]);
  const result = computeAutoLayoutReflow({
    rootKey: fixture.text.id,
    rootDraft: {
      ...fixture.text,
      height: 44,
      paragraphIndent: 12,
    },
    getRecord: (key) => records.get(key),
    getChildKeys: (key) => key === fixture.parent.id
      ? [fixture.title.id, fixture.text.id]
      : [],
    resolveLayout: (record) => record,
    includeAncestors: true,
  });

  assert.deepEqual({
    textHeight: result.drafts.get(fixture.text.id)?.height,
    paragraphIndent: result.drafts.get(fixture.text.id)?.paragraphIndent,
    parentHeight: result.drafts.get(fixture.parent.id)?.height,
    titleY: result.drafts.get(fixture.title.id)?.y,
  }, {
    textHeight: 44,
    paragraphIndent: 12,
    parentHeight: 100,
    titleY: 1140,
  });
});

test('local text layout commits one nonblank five-surface snapshot and one persistence boundary', () => {
  const fixture = localTextLayoutFixture();
  const presenter = createImmediateLocalPresentation();
  const frames = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      frames.push({ snapshot, surface });
      return true;
    });
  }

  let records = new Map([
    [fixture.parent.id, fixture.parent],
    [fixture.title.id, fixture.title],
    [fixture.text.id, fixture.text],
  ]);
  const history = [];
  let persisted = '';
  let persistCount = 0;
  let interactionSequence = 0;
  const publish = (phase, nextRecords, relatedIds, options = {}) => {
    const previous = records;
    if (phase === 'start') {
      history.push(structuredClone(Array.from(records.entries())));
    }
    records = new Map(nextRecords);
    if (options.persist === true) {
      persisted = JSON.stringify(Array.from(records.entries()));
      persistCount += 1;
    }
    const previousText = previous.get(fixture.text.id);
    const currentText = records.get(fixture.text.id);
    const publication = presenter.publish({
      owner: 'local',
      targetId: fixture.text.id,
      previousRecord: previousText,
      record: currentText,
      relatedChanges: relatedIds.map((targetId) => ({
        owner: 'local',
        targetId,
        previousRecord: previous.get(targetId),
        record: records.get(targetId),
      })),
      source: 'inspector-local-text-layout',
      kind: 'text',
      interactionId: options.interactionId,
      phase,
    });
    assert.equal(publication.atomic, true);
    assert.equal(publication.timing.withinBudget, true);
  };
  const interactionId = (label) => `inspector-local-text-layout:${fixture.text.id}:${label}:${++interactionSequence}`;

  const alignInteraction = interactionId('align-right');
  publish('start', records, [fixture.text.id], { interactionId: alignInteraction });
  publish('commit', new Map(records).set(fixture.text.id, Object.freeze({
    ...records.get(fixture.text.id),
    textAlignHorizontal: 'RIGHT',
  })), [fixture.text.id], { interactionId: alignInteraction, persist: true });

  const resizeInteraction = interactionId('auto-width');
  publish('start', records, [fixture.text.id], { interactionId: resizeInteraction });
  publish('commit', new Map(records)
    .set(fixture.text.id, Object.freeze({
      ...records.get(fixture.text.id),
      textAutoResize: 'WIDTH_AND_HEIGHT',
      width: 356,
      height: 18,
    }))
    .set(fixture.parent.id, Object.freeze({
      ...records.get(fixture.parent.id),
      height: 74,
    })), [fixture.text.id, fixture.parent.id], {
    interactionId: resizeInteraction,
    persist: true,
  });

  const paragraphInteraction = interactionId('paragraph-indent');
  publish('start', records, [fixture.text.id], { interactionId: paragraphInteraction });
  publish('commit', new Map(records)
    .set(fixture.text.id, Object.freeze({
      ...records.get(fixture.text.id),
      paragraphIndent: 12,
      height: 36,
    }))
    .set(fixture.parent.id, Object.freeze({
      ...records.get(fixture.parent.id),
      height: 92,
    })), [fixture.text.id, fixture.parent.id], {
    interactionId: paragraphInteraction,
    persist: true,
  });

  const noopInteraction = interactionId('paragraph-indent-noop');
  publish('start', records, [fixture.text.id], { interactionId: noopInteraction });
  const noopHistory = history.pop();
  publish('cancel', records, [fixture.text.id], { interactionId: noopInteraction });

  assert.equal(history.length, 3, 'each changed discrete control owns one history snapshot');
  assert.equal(persistCount, 3, 'start and no-op cancel never persist');
  assert.equal(persisted, JSON.stringify(Array.from(records.entries())));
  assert.equal(noopHistory.length, records.size);

  for (let revision = 1; revision <= 8; revision += 1) {
    const revisionFrames = frames.filter(({ snapshot }) => snapshot.revision === revision);
    assert.deepEqual(
      revisionFrames.map(({ surface }) => surface),
      IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    );
    assert.equal(new Set(revisionFrames.map(({ snapshot }) => snapshot)).size, 1);
    assert.ok(revisionFrames.every(({ snapshot }) => {
      snapshot.recordChanges.forEach(({ record }) => assertNonblankTextLayoutRecord(record));
      return true;
    }));
  }

  const committed = structuredClone(Array.from(records.entries()));
  records = new Map(structuredClone(history[2]));
  assert.deepEqual({
    paragraphIndent: records.get(fixture.text.id).paragraphIndent,
    textHeight: records.get(fixture.text.id).height,
    parentHeight: records.get(fixture.parent.id).height,
  }, {
    paragraphIndent: undefined,
    textHeight: 18,
    parentHeight: 74,
  }, 'undo restores the complete pre-paragraph branch');
  records = new Map(committed);
  assert.deepEqual({
    paragraphIndent: records.get(fixture.text.id).paragraphIndent,
    textHeight: records.get(fixture.text.id).height,
    parentHeight: records.get(fixture.parent.id).height,
  }, {
    paragraphIndent: 12,
    textHeight: 36,
    parentHeight: 92,
  }, 'redo restores the complete reflowed branch');
  assert.deepEqual(
    new Map(JSON.parse(persisted)),
    records,
    'reload restores the same committed local collection',
  );
});

test('document text, text ranges, and closed scalar metric lifecycle remain outside this local owner', () => {
  const helper = sourceBetween(
    'function localDiscreteTextLayoutPresentationOptions(mutator, options = {})',
    'function discreteTextChoicePresentationOptions(action, property, value)',
  );
  const documentChoice = sourceBetween(
    'function discreteTextChoicePresentationOptions(action, property, value)',
    'function discreteStrokeAlignmentPresentationOptions(action, value)',
  );
  const selectionOwner = sourceBetween(
    'function commitSelectedNodeMutation(mutator, target = null, options = {})',
    'function layoutGuideEntriesForNodeWithWorldRect(node, worldRect)',
  );
  const closedScalarOwner = sourceBetween(
    'function inspectorLocalTypographyPresentationAction(target)',
    'function beginLocalTypographyInspectorPresentationPreview(',
  );

  assert.match(documentChoice, /\|\| state\.activeLocalObjectId/);
  assert.match(documentChoice, /publishImmediateDocumentPresentation\(/);
  assert.match(selectionOwner, /commitActiveTextStyleRangePatch\(/);
  assert.match(selectionOwner, /if \(state\.activeLocalObjectId\)[\s\S]*?updateSelectedLocalObjectFromInspector\(/);
  assert.match(closedScalarOwner, /\['fontSize', 'lineHeight', 'letterSpacing'\]/);
  assert.doesNotMatch(helper, /fontSize|lineHeight|letterSpacing/);
});
