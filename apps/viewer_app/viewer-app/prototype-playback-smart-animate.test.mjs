import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  prototypeSmartAnimateCorneredNode,
  prototypeSmartAnimateCornerValue,
  prototypeSmartAnimateEasedProgress,
  prototypeSmartAnimateFilledNode,
  prototypeSmartAnimateFillValue,
  prototypeSmartAnimateHierarchyKeys,
  prototypeSmartAnimateOpacityValue,
  prototypeSmartAnimatePositionOffset,
  prototypeSmartAnimateScaledNode,
  prototypeSmartAnimateScaleValue,
  prototypeSmartAnimateStrokedNode,
  prototypeSmartAnimateStrokeValue,
  prototypeSmartAnimateTranslatedNode,
  prototypeSwapSmartAnimateCornerTracks,
  prototypeSwapSmartAnimatePlan,
  prototypeSwapSmartAnimateFillTracks,
  prototypeSwapSmartAnimateOpacityTracks,
  prototypeSwapSmartAnimatePreservedVideoOwnerIds,
  prototypeSwapSmartAnimatePositionTracks,
  prototypeSwapSmartAnimateScaleTracks,
  prototypeSwapSmartAnimateStrokeTracks,
  prototypeSwapSmartAnimateSourceStyle,
  prototypeSwapSmartAnimateTiming,
} from './prototype-playback-smart-animate.js';
import {
  prototypeEasingProgress,
  prototypeMatchingVariantNodeIds,
  prototypeSwappedVariantTransform,
} from './prototype-playback-utils.js';

const fixtureAction = {
  destinationId: '451:2394',
  navigationType: 'SWAP_STATE',
  transitionType: 'SMART_ANIMATE',
  transitionDuration: 0.3,
  easingType: 'CUSTOM_CUBIC',
  easingFunction: [0.8, 0, 0.2, 1],
};

const antSwitchFixtureRecord = JSON.parse(readFileSync(
  fileURLToPath(new URL('./prototype-smart-animate-ant-switch.fixture.json', import.meta.url)),
  'utf8',
));

const communityPrototypeManifest = JSON.parse(readFileSync(
  fileURLToPath(new URL(
    '../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json',
    import.meta.url,
  )),
  'utf8',
));

const videosPrototypeManifest = JSON.parse(readFileSync(
  fileURLToPath(new URL(
    '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
    import.meta.url,
  )),
  'utf8',
));

test('Videos SWAP_STATE Smart Animate plans a clipped 300ms custom-easing handoff', () => {
  const plan = prototypeSwapSmartAnimatePlan({
    action: fixtureAction,
    transition: {
      durationMs: 300,
      easing: 'cubic-bezier(0.8,0,0.2,1)',
    },
    screenRect: {
      x: 840.25,
      y: 221.5,
      width: 592.75,
      height: 363.75,
    },
  });

  assert.deepEqual(plan, {
    type: 'SMART_ANIMATE',
    durationMs: 300,
    easing: 'cubic-bezier(0.8,0,0.2,1)',
    rect: {
      x: 840.25,
      y: 221.5,
      width: 592.75,
      height: 363.75,
    },
    cleanupDelayMs: 334,
  });
  assert.equal(
    prototypeSwapSmartAnimateSourceStyle(plan),
    'left:840.25px;top:221.5px;width:592.75px;height:363.75px;'
      + '--prototype-smart-animate-duration:300ms;'
      + '--prototype-smart-animate-easing:cubic-bezier(0.8,0,0.2,1)',
  );
});

test('Videos 919:5837 Smart Animate tracks the unequal variant root bounds forward and reverse', () => {
  const nodes = new Map(
    videosPrototypeManifest.nodes.map((node) => [String(node.id), node]),
  );
  const instance = nodes.get('919:5837');
  const source = nodes.get('559:1665');
  const destination = nodes.get('559:1712');
  const action = instance.prototypeInteractions[0].actions[0];

  assert.deepEqual(
    {
      source: [source.width, source.height],
      destination: [destination.width, destination.height],
      instance: [instance.width, instance.height],
      navigationType: action.navigationType,
      transitionType: action.transitionType,
      transitionDuration: action.transitionDuration,
    },
    {
      source: [437, 279],
      destination: [632, 360],
      instance: [251.08, 160.3],
      navigationType: 'SWAP_STATE',
      transitionType: 'SMART_ANIMATE',
      transitionDuration: 0.25,
    },
  );

  const sourceRect = prototypeSwappedVariantTransform({
    target: instance,
    source,
    destination: source,
  });
  const destinationRect = prototypeSwappedVariantTransform({
    target: instance,
    source,
    destination,
  });
  assert.ok(sourceRect);
  assert.ok(destinationRect);
  assert.deepEqual(
    [
      Math.round(destinationRect.x * 100) / 100,
      Math.round(destinationRect.y * 100) / 100,
      Math.round(destinationRect.width * 100) / 100,
      Math.round(destinationRect.height * 100) / 100,
    ],
    [2118.98, 84.73, 363.12, 206.84],
  );

  const forward = prototypeSwapSmartAnimatePlan({
    action,
    transition: {
      durationMs: 250,
      easing: 'cubic-bezier(0.78,0,0.19,1)',
    },
    screenRect: sourceRect,
    destinationScreenRect: destinationRect,
  });
  assert.deepEqual(forward.destinationRect, {
    x: destinationRect.x,
    y: destinationRect.y,
    width: destinationRect.width,
    height: destinationRect.height,
  });
  assert.match(
    prototypeSwapSmartAnimateSourceStyle(forward),
    /--prototype-smart-animate-destination-width:363\.117/,
  );

  const reverse = prototypeSwapSmartAnimatePlan({
    action,
    transition: {
      durationMs: 250,
      easing: 'cubic-bezier(0.78,0,0.19,1)',
    },
    screenRect: destinationRect,
    destinationScreenRect: sourceRect,
  });
  assert.deepEqual(reverse.destinationRect, {
    x: instance.x,
    y: instance.y,
    width: instance.width,
    height: instance.height,
  });
});

