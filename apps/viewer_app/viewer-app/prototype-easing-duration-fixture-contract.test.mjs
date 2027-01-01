import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeEasingProgress,
  prototypeTransitionCss,
} from './prototype-playback-utils.js';

const viewerSourceUrl = new URL('../viewer-app.js', import.meta.url);
const videosManifestUrl = new URL(
  '../../converter_app/jobs/a8be491cd4374e8ead6423fa690b837d/manifest.json',
  import.meta.url,
);
const communityManifestUrl = new URL(
  '../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json',
  import.meta.url,
);

const [viewerSource, videosManifest, communityManifest] = await Promise.all([
  readFile(viewerSourceUrl, 'utf8'),
  readFile(videosManifestUrl, 'utf8').then(JSON.parse),
  readFile(communityManifestUrl, 'utf8').then(JSON.parse),
]);

function fixtureActions(manifest) {
  return (manifest.nodes || []).flatMap((node) => (
    (node.prototypeInteractions || []).flatMap((interaction) => (
      (interaction.actions || []).map((action, actionIndex) => ({
        node,
        interaction,
        action,
        actionIndex,
      }))
    ))
  ));
}

function fixtureAction(manifest, nodeId, interactionId, actionIndex = 0) {
  return fixtureActions(manifest).find((entry) => (
    entry.node.id === nodeId
    && entry.interaction.id === interactionId
    && entry.actionIndex === actionIndex
  ))?.action || null;
}

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`function ${name}(`);
  const end = viewerSource.indexOf(`function ${nextName}(`, start + 1);
  assert.ok(start >= 0, `${name} must exist`);
  assert.ok(end > start, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

test('Videos fixture retains exact duration and custom easing across supported action carriers', () => {
  const cases = [
    {
      nodeId: '62:3072',
      interactionId: '92:1025',
      navigationType: 'NAVIGATE',
      transitionType: 'PUSH_FROM_BOTTOM',
      durationMs: 300,
    },
    {
      nodeId: '403:1897',
      interactionId: '774:4799',
      navigationType: 'SWAP_STATE',
      transitionType: 'SMART_ANIMATE',
      durationMs: 300,
    },
    {
      nodeId: '1045:2092',
      interactionId: '1045:2093',
      navigationType: 'SCROLL_TO',
      transitionType: 'SCROLL_ANIMATE',
      durationMs: 500,
    },
  ];

  for (const expected of cases) {
    const action = fixtureAction(
      videosManifest,
      expected.nodeId,
      expected.interactionId,
    );
    assert.ok(action, `${expected.nodeId} must retain its decoded action`);
    assert.deepEqual({
      navigationType: action.navigationType,
      transitionType: action.transitionType,
      easingType: action.easingType,
      easingFunction: action.easingFunction,
      ...prototypeTransitionCss(action),
    }, {
      navigationType: expected.navigationType,
      transitionType: expected.transitionType,
      easingType: 'CUSTOM_CUBIC',
      easingFunction: [0.8, 0, 0.2, 1],
      durationMs: expected.durationMs,
      easing: 'cubic-bezier(0.8,0,0.2,1)',
      type: expected.transitionType,
    });
  }

  const overlay = fixtureAction(videosManifest, '1507:2638', '1507:2764');
  assert.deepEqual({
    navigationType: overlay?.navigationType,
    transitionType: overlay?.transitionType,
    easingType: overlay?.easingType,
    easingFunction: overlay?.easingFunction,
    ...prototypeTransitionCss(overlay),
  }, {
    navigationType: 'OVERLAY',
    transitionType: 'DISSOLVE',
    easingType: 'LINEAR',
    easingFunction: [0, 0, 1, 1],
    durationMs: 450,
    easing: 'cubic-bezier(0,0,1,1)',
    type: 'DISSOLVE',
  });
});

test('Community fixture retains its decoded easing preset and matching cubic function', () => {
  const communityAction = fixtureAction(communityManifest, '85:1430', '85:1453');

  assert.ok(communityAction, 'Community selected=true interaction must remain available');
  assert.deepEqual({
    navigationType: communityAction.navigationType,
    transitionType: communityAction.transitionType,
    easingType: communityAction.easingType,
    easingFunction: communityAction.easingFunction,
    ...prototypeTransitionCss(communityAction),
  }, {
    navigationType: 'SWAP_STATE',
    transitionType: 'SMART_ANIMATE',
    easingType: 'INOUT_CUBIC',
    easingFunction: [0.42, 0, 0.58, 1],
    durationMs: 300,
    easing: 'cubic-bezier(0.42,0,0.58,1)',
    type: 'SMART_ANIMATE',
  });
});

test('Videos custom curves preserve legal overshoot values in CSS and progress evaluation', () => {
  const overshoot = fixtureActions(videosManifest).find(({ action }) => (
    Array.isArray(action.easingFunction)
    && action.easingFunction.some((value) => Number(value) < 0 || Number(value) > 1)
  ))?.action;

  assert.ok(overshoot, 'Videos must retain at least one authored overshoot curve');
  assert.equal(overshoot.easingType, 'CUSTOM_CUBIC');
  assert.equal(
    prototypeTransitionCss(overshoot).easing,
    `cubic-bezier(${overshoot.easingFunction.join(',')})`,
  );
  const midpoint = prototypeEasingProgress(overshoot, 0.5);
  assert.ok(Number.isFinite(midpoint));
});

test('Inspector validates duration and cubic input at the documented authoring bounds', () => {
  const durationSource = functionSource(
    'setPrototypeInteractionDuration',
    'setPrototypeInteractionTransitionDirection',
  );
  const cubicParserSource = functionSource(
    'prototypeEasingFunctionFromInput',
    'prototypeDurationIconMarkup',
  );
  const customCommitSource = functionSource(
    'setPrototypeInteractionEasingFunction',
    'flipPrototypeInteractionEasingFunction',
  );

  assert.match(durationSource, /utils\.clamp\([\s\S]*?,\s*1,\s*10000,\s*\)/);
  assert.match(durationSource, /transitionDuration:\s*normalizedMs\s*\/\s*1000/);
  assert.match(cubicParserSource, /values\.length !== 4/);
  assert.match(cubicParserSource, /utils\.clamp\(values\[0\], 0, 1\)/);
  assert.match(cubicParserSource, /utils\.clamp\(values\[1\], -10, 10\)/);
  assert.match(cubicParserSource, /utils\.clamp\(values\[2\], 0, 1\)/);
  assert.match(cubicParserSource, /utils\.clamp\(values\[3\], -10, 10\)/);
  assert.match(customCommitSource, /if \(!easingFunction\) return false/);
  assert.match(customCommitSource, /easingType:\s*'CUSTOM_CUBIC'/);
  assert.match(customCommitSource, /easingFunction/);
});

test('Inspector timing controls retain names, keyboard commit, history, and persistence ownership', () => {
  const mutationSource = functionSource(
    'mutatePrototypeInteractions',
    'mutatePrototypeInteractionAction',
  );
  const actionMutationSource = functionSource(
    'mutatePrototypeInteractionAction',
    'beginPrototypeInteractionAction',
  );
  const easingSource = functionSource(
    'setPrototypeInteractionEasing',
    'setPrototypeInteractionEasingFunction',
  );
  const durationSource = functionSource(
    'setPrototypeInteractionDuration',
    'setPrototypeInteractionTransitionDirection',
  );

  assert.match(viewerSource, /aria-label="Easing duration"/);
  assert.match(viewerSource, /aria-label="Duration"/);
  assert.match(viewerSource, /aria-label="Bezier"/);
  assert.match(viewerSource, /aria-label="Flip curve"/);
  assert.match(viewerSource, /role="combobox" aria-label="Easing"/);
  assert.match(
    viewerSource,
    /prototypeInteractionEasingFunction && event\.key === 'Enter'[\s\S]*?setPrototypeInteractionEasingFunction/,
  );
  assert.match(
    viewerSource,
    /prototypeInteractionDuration && event\.key === 'Enter'[\s\S]*?setPrototypeInteractionDuration/,
  );
  assert.match(mutationSource, /updateNodeById/);
  assert.match(mutationSource, /historyLabel/);
  assert.match(mutationSource, /persistLocalScene\(\)/);
  assert.match(mutationSource, /renderInspector\(\)/);
  assert.match(actionMutationSource, /mutatePrototypeInteractions\(nodeId, historyLabel/);
  assert.match(easingSource, /'change prototype easing'/);
  assert.match(durationSource, /'change prototype duration'/);
});
