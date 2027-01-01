import assert from 'node:assert/strict';
import test from 'node:test';

import {
  componentSetBoundsForChildren,
  componentVariantName,
  nextComponentVariantPlacement,
  nextComponentVariantValue,
  standaloneComponentVariantBlueprint,
} from './component-variant-structure-utils.js';

test('first variant creation uses Figma default property and value names', () => {
  let id = 0;
  const blueprint = standaloneComponentVariantBlueprint('Icon', () => `prop-${++id}`);

  assert.equal(blueprint.setName, 'Icon');
  assert.deepEqual(blueprint.propDefs.map((propDef) => propDef.name), ['Property 1']);
  assert.deepEqual(blueprint.sourceVariantProps, [{ defId: 'prop-1', value: 'Default' }]);
  assert.deepEqual(blueprint.addedVariantProps, [{ defId: 'prop-1', value: 'Variant2' }]);
  assert.equal(blueprint.sourceVariantName, 'Property 1=Default');
  assert.equal(blueprint.addedVariantName, 'Property 1=Variant2');
});

test('slash naming becomes component-set properties while the new variant stays unique', () => {
  let id = 0;
  const blueprint = standaloneComponentVariantBlueprint('Button / Primary / Large', () => `prop-${++id}`);

  assert.equal(blueprint.setName, 'Button');
  assert.deepEqual(blueprint.propDefs.map((propDef) => propDef.name), ['Property 1', 'Property 2']);
  assert.deepEqual(blueprint.sourceVariantProps.map((prop) => prop.value), ['Primary', 'Large']);
  assert.deepEqual(blueprint.addedVariantProps.map((prop) => prop.value), ['Variant2', 'Large']);
  assert.equal(blueprint.sourceVariantName, 'Property 1=Primary, Property 2=Large');
});

test('component variant names follow property order', () => {
  assert.equal(componentVariantName(
    [{ id: 'state', name: 'State' }, { id: 'size', name: 'Size' }],
    [{ defId: 'state', value: 'Hover' }, { defId: 'size', value: 'Large' }],
  ), 'State=Hover, Size=Large');
});

test('new variant values advance beyond existing Figma defaults', () => {
  assert.equal(nextComponentVariantValue(['default']), 'Variant2');
  assert.equal(nextComponentVariantValue(['default', 'Variant2', 'Variant3']), 'Variant4');
});

test('variant placement extends one equal-spaced column below the current set', () => {
  const placement = nextComponentVariantPlacement([
    { x: 100, y: 200, width: 50, height: 30 },
    { x: 100, y: 250, width: 50, height: 30 },
  ], { x: 100, y: 250, width: 50, height: 30 });

  assert.deepEqual(placement, { x: 100, y: 300, dx: 0, dy: 50, gap: 20 });
  assert.deepEqual(componentSetBoundsForChildren([
    { x: 100, y: 200, width: 50, height: 30 },
    { x: 100, y: 300, width: 50, height: 30 },
  ]), { x: 80, y: 180, width: 90, height: 170, padding: 20 });
});
