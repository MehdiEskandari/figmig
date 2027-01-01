import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(__dirname, '..', 'viewer-app.js'), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing start marker: ${startMarker}`);
  assert.ok(end > start, `missing end marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('the delegated pointer Restart releases playback-chrome focus without changing keyboard focus', () => {
  const delegatedClick = sourceBetween(
    "el.viewport?.addEventListener('click'",
    "window.addEventListener('keydown'",
  );

  assert.match(delegatedClick, /action === 'prototype-playback-restart'/);
  assert.match(delegatedClick, /restartPrototypePlayback\(\)/);
  assert.match(delegatedClick, /Number\(event\.detail\) > 0/);
  assert.match(delegatedClick, /\['mouse', 'touch', 'pen'\]\.includes/);
  assert.match(
    delegatedClick,
    /pointerActivated && document\.activeElement === button/,
  );
  assert.match(delegatedClick, /button\.blur\(\)/);
});
