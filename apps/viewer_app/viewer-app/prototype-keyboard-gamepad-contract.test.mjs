import { projectPrototypeInteractionFixture, renderPrototypeInteraction } from './prototype-react-render-test-support.mjs';
import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  normalizePrototypeKeyboardTrigger,
  prototypeKeyboardChordFromInput,
} from './prototype-keyboard-trigger-authoring.js';
import {
  prototypeInteractionsForEvent,
  prototypeKeyboardTriggerMatches,
  prototypeKeyboardTriggerLabel,
  prototypeKeyboardTriggerValueLabel,
} from './prototype-playback-utils.js';

const fixtureUrl = new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest-nodes/00000.json',
  import.meta.url,
);
const viewerUrl = new URL('../viewer-app.js', import.meta.url);

async function videosKeyboardFixture() {
  const payload = JSON.parse(await readFile(fixtureUrl, 'utf8'));
  const nodes = Array.isArray(payload) ? payload : payload.nodes || [];
  return new Map(nodes.map((node) => [String(node.id), node]));
}

test('Videos keyboard-toggle fixture retains the exact decoded Space trigger', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest-nodes/00000.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const source = (await videosKeyboardFixture()).get('1937:2289');
  const interactions = prototypeInteractionsForEvent(source, 'ON_KEY_DOWN', {
    keyCode: 32,
    triggerDevice: 'KEYBOARD',
  });
  assert.deepEqual(interactions.map((interaction) => interaction.id), [
    '1937:2277',
    '1937:2294',
  ]);
  assert.deepEqual(interactions.map((interaction) => interaction.event.keyTrigger), [
    { keyCodes: [32], triggerDevice: 'KEYBOARD' },
    { keyCodes: [32], triggerDevice: 'KEYBOARD' },
  ]);
  assert.equal(prototypeKeyboardTriggerLabel(interactions[0].event), 'Key (Space)');
  assert.equal(prototypeKeyboardTriggerValueLabel(interactions[0].event), 'Space');
});

test('authoring captures one primary keyboard key with exact active modifiers', () => {
  assert.deepEqual(prototypeKeyboardChordFromInput({
    key: ' ',
    keyCode: 32,
  }), {
    keyCodes: [32],
    triggerDevice: 'KEYBOARD',
  });
  assert.deepEqual(prototypeKeyboardChordFromInput({
    key: 'K',
    keyCode: 75,
    shiftKey: true,
  }), {
    keyCodes: [16, 75],
    triggerDevice: 'KEYBOARD',
  });
  assert.deepEqual(prototypeKeyboardChordFromInput({
    key: 'k',
    ctrlKey: true,
    altKey: true,
    metaKey: true,
  }), {
    keyCodes: [17, 18, 91, 75],
    triggerDevice: 'KEYBOARD',
  });
});

test('modifier-only, repeat, composition, and unidentified input never commit a chord', () => {
  assert.equal(prototypeKeyboardChordFromInput({
    key: 'Shift',
    keyCode: 16,
    shiftKey: true,
  }), null);
  assert.equal(prototypeKeyboardChordFromInput({
    key: 'K',
    keyCode: 75,
    repeat: true,
  }), null);
  assert.equal(prototypeKeyboardChordFromInput({
    key: 'Process',
    keyCode: 229,
    isComposing: true,
  }), null);
  assert.equal(prototypeKeyboardChordFromInput({
    key: 'Unidentified',
  }), null);
});

test('normalized authoring records de-duplicate codes and retain the decoded device', () => {
  assert.deepEqual(normalizePrototypeKeyboardTrigger(
    [16, '75', 16, 0, null],
    'keyboard',
  ), {
    keyCodes: [16, 75],
    triggerDevice: 'KEYBOARD',
  });
  assert.deepEqual(normalizePrototypeKeyboardTrigger([1], 'gamepad'), {
    keyCodes: [1],
    triggerDevice: 'GAMEPAD',
  });
  assert.equal(normalizePrototypeKeyboardTrigger([], 'KEYBOARD'), null);
});

