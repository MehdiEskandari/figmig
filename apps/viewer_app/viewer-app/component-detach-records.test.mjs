import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  detachedRecordsFromMaterializedInstance,
  detachedNestedInstanceEntries,
  detachedNestedInstanceWithResolvedData,
  stripDetachedInstanceRuntimeFields,
  stripDetachedOuterComponentMetadata,
} from './component-detach-records.js';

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
const variablesFixtureManifest = JSON.parse(fs.readFileSync(
  path.join(
    currentDir,
    '..',
    '..',
    'converter_app',
    'jobs',
    'ae8b445675c94feb971dde348e62011c',
    'manifest.json',
  ),
  'utf8',
));
const nodeById = new Map(fixtureManifest.nodes.map((node) => [node.id, node]));
const variablesNodeById = new Map(
  variablesFixtureManifest.nodes.map((node) => [node.id, node]),
);
const childNodesByParentId = new Map();
fixtureManifest.nodes.forEach((node) => {
  if (!childNodesByParentId.has(node.parentId)) {
    childNodesByParentId.set(node.parentId, []);
  }
  childNodesByParentId.get(node.parentId).push(node);
});
childNodesByParentId.forEach((children) => {
  children.sort((left, right) => (left.index || 0) - (right.index || 0));
});

function fixtureBranch(rootId) {
  const records = [];
  const visit = (nodeId) => {
    const node = nodeById.get(nodeId);
    if (!node) return;
    records.push(structuredClone(node));
    (childNodesByParentId.get(nodeId) || []).forEach((child) => visit(child.id));
  };
  visit(rootId);
  return records;
}

test('detach strips virtual runtime state and only the outer component references', () => {
  const nested = {
    id: 'virtual:outer:nested',
    type: 'INSTANCE',
    symbolId: 'icon:master',
    componentPropRefs: [{ defId: 'outer:swap', field: 'OVERRIDDEN_SYMBOL_ID' }],
    componentPropAssignments: [{ defId: 'icon:label', value: { text: 'Done' } }],
    instanceOverrides: [{ path: ['icon:master'], pathKey: 'icon:master' }],
    sourceNodeId: 'nested',
    originInstanceId: 'outer',
    virtualSymbolRoot: false,
    visibleRect: { x: 0, y: 0, width: 24, height: 24 },
  };

  stripDetachedInstanceRuntimeFields(nested);
  stripDetachedOuterComponentMetadata(nested);

  assert.equal(nested.type, 'INSTANCE');
  assert.equal(nested.symbolId, 'icon:master');
  assert.deepEqual(nested.componentPropAssignments, [
    { defId: 'icon:label', value: { text: 'Done' } },
  ]);
  assert.deepEqual(nested.instanceOverrides, [
    { path: ['icon:master'], pathKey: 'icon:master' },
  ]);
  assert.equal('componentPropRefs' in nested, false);
  assert.equal('sourceNodeId' in nested, false);
  assert.equal('originInstanceId' in nested, false);
  assert.equal('virtualSymbolRoot' in nested, false);
  assert.equal('visibleRect' in nested, false);
});

test('detached roots remove component, variant, and instance linkage metadata', () => {
  const root = {
    id: 'outer',
    type: 'FRAME',
    symbolId: 'header:master',
    componentPropRefs: [{ defId: 'header:link' }],
    componentPropAssignments: [{ defId: 'header:link', value: { boolValue: false } }],
    componentPropDefs: [{ id: 'header:link' }],
    componentPropValues: [{ id: 'header:link' }],
    instanceOverrides: [{ pathKey: 'header:master' }],
    instanceDerived: [{ pathKey: 'header:content' }],
    instanceDerivedData: { stale: true },
    variantProps: [{ defId: 'header:variant', value: 'False' }],
    variantProperties: { Link: 'False' },
    componentSetId: 'header:set',
    overriddenSymbolId: 'header:false',
  };

  stripDetachedOuterComponentMetadata(root, { root: true });

  assert.deepEqual(root, { id: 'outer', type: 'FRAME' });
});

