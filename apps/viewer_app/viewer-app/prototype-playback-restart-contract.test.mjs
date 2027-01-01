import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const viewerSource = fs.readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

function functionBody(name, nextName) {
  const match = viewerSource.match(new RegExp(
    `function ${name}\\([^)]*\\) \\{([\\s\\S]*?)\\n    \\}\\n\\n    function ${nextName}\\(`,
  ));
  assert.ok(match, `${name} source body must remain discoverable`);
  return match[1];
}

test('Videos Present restart cancels prior runtime work before publishing the start frame', () => {
  const restartBody = functionBody(
    'restartPrototypePlayback',
    'backPrototypePlayback',
  );
  const cancelIndex = restartBody.indexOf('clearPrototypePlaybackTimers();');
  const resetIndex = restartBody.indexOf('state.prototypePlaybackSwaps = new Map();');
  const navigateIndex = restartBody.indexOf('navigatePrototypePlaybackToFrame(');

  assert.ok(cancelIndex >= 0, 'Restart must synchronously cancel the prior run');
  assert.ok(resetIndex > cancelIndex, 'State reset must follow runtime cancellation');
  assert.ok(navigateIndex > resetIndex, 'The start frame must publish after cancellation and reset');
});

test('the shared playback cancellation path retires timeout, transition, scroll, and media owners', () => {
  const clearBody = functionBody(
    'clearPrototypePlaybackTimers',
    'setPrototypePlaybackChromeVisible',
  );

  assert.match(clearBody, /window\.clearTimeout\(prototypePlaybackTransitionTimer\)/);
  assert.match(clearBody, /window\.clearTimeout\(prototypePlaybackOverlayTransitionTimer\)/);
  assert.match(clearBody, /window\.cancelAnimationFrame\(prototypePlaybackScrollAnimationFrame\)/);
  assert.match(clearBody, /prototypePlaybackTimeoutRegistry\.clear\(\)/);
  assert.match(clearBody, /resetPrototypePlaybackScrollOffsets\(\)/);
  assert.match(clearBody, /resetPrototypePlaybackMediaOwners\(\)/);
});

test('STATE-003 swaps survive frame navigation but Restart clears them after cancellation', () => {
  const navigationBody = functionBody(
    'navigatePrototypePlaybackToFrame',
    'navigatePrototypePlaybackToAdjacentFrame',
  );
  const restartBody = functionBody(
    'restartPrototypePlayback',
    'backPrototypePlayback',
  );

  assert.doesNotMatch(
    navigationBody,
    /prototypePlaybackSwaps\s*=/,
    'leaving and returning to a frame must retain click-owned component state',
  );
  const cancelIndex = restartBody.indexOf('clearPrototypePlaybackTimers();');
  const resetIndex = restartBody.indexOf('state.prototypePlaybackSwaps = new Map();');
  const navigateIndex = restartBody.indexOf('navigatePrototypePlaybackToFrame(');
  assert.ok(cancelIndex >= 0);
  assert.ok(resetIndex > cancelIndex);
  assert.ok(navigateIndex > resetIndex);
});
