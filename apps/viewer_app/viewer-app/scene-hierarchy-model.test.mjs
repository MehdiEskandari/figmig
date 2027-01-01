import assert from 'node:assert/strict';
import test from 'node:test';

import {
  arrangeMixedHierarchyKeys,
  bringMixedHierarchyForward,
  bringMixedHierarchyToFront,
  createLiveSceneHierarchyView,
  createSceneHierarchyModel,
  deleteMixedHierarchyBranch,
  deleteMixedHierarchyBranches,
  moveDisplayKey,
  normalizeMixedHierarchySiblings,
  parseSceneNodeKey,
  promoteMixedHierarchyChildren,
  promoteMixedHierarchyChildrenKeys,
  reparentMixedHierarchyKey,
  reparentMixedHierarchyKeys,
  sceneNodeKey,
  sendMixedHierarchyBackward,
  sendMixedHierarchyToBack,
} from './scene-hierarchy-model.js';

test('owner-qualified keys survive document and local id collisions', () => {
  assert.equal(sceneNodeKey('document', 'same'), 'document:same');
  assert.equal(sceneNodeKey('local', 'same'), 'local:same');
  assert.deepEqual(parseSceneNodeKey('local:same:child'), { owner: 'local', id: 'same:child' });
});

test('a live hierarchy view reuses topology while resolving current immutable records', () => {
  const documents = new Map([
    ['frame', { id: 'frame', pageId: 'page', parentId: 'page', height: 100 }],
    ['child', { id: 'child', pageId: 'page', parentId: 'frame', y: 10 }],
  ]);
  const model = createSceneHierarchyModel({
    pageId: 'page',
    documentById: documents,
    documentChildrenByParent: new Map([['page', ['frame']], ['frame', ['child']]]),
    rootDocumentIds: ['frame'],
  });
  const liveRecords = new Map(documents);
  const view = createLiveSceneHierarchyView(model, (_owner, id) => liveRecords.get(id));

  liveRecords.set('child', { ...liveRecords.get('child'), y: 24 });
  assert.equal(view.entry('document:child').record.y, 24);
  assert.deepEqual(view.childKeys('document:frame'), ['document:child']);
  assert.notEqual(view.entry('document:child').record, model.entry('document:child').record);

  liveRecords.delete('child');
  assert.equal(view.entry('document:child'), null);
});

test('legacy locals migrate deterministically above imported siblings', () => {
  const documents = new Map([
    ['frame', { id: 'frame', pageId: 'page', parentId: 'page' }],
    ['back', { id: 'back', pageId: 'page', parentId: 'frame' }],
    ['front', { id: 'front', pageId: 'page', parentId: 'frame' }],
  ]);
  const model = createSceneHierarchyModel({
    pageId: 'page',
    documentById: documents,
    documentChildrenByParent: new Map([['page', ['frame']], ['frame', ['back', 'front']]]),
    rootDocumentIds: ['frame'],
    localObjects: [
      { id: 'one', pageId: 'page', parentId: 'frame' },
      { id: 'two', pageId: 'page', parentId: 'frame' },
    ],
  });
  assert.deepEqual(model.childKeys('document:frame'), [
    'document:back', 'document:front', 'local:one', 'local:two',
  ]);
  assert.deepEqual(model.displayChildKeys('document:frame'), [
    'local:two', 'local:one', 'document:front', 'document:back',
  ]);
});