test('nested instance data rebases from the detached outer path to the linked child', () => {
  const entries = new Map([
    ['header/icon', {
      path: ['header', 'icon'],
      pathKey: 'header/icon',
      strokes: [{ type: 'SOLID', color: '#fff' }],
    }],
    ['header/icon/glyph', {
      path: ['header', 'icon', 'glyph'],
      pathKey: 'header/icon/glyph',
      visible: false,
      text: 'overridden',
    }],
    ['header/title', {
      path: ['header', 'title'],
      pathKey: 'header/title',
      text: 'outside nested scope',
    }],
  ]);

  assert.deepEqual(
    detachedNestedInstanceEntries(entries, ['header', 'icon'], 'icon:master'),
    [
      {
        path: ['icon:master'],
        pathKey: 'icon:master',
        strokes: [{ type: 'SOLID', color: '#fff' }],
      },
      {
        path: ['glyph'],
        pathKey: 'glyph',
        visible: false,
        text: 'overridden',
      },
    ],
  );
});

test('iOS Header outer override remains attached to the nested Icon instance after reload', () => {
  const header = nodeById.get('36:6686');
  const icon = nodeById.get('5:21');
  const outerGlyphOverride = header.instanceOverrides.find((entry) => (
    entry.pathKey === '5:21/5:17'
  ));
  assert.equal(icon.type, 'INSTANCE');
  assert.equal(icon.symbolId, '5:16');
  assert.equal(outerGlyphOverride.visible, false);

  const nestedInstanceData = {
    overrideByPath: new Map([
      ['5:21', {
        ...icon.instanceOverrides[0],
        path: ['5:21'],
        pathKey: '5:21',
      }],
      ['5:21/5:17', outerGlyphOverride],
    ]),
    derivedByPath: new Map(icon.instanceDerived.map((entry) => [
      `5:21/${entry.pathKey}`,
      {
        ...entry,
        path: ['5:21', ...entry.path],
        pathKey: `5:21/${entry.pathKey}`,
      },
    ])),
  };
  const detachedIcon = detachedNestedInstanceWithResolvedData(
    structuredClone(icon),
    nestedInstanceData,
    ['5:21'],
  );
  const reloadedIcon = JSON.parse(JSON.stringify(detachedIcon));

  assert.equal(reloadedIcon.type, 'INSTANCE');
  assert.equal(reloadedIcon.symbolId, '5:16');
  assert.equal('componentPropRefs' in reloadedIcon, false);
  assert.deepEqual(
    reloadedIcon.instanceOverrides.map((entry) => entry.pathKey),
    ['5:16', '5:17'],
  );
  assert.equal(
    reloadedIcon.instanceOverrides.find((entry) => entry.pathKey === '5:17')?.visible,
    false,
  );
  assert.deepEqual(
    reloadedIcon.instanceDerived.map((entry) => entry.pathKey),
    ['5:17'],
  );
});

test('resolved descendant values survive while their outer property references are severed', () => {
  const componentText = structuredClone(nodeById.get('5:22'));
  componentText.text = 'Lockscreen override';

  stripDetachedOuterComponentMetadata(componentText);

  assert.equal(componentText.text, 'Lockscreen override');
  assert.equal('componentPropRefs' in componentText, false);
});

