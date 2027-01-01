import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  makePrototypeDocument,
  makePrototypeFeatures,
} from './make-workspace-controller.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const htmlSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const cssSource = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');

test('Make prompt features recognize responsive, interaction, motion, and theme intent', () => {
  assert.deepEqual(
    makePrototypeFeatures('Make this responsive with hover, click interaction, floating animation, and a dark background'),
    { responsive: true, hover: true, click: true, animate: true, dark: true },
  );
  assert.deepEqual(
    makePrototypeFeatures('Keep the current presentation'),
    { responsive: false, hover: false, click: false, animate: false, dark: false },
  );
});

test('Make generates a runnable HTML document from selected SVG and code context', () => {
  const document = makePrototypeDocument({
    name: 'Primary button',
    svgMarkup: '<svg viewBox="0 0 20 20"><rect width="20" height="20"/></svg>',
    cssCode: '.primary-button { width: 20px; }',
    prompt: 'Make this responsive and add hover feedback and a click toggle interaction',
  });
  assert.match(document, /<!doctype html>/);
  assert.match(document, /Primary button prototype/);
  assert.match(document, /<svg viewBox="0 0 20 20">/);
  assert.match(document, /width:min\(92vw, 960px\)/);
  assert.match(document, /prototype-artifact:hover/);
  assert.match(document, /addEventListener\('click'/);
  assert.match(document, /Selected-layer handoff/);
});

test('Make base output stays functional without inventing requested interactions', () => {
  const document = makePrototypeDocument({ name: 'Card', svgMarkup: '<svg></svg>' });
  assert.doesNotMatch(document, /addEventListener\('click'/);
  assert.doesNotMatch(document, /@keyframes make-float/);
  assert.match(document, /Interactive prototype generated from the selected design/);
});

test('Send to Figmig Make opens the implemented retained workspace instead of an upgrade gate', () => {
  assert.match(htmlSource, /id="make-workspace-root"/);
  assert.match(cssSource, /\.make-workspace-root/);
  assert.match(viewerSource, /const opened = agentsUi\.openMake\(node\.id\)/);
  assert.doesNotMatch(viewerSource, /createMakeWorkspaceController\(/);
  assert.match(viewerSource, /openMakeWorkspaceForNode\(id\)/);
  assert.match(viewerSource, /makePrototypeDocument\(/);
  assert.doesNotMatch(viewerSource, /Send to Figmig Make is not available in this viewer yet/);
});
