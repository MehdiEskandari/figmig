import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeMatchingVariantNodeIds,
} from './prototype-playback-utils.js';
import {
  prototypeCombinedSmartAnimateEnabled,
  prototypeMatchingLayerBranchPairs,
  prototypeMatchingLayerTransformAtProgress,
  prototypeMatchingLayerTransitionGeometry,
  prototypeStaticMatchingLayerBranchPairs,
  prototypeTransitionCanAnimateMatchingLayers,
} from './prototype-playback-matching-layers.js';

const require = createRequire(import.meta.url);
const kiwi = require('kiwi-schema');
const {
  decodeFigFile,
  guidKey,
  summarizePrototypeAction,
} = require('../../../parse_canvas.cjs');

const fixtureUrl = new URL(
  '../../converter_app/jobs/a8be491cd4374e8ead6423fa690b837d/manifest.json',
  import.meta.url,
);
const rawFixtureUrl = new URL(
  '../../converter_app/jobs/a8be491cd4374e8ead6423fa690b837d/input/canvas.fig',
  import.meta.url,
);
const viewerUrl = new URL('../viewer-app.js', import.meta.url);
const viewerCssUrl = new URL('../viewer.css', import.meta.url);
const decoderUrl = new URL('../../../parse_canvas.cjs', import.meta.url);

const [manifest, viewerSource, viewerCss, decoderSource] = await Promise.all([
  readFile(fixtureUrl, 'utf8').then(JSON.parse),
  readFile(viewerUrl, 'utf8'),
  readFile(viewerCssUrl, 'utf8'),
  readFile(decoderUrl, 'utf8'),
]);
const nodeById = new Map((manifest.nodes || []).map((node) => [String(node.id), node]));
const childrenById = new Map();
for (const node of manifest.nodes || []) {
  const parentId = String(node.parentId || '');
  const children = childrenById.get(parentId) || [];
  children.push(String(node.id));
  childrenById.set(parentId, children);
}
const getNodeById = (id) => nodeById.get(String(id)) || null;
const getChildrenById = (id) => childrenById.get(String(id)) || [];

test('registered Videos raw fixture retains Push plus Animate matching layers', async () => {
  const archive = decodeFigFile(await readFile(rawFixtureUrl));
  const message = kiwi.compileSchema(archive.schema).decodeMessage(archive.messageBytes);
  const source = (message.nodeChanges || [])
    .find((node) => guidKey(node.guid) === '62:3072');
  const interaction = (source?.prototypeInteractions || [])
    .find((entry) => entry?.event?.interactionType === 'DRAG');
  const action = summarizePrototypeAction(interaction?.actions?.[0]);

  assert.deepEqual(action, {
    destinationId: '62:3100',
    navigationType: 'NAVIGATE',
    connectionType: 'INTERNAL_NODE',
    transitionType: 'PUSH_FROM_BOTTOM',
    transitionDuration: 0.3,
    easingType: 'CUSTOM_CUBIC',
    easingFunction: [0.8, 0, 0.2, 1],
    transitionShouldSmartAnimate: true,
    preserveScroll: false,
  });
  assert.equal(prototypeTransitionCanAnimateMatchingLayers(action), true);
  assert.equal(prototypeCombinedSmartAnimateEnabled(action), true);
  const registeredManifestAction = getNodeById('62:3072')?.prototypeInteractions
    ?.find((entry) => entry?.event?.interactionType === 'DRAG')
    ?.actions?.[0];
  assert.equal(registeredManifestAction?.transitionShouldSmartAnimate, undefined);
  assert.equal(
    prototypeCombinedSmartAnimateEnabled(registeredManifestAction),
    true,
    'the current manifest keeps the established Push default while raw decode proves true',
  );
  assert.match(
    decoderSource,
    /transitionShouldSmartAnimate: typeof action\.transitionShouldSmartAnimate === 'boolean'/,
  );
});

test('Videos Push pair locks the identical Navigation branch outside the main transition', () => {
  const sourceFrame = getNodeById('62:3070');
  const destinationFrame = getNodeById('62:3100');
  const matchingIds = prototypeMatchingVariantNodeIds({
    sourceRoot: sourceFrame,
    destinationRoot: destinationFrame,
    getNodeById,
    getChildrenById,
  });
  assert.deepEqual(
    prototypeStaticMatchingLayerBranchPairs({
      sourceRoot: sourceFrame,
      destinationRoot: destinationFrame,
      matchingIds,
      getNodeById,
      getChildrenById,
    }),
    [{
      sourceId: '62:3091',
      destinationId: '527:3203',
      name: 'Navigation',
    }],
  );
});