test('hidden detach history and reload keep descendants plus a linked nested instance', () => {
  let nextId = 0;
  const detached = detachedRecordsFromMaterializedInstance({
    instance: {
      id: 'outer',
      parentId: 'page',
      pageId: 'page',
      name: 'Header Instance',
      visible: false,
      locked: false,
      x: 20,
      y: 30,
      width: 240,
      height: 80,
      localWidth: 240,
      localHeight: 80,
      constraints: { horizontal: 'STRETCH', vertical: 'MIN' },
      symbolId: 'header:master',
      componentPropAssignments: [{ defId: 'header:link', value: { boolValue: false } }],
    },
    materialized: [
      {
        id: 'virtual:outer:root',
        parentId: 'page',
        pageId: 'page',
        type: 'SYMBOL',
        symbolId: 'header:resolved',
        virtualSymbolRoot: true,
        componentPropRefs: [{ defId: 'header:link', field: 'VISIBLE' }],
        variantProps: [{ defId: 'header:variant', value: 'False' }],
        visible: true,
      },
      {
        id: 'virtual:outer:content',
        parentId: 'virtual:outer:root',
        pageId: 'page',
        type: 'FRAME',
        name: 'Content',
        visible: true,
        componentPropRefs: [{ defId: 'header:link', field: 'VISIBLE' }],
      },
      {
        id: 'virtual:outer:icon',
        parentId: 'virtual:outer:content',
        pageId: 'page',
        type: 'INSTANCE',
        name: 'Icon',
        visible: true,
        symbolId: 'icon:master',
        componentPropRefs: [{ defId: 'header:icon', field: 'OVERRIDDEN_SYMBOL_ID' }],
        componentPropAssignments: [{ defId: 'icon:state', value: { text: 'On' } }],
        instanceOverrides: [{
          path: ['icon:glyph'],
          pathKey: 'icon:glyph',
          text: 'resolved override',
        }],
        instanceDerived: [{
          path: ['icon:glyph'],
          pathKey: 'icon:glyph',
          width: 16,
          height: 16,
        }],
      },
    ],
    createNodeId: () => `detached:${++nextId}`,
  });

  const detachedRoot = detached.find((record) => record.id === 'outer');
  const detachedContent = detached.find((record) => record.name === 'Content');
  const detachedIcon = detached.find((record) => record.name === 'Icon');
  assert.equal(detachedRoot.type, 'FRAME');
  assert.equal(detachedRoot.visible, false);
  assert.equal(detachedRoot.childCount, 1);
  assert.deepEqual(detachedRoot.constraints, { horizontal: 'STRETCH', vertical: 'MIN' });
  assert.equal('symbolId' in detachedRoot, false);
  assert.equal('variantProps' in detachedRoot, false);
  assert.equal(detachedContent.parentId, detachedRoot.id);
  assert.equal(detachedIcon.parentId, detachedContent.id);
  assert.equal(detachedIcon.type, 'INSTANCE');
  assert.equal(detachedIcon.symbolId, 'icon:master');
  assert.equal(detachedIcon.instanceOverrides[0].text, 'resolved override');
  assert.equal('componentPropRefs' in detachedIcon, false);

  const historySnapshot = structuredClone(detached);
  const reloaded = JSON.parse(JSON.stringify(historySnapshot));
  const reloadedRoot = reloaded.find((record) => record.id === 'outer');
  const reloadedIcon = reloaded.find((record) => record.name === 'Icon');
  assert.equal(reloadedRoot.visible, false);
  assert.equal(reloadedRoot.childCount, 1);
  assert.equal(reloadedIcon.type, 'INSTANCE');
  assert.equal(reloadedIcon.symbolId, 'icon:master');
  assert.deepEqual(reloadedIcon.instanceOverrides, detachedIcon.instanceOverrides);
  assert.deepEqual(reloadedIcon.instanceDerived, detachedIcon.instanceDerived);
});

