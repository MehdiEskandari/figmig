import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';
import { nodeWithFontStyle } from './typography-mutation-utils.js';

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

function decodedNode(nodeId) {
  const node = iosManifest.nodes.find((entry) => entry?.id === nodeId);
  assert.ok(node, `missing decoded iOS node ${nodeId}`);
  return node;
}

function localTypefaceFixture() {
  const decoded = decodedNode('9:1608');
  const decodedParent = decodedNode('9:1606');
  assert.deepEqual({
    id: decoded.id,
    parentId: decoded.parentId,
    type: decoded.type,
    text: decoded.text,
    fontFamily: decoded.fontFamily,
    fontStyle: decoded.fontStyle,
    fontWeight: decoded.fontWeight,
    fontSize: decoded.fontSize,
    lineHeight: decoded.lineHeight,
    width: decoded.width,
    height: decoded.height,
    textAutoResize: decoded.textAutoResize,
  }, {
    id: '9:1608',
    parentId: '9:1606',
    type: 'TEXT',
    text: 'Here’s some alert text. It can span multiple lines if needed!',
    fontFamily: 'SF Pro Text',
    fontStyle: 'Regular',
    fontWeight: 400,
    fontSize: 13,
    lineHeight: 18,
    width: 241,
    height: 36,
    textAutoResize: 'HEIGHT',
  });
  assert.deepEqual({
    id: decodedParent.id,
    type: decodedParent.type,
    layoutMode: decodedParent.layoutMode,
    itemSpacing: decodedParent.itemSpacing,
    width: decodedParent.width,
    height: decodedParent.height,
  }, {
    id: '9:1606',
    type: 'FRAME',
    layoutMode: 'VERTICAL',
    itemSpacing: 2,
    width: 273,
    height: 92,
  });
  const parentId = `local-typeface-parent:${decodedParent.id}`;
  return {
    parent: Object.freeze({
      ...structuredClone(decodedParent),
      id: parentId,
      parentId: null,
      kind: 'frame',
      label: decodedParent.name,
      visible: true,
      locked: false,
    }),
    text: Object.freeze({
      ...structuredClone(decoded),
      id: `local-typeface:${decoded.id}`,
      parentId,
      kind: 'text',
      label: decoded.name,
      lineHeightPx: decoded.lineHeight,
      visible: true,
      locked: false,
    }),
  };
}

function assertNonblankRecord(record) {
  assert.ok(record?.id);
  assert.equal(record.visible, true);
  assert.ok(Number(record.width) > 0);
  assert.ok(Number(record.height) > 0);
  if (String(record.kind || '').toLowerCase() === 'text') {
    assert.ok(String(record.text || '').length > 0);
    assert.ok(String(record.fontFamily || '').length > 0);
    assert.ok(Number(record.fontWeight) >= 100);
  }
}

test('decoded iOS local TEXT reaches available family/style choices and preserves missing-font disabled semantics', () => {
  localTypefaceFixture();
  const missingOwner = sourceBetween(
    'function designTypographyHasMissingFont(node)',
    'function designTypographyMetricLabel',
    typographySource,
  );
  const styleMenu = sourceBetween(
    'function designTypographyFontStyleMenuMarkup(node, anchorRect)',
    'function designTypographyStyledSummaryMarkup',
    typographySource,
  );
  const section = sourceBetween(
    'function designTypographySectionMarkup(node)',
    'function designMixedTextTypographySectionMarkup(nodes)',
    typographySource,
  );
  const familyMenu = sourceBetween(
    'function designTypographyFontFamilyMenuMarkup(node, anchorRect, options = {})',
    'function designTypographySectionMarkup(node)',
    typographySource,
  );

  assert.match(missingOwner, /installedFontFamilies/);
  assert.match(missingOwner, /embeddedFontFamilies/);
  assert.match(section, /data-design-menu-trigger="typography-font-family"/);
  assert.match(section, /hasMissingFont \? ' aria-disabled="true"'/);
  assert.match(section, /hasMissingFont[\s\S]*data-design-menu-trigger="typography-font-style"/);
  assert.match(familyMenu, /data-design-action="set-font-family"/);
  assert.match(familyMenu, /designTypographyFilteredFontFamilies\(node\)/);
  assert.match(styleMenu, /data-design-action="set-font-style"/);
  assert.match(styleMenu, /designTypographyStyleOptions\(node\)/);
  assert.match(styleMenu, /aria-selected=/);
});

