import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const typographySource = readFileSync(new URL('../inspector/typography-section.js', import.meta.url), 'utf8');
const localRecordSource = readFileSync(new URL('./local-object-record-utils.js', import.meta.url), 'utf8');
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

function localTextFixture(nodeId, prefix) {
  const decoded = decodedNode(nodeId);
  return Object.freeze({
    ...structuredClone(decoded),
    id: `${prefix}:${decoded.id}`,
    parentId: null,
    kind: 'text',
    label: decoded.name,
    lineHeightPx: decoded.lineHeight,
    visible: true,
    locked: false,
  });
}

function assertNonblankText(record) {
  assert.ok(record?.id);
  assert.equal(record.visible, true);
  assert.ok(Number(record.width) > 0);
  assert.ok(Number(record.height) > 0);
  if (String(record.kind || '').toLowerCase() === 'text') {
    assert.ok(String(record.text || '').length > 0);
  }
}

test('real iOS fixtures prove decoration and case while list and hanging remain corpus-absent UI contracts', () => {
  const underline = decodedNode('128:124');
  const uppercase = decodedNode('1033:8172');
  assert.deepEqual({
    id: underline.id,
    type: underline.type,
    text: underline.text,
    decoration: underline.textDecoration,
    width: underline.width,
    height: underline.height,
  }, {
    id: '128:124',
    type: 'TEXT',
    text: 'developer.apple.com/sf-symbols',
    decoration: 'UNDERLINE',
    width: 271,
    height: 24,
  });
  assert.deepEqual({
    id: uppercase.id,
    parentId: uppercase.parentId,
    type: uppercase.type,
    text: uppercase.text,
    textCase: uppercase.textCase,
    width: uppercase.width,
    height: uppercase.height,
    autoResize: uppercase.textAutoResize,
  }, {
    id: '1033:8172',
    parentId: '1033:8171',
    type: 'TEXT',
    text: 'Title',
    textCase: 'UPPER',
    width: 33,
    height: 16,
    autoResize: 'WIDTH_AND_HEIGHT',
  });

  for (const property of ['textListStyle', 'hangingPunctuation', 'hangingList', 'paragraphIndent']) {
    assert.equal(
      iosManifest.nodes.some((node) => (
        node?.type === 'TEXT'
        && node[property] != null
        && node[property] !== false
        && node[property] !== 0
        && node[property] !== 'NONE'
      )),
      false,
      `${property} has no authored non-default iOS fixture`,
    );
  }

  const basics = sourceBetween(
    'function designTypographyDetachedBasicsMarkup(node)',
    'function designTypographyStyleDefinitionBasicsMarkup(node)',
    typographySource,
  );
  const details = sourceBetween(
    'function designTypographyDetachedDetailsMarkup(node)',
    'function designTypographyUnderlineDetailsMarkup(node)',
    typographySource,
  );
  assert.match(basics, /value: 'STRIKETHROUGH'/);
  assert.match(basics, /action: 'set-text-decoration'/);
  assert.match(basics, /action: 'set-text-case'/);
  assert.match(basics, /value: 'BULLETED'/);
  assert.match(basics, /value: 'NUMBERED'/);
  assert.match(basics, /action: 'set-text-list-style'/);
  assert.match(details, /toggleRow\('Hanging punctuation', 'hangingPunctuation'/);
  assert.match(details, /toggleRow\('Hanging lists', 'hangingList'/);
  assert.match(details, /data-design-typography-field="paragraphIndent"/);
});

test('selected-local discrete format choices use one guarded fast commit and preserve prior owners', () => {
  const owner = sourceBetween(
    'const LOCAL_DISCRETE_TEXT_FORMAT_ACTIONS = new Set([',
    'function discreteTextChoicePresentationOptions(action, property, value)',
  );
  const dispatch = sourceBetween(
    'function setNodeChoice(action, property, value)',
    'function createDefaultLayoutGuide',
  );
  const paragraph = viewerFunctionSource(viewerSource, 'commitTypographyPopoverField');

  for (const action of [
    'set-text-decoration',
    'set-text-case',
    'set-text-list-style',
    'set-text-toggle',
  ]) {
    assert.match(owner, new RegExp(`'${action}'`));
  }
  assert.match(owner, /selectedInspectorSelectionModel\(\)\.isMulti/);
  assert.match(owner, /selectedLocal\.object\.locked === true/);
  assert.match(owner, /selectedLocal\.node\?\.type[\s\S]*'TEXT'/);
  assert.match(owner, /viewerSessionAllowsMutation\(\)/);
  assert.match(owner, /const preserveTextGeometry = action !== 'set-text-case'/);
  assert.match(owner, /textNodeWithInspectorMutationAutoSize\(/);
  assert.match(owner, /source:\s*'inspector-local-text-format'[\s\S]*phase:\s*'start'/);
  assert.match(owner, /documentRecordsEquivalent\([\s\S]*phase:\s*'cancel'/);
  assert.equal((owner.match(/pushLocalObjectsHistorySnapshot\(/g) || []).length, 1);
  assert.match(owner, /action === 'set-text-case'[\s\S]*reflowLocalAutoLayoutObjects\(/);
  assert.match(owner, /includeAncestors:\s*true/);
  assert.equal((owner.match(/syncLocalObjectBranchRecordsFast\(/g) || []).length, 1);
  assert.match(owner, /phase:\s*'commit'/);
  assert.ok(
    owner.indexOf("phase: 'commit'") < owner.lastIndexOf('persistLocalScene()'),
    'terminal fast publication precedes persistence',
  );
  assert.doesNotMatch(owner, /\brenderCanvas\(|\brequestAnimationFrame\(|\bsyncNodeRecord\(|\bmirrorNodeMutationBatchToRealtime\(/);
  assert.match(dispatch, /if \(commitLocalDiscreteTextFormatChoice\(action, property, value\)\)/);
  assert.match(paragraph, /property === 'paragraphIndent'[\s\S]*localDiscreteTextLayoutPresentationOptions\(/);
  assert.match(paragraph, /historyLabel:\s*'paragraph indent'/);
  assert.match(viewerSource, /function localDiscreteUnderlineDetailPresentationOptions\(/);
  assert.match(localRecordSource, /hangingPunctuation:\s*item\.hangingPunctuation === true/);
  assert.match(localRecordSource, /hangingList:\s*item\.hangingList === true/);
});

test('discrete local formatting publishes identical nonblank snapshots to all five surfaces with one durable boundary', () => {
  const presentation = createImmediateLocalPresentation();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const snapshots = new Map();
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      const existing = snapshots.get(snapshot.revision);
      if (existing) {
        assert.equal(snapshot, existing);
      } else {
        snapshots.set(snapshot.revision, snapshot);
      }
      snapshot.recordChanges.forEach(({ record }) => assertNonblankText(record));
      deliveries.get(surface).push([
        snapshot.revision,
        snapshot.phase,
        snapshot.interactionId,
      ]);
      return true;
    });
  }

  let text = localTextFixture('1033:8172', 'local-format');
  let parent = Object.freeze({
    id: 'local-format-parent:1033:8171',
    pageId: text.pageId,
    parentId: null,
    kind: 'frame',
    label: 'Title',
    x: 0,
    y: 0,
    width: 358,
    height: 24,
    visible: true,
    locked: false,
  });
  text = Object.freeze({ ...text, parentId: parent.id });
  const history = [];
  const persisted = [];
  let sequence = 0;
  const publishChoice = (label, nextText, nextParent = parent, phase = 'commit') => {
    const interactionId = `inspector-local-text-format:${text.id}:${label}:${++sequence}`;
    const previousText = text;
    const previousParent = parent;
    const startPublication = presentation.publish({
      owner: 'local',
      targetId: text.id,
      previousRecord: text,
      record: text,
      source: 'inspector-local-text-format',
      kind: 'text',
      interactionId,
      phase: 'start',
    });
    assert.equal(startPublication.atomic, true);
    if (phase === 'commit') {
      history.push([text, parent]);
      text = Object.freeze(nextText);
      parent = Object.freeze(nextParent);
    }
    const terminalPublication = presentation.publish({
      owner: 'local',
      targetId: text.id,
      previousRecord: previousText,
      record: text,
      relatedChanges: [
        {
          owner: 'local',
          targetId: text.id,
          previousRecord: previousText,
          record: text,
        },
        ...(parent !== previousParent ? [{
          owner: 'local',
          targetId: parent.id,
          previousRecord: previousParent,
          record: parent,
        }] : []),
      ],
      source: 'inspector-local-text-format',
      kind: 'text',
      interactionId,
      phase,
    });
    assert.equal(terminalPublication.atomic, true);
    if (phase === 'commit') {
      persisted.push(JSON.stringify([text, parent]));
    }
  };

  publishChoice('strikethrough', { ...text, textDecoration: 'STRIKETHROUGH' });
  const caseParent = { ...parent, width: 366 };
  publishChoice('case-title', { ...text, textCase: 'TITLE', width: 41 }, caseParent);
  publishChoice('bulleted', { ...text, textListStyle: 'BULLETED' });
  publishChoice('hanging-punctuation', { ...text, hangingPunctuation: true });
  publishChoice('hanging-list', { ...text, hangingList: true });
  publishChoice('noop', text, parent, 'cancel');

  assert.equal(history.length, 5);
  assert.equal(persisted.length, 5);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(
      deliveries.get(surface).map((entry) => entry[1]),
      [
        'start', 'commit',
        'start', 'commit',
        'start', 'commit',
        'start', 'commit',
        'start', 'commit',
        'start', 'cancel',
      ],
    );
  }

  const committed = [text, parent];
  [text, parent] = history.at(-1);
  assert.equal(text.hangingList, undefined, 'undo restores the pre-toggle record');
  [text, parent] = committed;
  assert.equal(text.hangingList, true, 'redo restores the committed toggle');
  assert.deepEqual(
    JSON.parse(persisted.at(-1)),
    [text, parent],
    'reload restores the one terminal persisted branch',
  );
});