test('Videos media-hit Change-to preserves the resized instance root when both variants share a master size', () => {
  const nodes = new Map(
    videosPrototypeManifest.nodes.map((node) => [String(node.id), node]),
  );
  const instance = nodes.get('1534:2800');
  const source = nodes.get('1534:2762');
  const destination = nodes.get('1534:2761');
  const mediaSource = nodes.get('1534:2746');
  const action = mediaSource.prototypeInteractions[0].actions[0];
  const matchingIds = prototypeMatchingVariantNodeIds({
    sourceRoot: source,
    destinationRoot: destination,
    getNodeById: (id) => nodes.get(String(id)) || null,
    getChildrenById: (id) => videosPrototypeManifest.nodes.filter(
      (node) => String(node.parentId || '') === String(id),
    ).map((node) => node.id),
  });

  assert.deepEqual(
    {
      instance: [instance.width, instance.height],
      source: [source.width, source.height],
      destination: [destination.width, destination.height],
      destinationId: action.destinationId,
      duration: action.transitionDuration,
    },
    {
      instance: [408, 384],
      source: [300, 280],
      destination: [300, 280],
      destinationId: '1534:2761',
      duration: 0.5,
    },
  );

  const sourceRect = prototypeSwappedVariantTransform({
    target: instance,
    source,
    destination: source,
  });
  const destinationRect = prototypeSwappedVariantTransform({
    target: instance,
    source,
    destination,
  });
  assert.deepEqual(
    [sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height]
      .map((value) => Number(value.toFixed(6))),
    [5084, 3136, 408, 384],
  );
  assert.deepEqual(
    [destinationRect.x, destinationRect.y, destinationRect.width, destinationRect.height]
      .map((value) => Number(value.toFixed(6))),
    [5084, 3136, 408, 384],
  );
  assert.deepEqual(
    prototypeSwapSmartAnimatePreservedVideoOwnerIds({
      instanceId: instance.id,
      sourceRoot: source,
      matchingIds,
      getNodeById: (id) => nodes.get(String(id)) || null,
      getChildrenById: (id) => videosPrototypeManifest.nodes.filter(
        (node) => String(node.parentId || '') === String(id),
      ).map((node) => node.id),
    }),
    ['virtual:1534:2800:1534:2746'],
  );
  const sourceChildIds = videosPrototypeManifest.nodes
    .filter((node) => String(node.parentId || '') === String(source.id))
    .map((node) => node.id);
  assert.deepEqual(
    prototypeSwapSmartAnimatePreservedVideoOwnerIds({
      instanceId: instance.id,
      sourceRoot: source,
      matchingIds,
      getNodeById: (id) => (
        String(id) === 'extra-visible-source'
          ? { id: 'extra-visible-source', visible: true, opacity: 1, fills: [] }
          : nodes.get(String(id)) || null
      ),
      getChildrenById: (id) => (
        String(id) === String(source.id)
          ? [...sourceChildIds, 'extra-visible-source']
          : videosPrototypeManifest.nodes
            .filter((node) => String(node.parentId || '') === String(id))
            .map((node) => node.id)
      ),
    }),
    [],
  );
  const mismatchedVideoNodes = new Map(nodes);
  mismatchedVideoNodes.set('1534:2749', {
    ...mismatchedVideoNodes.get('1534:2749'),
    fills: [{
      ...mismatchedVideoNodes.get('1534:2749').fills[0],
      videoRef: 'another-video-resource',
      videoHash: 'another-video-resource',
    }],
  });
  assert.deepEqual(
    prototypeSwapSmartAnimatePreservedVideoOwnerIds({
      instanceId: instance.id,
      sourceRoot: source,
      matchingIds,
      getNodeById: (id) => mismatchedVideoNodes.get(String(id)) || null,
      getChildrenById: (id) => videosPrototypeManifest.nodes.filter(
        (node) => String(node.parentId || '') === String(id),
      ).map((node) => node.id),
    }),
    [],
  );

  const plan = prototypeSwapSmartAnimatePlan({
    action,
    transition: {
      durationMs: 500,
      easing: 'cubic-bezier(0.42,0,0.58,1)',
    },
    screenRect: sourceRect,
    destinationScreenRect: destinationRect,
  });
  assert.equal(plan.destinationRect, undefined);
});

test('Smart Animate root geometry track stays absent for unchanged or invalid destinations', () => {
  const transition = { durationMs: 250, easing: 'ease' };
  const screenRect = { x: 10, y: 20, width: 100, height: 80 };
  assert.equal(
    Object.hasOwn(prototypeSwapSmartAnimatePlan({
      action: fixtureAction,
      transition,
      screenRect,
      destinationScreenRect: { ...screenRect },
    }), 'destinationRect'),
    false,
  );
  assert.equal(
    Object.hasOwn(prototypeSwapSmartAnimatePlan({
      action: fixtureAction,
      transition,
      screenRect,
      destinationScreenRect: { x: 0, y: 0, width: 0, height: 80 },
    }), 'destinationRect'),
    false,
  );
});

test('Smart Animate handoff excludes non-Smart and non-SWAP_STATE transitions', () => {
  const transition = { durationMs: 300, easing: 'ease' };
  const screenRect = { x: 0, y: 0, width: 100, height: 100 };

  for (const action of [
    { ...fixtureAction, transitionType: 'DISSOLVE' },
    { ...fixtureAction, transitionType: 'INSTANT_TRANSITION' },
    { ...fixtureAction, transitionType: 'PUSH_FROM_BOTTOM' },
    { ...fixtureAction, navigationType: 'NAVIGATE' },
    { ...fixtureAction, navigationType: 'OVERLAY' },
  ]) {
    assert.equal(
      prototypeSwapSmartAnimatePlan({ action, transition, screenRect }),
      null,
    );
  }
});

test('Smart Animate handoff rejects zero-duration or empty geometry without mutation', () => {
  assert.equal(prototypeSwapSmartAnimatePlan({
    action: fixtureAction,
    transition: { durationMs: 0, easing: 'linear' },
    screenRect: { x: 0, y: 0, width: 100, height: 100 },
  }), null);
  assert.equal(prototypeSwapSmartAnimatePlan({
    action: fixtureAction,
    transition: { durationMs: 300, easing: 'linear' },
    screenRect: { x: 0, y: 0, width: 0, height: 100 },
  }), null);
});

