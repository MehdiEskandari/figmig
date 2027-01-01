import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildComponentVariantValueMenuOptions,
  componentVariantBooleanValues,
  orderedComponentPropertyDefinitions,
  orderedComponentPropertyEntries,
} from './component-property-inspector-utils.js';

const iosEditMenuDefinitions = [
  { id: '1066:26', name: '✏️ Label', type: 'TEXT', sortPosition: '"' },
  { id: '1175:0', name: 'Icon', type: 'BOOL', sortPosition: '!' },
  {
    id: '2795508443:3703175398',
    name: 'Dark Mode',
    type: 'VARIANT',
    sortPosition: '/_0',
  },
];

test('component property inspector groups variant state before ordered component properties', () => {
  assert.deepEqual(
    orderedComponentPropertyDefinitions(iosEditMenuDefinitions).map((definition) => definition.name),
    ['Dark Mode', 'Icon', '✏️ Label'],
  );

  const definitionById = new Map(iosEditMenuDefinitions.map((definition) => [
    definition.id,
    definition,
  ]));
  const entries = [
    ['1066:26', { text: 'Copy' }],
    ['1175:0', { boolValue: false }],
    ['2795508443:3703175398', { text: 'False' }],
  ];
  assert.deepEqual(
    orderedComponentPropertyEntries(entries, (propertyId) => definitionById.get(propertyId))
      .map(([propertyId]) => propertyId),
    ['2795508443:3703175398', '1175:0', '1066:26'],
  );
});

test('only exact True and False variant sets use the compact boolean control', () => {
  assert.deepEqual(componentVariantBooleanValues(['False', 'True']), {
    trueValue: 'True',
    falseValue: 'False',
  });
  assert.deepEqual(componentVariantBooleanValues(['true', 'FALSE']), {
    trueValue: 'true',
    falseValue: 'FALSE',
  });
  assert.equal(componentVariantBooleanValues(['On', 'Off']), null);
  assert.equal(componentVariantBooleanValues(['False', 'True', 'Mixed']), null);
});

test('instance variant menus select values without exposing authoring actions', () => {
  assert.deepEqual(
    buildComponentVariantValueMenuOptions(['Filled', 'Gray', 'Tinted', 'Plain'], 'type', {
      allowAuthoring: false,
    }),
    [
      {
        label: 'Filled',
        value: 'Filled',
        action: 'set-component-variant-value',
        property: 'type',
      },
      {
        label: 'Gray',
        value: 'Gray',
        action: 'set-component-variant-value',
        property: 'type',
      },
      {
        label: 'Tinted',
        value: 'Tinted',
        action: 'set-component-variant-value',
        property: 'type',
      },
      {
        label: 'Plain',
        value: 'Plain',
        action: 'set-component-variant-value',
        property: 'type',
      },
    ],
  );
});

test('selected variant menus keep rename inline and expose Add new in the popup', () => {
  const multipleOptions = buildComponentVariantValueMenuOptions(
    ['Filled', 'Gray'],
    'type',
    { allowAuthoring: true },
  );
  assert.deepEqual(multipleOptions.slice(-2), [
    { divider: true },
    {
      label: 'Add new…',
      value: '__add_component_variant_value__',
      action: 'add-component-variant-value',
      property: 'type',
    },
  ]);

  const addOptions = buildComponentVariantValueMenuOptions(
    ['Filled'],
    'type',
    { allowAuthoring: true },
  );
  assert.deepEqual(addOptions.slice(-2), [
    { divider: true },
    {
      label: 'Add new…',
      value: '__add_component_variant_value__',
      action: 'add-component-variant-value',
      property: 'type',
    },
  ]);

  const renameOptions = buildComponentVariantValueMenuOptions(
    ['App Icon', 'Avatar + App Icon'],
    'type',
    { allowAuthoring: true, authoringAction: 'rename' },
  );
  assert.deepEqual(renameOptions.slice(-2), [
    { divider: true },
    {
      label: 'Rename…',
      value: '__rename_component_variant_value__',
      action: 'rename-component-variant-value',
      property: 'type',
    },
  ]);
});
