import assert from 'node:assert/strict';
import test from 'node:test';

import {
  pageReorderTargetIndex,
  reorderVisiblePagesInDocumentOrder,
} from './page-reorder.js';

test('visible page reorder preserves hidden page slots', () => {
  const pages = [
    { id: 'page-a' },
    { id: 'page-hidden', visible: false },
    { id: 'page-b' },
    { id: 'page-c' },
  ];
  const result = reorderVisiblePagesInDocumentOrder({
    pages,
    visiblePageIds: ['page-a', 'page-b', 'page-c'],
    pageId: 'page-c',
    targetIndex: 0,
  });

  assert.equal(result.changed, true);
  assert.deepEqual(result.visiblePageIds, ['page-c', 'page-a', 'page-b']);
  assert.deepEqual(result.pages.map((page) => page.id), [
    'page-c',
    'page-hidden',
    'page-a',
    'page-b',
  ]);
});

test('page reorder clamps targets and keeps record identity', () => {
  const pageA = { id: 'page-a' };
  const pageB = { id: 'page-b' };
  const pageC = { id: 'page-c' };
  const result = reorderVisiblePagesInDocumentOrder({
    pages: [pageA, pageB, pageC],
    visiblePageIds: ['page-a', 'page-b', 'page-c'],
    pageId: 'page-a',
    targetIndex: 99,
  });

  assert.deepEqual(result.pages, [pageB, pageC, pageA]);
  assert.equal(result.pages[2], pageA);
  assert.equal(result.targetIndex, 2);
});

test('page reorder is a no-op for the same slot or a hidden source', () => {
  const pages = [{ id: 'page-a' }, { id: 'page-hidden' }, { id: 'page-b' }];

  assert.equal(reorderVisiblePagesInDocumentOrder({
    pages,
    visiblePageIds: ['page-a', 'page-b'],
    pageId: 'page-a',
    targetIndex: 0,
  }).changed, false);
  assert.equal(reorderVisiblePagesInDocumentOrder({
    pages,
    visiblePageIds: ['page-a', 'page-b'],
    pageId: 'page-hidden',
    targetIndex: 1,
  }).changed, false);
});

test('pointer target index is measured against row centers with the source removed', () => {
  const rows = [
    { pageId: 'page-a', top: 0, bottom: 32 },
    { pageId: 'page-b', top: 32, bottom: 64 },
    { pageId: 'page-c', top: 64, bottom: 96 },
  ];

  assert.equal(pageReorderTargetIndex(rows, 'page-a', 40), 0);
  assert.equal(pageReorderTargetIndex(rows, 'page-a', 58), 1);
  assert.equal(pageReorderTargetIndex(rows, 'page-a', 120), 2);
  assert.equal(pageReorderTargetIndex(rows, 'page-b', 4), 0);
});

test('pointer target index fails closed for invalid rows or source ids', () => {
  assert.equal(pageReorderTargetIndex([], 'page-a', 20), -1);
  assert.equal(pageReorderTargetIndex([
    { pageId: 'page-b', top: 0, bottom: 32 },
  ], 'page-a', 20), -1);
  assert.equal(pageReorderTargetIndex([
    { pageId: 'page-a', top: 0, bottom: 32 },
  ], 'page-a', Number.NaN), -1);
});