test('runtime matching is exact across modifiers, repeat, and input device', () => {
  const keyboardEvent = {
    interactionType: 'ON_KEY_DOWN',
    keyTrigger: { keyCodes: [16, 75], triggerDevice: 'KEYBOARD' },
  };
  assert.equal(prototypeKeyboardTriggerMatches(keyboardEvent, {
    keyCode: 75,
    shiftKey: true,
    triggerDevice: 'KEYBOARD',
  }), true);
  assert.equal(prototypeKeyboardTriggerMatches(keyboardEvent, {
    keyCode: 75,
    shiftKey: true,
    repeat: true,
    triggerDevice: 'KEYBOARD',
  }), false);
  assert.equal(prototypeKeyboardTriggerMatches(keyboardEvent, {
    keyCode: 75,
    shiftKey: true,
    triggerDevice: 'GAMEPAD',
  }), false);

  const gamepadEvent = {
    interactionType: 'ON_KEY_DOWN',
    keyTrigger: { keyCodes: [1], triggerDevice: 'GAMEPAD' },
  };
  assert.equal(prototypeKeyboardTriggerMatches(gamepadEvent, {
    keyCode: 1,
    triggerDevice: 'KEYBOARD',
  }), false);
  assert.equal(prototypeKeyboardTriggerMatches(gamepadEvent, {
    keyCode: 1,
    triggerDevice: 'GAMEPAD',
  }), true);
});

test('Interaction editor captures and publishes a chord through the retained mutation owner', async () => {
  const source = await readFile(viewerUrl, 'utf8');
  assert.match(source, /function setPrototypeInteractionKeyboardTrigger\(/);
  assert.match(
    source,
    /'change prototype keyboard trigger'[\s\S]*?event:\s*\{[\s\S]*?\.\.\.interaction\.event,[\s\S]*?keyTrigger/,
  );
  const event = { keyTrigger: { keyCodes: [16, 65], triggerDevice: 'KEYBOARD' } };
  const snapshot = projectPrototypeInteractionFixture({ interactionType: 'ON_KEY_DOWN', event });
  assert.equal(snapshot.trigger.keyboard.value, prototypeKeyboardTriggerValueLabel(event));
  assert.match(renderPrototypeInteraction(snapshot), /data-prototype-keyboard-capture="">Shift \+ A<\/button>/);
  const controller = await readFile(new URL('../src/features/inspector-prototype/interaction-controller.ts', import.meta.url), 'utf8');
  const host = await readFile(new URL('../src/features/inspector-prototype/InteractionHost.tsx', import.meta.url), 'utf8');
  const commands = await readFile(new URL('./inspector-prototype-interaction-native-commands.js', import.meta.url), 'utf8');
  assert.match(source, /keyboardChord: prototypeKeyboardChordFromInput/);
  assert.match(controller, /case 'keyboard-input'[\s\S]*?ports\.keyboardChord\(lease, input\)[\s\S]*?kind: 'interaction-keyboard'/);
  assert.match(commands, /case 'interaction-keyboard'[\s\S]*?call\('setPrototypeInteractionKeyboardTrigger'/);
  assert.match(host, /next\.kind === 'interaction-trigger' && next\.value === 'ON_KEY_DOWN'[\s\S]*?scheduleFocus\([\s\S]*?data-prototype-keyboard-capture/);
});

test('keyboard dispatch identity includes device, repeat, and all modifiers', async () => {
  const source = await readFile(viewerUrl, 'utf8');
  assert.match(
    source,
    /const keyIdentity = normalizedEventType === 'ON_KEY_DOWN'[\s\S]*?options\.triggerDevice \|\| 'KEYBOARD'[\s\S]*?options\.repeat === true[\s\S]*?options\.shiftKey === true[\s\S]*?options\.ctrlKey === true[\s\S]*?options\.altKey === true[\s\S]*?options\.metaKey === true/,
  );
  assert.match(
    source,
    /const keyOptions = \{[\s\S]*?triggerDevice: 'KEYBOARD',[\s\S]*?repeat: event\.repeat === true/,
  );
});

test('text-entry preference, reload retention, and Restart clearing remain separate owners', async () => {
  const source = await readFile(viewerUrl, 'utf8');
  assert.match(
    source,
    /ignoreTextFieldShortcuts === true[\s\S]*?input, textarea, select, \[contenteditable="true"\], \[role="textbox"\]/,
  );
  assert.match(
    source,
    /function restartPrototypePlayback\(\)[\s\S]*?state\.prototypePlaybackSwaps = new Map\(\);[\s\S]*?resetPrototypePlaybackMediaOwners\(\);/,
  );
  assert.match(
    source,
    /createPrototypePlaybackReloadSnapshot\([\s\S]*?prototypePlaybackSwaps/,
  );
});