test('Videos 524:1748 maps matched opacity and single-solid fill in one eased frame', () => {
  const records = new Map([
    ['451:2372', {
      id: '451:2372',
      name: 'Play-Pause=Playing',
      parentId: '451:2371',
      visible: true,
      opacity: 1,
    }],
    ['451:2373', {
      id: '451:2373',
      name: 'video',
      parentId: '451:2372',
      visible: true,
      opacity: 1,
    }],
    ['451:2393', {
      id: '451:2393',
      name: 'play button',
      parentId: '451:2372',
      type: 'REGULAR_POLYGON',
      visible: false,
      opacity: 1,
      width: 134.42,
      height: 134.42,
      rotation: 90,
      localTransform: {
        m00: 0,
        m01: -1,
        m02: 287.417236,
        m10: 1,
        m11: 0,
        m12: 73,
      },
      fills: [{
        type: 'SOLID',
        opacity: 1,
        color: 'rgba(217, 217, 217, 1)',
        blendMode: 'NORMAL',
      }],
      vectorPaths: [{
        svgPath: 'M 0 0 L 134.42 67.21 L 0 134.42 Z',
        windingRule: 'NONZERO',
      }],
    }],
    ['451:2394', {
      id: '451:2394',
      name: 'Play-Pause=Paused',
      parentId: '451:2371',
      visible: true,
      opacity: 1,
    }],
    ['451:2395', {
      id: '451:2395',
      name: 'video',
      parentId: '451:2394',
      visible: true,
      opacity: 1,
    }],
    ['451:2414', {
      id: '451:2414',
      name: 'dark overlay',
      parentId: '451:2394',
      visible: true,
      opacity: 1,
    }],
    ['451:2415', {
      id: '451:2415',
      name: 'play button',
      parentId: '451:2394',
      type: 'REGULAR_POLYGON',
      visible: true,
      opacity: 1,
      width: 134.42,
      height: 134.42,
      rotation: 90,
      localTransform: {
        m00: 0,
        m01: -1,
        m02: 287.417236,
        m10: 1,
        m11: 0,
        m12: 73,
      },
      fills: [{
        type: 'SOLID',
        opacity: 1,
        color: 'rgba(255, 255, 255, 1)',
        blendMode: 'NORMAL',
      }],
      vectorPaths: [{
        svgPath: 'M 0 0 L 134.42 67.21 L 0 134.42 Z',
        windingRule: 'NONZERO',
      }],
    }],
  ]);
  const children = new Map([
    ['451:2372', ['451:2373', '451:2393']],
    ['451:2394', ['451:2395', '451:2414', '451:2415']],
  ]);
  const getNodeById = (id) => records.get(id) || null;
  const getChildrenById = (id) => children.get(id) || [];
  const matchingIds = new Map([
    ['451:2372', '451:2394'],
    ['451:2373', '451:2395'],
    ['451:2393', '451:2415'],
  ]);

  assert.deepEqual(
    Array.from(prototypeSmartAnimateHierarchyKeys({
      root: records.get('451:2394'),
      getNodeById,
      getChildrenById,
    })),
    [
      ['451:2394', 'root'],
      ['451:2395', 'root/video[0]'],
      ['451:2414', 'root/dark overlay[0]'],
      ['451:2415', 'root/play button[0]'],
    ],
  );
  const tracks = prototypeSwapSmartAnimateOpacityTracks({
    instanceId: '524:1748',
    sourceRoot: records.get('451:2372'),
    destinationRoot: records.get('451:2394'),
    matchingIds,
    getNodeById,
    getChildrenById,
  });
  assert.deepEqual(tracks, [
    {
      key: '524:1748:root/play button[0]',
      hierarchyKey: 'root/play button[0]',
      kind: 'matched',
      sourceId: '451:2393',
      destinationId: '451:2415',
      materializedDestinationId: 'virtual:524:1748:451:2415',
      from: 0,
      to: 1,
    },
    {
      key: '524:1748:root/dark overlay[0]',
      hierarchyKey: 'root/dark overlay[0]',
      kind: 'destination-enter',
      sourceId: '',
      destinationId: '451:2414',
      materializedDestinationId: 'virtual:524:1748:451:2414',
      from: 0,
      to: 1,
    },
  ]);
  assert.equal(prototypeSmartAnimateOpacityValue(tracks[0], 0), 0);
  const quarterEased = prototypeSmartAnimateEasedProgress(
    fixtureAction,
    0.25,
    prototypeEasingProgress(fixtureAction, 0.25),
  );
  const halfEased = prototypeSmartAnimateEasedProgress(
    fixtureAction,
    0.5,
    prototypeEasingProgress(fixtureAction, 0.5),
  );
  assert.ok(quarterEased > 0 && quarterEased < halfEased);
  assert.equal(halfEased, 0.5);
  assert.equal(prototypeSmartAnimateOpacityValue(tracks[0], halfEased), 0.5);
  assert.equal(prototypeSmartAnimateOpacityValue(tracks[0], 1), 1);

  const fillTracks = prototypeSwapSmartAnimateFillTracks({
    instanceId: '524:1748',
    sourceRoot: records.get('451:2372'),
    destinationRoot: records.get('451:2394'),
    matchingIds,
    getNodeById,
    getChildrenById,
  });
  assert.deepEqual(fillTracks, [{
    key: '524:1748:root/play button[0]',
    hierarchyKey: 'root/play button[0]',
    kind: 'matched-solid-fill',
    sourceId: '451:2393',
    destinationId: '451:2415',
    materializedDestinationId: 'virtual:524:1748:451:2415',
    paintIndex: 0,
    from: {
      r: 217,
      g: 217,
      b: 217,
      a: 1,
      opacity: 1,
    },
    to: {
      r: 255,
      g: 255,
      b: 255,
      a: 1,
      opacity: 1,
    },
  }]);
  assert.equal(
    prototypeSmartAnimateFillValue(fillTracks[0], 0).color,
    'rgba(217, 217, 217, 1)',
  );
  assert.equal(
    prototypeSmartAnimateFillValue(fillTracks[0], halfEased).color,
    'rgba(236, 236, 236, 1)',
  );
  assert.equal(
    prototypeSmartAnimateFillValue(fillTracks[0], 1).color,
    'rgba(255, 255, 255, 1)',
  );
  const halfNode = prototypeSmartAnimateFilledNode(
    {
      id: 'virtual:524:1748:451:2415',
      opacity: prototypeSmartAnimateOpacityValue(tracks[0], halfEased),
      fills: records.get('451:2415').fills,
    },
    fillTracks[0],
    halfEased,
  );
  assert.equal(halfNode.opacity, 0.5);
  assert.equal(halfNode.fills[0].color, 'rgba(236, 236, 236, 1)');

  const reverseFillTracks = prototypeSwapSmartAnimateFillTracks({
    instanceId: '524:1748',
    sourceRoot: records.get('451:2394'),
    destinationRoot: records.get('451:2372'),
    matchingIds: new Map(Array.from(matchingIds, ([sourceId, destinationId]) => (
      [destinationId, sourceId]
    ))),
    getNodeById,
    getChildrenById,
  });
  assert.equal(reverseFillTracks.length, 1);
  assert.deepEqual(
    [reverseFillTracks[0].from.r, reverseFillTracks[0].to.r],
    [255, 217],
  );
  assert.equal(
    reverseFillTracks[0].materializedDestinationId,
    'virtual:524:1748:451:2393',
  );
});

test('fill tracks fail closed for paint stacks, gradients, geometry, and vector topology changes', () => {
  const sourceRoot = { id: 'source-root', width: 100, height: 100 };
  const destinationRoot = { id: 'destination-root', width: 100, height: 100 };
  const source = {
    id: 'source',
    name: 'shape',
    parentId: sourceRoot.id,
    type: 'VECTOR',
    width: 20,
    height: 20,
    rotation: 0,
    localTransform: { m02: 10, m12: 10 },
    fills: [{
      type: 'SOLID',
      opacity: 1,
      color: 'rgba(0, 0, 0, 1)',
      blendMode: 'NORMAL',
    }],
    vectorPaths: [{ svgPath: 'M 0 0 L 20 0 L 20 20 Z', windingRule: 'NONZERO' }],
  };
  const destination = {
    ...source,
    id: 'destination',
    parentId: destinationRoot.id,
    fills: [{
      type: 'SOLID',
      opacity: 1,
      color: 'rgba(255, 255, 255, 1)',
      blendMode: 'NORMAL',
    }],
  };
  const records = new Map([
    [sourceRoot.id, sourceRoot],
    [destinationRoot.id, destinationRoot],
    [source.id, source],
    [destination.id, destination],
  ]);
  const children = new Map([
    [sourceRoot.id, [source.id]],
    [destinationRoot.id, [destination.id]],
  ]);
  const input = {
    instanceId: 'instance',
    sourceRoot,
    destinationRoot,
    matchingIds: new Map([
      [sourceRoot.id, destinationRoot.id],
      [source.id, destination.id],
    ]),
    getNodeById: (id) => records.get(id) || null,
    getChildrenById: (id) => children.get(id) || [],
  };
  assert.equal(prototypeSwapSmartAnimateFillTracks(input).length, 1);
  records.set(destination.id, {
    ...destination,
    fills: destination.fills.concat(destination.fills),
  });
  assert.equal(prototypeSwapSmartAnimateFillTracks(input).length, 0);
  records.set(destination.id, {
    ...destination,
    fills: [{ type: 'GRADIENT_LINEAR', gradientStops: [] }],
  });
  assert.equal(prototypeSwapSmartAnimateFillTracks(input).length, 0);
  records.set(destination.id, { ...destination, width: 24 });
  assert.equal(prototypeSwapSmartAnimateFillTracks(input).length, 0);
  records.set(destination.id, {
    ...destination,
    vectorPaths: [{ svgPath: 'M 0 0 L 10 20 L 20 0 Z', windingRule: 'NONZERO' }],
  });
  assert.equal(prototypeSwapSmartAnimateFillTracks(input).length, 0);
});

function communityCardSmartAnimateFixture(destinationId = '94:1979') {
  const records = new Map(
    communityPrototypeManifest.nodes.map((node) => [String(node.id), structuredClone(node)]),
  );
  const children = new Map();
  for (const node of records.values()) {
    const parentId = String(node.parentId || '');
    if (!parentId || !records.has(parentId)) {
      continue;
    }
    children.set(parentId, (children.get(parentId) || []).concat(String(node.id)));
  }
  const sourceRoot = records.get('94:1962');
  const destinationRoot = records.get(destinationId);
  const getNodeById = (id) => records.get(String(id)) || null;
  const getChildrenById = (id) => children.get(String(id)) || [];
  return {
    records,
    children,
    instance: records.get('94:1411'),
    sourceRoot,
    destinationRoot,
    getNodeById,
    getChildrenById,
    matchingIds: prototypeMatchingVariantNodeIds({
      sourceRoot,
      destinationRoot,
      getNodeById,
      getChildrenById,
    }),
  };
}

