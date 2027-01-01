import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  colorStylePaintsAfterAction,
  colorStylePreviewBackground,
} from './color-style-editor.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

const digitalHealthImageStyle = {
  id: '1:16794',
  name: 'Avatar user square/Olivia Rhye (color background)',
  type: 'ROUNDED_RECTANGLE',
  styleType: 'FILL',
  key: '6fee7379c57c5e4a2bb5567b24e771dfaefcfd07',
  version: '7316:155',
  isPublishable: false,
  fills: [{
    type: 'SOLID',
    opacity: 1,
    color: 'rgba(207, 203, 220, 1)',
    blendMode: 'NORMAL',
  }, {
    type: 'IMAGE',
    opacity: 1,
    transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
    imageHash: '6424b0d14893954b1bbf127484daab7d652e2e3f',
    imageRef: '6424b0d14893954b1bbf127484daab7d652e2e3f',
    thumbnailRef: '41742c0191b4b0141dfcebc1cc79d2a888494936',
    imageName: 'Olivia Rhye',
    imageScaleMode: 'FILL',
    originalImageWidth: 640,
    originalImageHeight: 640,
    scale: 0.5,
    rotation: 0,
    blendMode: 'NORMAL',
  }],
};

const digitalHealthImageConsumer = {
  id: '1:18186',
  name: 'Avatar',
  type: 'INSTANCE',
  pageId: '0:2',
  fillStyleRef: {
    assetId: `${digitalHealthImageStyle.key}@${digitalHealthImageStyle.version}`,
    key: digitalHealthImageStyle.key,
    version: digitalHealthImageStyle.version,
  },
  fills: structuredClone(digitalHealthImageStyle.fills),
};

test('Digital Health multi-paint image style keeps every decoded paint field', () => {
  assert.equal(digitalHealthImageStyle.fills.length, 2);
  assert.deepEqual(
    digitalHealthImageStyle.fills.map((paint) => paint.type),
    ['SOLID', 'IMAGE'],
  );
  assert.deepEqual(digitalHealthImageConsumer.fills, digitalHealthImageStyle.fills);
  assert.equal(digitalHealthImageConsumer.fills[1].imageRef, digitalHealthImageStyle.fills[1].imageRef);
  assert.deepEqual(digitalHealthImageConsumer.fills[1].transform, digitalHealthImageStyle.fills[1].transform);
});

test('create, apply, and linked update clone the complete ordered paint stack', () => {
  const cloneSource = functionSource('clonePaintList', 'cloneEffectList');
  const clonePaintList = new Function(
    'clonePaint',
    `${cloneSource}; return clonePaintList;`,
  )((paint) => structuredClone(paint));
  const patchSource = functionSource('paintStylePatch', 'effectStylePatch');
  const paintStylePatch = new Function(
    'clonePaintList',
    'styleRefForNode',
    `${patchSource}; return paintStylePatch;`,
  )(
    clonePaintList,
    (style) => ({ nodeId: style.id, assetId: style.id }),
  );

  const applied = {
    ...digitalHealthImageConsumer,
    ...paintStylePatch(digitalHealthImageStyle, 'fills'),
  };
  assert.deepEqual(applied.fills, digitalHealthImageStyle.fills);
  assert.notEqual(applied.fills, digitalHealthImageStyle.fills);
  assert.notEqual(applied.fills[1], digitalHealthImageStyle.fills[1]);
  assert.deepEqual(applied.fills[1].transform, digitalHealthImageStyle.fills[1].transform);

  const edited = colorStylePaintsAfterAction(applied.fills, 'opacity', 0, '72');
  assert.equal(edited[0].opacity, 0.72);
  assert.deepEqual(edited[1], digitalHealthImageStyle.fills[1]);

  const createSource = functionSource('cloneStylePaintsForNode', 'createLocalStyleNode');
  assert.match(createSource, /readPaintCollection\(node, collection \|\| 'fills'\)/);
  assert.match(createSource, /filter\(\(paint\) => paint && paint\.visible !== false\)/);
  const updateSource = functionSource('updateLinkedNodesForStyle', 'updateLinkedNodesForTextStyleChanges');
  assert.match(updateSource, /for \(const collection of \['fills', 'strokes'\]\)/);
  assert.match(updateSource, /paintStylePatch\(styleNode, collection\)/);
});

test('detach and delete preserve the hydrated image stack while only clearing identity', () => {
  const deleteSource = functionSource('deleteDocumentStyle', 'activeColorStyleEditorNode');
  assert.match(deleteSource, /fillStyleRef:\s*null,\s*fillStyleName:\s*''/);
  assert.doesNotMatch(deleteSource, /fills:\s*\[\]/);

  const detached = {
    ...structuredClone(digitalHealthImageConsumer),
    fillStyleRef: null,
    fillStyleName: '',
  };
  assert.deepEqual(detached.fills, digitalHealthImageStyle.fills);
  assert.equal(detached.fills[1].imageRef, digitalHealthImageStyle.fills[1].imageRef);

  const applySource = functionSource('applyDocumentStyleToSelection', 'updateLinkedNodesForStyle');
  assert.match(applySource, /pushLocalHistorySnapshot\('apply style'\)/);
  assert.match(applySource, /persistLocalScene\(\)/);
  const restoreSource = functionSource('restoreLocalHistorySnapshot', 'undoLocalHistory');
  assert.match(restoreSource, /rebuildNodeCollections\(\)/);
  assert.match(restoreSource, /persistLocalScene\(\)/);
  const realtimeSource = functionSource('applyRealtimeNodeEntry', 'handleRealtimeMutationsAcknowledged');
  assert.match(realtimeSource, /nextNode = applyNodeStyleRefs\(clone\)/);
});

test('editor preview composes the real image layer instead of dropping it', () => {
  const imageUrl = `/jobs/images/${digitalHealthImageStyle.fills[1].imageRef}.png`;
  const background = colorStylePreviewBackground(digitalHealthImageStyle.fills, {
    imageUrlForPaint: (paint) => paint.type === 'IMAGE' ? imageUrl : '',
    backgroundForPaint: (paint) => paint.color || 'transparent',
  });

  assert.match(
    background,
    /^url\("\/jobs\/images\/6424b0d14893954b1bbf127484daab7d652e2e3f\.png"\) center \/ cover no-repeat/,
  );
  assert.equal(
    background.endsWith(
      'linear-gradient(rgba(207, 203, 220, 1), rgba(207, 203, 220, 1))',
    ),
    true,
  );
  const markupSource = functionSource('createNativeColorStyleDefinition', 'activeColorStyleEditorNode');
  assert.match(markupSource, /colorStylePreviewBackground\(paints,/);
  assert.match(markupSource, /imageUrlForPaint:\s*assetPreviewUrlForPaint/);
  assert.doesNotMatch(markupSource, /paintType \|\| ''\)\.toUpperCase\(\) !== 'IMAGE'/);
});