test('a newly created document root can move above a legacy local root and persist shared positions', () => {
  const documents = new Map([
    ['frame-1', { id: 'frame-1', pageId: 'page', parentId: 'page', parentPosition: 'idx:00000000' }],
  ]);
  const model = createSceneHierarchyModel({
    pageId: 'page',
    documentById: documents,
    documentChildrenByParent: new Map([['page', ['frame-1']]]),
    rootDocumentIds: ['frame-1'],
    localObjects: [{ id: 'vector-1', pageId: 'page', parentId: 'page' }],
  });
  assert.deepEqual(model.displayChildKeys(), ['local:vector-1', 'document:frame-1']);

  const moved = reparentMixedHierarchyKeys(model, ['document:frame-1'], '', 0);
  assert.deepEqual(moved.displayChildKeys(), ['document:frame-1', 'local:vector-1']);
  assert.equal(moved.entry('local:vector-1').record.parentPosition, 'idx:00000000');
  assert.equal(moved.entry('document:frame-1').record.parentPosition, 'idx:00000001');
});

test('a second document insertion preserves the normalized mixed root display order', () => {
  const firstModel = createSceneHierarchyModel({
    pageId: 'page',
    documentById: new Map([
      ['iphone', { id: 'iphone', pageId: 'page', parentId: 'page' }],
    ]),
    documentChildrenByParent: new Map([['page', ['iphone']]]),
    rootDocumentIds: ['iphone'],
    localObjects: [{ id: 'vector', pageId: 'page', parentId: 'page' }],
  });
  const firstMoved = reparentMixedHierarchyKeys(firstModel, ['document:iphone'], '', 0);
  const secondModel = createSceneHierarchyModel({
    pageId: 'page',
    documentById: new Map([
      ['iphone', firstMoved.entry('document:iphone').record],
      ['macbook', { id: 'macbook', pageId: 'page', parentId: 'page' }],
    ]),
    documentChildrenByParent: new Map([['page', ['macbook', 'iphone']]]),
    rootDocumentIds: ['iphone', 'macbook'],
    localObjects: [firstMoved.entry('local:vector').record],
  });

  assert.deepEqual(secondModel.displayChildKeys(), [
    'document:macbook',
    'document:iphone',
    'local:vector',
  ]);
  const normalized = normalizeMixedHierarchySiblings(secondModel, '');
  assert.deepEqual(normalized.displayChildKeys(), [
    'document:macbook',
    'document:iphone',
    'local:vector',
  ]);
});

test('explicit shared positions allow alternating imported and local siblings', () => {
  const documents = new Map([
    ['frame', { id: 'frame', pageId: 'page', parentId: 'page' }],
    ['doc-a', { id: 'doc-a', parentId: 'frame', parentPosition: 'idx:00000000' }],
    ['doc-b', { id: 'doc-b', parentId: 'frame', parentPosition: 'idx:00000002' }],
  ]);
  const model = createSceneHierarchyModel({
    pageId: 'page', documentById: documents, rootDocumentIds: ['frame'],
    documentChildrenByParent: new Map([['page', ['frame']], ['frame', ['doc-a', 'doc-b']]]),
    localObjects: [
      { id: 'local-a', pageId: 'page', parentId: 'frame', parentOwner: 'document', parentPosition: 'idx:00000001' },
      { id: 'local-b', pageId: 'page', parentId: 'frame', parentOwner: 'document', parentPosition: 'idx:00000003' },
    ],
  });
  assert.deepEqual(model.childKeys('document:frame'), [
    'document:doc-a', 'local:local-a', 'document:doc-b', 'local:local-b',
  ]);
});

test('raw Figma fractional-position strings preserve the decoder-sorted scene order', () => {
  const childOrder = [
    ['bg-1', '!'],
    ['bg-2', '"'],
    ['bg-3', '#'],
    ['bg-4', '$'],
    ['middle', '2'],
    ['bottom', '3'],
    ['top', '57'],
    ['logo', '6'],
    ['vector', '7'],
  ];
  const documents = new Map([
    ['component', { id: 'component', pageId: 'page', parentId: 'page' }],
    ...childOrder.map(([id, parentPosition]) => [
      id,
      { id, pageId: 'page', parentId: 'component', parentPosition },
    ]),
  ]);
  const model = createSceneHierarchyModel({
    pageId: 'page',
    documentById: documents,
    rootDocumentIds: ['component'],
    documentChildrenByParent: new Map([
      ['page', ['component']],
      ['component', childOrder.map(([id]) => id)],
    ]),
  });

  assert.deepEqual(model.childKeys('document:component'), childOrder.map(([id]) => `document:${id}`));
  assert.deepEqual(model.displayChildKeys('document:component'), childOrder
    .map(([id]) => `document:${id}`)
    .reverse());
});

