import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isFigmaPageDivider,
  normalizedPageOrderName,
  shouldUseVariablesPreviewPageOrder,
  sortPagesLikeFigma,
} from './page-order.js';

function variablesPreviewPages() {
  return [
    { id: 'unknown:1', name: 'Unknown one' },
    { id: 'work', name: 'work with me + more designs' },
    { id: 'components', name: 'components -------------' },
    { id: 'colors', name: '🎨 Colors' },
    { id: 'cover', name: 'Cover' },
    { id: 'unknown:2', name: 'Unknown two' },
    { id: 'complete', name: 'Get Complete Design System' },
    { id: 'variables', name: 'variables -------------' },
  ];
}

test('normalizes page names without removing meaningful symbols', () => {
  assert.equal(normalizedPageOrderName({ name: '  🎨   CoLoRs  ' }), '🎨 colors');
  assert.equal(normalizedPageOrderName(null), '');
});

test('recognizes only the exact decoded iOS page divider name', () => {
  assert.equal(isFigmaPageDivider({ name: '---' }), true);
  assert.equal(isFigmaPageDivider({ name: '  ---  ' }), true);
  assert.equal(isFigmaPageDivider({ name: '--' }), false);
  assert.equal(isFigmaPageDivider({ name: 'Components ---' }), false);
  assert.equal(isFigmaPageDivider(null), false);
});

test('detects only the variables preview document signature', () => {
  const pages = variablesPreviewPages();

  assert.equal(shouldUseVariablesPreviewPageOrder(pages), true);
  assert.equal(shouldUseVariablesPreviewPageOrder(pages.slice(0, 7)), false);
  assert.equal(
    shouldUseVariablesPreviewPageOrder(pages.map((page) => (
      page.id === 'components' ? { ...page, name: 'Components' } : page
    ))),
    false,
  );
});

test('returns the original array when the special ordering does not apply', () => {
  const pages = [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }];
  const sorted = sortPagesLikeFigma(pages);

  assert.equal(sorted, pages);
  assert.deepEqual(sorted.map((page) => page.id), ['one', 'two']);
});

test('sorts imported pages by their decoded Figma sibling positions', () => {
  const pages = [
    { id: 'kit', name: '🚧 Kit Components', parentPosition: "~'C" },
    { id: 'components', name: '🧱 Components', parentPosition: '~ j' },
    { id: 'support', name: '🙏 Support This Project', parentPosition: '~ C' },
    { id: 'divider-1', name: '---', parentPosition: '~ f' },
    { id: 'templates', name: '📱 Templates', parentPosition: '~ k' },
    { id: 'colors', name: '🎨 Colors & Typography', parentPosition: '~ i' },
    { id: 'thumbnail', name: '🖼 File Thumbnail', parentPosition: '~ 1' },
    { id: 'divider-3', name: '---', parentPosition: '~%O' },
    { id: 'demos', name: '👋 Demos & Definitions', parentPosition: '~ l' },
    { id: 'divider-2', name: '---', parentPosition: '~ kO' },
    { id: 'faq', name: '💭 FAQ', parentPosition: '~ m' },
  ];

  assert.deepEqual(sortPagesLikeFigma(pages).map((page) => page.id), [
    'thumbnail',
    'support',
    'divider-1',
    'colors',
    'components',
    'templates',
    'divider-2',
    'demos',
    'faq',
    'divider-3',
    'kit',
  ]);
});

test('complete realtime order overrides stale decoded sibling positions', () => {
  const pages = [
    {
      id: 'first',
      name: 'First',
      parentPosition: 'a',
      sort_index: 0,
    },
    {
      id: 'target',
      name: 'Target',
      parentPosition: 'b',
      sort_index: 2,
    },
    {
      id: 'third',
      name: 'Third',
      parentPosition: 'c',
      sort_index: 1,
    },
    {
      id: 'local-page-4',
      name: 'Local',
      insertAfterPageId: 'third',
    },
  ];

  assert.deepEqual(sortPagesLikeFigma(pages).map((page) => page.id), [
    'first',
    'third',
    'local-page-4',
    'target',
  ]);
});

test('complete realtime order owns imported and locally created pages together', () => {
  const pages = [
    {
      id: 'page-a',
      name: 'A',
      parentPosition: 'a',
      sort_index: 2,
    },
    {
      id: 'local-page-b',
      name: 'B',
      insertAfterPageId: 'page-a',
      sort_index: 0,
    },
    {
      id: 'page-c',
      name: 'C',
      parentPosition: 'c',
      sort_index: 1,
    },
  ];

  assert.deepEqual(
    sortPagesLikeFigma(pages).map((page) => page.id),
    ['local-page-b', 'page-c', 'page-a'],
  );
});

test('sorts known pages and keeps unknown pages stable without mutating the input', () => {
  const pages = variablesPreviewPages();
  const originalIds = pages.map((page) => page.id);
  const sorted = sortPagesLikeFigma(pages);

  assert.notEqual(sorted, pages);
  assert.deepEqual(pages.map((page) => page.id), originalIds);
  assert.deepEqual(sorted.map((page) => page.id), [
    'cover',
    'complete',
    'variables',
    'colors',
    'components',
    'work',
    'unknown:1',
    'unknown:2',
  ]);
});

test('keeps locally created pages immediately after their live Figma anchor', () => {
  const pages = variablesPreviewPages();
  pages.push({
    id: 'local-page-21',
    name: 'Page 21',
    insertAfterPageId: 'cover',
  });
  pages.push({
    id: 'local-page-22',
    name: 'Page 22',
    insertAfterPageId: 'local-page-21',
  });

  assert.deepEqual(sortPagesLikeFigma(pages).map((page) => page.id), [
    'cover',
    'local-page-21',
    'local-page-22',
    'complete',
    'variables',
    'colors',
    'components',
    'work',
    'unknown:1',
    'unknown:2',
  ]);
});

test('migrates legacy local pages from append-only order after the first preview page', () => {
  const pages = variablesPreviewPages();
  pages.push({ id: 'local-page-21', name: 'Page 21' });
  pages.push({ id: 'local-page-22', name: 'Page 22' });

  assert.deepEqual(sortPagesLikeFigma(pages).map((page) => page.id), [
    'cover',
    'local-page-21',
    'local-page-22',
    'complete',
    'variables',
    'colors',
    'components',
    'work',
    'unknown:1',
    'unknown:2',
  ]);
});
