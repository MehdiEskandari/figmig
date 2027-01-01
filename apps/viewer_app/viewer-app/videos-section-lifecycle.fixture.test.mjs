import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  sectionEnclosedSiblingIds,
  sectionParentAcceptsSection,
  sectionWrapSelectionEligible,
} from './section-lifecycle-utils.js';
import { mixedSelectionFrameHeaderMarkup } from './mixed-selection-frame-header.js';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const videosManifest = JSON.parse(fs.readFileSync(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));
const fixtureById = new Map(videosManifest.nodes.map((node) => [node.id, node]));

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf('\n    function ', start + 24);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${name} boundary must exist`);
  return viewerSource.slice(start, end);
}

test('Videos fixture locks a decoded top-level Section with real document children', () => {
  const section = fixtureById.get('1499:2813');
  const children = videosManifest.nodes.filter((node) => node.parentId === section.id);

  assert.equal(videosManifest.meta?.file_name, 'Videos in prototypes playground (Community)');
  assert.deepEqual({
    id: section.id,
    name: section.name,
    type: section.type,
    pageId: section.pageId,
    parentId: section.parentId,
    x: section.x,
    y: section.y,
    width: section.width,
    height: section.height,
    childCount: section.childCount,
  }, {
    id: '1499:2813',
    name: 'Assets',
    type: 'SECTION',
    pageId: '1313:2612',
    parentId: '1313:2612',
    x: 1472,
    y: 800,
    width: 1280,
    height: 200,
    childCount: 9,
  });
  assert.equal(children.length, 9);
  assert.ok(children.every((node) => node.x >= section.x && node.y >= section.y));
  assert.ok(children.every((node) => (
    node.x + node.width <= section.x + section.width
    && node.y + node.height <= section.y + section.height
  )));
});

test('Section containment adopts only fully enclosed unlocked siblings', () => {
  const sourceSection = fixtureById.get('1499:2813');
  const sourceChild = fixtureById.get('1499:2659');
  const records = new Map([
    [sourceSection.id, { ...sourceSection }],
    [sourceChild.id, { ...sourceChild, parentId: sourceSection.pageId }],
    ['locked-inside', {
      ...sourceChild,
      id: 'locked-inside',
      parentId: sourceSection.pageId,
      x: sourceChild.x + 40,
      locked: true,
    }],
    ['partially-outside', {
      ...sourceChild,
      id: 'partially-outside',
      parentId: sourceSection.pageId,
      x: sourceSection.x + sourceSection.width - 16,
    }],
  ]);

  assert.deepEqual(sectionEnclosedSiblingIds({
    section: records.get(sourceSection.id),
    siblingIds: [sourceSection.id, sourceChild.id, 'locked-inside', 'partially-outside'],
    records,
    isEffectivelyLocked: (node) => node.locked === true,
  }), [sourceChild.id]);
});

test('Section roots accept page or Section parents but reject Frame, Auto Layout, and Instance parents', () => {
  const pageId = '1313:2612';
  const records = new Map([
    ['outer-section', { id: 'outer-section', type: 'SECTION', pageId, parentId: pageId }],
    ['frame', { id: 'frame', type: 'FRAME', pageId, parentId: pageId }],
    ['auto-layout', { id: 'auto-layout', type: 'FRAME', layoutMode: 'HORIZONTAL', pageId, parentId: pageId }],
    ['instance', { id: 'instance', type: 'INSTANCE', pageId, parentId: pageId }],
  ]);

  assert.equal(sectionParentAcceptsSection(pageId, pageId, records), true);
  assert.equal(sectionParentAcceptsSection('outer-section', pageId, records), true);
  assert.equal(sectionParentAcceptsSection('frame', pageId, records), false);
  assert.equal(sectionParentAcceptsSection('auto-layout', pageId, records), false);
  assert.equal(sectionParentAcceptsSection('instance', pageId, records), false);
});

test('Wrap in new section rejects locked and nested-frame selections without mutating history', () => {
  const pageId = '1313:2612';
  const records = new Map([
    ['outer-section', { id: 'outer-section', type: 'SECTION', pageId, parentId: pageId }],
    ['frame', { id: 'frame', type: 'FRAME', pageId, parentId: pageId }],
  ]);
  const root = { id: 'root', type: 'RECTANGLE', pageId, parentId: pageId };
  const nestedInSection = { id: 'nested', type: 'FRAME', pageId, parentId: 'outer-section' };
  const nestedInFrame = { id: 'nested-frame', type: 'RECTANGLE', pageId, parentId: 'frame' };

  assert.equal(sectionWrapSelectionEligible({ nodes: [root], pageId, records }), true);
  assert.equal(sectionWrapSelectionEligible({ nodes: [nestedInSection], pageId, records }), true);
  assert.equal(sectionWrapSelectionEligible({ nodes: [nestedInFrame], pageId, records }), false);
  assert.equal(sectionWrapSelectionEligible({
    nodes: [{ ...root, locked: true }],
    pageId,
    records,
    isEffectivelyLocked: (node) => node.locked === true,
  }), false);

  const wrapSingle = functionSource('wrapNodeSelection');
  const wrapMultiple = functionSource('wrapMultipleNodeSelection');
  assert.ok(
    wrapSingle.indexOf("type === 'SECTION' && !documentSelectionCanWrapInSection([node.id])")
      < wrapSingle.indexOf('pushLocalHistorySnapshot'),
  );
  assert.ok(
    wrapMultiple.indexOf("type === 'SECTION' && !documentSelectionCanWrapInSection(plan.rootIds)")
      < wrapMultiple.indexOf("pushLocalHistorySnapshot('wrap layers'"),
  );
  const disabledHeader = mixedSelectionFrameHeaderMarkup({
    __mixedSelectionValues: {},
  }, {
    figmaIconMarkup: (name) => name,
    sectionWrapAvailable: false,
  });
  assert.match(
    disabledHeader,
    /disabled aria-disabled="true" data-design-action="convert-to-section"/,
  );
});

test('Canvas Section creation publishes one native document branch and adopts before final render', () => {
  const nativeDraft = functionSource('nativeDocumentNodeFromDraft');
  const create = functionSource('createNativeDocumentNodeFromDraft');
  const insert = functionSource('insertNativeDocumentNode');
  const finalize = functionSource('structuralMutationFinalize');

  assert.match(nativeDraft, /new Set\(\['frame', 'section', 'rectangle'/);
  assert.match(nativeDraft, /clickFrameRoot \|\| sectionRoot/);
  assert.match(nativeDraft, /nodeType === 'SECTION'/);
  assert.ok(
    create.indexOf('insertNativeDocumentNode(nextNode)')
      < create.indexOf('adoptDocumentSiblingsEnclosedBySection(insertedNode.id)'),
  );
  assert.ok(
    create.indexOf('adoptDocumentSiblingsEnclosedBySection(insertedNode.id)')
      < create.indexOf('structuralMutationFinalize(nextNode.id'),
  );
  assert.match(insert, /pushLocalHistorySnapshot/);
  assert.match(finalize, /focusDocumentSelection/);
  assert.match(finalize, /persistLocalScene/);
  assert.match(finalize, /renderSidebarPanel/);
  assert.match(finalize, /renderInspector/);
  assert.match(finalize, /renderCanvas/);
});

test('Section resize adopts only on a changed commit while cancel and no-op restore cleanly', () => {
  const finish = functionSource('finishNodeResize');
  const cancel = functionSource('cancelNodeResize');
  const cancelDraft = functionSource('cancelDraftInteraction');

  assert.match(finish, /if \(hadResize && changed\)/);
  assert.ok(finish.includes("String(resizedNode?.type || '').toUpperCase() === 'SECTION'"));
  assert.ok(finish.includes('adoptDocumentSiblingsEnclosedBySection(resizedNode.id)'));
  assert.ok(
    finish.indexOf('adoptDocumentSiblingsEnclosedBySection(resizedNode.id)')
      < finish.indexOf('persistLocalScene()'),
  );
  assert.ok(cancel.includes('restoreLocalHistoryCursor(resizeState.historyCursor)'));
  assert.match(cancelDraft, /restoreDraftSelection\(draft\)/);
});

test('Section rename retains shared Layers and Inspector commit/cancel owners', () => {
  const layersRename = functionSource('applyLayerRename');
  const inspectorCommit = functionSource('commitInspectorLayerNameInput');
  const inspectorCancel = functionSource('cancelInspectorLayerNameInput');

  assert.match(layersRename, /historyDomain: 'layers-metadata'/);
  assert.match(inspectorCommit, /historyLabel: 'rename layer'/);
  assert.ok(inspectorCancel.includes('nameInput.value = nameInput.defaultValue'));
});
