import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeEasingProgress,
  prototypeSpringCssEasing,
  prototypeSpringEasingLabel,
  prototypeSpringParameters,
  prototypeSpringPresetDefinition,
  prototypeTransitionCss,
} from './prototype-playback-utils.js';

const communityManifestUrl = new URL(
  '../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json',
  import.meta.url,
);
const antDesignManifestUrl = new URL(
  '../../converter_app/jobs/10bc16d23023/manifest.json',
  import.meta.url,
);
const viewerSourceUrl = new URL('../viewer-app.js', import.meta.url);
const decoderSourceUrl = new URL('../../../parse_canvas.cjs', import.meta.url);
const figKiwiTypesUrl = new URL('../../../node_modules/fig-kiwi/dist/index.d.ts', import.meta.url);

const [
  communityManifest,
  antDesignManifest,
  viewerSource,
  decoderSource,
  figKiwiTypes,
] = await Promise.all([
  readFile(communityManifestUrl, 'utf8').then(JSON.parse),
  readFile(antDesignManifestUrl, 'utf8').then(JSON.parse),
  readFile(viewerSourceUrl, 'utf8'),
  readFile(decoderSourceUrl, 'utf8'),
  readFile(figKiwiTypesUrl, 'utf8'),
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

function approximately(actual, expected, tolerance = 0.000001) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `expected ${actual} to be within ${tolerance} of ${expected}`,
  );
}

test('Community fixture retains the exact Bouncy spring payload and derived duration', () => {
  const action = fixtureAction(communityManifest, '94:1955', '82:1522');
  assert.deepEqual(action, {
    destinationId: '94:1956',
    navigationType: 'NAVIGATE',
    connectionType: 'INTERNAL_NODE',
    transitionType: 'SMART_ANIMATE',
    transitionDuration: 0.958217,
    easingType: 'SPRING_PRESET_TWO',
    easingFunction: [1, 600, 15, 0],
  });
  assert.deepEqual(prototypeSpringParameters(action), {
    mass: 1,
    stiffness: 600,
    damping: 15,
    initialVelocity: 0,
  });
});

test('Ant Design fixture retains exact Gentle and Quick spring records', () => {
  const gentle = fixtureAction(antDesignManifest, '5817:112792', '5821:112823');
  const quick = fixtureAction(antDesignManifest, '5817:112794', '5821:112825');
  assert.deepEqual({
    easingType: gentle?.easingType,
    easingFunction: gentle?.easingFunction,
    transitionDuration: gentle?.transitionDuration,
  }, {
    easingType: 'GENTLE_SPRING',
    easingFunction: [1, 64, 12, 0],
    transitionDuration: 1.277617,
  });
  assert.deepEqual({
    easingType: quick?.easingType,
    easingFunction: quick?.easingFunction,
    transitionDuration: quick?.transitionDuration,
  }, {
    easingType: 'SPRING_PRESET_ONE',
    easingFunction: [1, 1200, 40, 0],
    transitionDuration: 0.372128,
  });
  assert.deepEqual(
    fixtureActions(antDesignManifest)
      .filter(({ action }) => String(action.easingType || '').includes('SPRING'))
      .reduce((counts, { action }) => ({
        ...counts,
        [action.easingType]: (counts[action.easingType] || 0) + 1,
      }), {}),
    {
      GENTLE_SPRING: 14,
      SPRING_PRESET_ONE: 2,
    },
  );
});