test('explicit parent owner resolves colliding parent ids consistently', () => {
  const documents = new Map([
    ['same', { id: 'same', pageId: 'page', parentId: 'page' }],
  ]);
  const model = createSceneHierarchyModel({
    pageId: 'page', documentById: documents, rootDocumentIds: ['same'],
    documentChildrenByParent: new Map([['page', ['same']]]),
    localObjects: [
      { id: 'same', pageId: 'page' },
      { id: 'doc-child', pageId: 'page', parentId: 'same', parentOwner: 'document' },
      { id: 'local-child', pageId: 'page', parentId: 'same', parentOwner: 'local' },
    ],
  });
  assert.deepEqual(model.childKeys('document:same'), ['local:doc-child']);
  assert.deepEqual(model.childKeys('local:same'), ['local:local-child']);
});

test('document children can resolve under an owner-qualified local parent', () => {
  const documentById = new Map([
    ['doc-child', { id: 'doc-child', pageId: 'page', parentId: 'local-frame', parentOwner: 'local' }],
  ]);
  const model = createSceneHierarchyModel({
    pageId: 'page',
    documentById,
    documentChildrenByParent: new Map([['local-frame', ['doc-child']]]),
    localObjects: [{ id: 'local-frame', pageId: 'page', kind: 'frame' }],
  });

  assert.deepEqual(model.childKeys('local:local-frame'), ['document:doc-child']);
  assert.equal(model.entry('document:doc-child').parentKey, 'local:local-frame');
});

test('active page scope excludes the document root and sibling page branches', () => {
  const documentById = new Map([
    ['document', { id: 'document', type: 'DOCUMENT' }],
    ['page-a', { id: 'page-a', type: 'CANVAS', parentId: 'document' }],
    ['page-b', { id: 'page-b', type: 'CANVAS', parentId: 'document' }],
    ['frame-a', { id: 'frame-a', type: 'FRAME', parentId: 'page-a', pageId: 'page-a' }],
    ['child-a', { id: 'child-a', type: 'RECTANGLE', parentId: 'frame-a', pageId: 'page-a' }],
    ['frame-b', { id: 'frame-b', type: 'FRAME', parentId: 'page-b', pageId: 'page-b' }],
  ]);
  const model = createSceneHierarchyModel({
    pageId: 'page-a',
    documentById,
    documentChildrenByParent: new Map([
      ['', ['document']],
      ['document', ['page-a', 'page-b']],
      ['page-a', ['frame-a']],
      ['frame-a', ['child-a']],
      ['page-b', ['frame-b']],
    ]),
    rootDocumentIds: ['frame-a'],
  });

  assert.deepEqual(model.roots, ['document:frame-a']);
  assert.deepEqual(model.childKeys('document:frame-a'), ['document:child-a']);
  assert.equal(model.entry('document'), null);
  assert.equal(model.entry('document:page-b'), null);
  assert.equal(model.entry('document:frame-b'), null);
});

test('same-parent move accepts the final post-removal slot', () => {
  assert.deepEqual(moveDisplayKey(['A', 'B', 'C'], 'A', 3), ['B', 'C', 'A']);
  assert.deepEqual(moveDisplayKey(['A', 'B', 'C'], 'B', 3), ['A', 'C', 'B']);
});

