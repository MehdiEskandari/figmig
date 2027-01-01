import assert from 'node:assert/strict';
import test from 'node:test';

import {
  componentPropertyNameConflict,
  createComponentPropertyDraft,
  normalizeComponentPropertyDraft,
} from './component-property-authoring.js';

test('component property drafts preserve Figma type defaults without mutating the document', () => {
  assert.deepEqual(
    ['VARIANT', 'TEXT', 'BOOLEAN', 'INSTANCE_SWAP', 'SLOT'].map((type) => createComponentPropertyDraft(type)),
    [
      { type: 'VARIANT', name: 'Property', value: 'Default' },
      { type: 'TEXT', name: 'Text', value: '' },
      { type: 'BOOLEAN', name: 'Boolean', value: true },
      { type: 'INSTANCE_SWAP', name: 'Instance', value: '' },
      { type: 'SLOT', name: 'Slot', value: '' },
    ].map((entry) => ({
      ...entry,
      symbolId: '',
      preferredSymbolIds: [],
      pickerMode: '',
      pickerPageId: '',
      pickerSearch: '',
      description: '',
      minimumLayers: null,
      maximumLayers: null,
      onlyPreferredInstances: false,
      displayEmpty: false,
      fillCounterAxis: false,
    })),
  );
});

test('component property payloads keep typed defaults and exact variant propagation values', () => {
  const variant = normalizeComponentPropertyDraft({ type: 'VARIANT', name: 'Audit state', value: 'Experimental' });
  assert.equal(variant.invalidReason, '');
  assert.equal(variant.value, 'Experimental');
  assert.deepEqual(variant.defaultValue, {
    type: 'STRING', boolValue: null, symbolId: null, text: 'Experimental', numberValue: null,
  });

  const boolean = normalizeComponentPropertyDraft({ type: 'BOOLEAN', name: 'Enabled', value: false });
  assert.equal(boolean.value, false);
  assert.equal(boolean.defaultValue.boolValue, false);

  const text = normalizeComponentPropertyDraft({ type: 'TEXT', name: 'Label', value: 'Continue' });
  assert.equal(text.defaultValue.type, 'TEXT_DATA');
  assert.equal(text.defaultValue.text, 'Continue');

  const instance = normalizeComponentPropertyDraft({
    type: 'INSTANCE_SWAP', name: 'Icon', symbolId: 'symbol-1', preferredSymbolIds: ['symbol-1', 'symbol-2', 'symbol-1'],
  });
  assert.equal(instance.invalidReason, '');
  assert.equal(instance.defaultValue.symbolId, 'symbol-1');
  assert.deepEqual(instance.preferredSymbolIds, ['symbol-1', 'symbol-2']);
});

test('component property validation fails closed for empty, duplicate, and unpicked values', () => {
  const defs = [{ name: 'Type' }, { name: 'Icon' }];
  assert.equal(componentPropertyNameConflict(defs, ' type '), true);
  assert.equal(normalizeComponentPropertyDraft({ type: 'TEXT', name: '' }, defs).invalidReason, 'Enter a property name');
  assert.equal(normalizeComponentPropertyDraft({ type: 'TEXT', name: 'ICON' }, defs).invalidReason, 'Property names must be unique');
  assert.equal(normalizeComponentPropertyDraft({ type: 'INSTANCE_SWAP', name: 'Leading icon' }, defs).invalidReason, 'Pick an instance');
});

test('slot property payloads retain constraints, flags, description, and preferred instances', () => {
  const slot = normalizeComponentPropertyDraft({
    type: 'SLOT',
    name: 'Content',
    description: 'Place one or two actions here.',
    minimumLayers: '1',
    maximumLayers: '2',
    onlyPreferredInstances: true,
    displayEmpty: true,
    fillCounterAxis: false,
    preferredSymbolIds: ['action-primary'],
  });
  assert.equal(slot.invalidReason, '');
  assert.equal(slot.defaultValue.type, 'SLOT');
  assert.equal(slot.minimumLayers, 1);
  assert.equal(slot.maximumLayers, 2);
  assert.equal(slot.onlyPreferredInstances, true);
  assert.equal(slot.displayEmpty, true);
  assert.equal(slot.fillCounterAxis, false);
  assert.deepEqual(slot.preferredSymbolIds, ['action-primary']);
});