test('Community Card 94:1411 interpolates matched image geometry, radius, and container stroke on hover', () => {
  const fixture = communityCardSmartAnimateFixture();
  const action = fixture.sourceRoot.prototypeInteractions.find(
    (interaction) => interaction.event?.interactionType === 'ON_HOVER',
  ).actions[0];
  const scaleTracks = prototypeSwapSmartAnimateScaleTracks(fixture);
  const positionTracks = prototypeSwapSmartAnimatePositionTracks(fixture);
  const cornerTracks = prototypeSwapSmartAnimateCornerTracks(fixture);
  const strokeTracks = prototypeSwapSmartAnimateStrokeTracks(fixture);

  assert.equal(communityPrototypeManifest.sourceFile, 'Prototyping in figma (Community).fig');
  assert.deepEqual(
    {
      destinationId: action.destinationId,
      transitionType: action.transitionType,
      transitionDuration: action.transitionDuration,
      easingType: action.easingType,
    },
    {
      destinationId: '94:1979',
      transitionType: 'SMART_ANIMATE',
      transitionDuration: 0.3,
      easingType: 'INOUT_CUBIC',
    },
  );
  assert.deepEqual(scaleTracks, [{
    key: '94:1411:root/Image container[0]/Image[0]',
    hierarchyKey: 'root/Image container[0]/Image[0]',
    kind: 'matched-image-box-scale',
    sourceId: '94:1964',
    destinationId: '94:1981',
    materializedDestinationId: 'virtual:94:1411:94:1981',
    from: { width: 156, height: 156 },
    to: { width: 170, height: 170 },
    scaleX: 1,
    scaleY: 1,
  }]);
  assert.deepEqual(positionTracks, [{
    key: '94:1411:root/Image container[0]/Image[0]',
    hierarchyKey: 'root/Image container[0]/Image[0]',
    kind: 'matched-image-position',
    sourceId: '94:1964',
    destinationId: '94:1981',
    materializedDestinationId: 'virtual:94:1411:94:1981',
    from: { x: 0, y: 0 },
    to: { x: -7, y: -14 },
    scaleX: 1,
    scaleY: 1,
  }]);
  assert.deepEqual(cornerTracks, [{
    key: '94:1411:root/Image container[0]/Image[0]',
    hierarchyKey: 'root/Image container[0]/Image[0]',
    kind: 'matched-corner-radius',
    sourceId: '94:1964',
    destinationId: '94:1981',
    materializedDestinationId: 'virtual:94:1411:94:1981',
    from: { topLeft: 4, topRight: 4, bottomRight: 4, bottomLeft: 4 },
    to: { topLeft: 12, topRight: 12, bottomRight: 12, bottomLeft: 12 },
  }]);
  assert.deepEqual(strokeTracks, [{
    key: '94:1411:root/Image container[0]',
    hierarchyKey: 'root/Image container[0]',
    kind: 'matched-stroke-weight',
    sourceId: '94:1963',
    destinationId: '94:1980',
    materializedDestinationId: 'virtual:94:1411:94:1980',
    from: 1,
    to: 0,
  }]);

  const halfEased = prototypeSmartAnimateEasedProgress(
    action,
    0.5,
    prototypeEasingProgress(action, 0.5),
  );
  assert.equal(halfEased, 0.5);
  assert.deepEqual(
    prototypeSmartAnimateScaleValue(scaleTracks[0], halfEased),
    { width: 163, height: 163 },
  );
  assert.deepEqual(
    prototypeSmartAnimatePositionOffset(positionTracks[0], halfEased),
    { x: 3.5, y: 7 },
  );
  assert.deepEqual(
    prototypeSmartAnimateCornerValue(cornerTracks[0], halfEased),
    { topLeft: 8, topRight: 8, bottomRight: 8, bottomLeft: 8 },
  );
  assert.equal(prototypeSmartAnimateStrokeValue(strokeTracks[0], halfEased), 0.5);

  const destinationImage = {
    ...fixture.records.get('94:1981'),
    id: 'virtual:94:1411:94:1981',
    x: 93,
    y: 186,
    localWidth: 170,
    localHeight: 170,
    absoluteTransform: {
      m00: 1,
      m01: 0,
      m02: 93,
      m10: 0,
      m11: 1,
      m12: 186,
    },
  };
  const initialImage = prototypeSmartAnimateCorneredNode(
    prototypeSmartAnimateTranslatedNode(
      prototypeSmartAnimateScaledNode(destinationImage, scaleTracks[0], 0),
      positionTracks[0],
      0,
    ),
    cornerTracks[0],
    0,
  );
  assert.deepEqual(
    {
      x: initialImage.x,
      y: initialImage.y,
      width: initialImage.width,
      height: initialImage.height,
      cornerRadius: initialImage.cornerRadius,
    },
    { x: 100, y: 200, width: 156, height: 156, cornerRadius: 4 },
  );
  const settledImage = prototypeSmartAnimateCorneredNode(
    prototypeSmartAnimateTranslatedNode(
      prototypeSmartAnimateScaledNode(destinationImage, scaleTracks[0], 1),
      positionTracks[0],
      1,
    ),
    cornerTracks[0],
    1,
  );
  assert.deepEqual(
    {
      x: settledImage.x,
      y: settledImage.y,
      width: settledImage.width,
      height: settledImage.height,
      cornerRadius: settledImage.cornerRadius,
    },
    { x: 93, y: 186, width: 170, height: 170, cornerRadius: 12 },
  );
  assert.equal(prototypeSmartAnimateStrokedNode(
    { ...fixture.records.get('94:1980'), id: 'virtual:94:1411:94:1980' },
    strokeTracks[0],
    0,
  ).strokeWeight, 1);
  assert.equal(prototypeSmartAnimateStrokedNode(
    { ...fixture.records.get('94:1980'), id: 'virtual:94:1411:94:1980' },
    strokeTracks[0],
    1,
  ).strokeWeight, 0);

  const reverseFixture = {
    ...fixture,
    sourceRoot: fixture.destinationRoot,
    destinationRoot: fixture.sourceRoot,
    matchingIds: new Map(Array.from(
      fixture.matchingIds,
      ([sourceId, destinationId]) => [destinationId, sourceId],
    )),
  };
  assert.deepEqual(
    prototypeSwapSmartAnimateScaleTracks(reverseFixture)[0]?.from,
    { width: 170, height: 170 },
  );
  assert.deepEqual(
    prototypeSwapSmartAnimatePositionTracks(reverseFixture)[0]?.from,
    { x: -7, y: -14 },
  );
  assert.equal(
    prototypeSwapSmartAnimateCornerTracks(reverseFixture)[0]?.from?.topLeft,
    12,
  );
  assert.equal(
    prototypeSwapSmartAnimateStrokeTracks(reverseFixture)[0]?.from,
    0,
  );

  const destinationImageRecord = fixture.records.get('94:1981');
  fixture.records.set('94:1981', {
    ...destinationImageRecord,
    fills: [{
      ...destinationImageRecord.fills[0],
      imageRef: 'different-image',
    }],
  });
  assert.equal(prototypeSwapSmartAnimateScaleTracks(fixture).length, 0);
  assert.equal(prototypeSwapSmartAnimatePositionTracks(fixture).length, 0);
  assert.equal(prototypeSwapSmartAnimateCornerTracks(fixture).length, 0);

  const destinationContainerRecord = fixture.records.get('94:1980');
  fixture.records.set('94:1980', {
    ...destinationContainerRecord,
    effects: [{
      type: 'DROP_SHADOW',
      radius: 8,
      visible: true,
    }],
  });
  assert.equal(prototypeSwapSmartAnimateStrokeTracks(fixture).length, 0);
});