test('selected-local family/style selection uses one guarded fast lifecycle without entering closed format or document owners', () => {
  const owner = sourceBetween(
    'const LOCAL_DISCRETE_TYPEFACE_ACTIONS = new Set([',
    'const LOCAL_DISCRETE_TEXT_FORMAT_ACTIONS = new Set([',
  );
  const dispatch = sourceBetween(
    'function setNodeChoice(action, property, value)',
    'function createDefaultLayoutGuide',
  );
  const menuHandler = sourceBetween(
    "const typographyFontChoiceSelection = (",
    "const strokeSideButton = event.target.closest('[data-design-stroke-side]')",
  );

  assert.match(owner, /'set-font-family'/);
  assert.match(owner, /'set-font-style'/);
  assert.match(owner, /nodeWithoutTypographyVariableBindings\(node, 'fontFamily'\)/);
  assert.match(owner, /nodeWithoutFontStyleVariableBinding\(node\)/);
  assert.match(owner, /nodeWithFontStyle\(/);
  assert.match(owner, /selectedInspectorSelectionModel\(\)\.isMulti/);
  assert.match(owner, /selectedLocal\.object\.locked === true/);
  assert.match(owner, /selectedLocal\.node\?\.type[\s\S]*'TEXT'/);
  assert.match(owner, /viewerSessionAllowsMutation\(\)/);
  assert.match(owner, /textNodeWithInspectorMutationAutoSize\(/);
  assert.match(owner, /source:\s*'inspector-local-typeface-choice'[\s\S]*phase:\s*'start'/);
  assert.match(owner, /documentRecordsEquivalent\([\s\S]*phase:\s*'cancel'/);
  assert.equal((owner.match(/pushLocalObjectsHistorySnapshot\(/g) || []).length, 1);
  assert.match(owner, /reflowLocalAutoLayoutObjects\([\s\S]*includeAncestors:\s*true/);
  assert.equal((owner.match(/syncLocalObjectBranchRecordsFast\(/g) || []).length, 1);
  assert.match(owner, /phase:\s*'commit'/);
  assert.match(owner, /rememberTextToolTypography\(/);
  assert.ok(
    owner.indexOf("phase: 'commit'") < owner.lastIndexOf('persistLocalScene()'),
    'terminal publication precedes persistence',
  );
  assert.doesNotMatch(owner, /phase:\s*'update'|\brenderCanvas\(|\brequestAnimationFrame\(|\bsyncNodeRecord\(|\bmirrorNodeMutationBatchToRealtime\(/);

  assert.match(dispatch, /commitLocalDiscreteTypefaceChoice\(action, value\)/);
  assert.ok(
    dispatch.indexOf('commitLocalDiscreteTypefaceChoice(action, value)')
      < dispatch.indexOf('commitLocalDiscreteTextFormatChoice(action, property, value)'),
  );
  assert.match(dispatch, /if \(action === 'set-font-family'\)[\s\S]*nodeWithoutTypographyVariableBindings/);
  assert.match(dispatch, /if \(action === 'set-font-style'\)[\s\S]*nodeWithFontStyle/);
  assert.match(menuHandler, /renderInspectorForDiscreteLiveMutation\(\)/);
  assert.match(menuHandler, /focusCanvasApplicationTarget\(\)/);
  assert.match(viewerSource, /activeDocumentTextStyleRange\(selected\)/);
});

test('local family/style commits atomically reflow all five surfaces with no-op, history, undo/redo, and reload', () => {
  const fixture = localTypefaceFixture();
  const presenter = createImmediateLocalPresentation();
  const frames = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      frames.push({ snapshot, surface });
      snapshot.recordChanges.forEach(({ record }) => assertNonblankRecord(record));
      return true;
    });
  }

  let textRecord = fixture.text;
  let parentRecord = fixture.parent;
  const history = [];
  const persisted = [];
  let sequence = 0;
  const publishChoice = (label, nextText, nextParent, phase = 'commit') => {
    const interactionId = `inspector-local-typeface-choice:${textRecord.id}:${label}:${++sequence}`;
    const previousText = textRecord;
    const previousParent = parentRecord;
    const start = presenter.publish({
      owner: 'local',
      targetId: textRecord.id,
      previousRecord: textRecord,
      record: textRecord,
      source: 'inspector-local-typeface-choice',
      kind: 'text',
      interactionId,
      phase: 'start',
    });
    assert.equal(start.atomic, true);
    if (phase === 'commit') {
      history.push([textRecord, parentRecord]);
      textRecord = Object.freeze(nextText);
      parentRecord = Object.freeze(nextParent);
    }
    const terminal = presenter.publish({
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
        ...(parentRecord !== previousParent ? [{
          owner: 'local',
          targetId: parentRecord.id,
          previousRecord: previousParent,
          record: parentRecord,
        }] : []),
      ],
      source: 'inspector-local-typeface-choice',
      kind: 'text',
      interactionId,
      phase,
    });
    assert.equal(terminal.atomic, true);
    assert.equal(terminal.snapshot.interactionId, interactionId);
    if (phase === 'commit') {
      persisted.push(JSON.stringify([textRecord, parentRecord]));
    }
  };

  publishChoice(
    'family-inter',
    { ...textRecord, fontFamily: 'Inter', width: 247, height: 36 },
    { ...parentRecord, height: 92 },
  );
  const semiBold = nodeWithFontStyle(textRecord, 'Semi Bold');
  publishChoice(
    'style-semi-bold',
    { ...semiBold, width: 252, height: 36 },
    { ...parentRecord, height: 92 },
  );
  publishChoice('style-noop', textRecord, parentRecord, 'cancel');

  assert.equal(textRecord.fontFamily, 'Inter');
  assert.equal(textRecord.fontStyle, 'Semi Bold');
  assert.equal(textRecord.fontWeight, 600);
  assert.equal(history.length, 2);
  assert.equal(persisted.length, 2);
  for (let revision = 1; revision <= 6; revision += 1) {
    const revisionFrames = frames.filter(({ snapshot }) => snapshot.revision === revision);
    assert.deepEqual(
      revisionFrames.map(({ surface }) => surface),
      IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    );
    assert.equal(new Set(revisionFrames.map(({ snapshot }) => snapshot)).size, 1);
  }
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(
      frames
        .filter((frame) => frame.surface === surface)
        .map(({ snapshot }) => snapshot.phase),
      ['start', 'commit', 'start', 'commit', 'start', 'cancel'],
    );
  }

  const committed = [textRecord, parentRecord];
  [textRecord, parentRecord] = history.at(-1);
  assert.equal(textRecord.fontStyle, 'Regular', 'undo restores the pre-style branch');
  [textRecord, parentRecord] = committed;
  assert.equal(textRecord.fontStyle, 'Semi Bold', 'redo restores the committed style');
  assert.deepEqual(
    JSON.parse(persisted.at(-1)),
    [textRecord, parentRecord],
    'reload restores the one terminal persisted branch',
  );
});
