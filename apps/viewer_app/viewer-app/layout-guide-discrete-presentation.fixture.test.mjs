import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewerSource = readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);
const iosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const videosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

test('registered iOS Safe Area is the positive layout-grid fixture while Videos is negative', () => {
  assert.equal(iosManifest.sourceFile, 'iOS 16 UI Kit for Figma (Community).fig');
  assert.equal(videosManifest.sourceFile, 'Videos in prototypes playground (Community).fig');

  const safeArea = iosManifest.nodes.find((node) => node.id === '1342:22333');
  assert.deepEqual(
    {
      name: safeArea?.name,
      type: safeArea?.type,
      pageId: safeArea?.pageId,
      width: safeArea?.width,
      height: safeArea?.height,
      grids: safeArea?.layoutGrids?.map((guide) => [
        guide.type,
        guide.alignment,
        guide.count,
        guide.sectionSize,
        guide.gutterSize,
        guide.offset,
      ]),
    },
    {
      name: 'iOS Safe Area',
      type: 'FRAME',
      pageId: '0:2',
      width: 100,
      height: 100,
      grids: [
        ['COLUMNS', 'STRETCH', 1, 8, 20, 0],
        ['COLUMNS', 'MAX', 1, 16, 20, 0],
        ['COLUMNS', 'MIN', 1, 16, 20, 0],
        ['ROWS', 'MIN', 1, 47, 20, 0],
        ['ROWS', 'MAX', 1, 83, 20, 0],
      ],
    },
  );
  assert.equal(
    videosManifest.nodes.some((node) => Array.isArray(node.layoutGrids) && node.layoutGrids.length),
    false,
  );
});

test('retained native layout-grid commands preserve their immediate presentation and persistence owner', () => {
  const committedOwner = sourceBetween(
    'function updateLayoutGuides(mutator)',
    'function clearPaintMutationRefresh()',
  );
  const choiceOwner = sourceBetween(
    "if (action === 'set-layout-guide-type')",
    "if (action === 'set-layout-guide-alignment')",
  ) + sourceBetween(
    "if (action === 'set-layout-guide-alignment')",
    "if (action === 'set-layout-guide-field-variable')",
  );
  const subscriber = sourceBetween(
    "immediateLocalPresentation.subscribe('inspector'",
    "immediateLocalPresentation.subscribe('accessibility'",
  );

  assert.match(committedOwner, /nextImmediatePointerInteractionId\(\s*'inspector-layout-guide-discrete'/);
  assert.match(committedOwner, /publishImmediateDocumentPresentation\([\s\S]*phase: 'start'/);
  assert.match(committedOwner, /updateLayoutGuidesFast\(mutator, \{/);
  assert.match(committedOwner, /source: 'inspector-layout-guide-discrete'/);
  assert.match(committedOwner, /interactionId/);
  assert.match(committedOwner, /phase: 'commit'/);
  assert.match(committedOwner, /persistLocalScene\(\)/);
  assert.doesNotMatch(committedOwner, /updateSelectedNode\(/);

  assert.equal(
    choiceOwner.match(/updateLayoutGuide\(guideIndex,/g)?.length,
    2,
    'type and alignment must use the same committed owner as add/remove and numeric fields',
  );
  assert.doesNotMatch(choiceOwner, /updateLayoutGuideFast\(guideIndex,/);
  assert.match(subscriber, /snapshot\.source === 'inspector-layout-guide-discrete'/);
  assert.match(subscriber, /renderInspectorForDiscreteLiveMutation\(\)/);
});