test('Videos 1583:2832 maps the matched call-out subtree from -52 to -60 with authored easing', () => {
  const records = new Map([
    ['1583:2662', {
      id: '1583:2662',
      name: 'Property 1=default',
      parentId: '1583:2661',
      type: 'SYMBOL',
      width: 138,
      height: 24,
    }],
    ['1593:2715', {
      id: '1593:2715',
      name: 'call out',
      parentId: '1583:2662',
      type: 'INSTANCE',
      symbolId: '1583:2671',
      width: 147,
      height: 52,
      rotation: 0,
      localTransform: {
        m00: 1,
        m01: 0,
        m02: -4.5,
        m10: 0,
        m11: 1,
        m12: -52,
      },
    }],
    ['1593:2674', {
      id: '1593:2674',
      name: 'Property 1=hover',
      parentId: '1583:2661',
      type: 'SYMBOL',
      width: 138,
      height: 24,
    }],
    ['1583:2671', {
      id: '1583:2671',
      name: 'Property 1=Default',
      type: 'SYMBOL',
      width: 175,
      height: 52,
      frameMaskDisabled: true,
      clipsContent: false,
    }],
    ['1593:2676', {
      id: '1593:2676',
      name: 'call out',
      parentId: '1593:2674',
      type: 'INSTANCE',
      symbolId: '1583:2671',
      width: 147,
      height: 52,
      rotation: 0,
      localTransform: {
        m00: 1,
        m01: 0,
        m02: -4.5,
        m10: 0,
        m11: 1,
        m12: -60,
      },
    }],
  ]);
  const children = new Map([
    ['1583:2662', ['1593:2715']],
    ['1593:2674', ['1593:2676']],
  ]);
  const getNodeById = (id) => records.get(id) || null;
  const getChildrenById = (id) => children.get(id) || [];
  const matchingIds = new Map([
    ['1583:2662', '1593:2674'],
    ['1593:2715', '1593:2676'],
  ]);
  const tracks = prototypeSwapSmartAnimatePositionTracks({
    instance: {
      id: '1583:2832',
      symbolId: '1583:2662',
      width: 113.5,
      height: 24,
    },
    sourceRoot: records.get('1583:2662'),
    destinationRoot: records.get('1593:2674'),
    matchingIds,
    getNodeById,
    getChildrenById,
  });

  assert.deepEqual(tracks, [{
    key: '1583:2832:root/call out[0]',
    hierarchyKey: 'root/call out[0]',
    kind: 'matched-instance-position',
    sourceId: '1593:2715',
    destinationId: '1593:2676',
    materializedDestinationId: 'virtual:1583:2832:1593:2676',
    from: { x: -4.5, y: -52 },
    to: { x: -4.5, y: -60 },
    scaleX: 113.5 / 138,
    scaleY: 1,
  }]);
  assert.deepEqual(
    prototypeSmartAnimatePositionOffset(tracks[0], 0),
    { x: 0, y: 8 },
  );
  assert.deepEqual(
    prototypeSmartAnimatePositionOffset(tracks[0], 1),
    { x: 0, y: 0 },
  );

  const chapterAction = {
    destinationId: '1593:2674',
    navigationType: 'SWAP_STATE',
    transitionType: 'SMART_ANIMATE',
    transitionDuration: 0.3,
    easingType: 'CUSTOM_CUBIC',
    easingFunction: [0.245, -0.005, 0.485, 0.995],
  };
  const halfEased = prototypeSmartAnimateEasedProgress(
    chapterAction,
    0.5,
    prototypeEasingProgress(chapterAction, 0.5),
  );
  assert.ok(halfEased > 0.6 && halfEased < 0.7);
  const halfOffset = prototypeSmartAnimatePositionOffset(tracks[0], halfEased);
  assert.ok(halfOffset.y > 2.4 && halfOffset.y < 3.2);

  const nestedDestination = {
    id: 'virtual:virtual:1583:2832:1593:2676:1583:2672',
    prototypePlaybackInstanceId: 'virtual:1583:2832:1593:2676',
    x: 210,
    y: 140,
    absoluteTransform: {
      m00: 1,
      m01: 0,
      m02: 210,
      m10: 0,
      m11: 1,
      m12: 140,
    },
    instanceDerivedWorldTransform: {
      m00: 1,
      m01: 0,
      m02: 210,
      m10: 0,
      m11: 1,
      m12: 140,
    },
  };
  const initial = prototypeSmartAnimateTranslatedNode(
    nestedDestination,
    tracks[0],
    0,
  );
  assert.equal(initial.y, 148);
  assert.equal(initial.absoluteTransform.m12, 148);
  assert.equal(initial.instanceDerivedWorldTransform.m12, 148);
  const settled = prototypeSmartAnimateTranslatedNode(
    nestedDestination,
    tracks[0],
    1,
  );
  assert.equal(settled.y, 140);
  assert.equal(settled.absoluteTransform.m12, 140);
});

test('position tracks fail closed for resize, rotation, and non-instance matches', () => {
  const sourceRoot = { id: 'source-root', width: 100, height: 40 };
  const destinationRoot = { id: 'destination-root', width: 100, height: 40 };
  const source = {
    id: 'source',
    name: 'layer',
    parentId: sourceRoot.id,
    type: 'INSTANCE',
    symbolId: 'nested',
    width: 20,
    height: 20,
    rotation: 0,
    localTransform: { m02: 0, m12: 0 },
  };
  const nestedRoot = {
    id: 'nested',
    type: 'SYMBOL',
    frameMaskDisabled: true,
    clipsContent: false,
  };
  const destination = {
    ...source,
    id: 'destination',
    parentId: destinationRoot.id,
    localTransform: { m02: 0, m12: 8 },
  };
  const records = new Map([
    [sourceRoot.id, sourceRoot],
    [destinationRoot.id, destinationRoot],
    [source.id, source],
    [destination.id, destination],
    [nestedRoot.id, nestedRoot],
  ]);
  const children = new Map([
    [sourceRoot.id, [source.id]],
    [destinationRoot.id, [destination.id]],
  ]);
  const input = {
    instance: { id: 'instance', width: 100, height: 40 },
    sourceRoot,
    destinationRoot,
    matchingIds: new Map([
      [sourceRoot.id, destinationRoot.id],
      [source.id, destination.id],
    ]),
    getNodeById: (id) => records.get(id) || null,
    getChildrenById: (id) => children.get(id) || [],
  };
  assert.equal(prototypeSwapSmartAnimatePositionTracks(input).length, 1);
  records.set(destination.id, { ...destination, width: 24 });
  assert.equal(prototypeSwapSmartAnimatePositionTracks(input).length, 0);
  records.set(destination.id, { ...destination, rotation: 12 });
  assert.equal(prototypeSwapSmartAnimatePositionTracks(input).length, 0);
  records.set(destination.id, {
    ...destination,
    localTransform: { m00: 0.9, m02: 0, m12: 8 },
  });
  assert.equal(prototypeSwapSmartAnimatePositionTracks(input).length, 0);
  records.set(destination.id, { ...destination, type: 'TEXT' });
  assert.equal(prototypeSwapSmartAnimatePositionTracks(input).length, 0);
  records.set(destination.id, destination);
  assert.equal(prototypeSwapSmartAnimatePositionTracks({
    ...input,
    destinationRoot: { ...destinationRoot, width: 120 },
  }).length, 0);
});

