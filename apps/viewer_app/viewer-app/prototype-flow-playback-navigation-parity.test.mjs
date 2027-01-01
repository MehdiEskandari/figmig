import { renderPlayer } from './react-chrome-test-support.mjs';
import { readPrototypePlayerPresentation } from './prototype-player-presentation.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(__dirname, '..', 'viewer-app.js'), 'utf8');
const viewerMarkup = renderPlayer();
const viewerCss = fs.readFileSync(path.join(__dirname, '..', 'viewer.css'), 'utf8');

test('Flows rows preserve Figma checkmark geometry instead of selected-pill paint', () => {
  assert.match(
    viewerMarkup,
    /class="prototype-playback-flow-check"[\s\S]*?viewBox="0 0 8 7"[\s\S]*?M1\.176 1\.882 3\.06 3\.765 6\.824 0 8 1\.176 3\.059 6\.118 0 3\.058z/,
  );
  assert.match(viewerMarkup, /class="prototype-playback-flow-name"/);
  assert.match(viewerCss, /\.prototype-playback-flow-check \{[\s\S]*?width: 8px;[\s\S]*?height: 7px;[\s\S]*?margin-right: 10px;[\s\S]*?margin-left: 8px;[\s\S]*?visibility: hidden;/);
  assert.match(viewerCss, /\[aria-current="page"\] \.prototype-playback-flow-check \{\s*visibility: visible;/);
  assert.doesNotMatch(
    viewerCss,
    /\.prototype-playback-flow-link\[aria-current="page"\] \{[^}]*background:/,
  );
});

test('device playback keeps one Stepper owner and resolves it before first-frame navigation paint', () => {
  const stepperStart = viewerMarkup.indexOf('class="prototype-playback-stepper"');
  const stepperEnd = viewerMarkup.indexOf('</div>', viewerMarkup.indexOf('</button>', viewerMarkup.indexOf('id="prototype-playback-next"')));
  const stepperMarkup = viewerMarkup.slice(stepperStart, stepperEnd);
  assert.match(
    stepperMarkup,
    /id="prototype-playback-previous"[\s\S]*?id="prototype-playback-next"[\s\S]*?id="prototype-playback-device-toolbar"[\s\S]*?id="prototype-playback-device-trigger"/,
  );
  const input = {
    available: true, context: { scopeKey: 'file', sessionKey: 'player', mode: 'present' },
    state: { prototypePlaybackActive: true }, deviceSettings: { mode: 'PRESET', preset: { deviceName: 'Phone' } },
    frames: [{ id: 'one' }], frame: { id: 'one' },
  };
  const stationary = renderPlayer(readPrototypePlayerPresentation(input));
  const flow = renderPlayer(readPrototypePlayerPresentation({ ...input, hasFlow: true }));
  const linked = renderPlayer(readPrototypePlayerPresentation({ ...input, navigation: { nextEnabled: true } }));
  for (const id of ['previous', 'next']) {
    const hidden = new RegExp('id="prototype-playback-' + id + '"[^>]*hidden=""');
    assert.match(stationary, hidden);
    assert.doesNotMatch(flow, hidden);
    assert.doesNotMatch(linked, hidden);
  }
  assert.match(stationary, /id="prototype-playback-frame-counter" hidden=""/);
  assert.doesNotMatch(stationary, /id="prototype-playback-device-toolbar"[^>]*hidden=/);
  assert.match(
    viewerCss,
    /#prototype-playback-previous\[hidden\],[\s\S]*?#prototype-playback-next\[hidden\] \{\s*display: none;/,
  );
  assert.match(viewerSource, /navigation\.source === 'flow-restart'[\s\S]*?restartPrototypePlayback\(\)/);
  assert.match(viewerCss, /\.prototype-playback-stepper \{[\s\S]*?height: 30px;[\s\S]*?border-radius: 73px;[\s\S]*?background: rgba\(0, 0, 0, 0\.8\);/);
  assert.match(
    viewerCss,
    /left: calc\(50% \+ var\(--prototype-playback-footer-center-offset, 0px\)\)/,
  );
  assert.match(
    viewerSource,
    /function prototypePlaybackPanelWidths\(\)[\s\S]*?flowSidebarWidth[\s\S]*?commentsSidebarWidth/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-stepper \.prototype-playback-device-trigger \{[\s\S]*?width: auto;[\s\S]*?flex: 0 0 auto;/,
  );
  assert.match(
    viewerCss,
    /#prototype-playback-previous:not\(\[hidden\]\),[\s\S]*?#prototype-playback-next:not\(\[hidden\]\) \{\s*width: 40px;/,
  );
  assert.match(
    viewerCss,
    /\.app\.prototype-playback-active \.viewport \{[\s\S]*?overflow: clip;/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-device-menu \{[\s\S]*?left: calc\(50% \+ var\(--prototype-playback-footer-center-offset, 0px\) - 42px\);[\s\S]*?width: 185px;/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-device-advanced-menu \{[\s\S]*?left: calc\(50% \+ var\(--prototype-playback-footer-center-offset, 0px\) \+ 147px\);[\s\S]*?width: 147px;/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-advanced-item \{[\s\S]*?white-space: nowrap;/,
  );
});