function mixedHierarchyFixture() {
  const documents = new Map([
    ['frame', { id: 'frame', pageId: 'page', parentId: 'page', type: 'FRAME' }],
    ['doc-back', { id: 'doc-back', pageId: 'page', parentId: 'frame', parentPosition: 'idx:00000000' }],
    ['doc-front', { id: 'doc-front', pageId: 'page', parentId: 'frame', parentPosition: 'idx:00000002' }],
    ['other', { id: 'other', pageId: 'page', parentId: 'page' }],
  ]);
  return createSceneHierarchyModel({
    pageId: 'page',
    documentById: documents,
    documentChildrenByParent: new Map([
      ['page', ['frame', 'other']],
      ['frame', ['doc-back', 'doc-front']],
    ]),
    rootDocumentIds: ['frame', 'other'],
    localObjects: [
      { id: 'local-middle', pageId: 'page', parentId: 'frame', parentOwner: 'document', parentPosition: 'idx:00000001' },
      { id: 'local-container', pageId: 'page', kind: 'frame' },
      { id: 'local-child', pageId: 'page', parentId: 'local-middle', parentOwner: 'local' },
    ],
  });
}

test('mixed sibling normalization writes one contiguous owner-qualified order without mutating input', () => {
  const model = mixedHierarchyFixture();
  const before = model.entry('local:local-middle').record;
  const result = normalizeMixedHierarchySiblings(model, 'document:frame');

  assert.deepEqual(result.childKeys('document:frame'), [
    'document:doc-back',
    'local:local-middle',
    'document:doc-front',
  ]);
  result.childKeys('document:frame').forEach((key, index) => {
    const entry = result.entry(key);
    assert.equal(entry.parentKey, 'document:frame');
    assert.equal(entry.record.parentId, 'frame');
    assert.equal(entry.record.parentPosition, `idx:${String(index).padStart(8, '0')}`);
    assert.equal(entry.record.index, index);
  });
  assert.equal(result.entry('local:local-middle').record.parentOwner, 'document');
  assert.equal(model.entry('local:local-middle').record, before);
  assert.notEqual(result.entry('local:local-middle').record, before);
});

test('mixed reparent accepts display order and updates local parent ownership', () => {
  const model = mixedHierarchyFixture();
  const reordered = reparentMixedHierarchyKey(model, 'document:doc-back', 'document:frame', 0);
  assert.deepEqual(reordered.displayChildKeys('document:frame'), [
    'document:doc-back',
    'document:doc-front',
    'local:local-middle',
  ]);

  const reparented = reparentMixedHierarchyKey(reordered, 'local:local-middle', 'local:local-container', 0);
  assert.deepEqual(reparented.childKeys('local:local-container'), ['local:local-middle']);
  assert.deepEqual(reparented.childKeys('document:frame'), ['document:doc-front', 'document:doc-back']);
  assert.equal(reparented.entry('local:local-middle').parentKey, 'local:local-container');
  assert.equal(reparented.entry('local:local-middle').record.parentId, 'local-container');
  assert.equal(reparented.entry('local:local-middle').record.parentOwner, 'local');
  assert.equal(reparented.entry('local:local-middle').record.parentPosition, 'idx:00000000');
  assert.equal(model.entry('local:local-middle').parentKey, 'document:frame');
});

test('Auto Layout display and drag order preserve structural flow order', () => {
  const documents = new Map([
    ['frame', { id: 'frame', pageId: 'page', parentId: 'page', type: 'FRAME', layoutMode: 'VERTICAL' }],
    ['first', { id: 'first', pageId: 'page', parentId: 'frame', parentPosition: 'idx:00000000' }],
    ['middle', { id: 'middle', pageId: 'page', parentId: 'frame', parentPosition: 'idx:00000001' }],
    ['last', { id: 'last', pageId: 'page', parentId: 'frame', parentPosition: 'idx:00000002' }],
  ]);
  const model = createSceneHierarchyModel({
    pageId: 'page',
    documentById: documents,
    documentChildrenByParent: new Map([
      ['page', ['frame']],
      ['frame', ['first', 'middle', 'last']],
    ]),
    rootDocumentIds: ['frame'],
  });

  assert.deepEqual(model.displayChildKeys('document:frame'), [
    'document:first', 'document:middle', 'document:last',
  ]);
  const moved = reparentMixedHierarchyKey(model, 'document:first', 'document:frame', 3);
  assert.deepEqual(moved.childKeys('document:frame'), [
    'document:middle', 'document:last', 'document:first',
  ]);
  assert.deepEqual(moved.displayChildKeys('document:frame'), [
    'document:middle', 'document:last', 'document:first',
  ]);
});