function antSwitchSmartAnimateFixture(pairIndex = 0) {
  const records = new Map(
    antSwitchFixtureRecord.nodes.map((node) => [String(node.id), structuredClone(node)]),
  );
  const children = new Map();
  for (const node of records.values()) {
    if (!node.parentId || !records.has(String(node.parentId))) {
      continue;
    }
    const parentId = String(node.parentId);
    children.set(parentId, (children.get(parentId) || []).concat(String(node.id)));
  }
  const pair = antSwitchFixtureRecord.pairs[pairIndex];
  const matchingIds = new Map([
    [pair.sourceId, pair.destinationId],
    [pair.childSourceId, pair.childDestinationId],
  ]);
  return {
    pair,
    records,
    children,
    matchingIds,
    instance: {
      id: 'ant-switch-instance',
      symbolId: pair.sourceId,
      x: 100,
      y: 200,
      width: 32,
      height: 20,
      rotation: 0,
      localTransform: {
        m00: 1,
        m01: 0,
        m02: 100,
        m10: 0,
        m11: 1,
        m12: 200,
      },
    },
    sourceRoot: records.get(pair.sourceId),
    destinationRoot: records.get(pair.destinationId),
    getNodeById: (id) => records.get(String(id)) || null,
    getChildrenById: (id) => children.get(String(id)) || [],
  };
}

test('Ant switch 6466:4532 interpolates its matched clipped knob box over authored 180ms Out cubic', () => {
  const fixture = antSwitchSmartAnimateFixture(0);
  const action = fixture.sourceRoot.prototypeInteractions[0].actions[0];
  const scaleTracks = prototypeSwapSmartAnimateScaleTracks(fixture);
  const positionTracks = prototypeSwapSmartAnimatePositionTracks(fixture);

  assert.equal(action.navigationType, 'SWAP_STATE');
  assert.equal(action.transitionType, 'SMART_ANIMATE');
  assert.equal(action.transitionDuration, 0.18);
  assert.equal(action.easingType, 'OUT_CUBIC');
  assert.deepEqual(scaleTracks, [{
    key: 'ant-switch-instance:root/switch-nob/default[0]',
    hierarchyKey: 'root/switch-nob/default[0]',
    kind: 'matched-instance-box-scale',
    sourceId: '6466:4533',
    destinationId: '6466:4535',
    materializedDestinationId: 'virtual:ant-switch-instance:6466:4535',
    from: { width: 16, height: 16 },
    to: { width: 18, height: 16 },
    scaleX: 1,
    scaleY: 1,
    destinationOrigin: { x: 102, y: 201.999999 },
  }]);
  assert.deepEqual(positionTracks, []);

  const halfEased = prototypeSmartAnimateEasedProgress(
    action,
    0.5,
    prototypeEasingProgress(action, 0.5),
  );
  assert.equal(halfEased, 0.875);
  assert.deepEqual(
    prototypeSmartAnimateScaleValue(scaleTracks[0], halfEased),
    { width: 17.75, height: 16 },
  );

  const materializedDestination = {
    id: 'virtual:virtual:ant-switch-instance:6466:4535:90:4360',
    prototypePlaybackInstanceId: 'virtual:ant-switch-instance:6466:4535',
    x: 102,
    y: 201.999999,
    width: 18,
    height: 16,
    localWidth: 18,
    localHeight: 16,
    absoluteTransform: {
      m00: 1,
      m01: 0,
      m02: 102,
      m10: 0,
      m11: 1,
      m12: 201.999999,
    },
    instanceDerivedWorldTransform: {
      m00: 1,
      m01: 0,
      m02: 102,
      m10: 0,
      m11: 1,
      m12: 201.999999,
    },
    clipRects: [{
      x: 102,
      y: 201.999999,
      width: 18,
      height: 16,
    }],
  };
  const initial = prototypeSmartAnimateScaledNode(
    materializedDestination,
    scaleTracks[0],
    0,
  );
  assert.equal(initial.x, 102);
  assert.equal(initial.width, 16);
  assert.equal(initial.localWidth, 16);
  assert.equal(initial.absoluteTransform.m02, 102);
  assert.equal(initial.clipRects[0].width, 16);
  const midpoint = prototypeSmartAnimateScaledNode(
    materializedDestination,
    scaleTracks[0],
    halfEased,
  );
  assert.equal(midpoint.width, 17.75);
  const settled = prototypeSmartAnimateScaledNode(
    materializedDestination,
    scaleTracks[0],
    1,
  );
  assert.deepEqual(
    {
      x: settled.x,
      y: settled.y,
      width: settled.width,
      height: settled.height,
    },
    { x: 102, y: 201.999999, width: 18, height: 16 },
  );
});

test('Ant switch checked pair composes matched scale then position and reverses without broadening fallback', () => {
  const fixture = antSwitchSmartAnimateFixture(1);
  const scaleTracks = prototypeSwapSmartAnimateScaleTracks(fixture);
  const positionTracks = prototypeSwapSmartAnimatePositionTracks(fixture);
  assert.equal(scaleTracks.length, 1);
  assert.equal(positionTracks.length, 1);
  assert.equal(scaleTracks[0].kind, 'matched-instance-box-scale');
  assert.deepEqual(scaleTracks[0].destinationOrigin, { x: 112, y: 202 });
  assert.deepEqual(positionTracks[0].from, { x: 14, y: 1.999999 });
  assert.deepEqual(positionTracks[0].to, { x: 12, y: 2 });

  const materializedDestination = {
    id: 'virtual:virtual:ant-switch-instance:6466:4543:90:4360',
    prototypePlaybackInstanceId: 'virtual:ant-switch-instance:6466:4543',
    x: 112,
    y: 202,
    width: 18,
    height: 16,
    localWidth: 18,
    localHeight: 16,
    absoluteTransform: {
      m00: 1,
      m01: 0,
      m02: 112,
      m10: 0,
      m11: 1,
      m12: 202,
    },
  };
  const initialScaled = prototypeSmartAnimateScaledNode(
    materializedDestination,
    scaleTracks[0],
    0,
  );
  const initial = prototypeSmartAnimateTranslatedNode(
    initialScaled,
    positionTracks[0],
    0,
  );
  assert.equal(initial.x, 114);
  assert.equal(initial.width, 16);
  const settled = prototypeSmartAnimateTranslatedNode(
    prototypeSmartAnimateScaledNode(materializedDestination, scaleTracks[0], 1),
    positionTracks[0],
    1,
  );
  assert.equal(settled.x, 112);
  assert.equal(settled.width, 18);

  const reverseMatchingIds = new Map(Array.from(
    fixture.matchingIds,
    ([sourceId, destinationId]) => [destinationId, sourceId],
  ));
  const reverse = {
    ...fixture,
    sourceRoot: fixture.destinationRoot,
    destinationRoot: fixture.sourceRoot,
    matchingIds: reverseMatchingIds,
  };
  const reverseScaleTracks = prototypeSwapSmartAnimateScaleTracks(reverse);
  const reversePositionTracks = prototypeSwapSmartAnimatePositionTracks(reverse);
  assert.deepEqual(reverseScaleTracks[0].from, { width: 18, height: 16 });
  assert.deepEqual(reverseScaleTracks[0].to, { width: 16, height: 16 });
  assert.deepEqual(reversePositionTracks[0].from, { x: 12, y: 2 });
  assert.deepEqual(reversePositionTracks[0].to, { x: 14, y: 1.999999 });

  const baselineDestination = fixture.records.get(fixture.pair.childDestinationId);
  fixture.records.set(fixture.pair.childDestinationId, {
    ...baselineDestination,
    effects: [{
      ...baselineDestination.effects[0],
      radius: 5,
    }],
  });
  assert.equal(prototypeSwapSmartAnimateScaleTracks(fixture).length, 0);
  assert.equal(prototypeSwapSmartAnimatePositionTracks(fixture).length, 0);
  fixture.records.set(fixture.pair.childDestinationId, baselineDestination);
  fixture.children.set('90:4359', ['90:4360', 'unexpected-rich-child']);
  assert.equal(prototypeSwapSmartAnimateScaleTracks(fixture).length, 0);
  assert.equal(prototypeSwapSmartAnimatePositionTracks(fixture).length, 0);
  fixture.children.set('90:4359', ['90:4360']);
  fixture.instance = { ...fixture.instance, rotation: 12 };
  assert.equal(prototypeSwapSmartAnimateScaleTracks(fixture).length, 0);
  assert.equal(prototypeSwapSmartAnimatePositionTracks(fixture).length, 0);
});

