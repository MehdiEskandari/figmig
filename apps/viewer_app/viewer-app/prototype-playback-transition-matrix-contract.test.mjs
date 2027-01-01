import { existsSync as hasFixture } from 'node:fs';
import { projectPrototypeInteractionFixture, prototypeInteractionActionFixture, renderPrototypeInteraction } from './prototype-react-render-test-support.mjs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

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
const decoderUrl = new URL('../../../parse_canvas.cjs', import.meta.url);
const viewerUrl = new URL('../viewer-app.js', import.meta.url);
const matrixUrl = new URL(
  '../../../docs/parity/prototype-coverage/v1.0.0/matrix.tsv',
  import.meta.url,
);

function fixtureActions(manifest) {
  return (manifest.nodes || []).flatMap((node) => (
    (node.prototypeInteractions || []).flatMap((interaction) => (
      (interaction.actions || []).map((action) => ({
        sourceId: String(node.id || ''),
        action,
      }))
    ))
  ));
}

test('ANIM-005 through ANIM-008 are classified from the registered Videos manifest', { skip: !hasFixture(new URL('../../converter_app/jobs/a8be491cd4374e8ead6423fa690b837d/manifest.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const manifest = JSON.parse(await readFile(fixtureUrl, 'utf8'));
  const actions = fixtureActions(manifest);
  const counts = (transitionType) => actions.filter(({ action }) => (
    String(action.transitionType || '').toUpperCase() === transitionType
  )).length;

  assert.equal(counts('MOVE_OUT'), 0, 'ANIM-005 Move out has no Videos record');
  assert.equal(counts('PUSH_FROM_BOTTOM'), 3, 'ANIM-006 Push has three Videos records');
  assert.equal(counts('SLIDE_IN'), 0, 'ANIM-007 Slide in has no Videos record');
  assert.equal(counts('SLIDE_OUT'), 0, 'ANIM-008 Slide out has no Videos record');

  const pushes = actions.filter(({ action }) => (
    action.transitionType === 'PUSH_FROM_BOTTOM'
  ));
  assert.deepEqual(
    pushes.map(({ sourceId, action }) => [sourceId, action.destinationId]),
    [
      ['62:3072', '62:3100'],
      ['62:3101', '62:3130'],
      ['62:3131', '62:3070'],
    ],
  );
  assert.ok(pushes.every(({ action }) => (
    action.transitionDuration === 0.3
    && action.easingType === 'CUSTOM_CUBIC'
    && JSON.stringify(action.easingFunction) === '[0.8,0,0.2,1]'
  )));
});

test('Videos drag Push preserves exact authoring fields from the raw fixture', { skip: !hasFixture(new URL('../../converter_app/jobs/a8be491cd4374e8ead6423fa690b837d/input/canvas.fig', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const archive = decodeFigFile(await readFile(rawFixtureUrl));
  const message = kiwi.compileSchema(archive.schema).decodeMessage(archive.messageBytes);
  const source = (message.nodeChanges || []).find((node) => guidKey(node.guid) === '62:3072');
  const interaction = (source?.prototypeInteractions || []).find((entry) => (
    entry?.event?.interactionType === 'DRAG'
  ));

  assert.deepEqual(summarizePrototypeAction(interaction?.actions?.[0]), {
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
});

test('Navigate exposes decoded Push Up fields while Change keeps Push unavailable', async () => {
  const [decoderSource, viewerSource] = await Promise.all([
    readFile(decoderUrl, 'utf8'),
    readFile(viewerUrl, 'utf8'),
  ]);

  assert.match(
    decoderSource,
    /transitionType: String\(action\.transitionType \|\| ''\)\.trim\(\)\.toUpperCase\(\) \|\| null/,
  );
  assert.match(
    decoderSource,
    /transitionShouldSmartAnimate: typeof action\.transitionShouldSmartAnimate === 'boolean'/,
  );
  for (const [value, label] of [
    ['MOVE_OUT', 'Move out'],
    ['SLIDE_IN', 'Slide in'],
    ['SLIDE_OUT', 'Slide out'],
  ]) {
    assert.match(
      viewerSource,
      new RegExp(`\\{ value: '${value}', label: '${label}', disabled: true \\}`),
    );
  }
  assert.match(
    viewerSource,
    /\{ value: 'PUSH', label: 'Push', disabled: true \}[\s\S]*?const PROTOTYPE_NAVIGATE_TRANSITION_OPTIONS[\s\S]*?option\.value === 'PUSH'[\s\S]*?\{ \.\.\.option, disabled: false \}/,
  );
  assert.match(
    viewerSource,
    /if \(normalized\.startsWith\('PUSH_FROM_'\)\) return 'PUSH'/,
  );
  assert.match(
    viewerSource,
    /normalized === 'PUSH'[\s\S]*?currentTransitionType\.startsWith\('PUSH_FROM_'\)[\s\S]*?'PUSH_FROM_BOTTOM'/,
  );
  assert.match(
    viewerSource,
    /actionType === 'NAVIGATE' && transitionType\.startsWith\('PUSH_FROM_'\)/,
  );
  assert.match(
    viewerSource,
    /\[`\\?\$\{family\}_FROM_BOTTOM`, 'Up'\]/,
  );
  const snapshot = projectPrototypeInteractionFixture({actions: [{
    ...prototypeInteractionActionFixture('NAVIGATE'), transitionType: 'PUSH_FROM_BOTTOM', transitionShouldSmartAnimate: true,
  }]});
  const html = renderPrototypeInteraction(snapshot);
  assert.match(html, /aria-label="Animate matching layers"[^>]*data-prototype-transition-smart-animate[^>]*checked=""/);
  assert.match(html, /aria-label="Easing duration"[^>]*value="450ms"/);
  assert.match(html, /data-prototype-interaction-easing-function[^>]*value="0.1, -0.1, 0.8, 1.1"/);
});

test('ANIM-006 matrix status remains aligned with the decoded and runtime Push evidence', async () => {
  const matrix = await readFile(matrixUrl, 'utf8');
  const row = matrix.split(/\r?\n/).find((line) => line.startsWith('ANIM-006\t'));
  assert.ok(row, 'ANIM-006 must remain in the official matrix');
  const columns = row.split('\t');
  assert.equal(columns.length, 16);
  assert.deepEqual({
    decoderImport: columns[5],
    inspectorAuthoring: columns[6],
    canvasWireChrome: columns[7],
    runtimePlayback: columns[8],
    persistenceReload: columns[9],
    overall: columns[12],
    priority: columns[13],
  }, {
    decoderImport: 'implemented-tested',
    inspectorAuthoring: 'verified',
    canvasWireChrome: 'not-applicable',
    runtimePlayback: 'verified',
    persistenceReload: 'implemented-tested',
    overall: 'partial',
    priority: 'P0',
  });
  assert.match(columns[10], /videos:social-drag-62-3072/);
  assert.match(columns[11], /prototype-playback-push-transition\.test\.mjs/);
  assert.match(columns[11], /prototype-playback-push-transition-contract\.test\.mjs/);
  assert.match(columns[15], /strict greater-than-20px screen-space commit threshold/i);
  assert.match(columns[15], /common-timestamp live-local in-flight Push pair remains open/i);
});

test('ANIM-009 claims only the decoded Up direction and leaves the absent directions unverified', { skip: !hasFixture(new URL('../../converter_app/jobs/a8be491cd4374e8ead6423fa690b837d/manifest.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const manifest = JSON.parse(await readFile(fixtureUrl, 'utf8'));
  const pushes = fixtureActions(manifest).filter(({ action }) => (
    String(action.transitionType || '').toUpperCase() === 'PUSH_FROM_BOTTOM'
  ));
  assert.deepEqual(
    pushes.map(({ sourceId, action }) => [sourceId, action.destinationId]),
    [
      ['62:3072', '62:3100'],
      ['62:3101', '62:3130'],
      ['62:3131', '62:3070'],
    ],
  );

  const matrix = await readFile(matrixUrl, 'utf8');
  const row = matrix.split(/\r?\n/).find((line) => line.startsWith('ANIM-009\t'));
  assert.ok(row, 'ANIM-009 must remain in the official matrix');
  const columns = row.split('\t');
  assert.equal(columns.length, 16);
  assert.deepEqual({
    decoderImport: columns[5],
    inspectorAuthoring: columns[6],
    runtimePlayback: columns[8],
    persistenceReload: columns[9],
    overall: columns[12],
    priority: columns[13],
  }, {
    decoderImport: 'implemented-tested',
    inspectorAuthoring: 'verified',
    runtimePlayback: 'verified',
    persistenceReload: 'implemented-tested',
    overall: 'partial',
    priority: 'P0',
  });
  assert.match(columns[10], /videos:social-drag-62-3072/);
  assert.match(columns[15], /left right and down remain unverified/i);
});