test('cross-parent reparent converts freeform display order and Auto Layout flow order', () => {
  const documents = new Map([
    ['freeform', { id: 'freeform', pageId: 'page', parentId: 'page', type: 'FRAME' }],
    ['auto', { id: 'auto', pageId: 'page', parentId: 'page', type: 'FRAME', layoutMode: 'HORIZONTAL' }],
    ['free-back', { id: 'free-back', pageId: 'page', parentId: 'freeform', parentPosition: 'idx:00000000' }],
    ['free-front', { id: 'free-front', pageId: 'page', parentId: 'freeform', parentPosition: 'idx:00000001' }],
    ['flow-first', { id: 'flow-first', pageId: 'page', parentId: 'auto', parentPosition: 'idx:00000000' }],
    ['flow-last', { id: 'flow-last', pageId: 'page', parentId: 'auto', parentPosition: 'idx:00000001' }],
  ]);
  const model = createSceneHierarchyModel({
    pageId: 'page',
    documentById: documents,
    documentChildrenByParent: new Map([
      ['page', ['freeform', 'auto']],
      ['freeform', ['free-back', 'free-front']],
      ['auto', ['flow-first', 'flow-last']],
    ]),
    rootDocumentIds: ['freeform', 'auto'],
  });

  const intoAuto = reparentMixedHierarchyKey(
    model,
    'document:free-back',
    'document:auto',
    1,
  );
  assert.deepEqual(intoAuto.displayChildKeys('document:auto'), [
    'document:flow-first', 'document:free-back', 'document:flow-last',
  ]);
  assert.deepEqual(intoAuto.childKeys('document:freeform'), ['document:free-front']);

  const intoFreeform = reparentMixedHierarchyKey(
    intoAuto,
    'document:flow-last',
    'document:freeform',
    0,
  );
  assert.deepEqual(intoFreeform.displayChildKeys('document:freeform'), [
    'document:flow-last', 'document:free-front',
  ]);
  assert.deepEqual(intoFreeform.childKeys('document:freeform'), [
    'document:free-front', 'document:flow-last',
  ]);
});

test('mixed multi-reparent moves selected document and local branches as one display-order block', () => {
  const model = mixedHierarchyFixture();
  const moved = reparentMixedHierarchyKeys(model, [
    'document:doc-back',
    'local:local-middle',
  ], 'local:local-container', 0);

  assert.deepEqual(moved.displayChildKeys('local:local-container'), [
    'local:local-middle',
    'document:doc-back',
  ]);
  assert.deepEqual(moved.childKeys('document:frame'), ['document:doc-front']);
  assert.equal(moved.entry('document:doc-back').record.parentOwner, 'local');
  assert.equal(moved.entry('local:local-middle').record.parentOwner, 'local');
  assert.deepEqual(model.childKeys('local:local-container'), []);
});

