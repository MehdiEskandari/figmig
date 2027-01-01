import assert from 'node:assert/strict';
import test from 'node:test';

import {
  frameReadyDevControlMarkup,
  frameReadyDevMenuMarkup,
  nodeDevModeCompleted,
} from './frame-ready-dev-controls.js';

test('unready frame exposes one checkbox without the actions trigger', () => {
  const markup = frameReadyDevControlMarkup({
    ready: false,
    supported: true,
    devIconMarkup: '<svg data-icon="dev"></svg>',
    caretMarkup: '<svg data-icon="caret"></svg>',
  });
  assert.match(markup, /role="checkbox"/);
  assert.match(markup, /aria-checked="false"/);
  assert.match(markup, /design-ready-dev-primary--standalone/);
  assert.doesNotMatch(markup, /Ready for dev actions/);
});

test('ready frame exposes the split checkbox and actions trigger state', () => {
  const markup = frameReadyDevControlMarkup({
    ready: true,
    supported: true,
    menuOpen: true,
    devIconMarkup: '<svg data-icon="dev"></svg>',
    caretMarkup: '<svg data-icon="caret"></svg>',
  });
  assert.match(markup, /design-ready-dev-button-group/);
  assert.match(markup, /role="checkbox"/);
  assert.match(markup, /aria-checked="true"/);
  assert.match(markup, /data-design-menu-trigger="ready-for-dev-actions"/);
  assert.match(markup, /aria-expanded="true"/);
});

test('ready actions menu changes completion label and retains remove status', () => {
  const anchorRect = { right: 1464, bottom: 117 };
  const openMarkup = frameReadyDevMenuMarkup({
    anchorRect,
    completed: false,
    viewportWidth: 1528,
    viewportHeight: 710,
  });
  assert.match(openMarkup, /left:1331px;top:121px;width:132\.828125px/);
  assert.match(openMarkup, />Mark as completed</);
  assert.match(openMarkup, />Remove status</);
  const completedMarkup = frameReadyDevMenuMarkup({
    anchorRect,
    completed: true,
    viewportWidth: 1528,
    viewportHeight: 710,
  });
  assert.match(completedMarkup, />Mark as incomplete</);
  assert.match(completedMarkup, /data-design-value="false"/);
});

test('completion state resolves explicit fields and decoded status aliases', () => {
  assert.equal(nodeDevModeCompleted({ devModeCompleted: true }), true);
  assert.equal(nodeDevModeCompleted({ readyForDevelopmentCompleted: false }), false);
  assert.equal(nodeDevModeCompleted({ devStatus: 'COMPLETED' }), true);
  assert.equal(nodeDevModeCompleted({ devStatus: 'READY' }), false);
});