test('iOS TableView detach retains boolean-hidden property layers and nested cell properties', () => {
  const instance = structuredClone(nodeById.get('1310:14354'));
  const variant = structuredClone(nodeById.get('151:5289'));
  const title = structuredClone(nodeById.get('151:5290'));
  const titleText = structuredClone(nodeById.get('151:5291'));
  const descriptionText = structuredClone(nodeById.get('151:5324'));
  const description = structuredClone(nodeById.get('151:5325'));
  const nestedCell = structuredClone(nodeById.get('1147:11413'));
  const nestedOverride = instance.instanceOverrides.find((entry) => (
    entry.pathKey === nestedCell.id
  ));

  assert.equal(
    instance.componentPropAssignments.find((entry) => entry.defId === '1147:198')
      ?.value?.boolValue,
    false,
  );
  assert.equal(
    instance.componentPropAssignments.find((entry) => entry.defId === '1147:200')
      ?.value?.boolValue,
    false,
  );
  assert.deepEqual(
    variant.variantProps,
    [{ defId: '2795508443:3703175398', value: 'False' }],
  );

  variant.virtualSymbolRoot = true;
  for (const record of [title, titleText, descriptionText, description]) {
    record.visible = false;
  }
  nestedCell.symbolId = nestedOverride.overriddenSymbolId;
  nestedCell.componentPropAssignments = structuredClone(
    nestedOverride.componentPropAssignments,
  );
  let nextId = 0;
  const detached = detachedRecordsFromMaterializedInstance({
    instance,
    materialized: [
      variant,
      title,
      titleText,
      nestedCell,
      descriptionText,
      description,
    ],
    createNodeId: () => `detached:table-view:${++nextId}`,
  });

  const detachedTitle = detached.find((record) => record.name === 'Title');
  const detachedTitleText = detached.find((record) => record.name === '✏️ Title');
  const detachedDescription = detached.find((record) => record.name === 'Desc.');
  const detachedDescriptionText = detached.find((record) => record.name === '✏️ Desc.');
  const detachedCell = detached.find((record) => record.name === 'TableView-cell');

  assert.equal(detached.find((record) => record.id === instance.id).type, 'FRAME');
  assert.equal(detachedTitle.visible, false);
  assert.equal(detachedTitleText.visible, false);
  assert.equal(detachedDescription.visible, false);
  assert.equal(detachedDescriptionText.visible, false);
  assert.equal('componentPropRefs' in detachedTitle, false);
  assert.equal('componentPropRefs' in detachedTitleText, false);
  assert.equal(detachedCell.type, 'INSTANCE');
  assert.equal(detachedCell.symbolId, '1147:10430');
  assert.equal(
    detachedCell.componentPropAssignments.find((entry) => entry.defId === '1147:185')
      ?.value?.boolValue,
    true,
  );
});

