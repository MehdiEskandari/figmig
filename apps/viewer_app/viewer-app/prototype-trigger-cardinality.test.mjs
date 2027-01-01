import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  partitionPrototypeInstanceInteractions,
} from './prototype-playback-utils.js';
import {
  prototypeDefaultNewInteractionTrigger,
  prototypeTriggerCanAssign,
} from './prototype-trigger-cardinality.js';

const interaction = (id, interactionType) => ({
  id,
  event: { interactionType },
  actions: [],
});

test('Figma trigger cardinality keeps repeatable triggers unlimited and single triggers unique', () => {
  const interactions = [
    interaction('click', 'ON_CLICK'),
    interaction('drag', 'DRAG'),
    interaction('key', 'ON_KEY_DOWN'),
    interaction('hit', 'ON_MEDIA_HIT'),
  ];

  assert.equal(prototypeTriggerCanAssign(interactions, 'DRAG'), true);
  assert.equal(prototypeTriggerCanAssign(interactions, 'ON_KEY_DOWN'), true);
  assert.equal(
    prototypeTriggerCanAssign(interactions, 'ON_MEDIA_HIT', { sourceIsVideo: true }),
    true,
  );
  assert.equal(prototypeTriggerCanAssign(interactions, 'ON_CLICK'), false);
  assert.equal(prototypeTriggerCanAssign(interactions, 'ON_HOVER'), false);
  assert.equal(
    prototypeTriggerCanAssign(interactions, 'ON_CLICK', { editingInteractionId: 'click' }),
    true,
  );
  assert.equal(
    prototypeTriggerCanAssign(interactions, 'ON_MEDIA_HIT', { sourceIsVideo: false }),
    false,
  );
  assert.equal(prototypeTriggerCanAssign(interactions, 'NONE'), true);
});

test('While hovering and On click are mutually exclusive while either remains self-editable', () => {
  const hover = [interaction('hover', 'ON_HOVER')];
  assert.equal(prototypeTriggerCanAssign(hover, 'ON_CLICK'), false);
  assert.equal(prototypeTriggerCanAssign(hover, 'ON_HOVER'), false);
  assert.equal(
    prototypeTriggerCanAssign(hover, 'ON_HOVER', { editingInteractionId: 'hover' }),
    true,
  );

  assert.equal(prototypeDefaultNewInteractionTrigger([]), 'ON_CLICK');
  assert.equal(prototypeDefaultNewInteractionTrigger(hover), 'NONE');
  assert.equal(
    prototypeDefaultNewInteractionTrigger([interaction('click', 'ON_CLICK')]),
    'NONE',
  );
});

test('every official single-use trigger is unique while the three repeatable triggers remain assignable', () => {
  const singleUse = [
    'ON_CLICK',
    'ON_HOVER',
    'ON_PRESS',
    'MOUSE_ENTER',
    'MOUSE_LEAVE',
    'MOUSE_DOWN',
    'MOUSE_UP',
    'AFTER_TIMEOUT',
    'ON_MEDIA_END',
  ];
  for (const type of singleUse) {
    const existing = [interaction(`existing-${type}`, type)];
    const options = type.startsWith('ON_MEDIA_')
      ? { sourceIsVideo: true }
      : {};
    assert.equal(
      prototypeTriggerCanAssign(existing, type, options),
      false,
      `${type} cannot be added twice`,
    );
    assert.equal(
      prototypeTriggerCanAssign(
        existing,
        type,
        { ...options, editingInteractionId: `existing-${type}` },
      ),
      true,
      `${type} remains valid while editing its own interaction`,
    );
  }

  const repeatable = ['DRAG', 'ON_KEY_DOWN', 'ON_MEDIA_HIT'];
  for (const type of repeatable) {
    const options = type === 'ON_MEDIA_HIT' ? { sourceIsVideo: true } : {};
    assert.equal(
      prototypeTriggerCanAssign([interaction(`first-${type}`, type)], type, options),
      true,
      `${type} remains repeatable`,
    );
  }
});

test('Videos keyboard-toggle fixture keeps inherited overrides separate from authored cardinality', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const manifest = JSON.parse(fs.readFileSync(new URL(
    '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
    import.meta.url,
  )));
  const nodes = Array.isArray(manifest.nodes)
    ? manifest.nodes
    : Object.values(manifest.nodes || {});
  const nodeById = new Map(nodes.map((node) => [String(node.id), node]));
  const instance = nodeById.get('1937:2326');
  const groups = partitionPrototypeInstanceInteractions(
    instance,
    (id) => nodeById.get(String(id)) || null,
  );

  assert.equal(instance?.name, 'play toggle keyboard');
  assert.deepEqual(
    groups.inherited.map((entry) => entry.event?.interactionType).sort(),
    ['ON_CLICK', 'ON_KEY_DOWN'],
  );
  assert.deepEqual(
    groups.own.map((entry) => entry.event?.interactionType).sort(),
    ['ON_CLICK', 'ON_KEY_DOWN'],
  );
  assert.equal(
    prototypeTriggerCanAssign(groups.own, 'ON_CLICK'),
    false,
    'a second instance-authored click is unavailable',
  );
  assert.equal(
    prototypeTriggerCanAssign(
      groups.own,
      'ON_CLICK',
      { editingInteractionId: '1937:2295' },
    ),
    true,
    'the existing instance override remains editable despite the inherited click',
  );
  assert.equal(
    prototypeTriggerCanAssign(groups.own, 'ON_KEY_DOWN'),
    true,
    'another Key/Gamepad chord remains available',
  );
  const reloadedOwnInteractions = JSON.parse(JSON.stringify(groups.own));
  assert.equal(prototypeTriggerCanAssign(reloadedOwnInteractions, 'ON_CLICK'), false);
  assert.equal(prototypeTriggerCanAssign(reloadedOwnInteractions, 'ON_KEY_DOWN'), true);
});

test('Viewer add, menu, and commit paths share the cardinality resolver', () => {
  const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

  assert.match(viewerSource, /function prototypeOwnedInteractionsForAuthoring\(node\)/);
  assert.match(viewerSource, /partitionPrototypeInstanceInteractions\([\s\S]*?\)\.own/);
  assert.match(
    viewerSource,
    /const interactionType = prototypeDefaultNewInteractionTrigger\([\s\S]*?prototypeOwnedInteractionsForAuthoring\(node\)/,
  );
  assert.match(
    viewerSource,
    /function setPrototypeInteractionTrigger[\s\S]*?!prototypeTriggerCanAssign\([\s\S]*?editingInteractionId: interactionId/,
  );
  assert.match(
    viewerSource,
    /function prototypeTriggerOptionsForSource[\s\S]*?ownedInteractions[\s\S]*?!prototypeTriggerCanAssign\(/,
  );
});