test('mixed multi-reparent preserves Auto Layout flow order and removes selected descendants', () => {
  const documents = new Map([
    ['auto', { id: 'auto', pageId: 'page', parentId: 'page', type: 'FRAME', layoutMode: 'VERTICAL' }],
    ['first', { id: 'first', pageId: 'page', parentId: 'auto', parentPosition: 'idx:00000000' }],
    ['group', { id: 'group', pageId: 'page', parentId: 'auto', parentPosition: 'idx:00000001' }],
    ['child', { id: 'child', pageId: 'page', parentId: 'group', parentPosition: 'idx:00000000' }],
    ['last', { id: 'last', pageId: 'page', parentId: 'auto', parentPosition: 'idx:00000002' }],
  ]);
  const model = createSceneHierarchyModel({
    pageId: 'page',
    documentById: documents,
    documentChildrenByParent: new Map([
      ['page', ['auto']],
      ['auto', ['first', 'group', 'last']],
      ['group', ['child']],
    ]),
    rootDocumentIds: ['auto'],
  });
  const moved = reparentMixedHierarchyKeys(model, [
    'document:first',
    'document:group',
    'document:child',
  ], 'document:auto', 3);

  assert.deepEqual(moved.displayChildKeys('document:auto'), [
    'document:last',
    'document:first',
    'document:group',
  ]);
  assert.deepEqual(moved.childKeys('document:group'), ['document:child']);
  assert.equal(moved.entry('document:child').parentKey, 'document:group');
});

test('mixed document and local multi-drag stays in Auto Layout flow order', () => {
  const documents = new Map([
    ['auto', { id: 'auto', pageId: 'page', parentId: 'page', type: 'FRAME', layoutMode: 'HORIZONTAL' }],
    ['first', { id: 'first', pageId: 'page', parentId: 'auto', parentPosition: 'idx:00000000' }],
    ['last', { id: 'last', pageId: 'page', parentId: 'auto', parentPosition: 'idx:00000002' }],
  ]);
  const model = createSceneHierarchyModel({
    pageId: 'page',
    documentById: documents,
    documentChildrenByParent: new Map([
      ['page', ['auto']],
      ['auto', ['first', 'last']],
    ]),
    rootDocumentIds: ['auto'],
    localObjects: [{
      id: 'middle',
      pageId: 'page',
      parentId: 'auto',
      parentOwner: 'document',
      parentPosition: 'idx:00000001',
    }],
  });
  const moved = reparentMixedHierarchyKeys(model, [
    'local:middle',
    'document:first',
  ], 'document:auto', 3);

  assert.deepEqual(moved.displayChildKeys('document:auto'), [
    'document:last',
    'document:first',
    'local:middle',
  ]);
  assert.deepEqual(moved.childKeys('document:auto'), moved.displayChildKeys('document:auto'));
});

test('mixed multi-reparent rejects a target inside any selected branch atomically', () => {
  const model = mixedHierarchyFixture();
  const result = reparentMixedHierarchyKeys(model, [
    'local:local-middle',
    'document:doc-front',
  ], 'local:local-child', 0);

  assert.equal(result.changed, false);
  assert.deepEqual(result.childKeys('document:frame'), model.childKeys('document:frame'));
});

test('mixed reparent rejects descendant cycles without changing the hierarchy', () => {
  const model = mixedHierarchyFixture();
  const result = reparentMixedHierarchyKey(model, 'local:local-middle', 'local:local-child', 0);
  assert.equal(result.changed, false);
  assert.deepEqual(result.childKeys('document:frame'), model.childKeys('document:frame'));
  assert.equal(result.entry('local:local-middle').parentKey, 'document:frame');
});

test('mixed arrange moves one local sibling forward and backward in scene order', () => {
  const model = mixedHierarchyFixture();
  const forward = bringMixedHierarchyForward(model, ['local:local-middle']);
  assert.deepEqual(forward.childKeys('document:frame'), [
    'document:doc-back',
    'document:doc-front',
    'local:local-middle',
  ]);
  assert.deepEqual(forward.displayChildKeys('document:frame'), [
    'local:local-middle',
    'document:doc-front',
    'document:doc-back',
  ]);
  assert.equal(forward.entry('local:local-middle').record.parentPosition, 'idx:00000002');

  const backward = sendMixedHierarchyBackward(model, ['local:local-middle']);
  assert.deepEqual(backward.childKeys('document:frame'), [
    'local:local-middle',
    'document:doc-back',
    'document:doc-front',
  ]);
  assert.equal(backward.entry('local:local-middle').record.parentPosition, 'idx:00000000');
  assert.deepEqual(model.childKeys('document:frame'), [
    'document:doc-back',
    'local:local-middle',
    'document:doc-front',
  ]);
});