test('Variables food-card detach preserves effective text, bindings, hidden branches, and master isolation', () => {
  const instance = structuredClone(variablesNodeById.get('4965:56337'));
  const root = structuredClone(variablesNodeById.get(instance.symbolId));
  const reviews = structuredClone(variablesNodeById.get('3205:19822'));
  const name = structuredClone(variablesNodeById.get('3205:19826'));
  const price = structuredClone(variablesNodeById.get('3205:19827'));
  const visibleLabel = structuredClone(variablesNodeById.get('3205:19829'));
  const hiddenLabel = structuredClone(variablesNodeById.get('3205:19830'));
  const heart = structuredClone(variablesNodeById.get('3205:19831'));
  const textOverride = (pathKey) => instance.instanceOverrides.find((entry) => (
    entry.pathKey === pathKey
  ))?.text;

  root.virtualSymbolRoot = true;
  root.fills = structuredClone(instance.fills);
  root.cornerRadii = structuredClone(instance.cornerRadii);
  root.variableBindings = structuredClone(instance.variableBindings);
  name.text = textOverride(name.id);
  price.text = textOverride(price.id);
  reviews.instanceOverrides = [{
    path: ['3196:16834'],
    pathKey: '3196:16834',
    text: textOverride('3205:19822/3196:16834'),
  }];
  visibleLabel.instanceOverrides = [{
    path: ['3196:16825'],
    pathKey: '3196:16825',
    text: textOverride('3205:19829/3196:16825'),
  }];
  hiddenLabel.instanceOverrides = [{
    path: ['3196:16830'],
    pathKey: '3196:16830',
    text: textOverride('3205:19830/3196:16830'),
  }];
  let nextId = 0;
  const detached = detachedRecordsFromMaterializedInstance({
    instance,
    materialized: [
      root,
      reviews,
      name,
      price,
      visibleLabel,
      hiddenLabel,
      heart,
    ],
    createNodeId: () => `detached:variables:${++nextId}`,
  });
  const baseline = structuredClone(detached);
  const detachedRoot = detached.find((record) => record.id === instance.id);
  const detachedReviews = detached.find((record) => record.name === '.Reviews Label');
  const detachedLabels = detached.filter((record) => record.name === '.Card Label');
  const detachedHiddenLabel = detachedLabels.find((record) => record.visible === false);
  const detachedHeart = detached.find((record) => record.name === 'Icon / Heart');

  assert.equal(detachedRoot.type, 'FRAME');
  assert.equal('symbolId' in detachedRoot, false);
  assert.deepEqual(detachedRoot.cornerRadii, {
    topLeft: 12,
    topRight: 12,
    bottomRight: 12,
    bottomLeft: 12,
  });
  assert.equal(detachedRoot.fills[0].color, 'rgba(247, 246, 246, 1)');
  assert.equal(detachedRoot.fills[0].colorVariableId, '3189:5793');
  assert.deepEqual(
    detachedRoot.variableBindings.map((binding) => binding.value.aliasId),
    ['3160:4521', '3160:4521', '3160:4521', '3160:4521'],
  );
  assert.equal(detached.find((record) => record.name === 'Item Name').text, 'Nana Soup');
  assert.equal(detached.find((record) => record.name === '$10.00').text, '$7.99');
  assert.equal(detachedReviews.type, 'INSTANCE');
  assert.equal(detachedReviews.instanceOverrides[0].text, '4.5');
  assert.equal(detachedLabels.find((record) => record.visible !== false).instanceOverrides[0].text, 'Spicy');
  assert.equal(detachedHiddenLabel.type, 'INSTANCE');
  assert.equal(detachedHiddenLabel.symbolId, '3196:16829');
  assert.equal(detachedHiddenLabel.instanceOverrides[0].text, 'Spicy');
  assert.equal(detachedHeart.type, 'INSTANCE');
  assert.deepEqual(
    detachedHeart.variableBindings.map((binding) => binding.value.aliasId),
    ['4951:32271', '3158:4374'],
  );

  root.fills[0].color = 'rgba(0, 0, 0, 1)';
  root.cornerRadii.topLeft = 99;
  name.text = 'Master changed';
  instance.instanceOverrides[1].text = 'Instance changed';
  hiddenLabel.visible = true;
  assert.deepEqual(detached, baseline);

  const historySnapshot = structuredClone(detached);
  const realtimeBatch = historySnapshot.map((node) => ({
    nodeId: node.id,
    node: structuredClone(node),
  }));
  const reloadedBatch = JSON.parse(JSON.stringify(realtimeBatch));
  assert.deepEqual(reloadedBatch.map((entry) => entry.node), baseline);
  assert.equal(
    reloadedBatch.find((entry) => entry.node.name === '.Card Label' && entry.node.visible === false)
      .node.instanceOverrides[0].text,
    'Spicy',
  );
});

