import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createTextInspectorPresentationLifecycle } from './text-inspector-presentation-lifecycle.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function functionSource(name) {
  const markers = [
    `    function ${name}(`,
    `    async function ${name}(`,
  ];
  const marker = markers.find((candidate) => viewerSource.includes(candidate)) || markers[0];
  const start = viewerSource.indexOf(marker);
  const end = viewerSource.indexOf('\n    function ', start + marker.length);
  assert.notEqual(start, -1, `missing function ${name}`);
  assert.notEqual(end, -1, `missing function boundary for ${name}`);
  return viewerSource.slice(start, end);
}

test('text Inspector previews keep one interaction id from start through commit', () => {
  const lifecycle = createTextInspectorPresentationLifecycle({ idPrefix: 'text-test' });

  const start = lifecycle.update('document:5:296:fontSize');
  const update = lifecycle.update('document:5:296:fontSize');
  const commit = lifecycle.finish('document:5:296:fontSize');

  assert.equal(start.phase, 'start');
  assert.equal(update.phase, 'update');
  assert.equal(commit.phase, 'commit');
  assert.equal(update.interactionId, start.interactionId);
  assert.equal(commit.interactionId, start.interactionId);
  assert.equal(lifecycle.current(), null);
});

test('a new text control starts a new lifecycle and cannot terminate another control', () => {
  const lifecycle = createTextInspectorPresentationLifecycle({ idPrefix: 'text-test' });
  const fontSize = lifecycle.update('document:5:296:fontSize');
  const lineHeight = lifecycle.update('document:5:296:lineHeight');

  assert.equal(lineHeight.phase, 'start');
  assert.notEqual(lineHeight.interactionId, fontSize.interactionId);
  assert.equal(lifecycle.finish('document:5:296:fontSize'), null);
  assert.deepEqual(
    lifecycle.finish('document:5:296:lineHeight', 'cancel'),
    {
      interactionId: lineHeight.interactionId,
      phase: 'cancel',
    },
  );
});

test('invalid or already-finished text interactions do not invent terminal publications', () => {
  const lifecycle = createTextInspectorPresentationLifecycle();

  assert.equal(lifecycle.update(''), null);
  assert.equal(lifecycle.finish('document:1:1:fontSize'), null);
  const start = lifecycle.update('local:local-text:letterSpacing');
  assert.ok(start.interactionId);
  lifecycle.reset();
  assert.equal(lifecycle.current(), null);
  assert.equal(lifecycle.finish('local:local-text:letterSpacing'), null);
});

test('text preview, scrub, and range owners forward lifecycle metadata without widening geometry owners', () => {
  const numericCommit = functionSource('commitNumericScrubValue');
  const inlineCommit = functionSource('commitLiveInlineDesignField');
  const inlineClose = functionSource('closeInlineFieldEditor');
  assert.match(functionSource('inlineFieldHasLiveCommittedMutationValue'), /return inlineFieldHasLiveCommittedTextValue\(field, editor\)/);
  const interactiveMutation = functionSource('updateSelectedNodeInteractive');
  const localMutation = functionSource('updateSelectedLocalObjectFromInspector');

  assert.match(
    numericCommit,
    /typographyMutationKindForProperty\(property\) === 'text'[\s\S]*textInspectorPresentationInteractionOptions\(target\)/,
  );
  assert.match(numericCommit, /\.\.\.textPresentationLifecycleOptions/);
  assert.match(
    inlineCommit,
    /textInspectorPresentationInteractionOptions\(field\)[\s\S]*nodeWithAutoLineHeight/,
  );
  assert.match(
    inlineClose,
    /inlineFieldHasLiveCommittedMutationValue\(field, editor\)[\s\S]*finishTextInspectorPresentationInteraction\(field, 'commit'\)/,
  );
  assert.match(
    interactiveMutation,
    /options\.kind === 'text'[\s\S]*\['commit', 'cancel'\]\.includes\(options\.phase\)[\s\S]*publishImmediateDocumentPresentation/,
  );
  assert.match(
    interactiveMutation,
    /syncSelectedNodeFast\(\(\) => draft,[\s\S]*interactionId:\s*options\.interactionId[\s\S]*phase:\s*options\.phase/,
  );
  assert.match(
    localMutation,
    /const localInspectorLifecycle = \([\s\S]*options\.kind === 'text'[\s\S]*interactionId: localInspectorLifecycle \? options\.interactionId : undefined[\s\S]*phase: localInspectorLifecycle \? options\.phase : undefined/,
  );
  assert.match(
    viewerSource,
    /data-design-typography-axis-range[\s\S]*textInspectorPresentationInteractionOptions\(typographyAxisRange\)/,
  );
  assert.match(
    viewerSource,
    /data-design-typography-underline-range[\s\S]*textInspectorPresentationInteractionOptions\(underlineRange\)/,
  );
  assert.doesNotMatch(
    numericCommit,
    /textInspectorPresentationInteractionOptions\(target\)[\s\S]*typographyMutationKindForProperty\(property\) !== 'text'/,
  );
});