test('mixed arrange preserves selected relative order when moving to front or back', () => {
  const model = mixedHierarchyFixture();
  const toFront = bringMixedHierarchyToFront(model, [
    'document:doc-back',
    'local:local-middle',
  ]);
  assert.deepEqual(toFront.childKeys('document:frame'), [
    'document:doc-front',
    'document:doc-back',
    'local:local-middle',
  ]);
  assert.deepEqual(toFront.displayChildKeys('document:frame').filter((key) => (
    key === 'document:doc-back' || key === 'local:local-middle'
  )), ['local:local-middle', 'document:doc-back']);

  const toBack = sendMixedHierarchyToBack(model, [
    'local:local-middle',
    'document:doc-front',
  ]);
  assert.deepEqual(toBack.childKeys('document:frame'), [
    'local:local-middle',
    'document:doc-front',
    'document:doc-back',
  ]);
  assert.deepEqual(toBack.displayChildKeys('document:frame').filter((key) => (
    key === 'local:local-middle' || key === 'document:doc-front'
  )), ['document:doc-front', 'local:local-middle']);
});

test('mixed arrange applies one multi-parent selection atomically', () => {
  const model = mixedHierarchyFixture();
  const result = arrangeMixedHierarchyKeys(model, [
    'document:doc-back',
    'document:frame',
  ], 'bring-to-front');

  assert.deepEqual(result.childKeys('document:frame'), [
    'local:local-middle',
    'document:doc-front',
    'document:doc-back',
  ]);
  assert.deepEqual(result.childKeys(), [
    'document:other',
    'local:local-container',
    'document:frame',
  ]);
  assert.ok(result.changedKeys.includes('document:doc-back'));
  assert.ok(result.changedKeys.includes('document:frame'));
  assert.equal(result.removedKeys.length, 0);
});

test('mixed arrange is a no-op for invalid modes, complete sibling selections, and blocked edges', () => {
  const model = mixedHierarchyFixture();
  const invalid = arrangeMixedHierarchyKeys(model, ['local:local-middle'], 'sideways');
  assert.equal(invalid.changed, false);
  const allSelected = bringMixedHierarchyToFront(model, model.childKeys('document:frame'));
  assert.equal(allSelected.changed, false);
  const alreadyFront = bringMixedHierarchyForward(model, ['document:doc-front']);
  assert.equal(alreadyFront.changed, false);
  const alreadyBack = sendMixedHierarchyBackward(model, ['document:doc-back']);
  assert.equal(alreadyBack.changed, false);
});

test('mixed branch delete removes document and local descendants then normalizes survivors', () => {
  const model = mixedHierarchyFixture();
  const result = deleteMixedHierarchyBranch(model, 'document:frame');

  assert.deepEqual(result.removedKeys, [
    'document:frame',
    'document:doc-back',
    'local:local-middle',
    'local:local-child',
    'document:doc-front',
  ]);
  assert.deepEqual(result.childKeys(), ['document:other', 'local:local-container']);
  assert.equal(result.entry('document:frame'), null);
  assert.equal(result.entry('local:local-child'), null);
  assert.equal(result.entry('document:other').record.parentPosition, 'idx:00000000');
  assert.equal(result.entry('local:local-container').record.parentPosition, 'idx:00000001');
  assert.equal(model.entry('document:frame')?.id, 'frame');
});

