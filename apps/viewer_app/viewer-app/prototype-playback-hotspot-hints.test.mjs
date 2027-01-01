import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const viewerRoot = path.resolve(currentDir, '..');
const viewerSource = fs.readFileSync(path.join(viewerRoot, 'viewer-app.js'), 'utf8');
const viewerMarkup = fs.readFileSync(path.join(viewerRoot, 'index.html'), 'utf8');
const viewerCss = fs.readFileSync(path.join(viewerRoot, 'viewer.css'), 'utf8');

function sourceBetween(startToken, endToken) {
  const start = viewerSource.indexOf(startToken);
  assert.notEqual(start, -1, `Missing source token: ${startToken}`);
  const end = viewerSource.indexOf(endToken, start + startToken.length);
  assert.notEqual(end, -1, `Missing source token: ${endToken}`);
  return viewerSource.slice(start, end);
}

test('unhandled clicks request hints only inside the fitted presentation frame', () => {
  const clickHandler = sourceBetween(
    "el.viewport?.addEventListener('click'",
    "window.addEventListener('keydown'",
  );
  assert.match(
    clickHandler,
    /const handled = hyperlink[\s\S]*?runPrototypePlaybackEvent\(source, 'ON_CLICK'\);[\s\S]*?if \(!handled && prototypePlaybackPointInsideFrame\(event\.clientX, event\.clientY\)\) \{\s*showPrototypePlaybackHotspotHints\(\);\s*\}/,
  );
});

test('chrome, comments, and the active overlay keep ownership before hint dispatch', () => {
  const clickHandler = sourceBetween(
    "el.viewport?.addEventListener('click'",
    "window.addEventListener('keydown'",
  );
  assert.match(clickHandler, /if \(prototypePlaybackEventTargetsChrome\(event\)\)/);
  assert.match(clickHandler, /if \(state\.prototypePlaybackCommentsOpen === true\) \{\s*return;\s*\}/);
  assert.match(
    clickHandler,
    /const topOverlay = prototypePlaybackTopOverlay\(\);[\s\S]*?if \(topOverlay\)[\s\S]*?return;/,
  );
});

test('hotspot rendering is option-gated, overlay-aware, clipped, and repeatable', () => {
  const nodeOwner = sourceBetween(
    'function prototypePlaybackHotspotHintNodes()',
    'function prototypePlaybackHotspotHintRect(',
  );
  assert.match(nodeOwner, /prototypePlaybackTopOverlay\(\)/);
  assert.match(nodeOwner, /prototypeInteractionsForEvent\(node, 'ON_CLICK'\)/);
  assert.match(nodeOwner, /prototypePlaybackHyperlinkEntries\(\)/);
  assert.match(nodeOwner, /\.map\(\(entry\) => entry\.node\)/);
  assert.doesNotMatch(nodeOwner, /\.map\(\(entry\) => entry\.carrier\)/);

  const show = sourceBetween(
    'function showPrototypePlaybackHotspotHints()',
    'function renderPrototypePlaybackMask()',
  );
  assert.match(show, /state\.prototypePlaybackHintsOnClick === false/);
  assert.match(show, /prototypePlaybackHotspotHintNodes\(\)[\s\S]*?prototypePlaybackHotspotHintRect/);
  assert.match(show, /if \(!targetRects\.length\) \{\s*return false;\s*\}/);
  assert.match(show, /clearPrototypePlaybackHotspotHints\(\)/);
  assert.match(show, /classList\.add\('prototype-playback-hotspot-hints__target'\)/);
  assert.match(show, /prototypePlaybackHotspotHintsTimer = window\.setTimeout/);
  assert.match(show, /}, 500\)/);
});

test('the live pulse tints only hotspot rectangles and leaves other pixels unchanged', () => {
  assert.match(
    viewerMarkup,
    /id="prototype-playback-hotspot-hints"[\s\S]*?data-prototype-playback-hotspot-hints-mask-holes/,
  );
  assert.doesNotMatch(viewerMarkup, /prototype-playback-hotspot-hints-mask-background/);
  assert.doesNotMatch(viewerMarkup, /prototype-playback-hotspot-hints__veil/);
  assert.match(
    viewerCss,
    /\.prototype-playback-hotspot-hints__target \{\s*fill: rgba\(38, 191, 250, 0\.3\);/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-hotspot-hints\.is-showing \{\s*animation: prototype-playback-hotspot-hints 500ms ease-out both;/,
  );
});