test('changed matching branches retain position and scale tracks outside the main transition', () => {
  const nodes = [
    { id: 'source', type: 'FRAME' },
    { id: 'destination', type: 'FRAME' },
    {
      id: 'source-video',
      parentId: 'source',
      name: 'Article_video',
      type: 'FRAME',
      x: 0,
      y: 0,
      width: 375,
      height: 280,
    },
    {
      id: 'destination-video',
      parentId: 'destination',
      name: 'Article_video',
      type: 'FRAME',
      x: 24,
      y: 24,
      width: 327,
      height: 237,
    },
  ];
  const syntheticNodeById = new Map(nodes.map((node) => [node.id, node]));
  const syntheticChildrenById = new Map([
    ['source', ['source-video']],
    ['destination', ['destination-video']],
  ]);
  const args = {
    sourceRoot: syntheticNodeById.get('source'),
    destinationRoot: syntheticNodeById.get('destination'),
    matchingIds: new Map([
      ['source', 'destination'],
      ['source-video', 'destination-video'],
    ]),
    getNodeById: (id) => syntheticNodeById.get(String(id)) || null,
    getChildrenById: (id) => syntheticChildrenById.get(String(id)) || [],
  };
  assert.deepEqual(prototypeMatchingLayerBranchPairs(args), [{
    sourceId: 'source-video',
    destinationId: 'destination-video',
    name: 'Article_video',
  }]);
  assert.deepEqual(prototypeStaticMatchingLayerBranchPairs(args), []);

  const geometry = prototypeMatchingLayerTransitionGeometry({
    sourceFrameRect: { x: 0, y: 0, width: 375, height: 812 },
    destinationFrameRect: { x: 0, y: 0, width: 375, height: 812 },
    sourceRect: { x: 0, y: 0, width: 375, height: 280 },
    destinationRect: { x: 24, y: 24, width: 327, height: 237 },
    viewportRect: { x: 400, y: 0, width: 300, height: 649.6 },
  });
  assert.deepEqual(geometry, {
    originX: 0,
    originY: 0,
    translateX: 19.2,
    translateY: 19.2,
    scaleX: 0.872,
    scaleY: 0.846,
  });
  assert.deepEqual(prototypeMatchingLayerTransformAtProgress(geometry, 0.5), {
    translateX: 9.6,
    translateY: 9.6,
    scaleX: 0.936,
    scaleY: 0.923,
  });
});

test('combined carrier stays bounded to evidenced Navigate transition families', () => {
  for (const transitionType of [
    'PUSH_FROM_BOTTOM',
    'MOVE_FROM_BOTTOM',
    'MOVE_OUT_TO_BOTTOM',
    'SLIDE_FROM_BOTTOM',
    'SLIDE_OUT_TO_BOTTOM',
  ]) {
    assert.equal(prototypeTransitionCanAnimateMatchingLayers({
      navigationType: 'NAVIGATE',
      transitionType,
    }), true, transitionType);
  }
  for (const action of [
    { navigationType: 'SWAP_STATE', transitionType: 'SMART_ANIMATE' },
    { navigationType: 'NAVIGATE', transitionType: 'DISSOLVE' },
    { navigationType: 'OVERLAY', transitionType: 'MOVE_FROM_BOTTOM' },
  ]) {
    assert.equal(prototypeTransitionCanAnimateMatchingLayers(action), false);
  }
  assert.equal(prototypeCombinedSmartAnimateEnabled({
    navigationType: 'NAVIGATE',
    transitionType: 'PUSH_FROM_BOTTOM',
    transitionShouldSmartAnimate: false,
  }), false);
});

test('Inspector and playback share one matching-layer carrier and retained lifecycle', () => {
  assert.match(
    viewerSource,
    /prototypeTransitionCanAnimateMatchingLayers\(action\)[\s\S]*?aria-label="Animate matching layers"/,
  );
  assert.match(
    viewerSource,
    /function prototypePlaybackFrameMatchingLayerPlan\([\s\S]*?prototypeMatchingLayerBranchPairs\(/,
  );
  assert.match(
    viewerSource,
    /prototype-playback-frame-transition-surface--matching[\s\S]*?matchingMarkup/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-frame-transition-surface--matching\s*\{[\s\S]*?z-index:\s*2;[\s\S]*?animation:\s*none;/,
  );
  assert.match(
    viewerSource,
    /function clearPrototypePlaybackFrameTransition\([\s\S]*?prototypePlaybackFrameTransitionLayer\.innerHTML = ''/,
  );
  assert.match(
    viewerSource,
    /function clearPrototypePlaybackTimers\([\s\S]*?clearPrototypePlaybackFrameTransition\(\)/,
  );
  assert.match(
    viewerSource,
    /function restartPrototypePlayback\([\s\S]*?clearPrototypePlaybackTimers\(\)/,
  );
  assert.match(
    viewerSource,
    /function navigatePrototypePlaybackToFrame\([\s\S]*?prototypePresentationAppendHistory\(/,
  );
  assert.match(viewerSource, /createPrototypePlaybackReloadSnapshot\(/);
});