test('iOS Dynamic Island detach preserves Auto Layout placement, mask order, and resolved effects', () => {
  const instance = structuredClone(nodeById.get('1510:16154'));
  const parent = nodeById.get(instance.parentId);
  const materialized = fixtureBranch(instance.symbolId);
  materialized[0].virtualSymbolRoot = true;
  let nextId = 0;

  assert.equal(parent.layoutMode, 'VERTICAL');
  assert.deepEqual([instance.x, instance.y, instance.width, instance.height], [3526, 1940, 373, 200]);

  const detached = detachedRecordsFromMaterializedInstance({
    instance,
    materialized,
    createNodeId: () => `detached:dynamic-island:${++nextId}`,
    masterName: materialized[0].name,
  });
  const detachedByName = new Map(detached.map((record) => [record.name, record]));
  const detachedRoot = detached.find((record) => record.id === instance.id);
  const detachedBlurGroup = detached.find((record) => record.name === 'Blur' && record.type === 'GROUP');
  const detachedMask = detached.find((record) => record.name === 'Mask');
  const detachedBlur = detached.find((record) => (
    record.name === 'Blur' && record.type === 'VECTOR'
  ));
  const detachedIsland = detachedByName.get('Dynamic Island');

  assert.deepEqual({
    id: detachedRoot.id,
    type: detachedRoot.type,
    parentId: detachedRoot.parentId,
    pageId: detachedRoot.pageId,
    index: detachedRoot.index,
    parentPosition: detachedRoot.parentPosition,
    x: detachedRoot.x,
    y: detachedRoot.y,
    width: detachedRoot.width,
    height: detachedRoot.height,
  }, {
    id: '1510:16154',
    type: 'FRAME',
    parentId: '1510:16153',
    pageId: '5:54',
    index: 7975,
    parentPosition: '!',
    x: 3526,
    y: 1940,
    width: 373,
    height: 200,
  });
  assert.equal('symbolId' in detachedRoot, false);
  assert.equal('scrollDirection' in detachedRoot, false);
  assert.equal('scrollBehavior' in detachedRoot, false);
  assert.deepEqual(detachedRoot.effects, materialized[0].effects);

  assert.equal(detachedMask.mask, true);
  assert.equal(detachedMask.parentId, detachedBlurGroup.id);
  assert.equal(detachedBlur.parentId, detachedBlurGroup.id);
  assert.ok(detachedMask.index < detachedBlur.index);
  assert.deepEqual(
    detachedBlur.effects.map((effect) => [effect.type, effect.radius]),
    [['BACKGROUND_BLUR', 4], ['FOREGROUND_BLUR', 32]],
  );
  assert.deepEqual(
    detachedIsland.effects.map((effect) => [effect.type, effect.radius, effect.offset]),
    [['DROP_SHADOW', 8, { x: 0, y: 4 }]],
  );
});

test('detached Dynamic Island stays isolated from later master changes through history, reload, and realtime clones', () => {
  const instance = structuredClone(nodeById.get('1510:16154'));
  const materialized = fixtureBranch(instance.symbolId);
  materialized[0].virtualSymbolRoot = true;
  let nextId = 0;
  const detached = detachedRecordsFromMaterializedInstance({
    instance,
    materialized,
    createNodeId: () => `detached:isolated:${++nextId}`,
  });
  const detachedSnapshot = structuredClone(detached);

  materialized[0].effects[0].radius = 80;
  materialized.find((record) => record.id === '1514:16466').mask = false;
  materialized.find((record) => record.id === '1514:16467').effects[0].radius = 40;
  instance.x = -999;
  instance.width = 999;

  assert.deepEqual(detached, detachedSnapshot);
  assert.equal(detachedSnapshot.some((record) => record.symbolId === '1514:16468'), false);

  const historySnapshot = structuredClone(detachedSnapshot);
  const realtimeBatch = historySnapshot.map((record) => ({
    nodeId: record.id,
    node: structuredClone(record),
  }));
  const reloadedBatch = JSON.parse(JSON.stringify(realtimeBatch));

  assert.deepEqual(
    reloadedBatch.map((entry) => entry.node),
    detachedSnapshot,
  );
  assert.equal(
    reloadedBatch.find((entry) => entry.node.name === 'Mask').node.mask,
    true,
  );
  assert.deepEqual(
    reloadedBatch.find((entry) => (
      entry.node.name === 'Blur' && entry.node.type === 'VECTOR'
    )).node.effects.map((effect) => [effect.type, effect.radius]),
    [['BACKGROUND_BLUR', 4], ['FOREGROUND_BLUR', 32]],
  );
});
