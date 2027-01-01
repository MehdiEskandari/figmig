import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  detachedInstanceRootWithPlacementFields,
} from './component-detach-root-fields.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const fixtureManifest = JSON.parse(fs.readFileSync(
  path.join(
    currentDir,
    '..',
    '..',
    'converter_app',
    'jobs',
    'c31caf952c934ce0b30ef79a06014da0',
    'manifest.json',
  ),
  'utf8',
));
const nodeById = new Map(fixtureManifest.nodes.map((node) => [node.id, node]));

test('detached roots preserve the instance parent-placement contract without mutating inputs', () => {
  const materializedRoot = {
    id: 'virtual:instance:master',
    constraints: { horizontal: 'CENTER', vertical: 'CENTER' },
    horizontalConstraint: 'CENTER',
    verticalConstraint: 'CENTER',
    layoutGrow: 0,
    layoutSizingHorizontal: 'HUG',
    fills: [{ type: 'SOLID', color: 'rgba(0, 0, 0, 1)' }],
  };
  const instance = {
    id: 'instance',
    constraints: { horizontal: 'STRETCH' },
    horizontalConstraint: 'STRETCH',
    layoutGrow: 1,
  };

  const detached = detachedInstanceRootWithPlacementFields(materializedRoot, instance);

  assert.notEqual(detached, materializedRoot);
  assert.deepEqual(detached.constraints, { horizontal: 'STRETCH' });
  assert.equal(detached.horizontalConstraint, 'STRETCH');
  assert.equal(detached.layoutGrow, 1);
  assert.equal('verticalConstraint' in detached, false);
  assert.equal('layoutSizingHorizontal' in detached, false);
  assert.equal(detached.fills, materializedRoot.fills);
  assert.deepEqual(materializedRoot.constraints, { horizontal: 'CENTER', vertical: 'CENTER' });
  assert.deepEqual(instance.constraints, { horizontal: 'STRETCH' });
  assert.notEqual(detached.constraints, instance.constraints);
});

test('iOS Header detach keeps authored STRETCH and Fill instead of master CENTER sizing', () => {
  const instance = nodeById.get('36:6686');
  const master = nodeById.get(instance?.symbolId);

  assert.deepEqual({
    pageId: instance?.pageId,
    name: instance?.name,
    type: instance?.type,
    symbolId: instance?.symbolId,
    instanceHorizontal: instance?.constraints?.horizontal,
    instanceLegacyHorizontal: instance?.horizontalConstraint,
    instanceLayoutGrow: instance?.layoutGrow,
    masterHorizontal: master?.constraints?.horizontal,
    masterLegacyHorizontal: master?.horizontalConstraint,
    masterLayoutGrow: master?.layoutGrow,
  }, {
    pageId: '1002:6666',
    name: '_Header',
    type: 'INSTANCE',
    symbolId: '5:18',
    instanceHorizontal: 'STRETCH',
    instanceLegacyHorizontal: 'STRETCH',
    instanceLayoutGrow: 1,
    masterHorizontal: 'CENTER',
    masterLegacyHorizontal: 'CENTER',
    masterLayoutGrow: undefined,
  });

  const detached = detachedInstanceRootWithPlacementFields(master, instance);
  assert.deepEqual(detached.constraints, { horizontal: 'STRETCH' });
  assert.equal(detached.horizontalConstraint, 'STRETCH');
  assert.equal(detached.layoutGrow, 1);
});