function audioMessageScaleFixture() {
  const nodes = [
    {
      id: '927:3238',
      name: 'Property 1=Start playing',
      type: 'SYMBOL',
      width: 304,
      height: 192,
      rotation: 0,
      localTransform: { m00: 1, m01: 0, m02: 4259, m10: 0, m11: 1, m12: 1050 },
    },
    {
      id: '927:3409',
      name: 'Player',
      parentId: '927:3238',
      type: 'FRAME',
      width: 235,
      height: 70,
      rotation: 0,
      localTransform: { m00: 1, m01: 0, m02: 35, m10: 0, m11: 1, m12: 22 },
    },
    {
      id: '927:3417',
      name: 'Audio bars',
      parentId: '927:3409',
      type: 'FRAME',
      width: 152.01,
      height: 57,
      rotation: 0,
      localTransform: { m00: 1, m01: 0, m02: 72, m10: 0, m11: 1, m12: 6 },
    },
    {
      id: '927:3420',
      name: 'play',
      parentId: '927:3417',
      type: 'ROUNDED_RECTANGLE',
      shapeType: 'RECTANGLE',
      width: 7,
      height: 74,
      localWidth: 7,
      localHeight: 74,
      rotation: 0,
      localTransform: { m00: 1, m01: 0, m02: -12, m10: 0, m11: 1, m12: -5 },
      fills: [{
        type: 'SOLID',
        opacity: 1,
        color: 'rgba(162, 89, 255, 1)',
        blendMode: 'NORMAL',
      }],
      fillStyleRef: { nodeId: '201:1899' },
      vectorPaths: [{
        svgPath: 'M 0 0 L 7 0 L 7 74 L 0 74 L 0 0 Z',
        segmentCount: 6,
        windingRule: 'NONZERO',
      }],
    },
    {
      id: '927:3579',
      name: 'Property 1=Finish playng',
      type: 'SYMBOL',
      width: 304,
      height: 192,
      rotation: 0,
      localTransform: { m00: 1, m01: 0, m02: 4643, m10: 0, m11: 1, m12: 1050 },
    },
    {
      id: '927:3581',
      name: 'Player',
      parentId: '927:3579',
      type: 'FRAME',
      width: 235,
      height: 70,
      rotation: 0,
      localTransform: { m00: 1, m01: 0, m02: 35, m10: 0, m11: 1, m12: 22 },
    },
    {
      id: '927:3583',
      name: 'Audio bars',
      parentId: '927:3581',
      type: 'FRAME',
      width: 152.01,
      height: 57,
      rotation: 0,
      localTransform: { m00: 1, m01: 0, m02: 72, m10: 0, m11: 1, m12: 6 },
    },
    {
      id: '927:3586',
      name: 'play',
      parentId: '927:3583',
      type: 'ROUNDED_RECTANGLE',
      shapeType: 'RECTANGLE',
      width: 173,
      height: 74,
      localWidth: 173,
      localHeight: 74,
      rotation: 0,
      localTransform: { m00: 1, m01: 0, m02: -12, m10: 0, m11: 1, m12: -5 },
      fills: [{
        type: 'SOLID',
        opacity: 1,
        color: 'rgba(162, 89, 255, 1)',
        blendMode: 'NORMAL',
      }],
      fillStyleRef: { nodeId: '201:1899' },
      vectorPaths: [{
        svgPath: 'M 0 0 L 173 0 L 173 74 L 0 74 L 0 0 Z',
        segmentCount: 6,
        windingRule: 'NONZERO',
      }],
    },
  ];
  const records = new Map(nodes.map((node) => [node.id, node]));
  const children = new Map([
    ['927:3238', ['927:3409']],
    ['927:3409', ['927:3417']],
    ['927:3417', ['927:3420']],
    ['927:3579', ['927:3581']],
    ['927:3581', ['927:3583']],
    ['927:3583', ['927:3586']],
  ]);
  const matchingIds = new Map([
    ['927:3238', '927:3579'],
    ['927:3409', '927:3581'],
    ['927:3417', '927:3583'],
    ['927:3420', '927:3586'],
  ]);
  return {
    records,
    children,
    matchingIds,
    instance: {
      id: '927:2798',
      symbolId: '927:3238',
      width: 304,
      height: 192,
    },
    sourceRoot: records.get('927:3238'),
    destinationRoot: records.get('927:3579'),
    getNodeById: (id) => records.get(id) || null,
    getChildrenById: (id) => children.get(id) || [],
  };
}

test('Audio Message 927:3238 scales the matched play box 7 to 173 over the authored 7s linear transition', () => {
  const fixture = audioMessageScaleFixture();
  const tracks = prototypeSwapSmartAnimateScaleTracks(fixture);
  assert.deepEqual(tracks, [{
    key: '927:2798:root/Player[0]/Audio bars[0]/play[0]',
    hierarchyKey: 'root/Player[0]/Audio bars[0]/play[0]',
    kind: 'matched-box-scale',
    sourceId: '927:3420',
    destinationId: '927:3586',
    materializedDestinationId: 'virtual:927:2798:927:3586',
    from: { width: 7, height: 74 },
    to: { width: 173, height: 74 },
    scaleX: 1,
    scaleY: 1,
  }]);

  const audioMessageAction = {
    destinationId: '927:3579',
    navigationType: 'SWAP_STATE',
    transitionType: 'SMART_ANIMATE',
    transitionDuration: 7,
    easingType: 'LINEAR',
    easingFunction: [0, 0, 1, 1],
  };
  const halfEased = prototypeSmartAnimateEasedProgress(
    audioMessageAction,
    0.5,
    prototypeEasingProgress(audioMessageAction, 0.5),
  );
  assert.equal(halfEased, 0.5);
  assert.deepEqual(
    prototypeSmartAnimateScaleValue(tracks[0], halfEased),
    { width: 90, height: 74 },
  );

  const materializedDestination = {
    ...fixture.records.get('927:3586'),
    id: 'virtual:927:2798:927:3586',
    x: 95,
    y: 23,
    vectorViewWidth: 173,
    vectorViewHeight: 74,
  };
  const initial = prototypeSmartAnimateScaledNode(
    materializedDestination,
    tracks[0],
    0,
  );
  assert.equal(initial.width, 7);
  assert.equal(initial.height, 74);
  assert.equal(initial.localWidth, 7);
  assert.equal(initial.localHeight, 74);
  assert.equal(initial.x, 95);
  assert.equal(initial.vectorViewWidth, 173);
  assert.equal(initial.vectorPaths[0].svgPath, materializedDestination.vectorPaths[0].svgPath);
  const settled = prototypeSmartAnimateScaledNode(
    materializedDestination,
    tracks[0],
    1,
  );
  assert.equal(settled.width, 173);

  const reverseTracks = prototypeSwapSmartAnimateScaleTracks({
    ...fixture,
    sourceRoot: fixture.destinationRoot,
    destinationRoot: fixture.sourceRoot,
    matchingIds: new Map(Array.from(
      fixture.matchingIds,
      ([sourceId, destinationId]) => [destinationId, sourceId],
    )),
  });
  assert.equal(reverseTracks.length, 1);
  assert.deepEqual(reverseTracks[0].from, { width: 173, height: 74 });
  assert.deepEqual(reverseTracks[0].to, { width: 7, height: 74 });
  assert.equal(
    reverseTracks[0].materializedDestinationId,
    'virtual:927:2798:927:3420',
  );
});

