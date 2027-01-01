import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createPositionTestPresentation, renderPositionSnapshot } from '../inspector/inspector-position-react-test-support.mjs';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/c31caf952c934ce0b30ef79a06014d9e/manifest.json', import.meta.url),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));

function sourceBetween(startText, endText) {
  const start = viewerSource.indexOf(startText);
  const end = viewerSource.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return viewerSource.slice(start, end);
}

function positionMarkup(node, parent) {
  const presentation = createPositionTestPresentation({
    nodeById,
    positionValues: entry => ({ x: entry.x - parent.x, y: entry.y - parent.y, relative: true }),
    parentForInspector: () => parent,
    childContext: (entry, parentNode) => ({
      isAutoLayoutChild: parentNode?.layoutMode === 'HORIZONTAL',
      isAbsolute: entry?.layoutPositioning === 'ABSOLUTE',
    }),
  });
  return renderPositionSnapshot(presentation.read({ node }));
}

test('iOS Homescreen absolute icon keeps its decoded nested Auto Layout constraint evidence', () => {
  const page = manifest.pages.find((entry) => entry.id === '1002:6666');
  const homescreen = nodeById.get('839:9832');
  const header = nodeById.get('839:9833');
  const icon = nodeById.get('839:9835');

  assert.equal(page?.name, '📱 Templates');
  assert.deepEqual({
    homescreenMode: homescreen?.layoutMode,
    headerParentId: header?.parentId,
    headerMode: header?.layoutMode,
    iconParentId: icon?.parentId,
    iconPositioning: icon?.layoutPositioning,
    iconVerticalConstraint: icon?.constraints?.vertical,
  }, {
    homescreenMode: 'VERTICAL',
    headerParentId: '839:9832',
    headerMode: 'HORIZONTAL',
    iconParentId: '839:9833',
    iconPositioning: 'ABSOLUTE',
    iconVerticalConstraint: 'CENTER',
  });
  assert.equal(icon.y - header.y, (header.height - icon.height) / 2);
});

test('absolute Auto Layout children show Figma constraint controls and guides at rest', () => {
  const header = nodeById.get('839:9833');
  const icon = nodeById.get('839:9835');
  const markup = positionMarkup(icon, header);

  assert.match(markup, /<button[^>]*aria-label="Ignore auto layout"[^>]*aria-checked="true"/);
  assert.match(markup, /class="design-position-row-label">Constraints<\/div>/);
  assert.match(markup, /aria-label="Horizontal constraints"[^>]*>[\s\S]*?class="design-position-constraint-label">Left<\/span>/);
  assert.match(markup, /data-horizontal="LEFT"/);
  assert.match(markup, /aria-label="Vertical constraints"[^>]*>[\s\S]*?class="design-position-constraint-label">Center<\/span>/);
  assert.match(markup, /data-vertical="CENTER"/);
  assert.match(markup, /class="design-position-constraints-row">/);
  assert.doesNotMatch(markup, /design-position-constraints-row is-hidden/);

  const guideVisibility = sourceBetween(
    'function selectedConstraintGuidesShouldRender(node)',
    'function refreshGradientChromeForPicker()',
  );
  assert.match(guideVisibility, /resolveAutoLayoutChildContext\(node, parent\)/);
  assert.match(
    guideVisibility,
    /childContext\?\.isAutoLayoutChild && childContext\.isAbsolute[\s\S]*return true;/,
  );
  assert.match(
    viewerCss,
    /\.design-position-constraint-select\s*\{[\s\S]*grid-template-columns:\s*24px minmax\(0, 1fr\) 16px;/,
  );
  assert.match(
    viewerCss,
    /\.design-position-constraint-caret\s*\{[\s\S]*width:\s*16px;/,
  );
});

test('constraint edits keep one delta history step and publish all surfaces in the same turn', () => {
  const commit = sourceBetween(
    'function setSelectedNodeConstraint(property, value, options = {})',
    'function selectedStrokeWidthProfileEditTargetId()',
  );
  const history = sourceBetween(
    'function restoreLocalHistorySnapshot(snapshot)',
    'function undoLocalHistory()',
  );

  assert.match(commit, /nextImmediatePointerInteractionId\(\s*'inspector-constraint'/);
  assert.match(commit, /publishImmediateDocumentPresentation\([\s\S]*?phase: 'start'/);
  assert.match(commit, /publishImmediateDocumentPresentation\([\s\S]*?phase: 'cancel'/);
  assert.match(commit, /pushDocumentNodeChangesHistorySnapshot\('set constraint'/);
  assert.match(commit, /normalizeFigmaConstraint\(/);
  assert.match(commit, /\[choice\.axis\]: choice\.storageValue/);
  assert.match(commit, /verticalConstraint' : 'horizontalConstraint'\]: choice\.storageValue/);
  assert.match(
    commit,
    /syncNodeBranchRecordsFast\([\s\S]*?source: 'inspector-constraint'[\s\S]*?interactionId,[\s\S]*?phase: 'commit'/,
  );
  assert.match(commit, /persistLocalScene\(\)/);
  assert.doesNotMatch(
    commit,
    /syncNodeRecord\(|refreshSelectionChromeFast\(|renderInspector\(|renderQuickToolbar\(|renderCanvas\(/,
  );
  assert.match(history, /state\.selectedId = \(/);
  assert.match(history, /syncViewerLocationFromCurrentSelection\(\)/);
  assert.match(history, /persistLocalScene\(\)/);
});

test('constraint commit and history sources refresh Inspector inside the canonical sink', () => {
  const inspectorSink = sourceBetween(
    "immediateLocalPresentation.subscribe('inspector'",
    "immediateLocalPresentation.subscribe('accessibility'",
  );
  const restore = sourceBetween(
    'function restoreDocumentNodeChangesHistorySnapshot(snapshot, options = {})',
    'function restoreLocalHistorySnapshot(snapshot)',
  );

  assert.match(inspectorSink, /snapshot\.source === 'inspector-constraint'/);
  assert.match(inspectorSink, /snapshot\.source === 'history-inspector-constraint'/);
  assert.match(inspectorSink, /snapshot\.phase !== 'start'[\s\S]*?renderInspectorForDiscreteLiveMutation\(\)/);
  assert.match(restore, /snapshot\.presentation\?\.source === 'inspector-constraint'/);
  assert.match(restore, /historyPresentationSource[\s\S]*?'history-inspector-constraint'/);
  assert.match(restore, /applyKey === 'after' \? 'redo' : 'undo'/);
});