test('mixed batch delete removes selected document and local roots atomically', () => {
  const model = mixedHierarchyFixture();
  const result = deleteMixedHierarchyBranches(model, [
    'document:doc-back',
    'local:local-middle',
    'local:local-child',
  ]);

  assert.deepEqual(result.removedKeys, [
    'document:doc-back',
    'local:local-middle',
    'local:local-child',
  ]);
  assert.deepEqual(result.childKeys('document:frame'), ['document:doc-front']);
  assert.equal(result.entry('document:doc-front').record.parentPosition, 'idx:00000000');
  assert.equal(result.removedEntries.get('local:local-child')?.owner, 'local');
  assert.equal(model.entry('local:local-middle')?.id, 'local-middle');
});

test('promoting mixed children preserves their scene slot and reparents both owners', () => {
  const model = mixedHierarchyFixture();
  const result = promoteMixedHierarchyChildren(model, 'document:frame');

  assert.deepEqual(result.childKeys(), [
    'document:doc-back',
    'local:local-middle',
    'document:doc-front',
    'document:other',
    'local:local-container',
  ]);
  assert.deepEqual(result.removedKeys, ['document:frame']);
  assert.equal(result.entry('document:frame'), null);
  assert.equal(result.entry('document:doc-back').record.parentId, 'page');
  assert.equal(result.entry('local:local-middle').record.parentId, 'page');
  assert.equal(result.entry('local:local-middle').record.parentOwner, 'document');
  assert.equal(result.entry('local:local-child').parentKey, 'local:local-middle');
});

test('promoting multiple containers keeps every parent slot and removes all wrappers atomically', () => {
  const documents = new Map([
    ['frame-a', { id: 'frame-a', pageId: 'page', parentId: 'page' }],
    ['a', { id: 'a', pageId: 'page', parentId: 'frame-a' }],
    ['frame-b', { id: 'frame-b', pageId: 'page', parentId: 'page' }],
    ['b', { id: 'b', pageId: 'page', parentId: 'frame-b' }],
  ]);
  const model = createSceneHierarchyModel({
    pageId: 'page',
    documentById: documents,
    documentChildrenByParent: new Map([
      ['page', ['frame-a', 'frame-b']],
      ['frame-a', ['a']],
      ['frame-b', ['b']],
    ]),
    rootDocumentIds: ['frame-a', 'frame-b'],
  });
  const result = promoteMixedHierarchyChildrenKeys(model, [
    'document:frame-a',
    'document:frame-b',
  ]);

  assert.equal(result.changed, true);
  assert.deepEqual(result.childKeys(), ['document:a', 'document:b']);
  assert.deepEqual(result.removedKeys, ['document:frame-a', 'document:frame-b']);
  assert.equal(result.entry('document:a').record.parentId, 'page');
  assert.equal(result.entry('document:b').record.parentId, 'page');
  assert.equal(model.entry('document:frame-a')?.id, 'frame-a');
});

test('promoting nested selected containers removes both levels and preserves descendant order', () => {
  const documents = new Map([
    ['outer', { id: 'outer', pageId: 'page', parentId: 'page' }],
    ['before', { id: 'before', pageId: 'page', parentId: 'outer' }],
    ['inner', { id: 'inner', pageId: 'page', parentId: 'outer' }],
    ['leaf', { id: 'leaf', pageId: 'page', parentId: 'inner' }],
    ['after', { id: 'after', pageId: 'page', parentId: 'outer' }],
  ]);
  const model = createSceneHierarchyModel({
    pageId: 'page',
    documentById: documents,
    documentChildrenByParent: new Map([
      ['page', ['outer']],
      ['outer', ['before', 'inner', 'after']],
      ['inner', ['leaf']],
    ]),
    rootDocumentIds: ['outer'],
  });
  const result = promoteMixedHierarchyChildrenKeys(model, [
    'document:outer',
    'document:inner',
  ]);

  assert.deepEqual(result.childKeys(), ['document:before', 'document:leaf', 'document:after']);
  assert.deepEqual(result.removedKeys, ['document:outer', 'document:inner']);
  assert.equal(result.entry('document:leaf').record.parentId, 'page');
});