test('matched box scale fails closed for topology, rotation, complex paint, descendants, and unstable parents', () => {
  const fixture = audioMessageScaleFixture();
  const baseline = fixture.records.get('927:3586');
  assert.equal(prototypeSwapSmartAnimateScaleTracks(fixture).length, 1);

  fixture.records.set('927:3586', { ...baseline, rotation: 8 });
  assert.equal(prototypeSwapSmartAnimateScaleTracks(fixture).length, 0);
  fixture.records.set('927:3586', {
    ...baseline,
    fills: [{ type: 'GRADIENT_LINEAR', gradientStops: [] }],
  });
  assert.equal(prototypeSwapSmartAnimateScaleTracks(fixture).length, 0);
  fixture.records.set('927:3586', {
    ...baseline,
    vectorPaths: [{
      svgPath: 'M 0 0 C 50 0 100 74 173 74 Z',
      segmentCount: 3,
      windingRule: 'NONZERO',
    }],
  });
  assert.equal(prototypeSwapSmartAnimateScaleTracks(fixture).length, 0);
  fixture.records.set('927:3586', baseline);
  fixture.children.set('927:3586', ['unexpected-child']);
  assert.equal(prototypeSwapSmartAnimateScaleTracks(fixture).length, 0);
  fixture.children.delete('927:3586');
  fixture.records.set('927:3583', {
    ...fixture.records.get('927:3583'),
    width: 160,
  });
  assert.equal(prototypeSwapSmartAnimateScaleTracks(fixture).length, 0);
});

test('opacity tracks do not broaden the Smart Animate timing guard', () => {
  const transition = {
    durationMs: 300,
    easing: 'cubic-bezier(0.8,0,0.2,1)',
  };
  assert.deepEqual(
    prototypeSwapSmartAnimateTiming({ action: fixtureAction, transition }),
    {
      type: 'SMART_ANIMATE',
      durationMs: 300,
      easing: 'cubic-bezier(0.8,0,0.2,1)',
      cleanupDelayMs: 334,
    },
  );
  assert.equal(
    prototypeSwapSmartAnimateTiming({
      action: { ...fixtureAction, transitionType: 'DISSOLVE' },
      transition,
    }),
    null,
  );
  assert.equal(
    prototypeSwapSmartAnimateTiming({
      action: { ...fixtureAction, navigationType: 'NAVIGATE' },
      transition,
    }),
    null,
  );
});

test('property runtime coexists with the partial snapshot and clears on restart or reload', () => {
  const viewerSource = readFileSync(
    fileURLToPath(new URL('../viewer-app.js', import.meta.url)),
    'utf8',
  );
  const viewerCss = readFileSync(
    fileURLToPath(new URL('../viewer.css', import.meta.url)),
    'utf8',
  );
  const snapshotStart = viewerSource.indexOf(
    'const variantTransitionStarted = startPrototypePlaybackVariantTransition(',
  );
  const propertyStart = viewerSource.indexOf(
    'const propertyTransitionStarted = startPrototypePlaybackSmartAnimatePropertyTransition(',
    snapshotStart,
  );
  assert.ok(snapshotStart >= 0 && propertyStart > snapshotStart);
  assert.match(
    viewerSource,
    /dataset\.prototypeSmartAnimatePartial = plan\.destinationRect\s+\? 'snapshot-root-geometry'\s+: 'snapshot-fallback'/,
  );
  assert.match(
    viewerSource,
    /function prototypePlaybackVariantRootBounds\(instance, variant\)[\s\S]*?prototypeSwappedVariantTransform\(\{[\s\S]*?source: baseline,[\s\S]*?destination: variant,/,
  );
  assert.match(
    viewerSource,
    /output\.classList\.add\('has-geometry-track'\);/,
  );
  assert.match(
    viewerSource,
    /const destinationScreenRect = destinationBounds[\s\S]*?const smartAnimatePlan = prototypeSwapSmartAnimatePlan\(\{[\s\S]*?destinationScreenRect,/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-smart-animate-source\.has-geometry-track\.is-animating[\s\S]*?left: var\(--prototype-smart-animate-destination-left\);[\s\S]*?width: var\(--prototype-smart-animate-destination-width\);/,
  );
  assert.match(
    viewerSource,
    /function clearPrototypePlaybackFrameTransition\(\) \{\s+clearPrototypePlaybackSmartAnimatePropertyTransition\(\);/,
  );
  assert.match(
    viewerSource,
    /function clearPrototypePlaybackTimers\(\)[\s\S]*?clearPrototypePlaybackFrameTransition\(\);/,
  );
  assert.match(
    viewerSource,
    /let prototypePlaybackSmartAnimatePropertyState = null;/,
  );
  assert.match(
    viewerSource,
    /if \(propertyTransitionStarted\) \{\s+activatePrototypePlaybackSmartAnimatePropertyTransition\(\);\s+\}/,
  );
  assert.match(
    viewerSource,
    /positionTrackByMaterializedId\?\.get\(\s+String\(node\.prototypePlaybackInstanceId \|\| ''\),\s+\)/,
  );
  assert.match(
    viewerSource,
    /prototypeSmartAnimateTranslatedNode\(\s+resolved,\s+positionTrack,\s+propertyState\.easedProgress,\s+\)/,
  );
  assert.match(
    viewerSource,
    /prototypeSmartAnimateScaledNode\(\s+resolved,\s+scaleTrack,\s+propertyState\.easedProgress,\s+\)/,
  );
  assert.match(
    viewerSource,
    /nestedInstanceScaleTrack\?\.kind === 'matched-instance-box-scale'/,
  );
  assert.match(
    viewerSource,
    /dataset\.prototypeSmartAnimateScaleTracks = '';/,
  );
  assert.match(
    viewerSource,
    /scaleTrackByMaterializedId: new Map\(\s+scaleTracks\.map/,
  );
  assert.match(
    viewerSource,
    /cornerTrackByMaterializedId: new Map\(\s+cornerTracks\.map/,
  );
  assert.match(
    viewerSource,
    /strokeTrackByMaterializedId: new Map\(\s+strokeTracks\.map/,
  );
  const opacityApply = viewerSource.indexOf(
    'opacity: prototypeSmartAnimateOpacityValue(',
  );
  const fillApply = viewerSource.indexOf(
    'resolved = prototypeSmartAnimateFilledNode(',
    opacityApply,
  );
  const cornerApply = viewerSource.indexOf(
    'resolved = prototypeSmartAnimateCorneredNode(',
    fillApply,
  );
  const strokeApply = viewerSource.indexOf(
    'resolved = prototypeSmartAnimateStrokedNode(',
    cornerApply,
  );
  const scaleApply = viewerSource.indexOf(
    'resolved = prototypeSmartAnimateScaledNode(',
    strokeApply,
  );
  const positionApply = viewerSource.indexOf(
    'resolved = prototypeSmartAnimateTranslatedNode(',
    scaleApply,
  );
  const overlayTranslate = viewerSource.indexOf(
    'resolvedCandidate = translatePrototypePlaybackOverlayNode(',
    positionApply,
  );
  assert.ok(
    opacityApply >= 0
    && fillApply > opacityApply
    && cornerApply > fillApply
    && strokeApply > cornerApply
    && scaleApply > strokeApply
    && positionApply > scaleApply
    && overlayTranslate > positionApply,
  );
});
