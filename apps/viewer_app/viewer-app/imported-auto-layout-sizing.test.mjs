import assert from 'node:assert/strict';
import test from 'node:test';

import { importedInstancePrimaryAxisMatchesHugSize } from './imported-auto-layout-sizing.js';

const menuMasterChildren = [
  { id: 'row:1', width: 254, height: 44 },
  { id: 'row:2', width: 254, height: 44 },
  { id: 'row:hidden-a', width: 254, height: 44 },
  { id: 'row:hidden-b', width: 254, height: 52 },
  { id: 'row:hidden-c', width: 254, height: 44 },
  { id: 'row:3', width: 254, height: 44 },
];

function menuFixture() {
  return {
    node: {
      id: 'menu:instance',
      type: 'INSTANCE',
      symbolId: 'menu:master',
      width: 244,
      height: 132,
      layoutMode: 'VERTICAL',
      instanceOverrides: [
        { path: ['menu:master'], pathKey: 'menu:master', width: 244, height: 266 },
        { path: ['row:hidden-a'], pathKey: 'row:hidden-a', visible: false },
        { path: ['row:hidden-b'], pathKey: 'row:hidden-b', visible: false },
        { path: ['row:hidden-c'], pathKey: 'row:hidden-c', visible: false },
      ],
      instanceDerived: [
        { path: ['menu:master'], pathKey: 'menu:master', width: 244, height: 132 },
        { path: ['row:1'], pathKey: 'row:1', width: 244, height: 44 },
        { path: ['row:2'], pathKey: 'row:2', width: 244, height: 44 },
        { path: ['row:3'], pathKey: 'row:3', width: 244, height: 44 },
      ],
    },
    master: {
      id: 'menu:master',
      type: 'SYMBOL',
      width: 254,
      height: 272,
      layoutMode: 'VERTICAL',
    },
    masterChildren: menuMasterChildren.map((child) => ({ ...child })),
  };
}

test('infers the Contextual Menu imported instance as primary-axis Hug', () => {
  const fixture = menuFixture();
  assert.equal(importedInstancePrimaryAxisMatchesHugSize({
    ...fixture,
    axis: 'height',
  }), true);
  assert.equal(importedInstancePrimaryAxisMatchesHugSize({
    ...fixture,
    axis: 'width',
  }), false);
});

test('ignores a stale root override and uses direct final child geometry', () => {
  const fixture = menuFixture();
  fixture.node.instanceOverrides[0].height = 999;
  assert.equal(importedInstancePrimaryAxisMatchesHugSize({
    ...fixture,
    axis: 'height',
  }), true);
});

test('includes imported spacing and padding in exact primary-axis evidence', () => {
  assert.equal(importedInstancePrimaryAxisMatchesHugSize({
    node: {
      id: 'helper:instance',
      type: 'INSTANCE',
      symbolId: 'helper:master',
      width: 2157,
      height: 88,
      layoutMode: 'VERTICAL',
      itemSpacing: 8,
      paddingBottom: 32,
    },
    axis: 'height',
    master: {
      id: 'helper:master',
      layoutMode: 'VERTICAL',
      itemSpacing: 8,
      paddingBottom: 32,
    },
    masterChildren: [
      { id: 'helper:heading', width: 585, height: 24 },
      { id: 'helper:body', width: 585, height: 24 },
    ],
  }), true);
});

test('refuses ambiguous distributed, fill, wrap, and inexact instances', () => {
  const distributed = menuFixture();
  distributed.node.primaryAxisAlignItems = 'SPACE_BETWEEN';
  assert.equal(importedInstancePrimaryAxisMatchesHugSize({
    ...distributed,
    axis: 'height',
  }), false);

  const fill = menuFixture();
  fill.masterChildren[0] = { ...fill.masterChildren[0], layoutSizingVertical: 'FILL' };
  assert.equal(importedInstancePrimaryAxisMatchesHugSize({
    ...fill,
    axis: 'height',
  }), false);

  const wrap = menuFixture();
  wrap.node.layoutMode = 'WRAP';
  assert.equal(importedInstancePrimaryAxisMatchesHugSize({
    ...wrap,
    axis: 'height',
  }), false);

  const inexact = menuFixture();
  inexact.node.height = 133;
  assert.equal(importedInstancePrimaryAxisMatchesHugSize({
    ...inexact,
    axis: 'height',
  }), false);
});

test('excludes hidden and absolute direct children but requires surviving content', () => {
  const fixture = menuFixture();
  fixture.masterChildren.push({
    id: 'absolute:decoration',
    width: 20,
    height: 200,
    layoutPositioning: 'ABSOLUTE',
  });
  assert.equal(importedInstancePrimaryAxisMatchesHugSize({
    ...fixture,
    axis: 'height',
  }), true);

  fixture.node.instanceOverrides.push(
    { path: ['row:1'], pathKey: 'row:1', visible: false },
    { path: ['row:2'], pathKey: 'row:2', visible: false },
    { path: ['row:3'], pathKey: 'row:3', visible: false },
  );
  assert.equal(importedInstancePrimaryAxisMatchesHugSize({
    ...fixture,
    axis: 'height',
  }), false);
});