test('spring playback evaluates damped motion instead of treating physics as cubic points', () => {
  const action = fixtureAction(communityManifest, '94:1955', '82:1522');
  approximately(prototypeEasingProgress(action, 0), 0);
  approximately(prototypeEasingProgress(action, 0.25), 0.9070939418);
  approximately(prototypeEasingProgress(action, 0.5), 1.0038801428);
  approximately(prototypeEasingProgress(action, 1), 1);

  const css = prototypeTransitionCss(action);
  assert.equal(css.durationMs, 958);
  assert.equal(css.type, 'SMART_ANIMATE');
  assert.match(css.easing, /^linear\(0,/);
  assert.doesNotMatch(css.easing, /cubic-bezier/);
  assert.equal(css.easing, prototypeSpringCssEasing(action));
});

test('fixture-backed spring presets retain exact labels, physics, and derived durations', () => {
  assert.deepEqual(prototypeSpringPresetDefinition('GENTLE_SPRING'), {
    easingType: 'GENTLE_SPRING',
    label: 'Gentle',
    transitionDuration: 1.277617,
    easingFunction: [1, 64, 12, 0],
  });
  assert.deepEqual(prototypeSpringPresetDefinition('SPRING_PRESET_ONE'), {
    easingType: 'SPRING_PRESET_ONE',
    label: 'Quick',
    transitionDuration: 0.372128,
    easingFunction: [1, 1200, 40, 0],
  });
  assert.deepEqual(prototypeSpringPresetDefinition('SPRING_PRESET_TWO'), {
    easingType: 'SPRING_PRESET_TWO',
    label: 'Bouncy',
    transitionDuration: 0.958217,
    easingFunction: [1, 600, 15, 0],
  });
  assert.equal(prototypeSpringEasingLabel('SPRING_PRESET_THREE'), 'Slow');
  assert.equal(prototypeSpringPresetDefinition('SPRING_PRESET_THREE'), null);
});

test('Inspector authors only fixture-backed presets and preserves imported spring labels', () => {
  assert.match(
    viewerSource,
    /\['GENTLE_SPRING', 'SPRING_PRESET_ONE', 'SPRING_PRESET_TWO'\][\s\S]*?prototypeSpringEasingLabel/,
  );
  assert.match(
    viewerSource,
    /const springPreset = prototypeSpringPresetDefinition\(normalized\);[\s\S]*?easingType: springPreset\.easingType,[\s\S]*?easingFunction: springPreset\.easingFunction,[\s\S]*?transitionDuration: springPreset\.transitionDuration/,
  );
  assert.match(
    viewerSource,
    /prototypeSpringEasingLabel\(easingType\)[\s\S]*?\|\| 'Ease out'/,
  );
});

test('Custom spring remains schema-positive but corpus-unexercised in both spring fixtures', () => {
  assert.match(figKiwiTypes, /"CUSTOM_SPRING"/);
  assert.match(
    decoderSource,
    /const easingFunction = Array\.isArray\(action\.easingFunction\)[\s\S]*?\.slice\(0, 4\)/,
  );
  assert.match(
    decoderSource,
    /easingType: String\(action\.easingType \|\| ''\)\.trim\(\)\.toUpperCase\(\) \|\| null/,
  );
  const springActions = [
    ...fixtureActions(communityManifest),
    ...fixtureActions(antDesignManifest),
  ].filter(({ action }) => String(action.easingType || '').includes('SPRING'));
  assert.equal(springActions.length, 18);
  assert.equal(
    springActions.some(({ action }) => action.easingType === 'CUSTOM_SPRING'),
    false,
  );
});

test('spring authoring reuses retained history/persistence and Restart cancellation owners', () => {
  const mutationStart = viewerSource.indexOf('function mutatePrototypeInteractions(');
  const mutationEnd = viewerSource.indexOf('function mutatePrototypeInteractionAction(', mutationStart);
  const mutationSource = viewerSource.slice(mutationStart, mutationEnd);
  const restartStart = viewerSource.indexOf('function restartPrototypePlayback()');
  const restartEnd = viewerSource.indexOf('function backPrototypePlayback()', restartStart);
  const restartSource = viewerSource.slice(restartStart, restartEnd);
  const clearStart = viewerSource.indexOf('function clearPrototypePlaybackTimers()');
  const clearEnd = viewerSource.indexOf('function setPrototypePlaybackChromeVisible(', clearStart);
  const clearSource = viewerSource.slice(clearStart, clearEnd);

  assert.match(mutationSource, /updateNodeById/);
  assert.match(mutationSource, /historyLabel/);
  assert.match(mutationSource, /persistLocalScene\(\)/);
  assert.match(restartSource, /clearPrototypePlaybackTimers\(\)/);
  assert.match(restartSource, /navigatePrototypePlaybackToFrame\(frame, \{ pushHistory: false \}\)/);
  assert.match(clearSource, /window\.clearTimeout\(prototypePlaybackTransitionTimer\)/);
  assert.match(clearSource, /window\.cancelAnimationFrame\(prototypePlaybackScrollAnimationFrame\)/);
  assert.match(clearSource, /clearPrototypePlaybackFrameTransition\(\)/);
});
