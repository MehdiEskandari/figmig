import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { projectPrototypeFixture, prototypeNativeOptions, renderPrototypeSnapshot } from './prototype-react-render-test-support.mjs';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/710004ee52034c4a88aa436b7d1574f0/manifest.json', import.meta.url),
  'utf8',
));
const page = manifest.pages.find((entry) => entry.id === '2:336');
const parent = manifest.nodes.find((entry) => entry.id === '2:352');
const child = manifest.nodes.find((entry) => entry.id === '2:366');

function renderPrototypePanelNode(node, { scrollMenu = null } = {}) {
  const snapshot = projectPrototypeFixture({ page, node, nodes: manifest.nodes });
  return renderPrototypeSnapshot(snapshot, { menu: scrollMenu });
}

function scrollDirectionSetter({ nodes, canOwnOverflow, mutations }) {
  const source = viewerFunctionSource(viewerSource, 'setPrototypeScrollDirection');
  return Function(
    'nodeById',
    'PROTOTYPE_SCROLL_DIRECTION_OPTIONS',
    'prototypeNodeCanOwnOverflow',
    'mutatePrototypeScrollField',
    `"use strict"; ${source}; return setPrototypeScrollDirection;`,
  )(
    new Map(nodes.map((node) => [node.id, node])),
    prototypeNativeOptions.PROTOTYPE_SCROLL_DIRECTION_OPTIONS,
    canOwnOverflow,
    (...args) => {
      mutations.push(args);
      return true;
    },
  );
}

test('Scrolling Nav Swap fixture retains the exact sticky child and parent ownership', () => {
  assert.deepEqual({
    page: { id: page.id, name: page.name },
    parent: {
      id: parent.id,
      parentId: parent.parentId,
      type: parent.type,
      name: parent.name,
      childCount: parent.childCount,
    },
    child: {
      id: child.id,
      parentId: child.parentId,
      pageId: child.pageId,
      type: child.type,
      name: child.name,
      scrollBehavior: child.scrollBehavior,
      scrollDirection: child.scrollDirection,
      childCount: child.childCount,
    },
  }, {
    page: { id: '2:336', name: 'Prototype' },
    parent: {
      id: '2:352',
      parentId: '2:336',
      type: 'FRAME',
      name: 'Desktop/2',
      childCount: 4,
    },
    child: {
      id: '2:366',
      parentId: '2:352',
      pageId: '2:336',
      type: 'INSTANCE',
      name: 'Nav',
      scrollBehavior: 'STICKY_SCROLLS',
      scrollDirection: undefined,
      childCount: 0,
    },
  });
});

test('sticky child publishes a disabled No scrolling row without menu or action ownership', () => {
  const markup = renderPrototypePanelNode(child, {
    scrollMenu: 'overflow',
  });
  const overflowButton = markup.match(/<button[^>]*aria-label="Overflow"[^>]*>/)?.[0] || '';

  assert.match(markup, /Sticky \(stop at top edge\)/);
  assert.match(markup, /<span>Overflow<\/span>/);
  assert.match(markup, /No scrolling/);
  assert.match(overflowButton, /aria-disabled="true"/);
  assert.match(overflowButton, /\sdisabled/);
  assert.doesNotMatch(overflowButton, /data-prototype-scroll-menu/);
  assert.doesNotMatch(overflowButton, /aria-haspopup/);
  assert.doesNotMatch(markup, /id="prototype-scroll-overflow-options"/);
});

test('overflow owner retains its enabled row and menu action', () => {
  const markup = renderPrototypePanelNode(parent, {
    scrollMenu: 'overflow',
  });
  const overflowButton = markup.match(/<button[^>]*aria-label="Overflow"[^>]*>/)?.[0] || '';

  assert.match(markup, /No scrolling/);
  assert.match(overflowButton, /data-prototype-scroll-menu="overflow"/);
  assert.match(overflowButton, /aria-haspopup="listbox"/);
  assert.match(overflowButton, /aria-expanded="true"/);
  assert.doesNotMatch(overflowButton, /\sdisabled/);
  assert.match(markup, /id="prototype-scroll-overflow-options"/);
});

test('disabled child cannot mutate overflow and reload preserves its authored state', () => {
  const canOwnOverflow = (node) => projectPrototypeFixture({ page, node, nodes: manifest.nodes }).node.overflowEnabled;
  const mutations = [];
  const setDirection = scrollDirectionSetter({
    nodes: [parent, child],
    canOwnOverflow,
    mutations,
  });
  const childBefore = structuredClone(child);

  assert.equal(setDirection(child.id, 'NONE'), false);
  assert.equal(mutations.length, 0);
  assert.deepEqual(child, childBefore);

  const reloadedChild = JSON.parse(JSON.stringify(child));
  const markup = renderPrototypePanelNode(reloadedChild);
  assert.match(markup, /Sticky \(stop at top edge\)/);
  assert.match(markup, /No scrolling/);
  assert.deepEqual(reloadedChild, JSON.parse(JSON.stringify(childBefore)));

  assert.equal(setDirection(parent.id, 'NONE'), true);
  assert.deepEqual(mutations, [[
    parent.id,
    'change prototype overflow',
    'scrollDirection',
    'NONE',
    null,
  ]]);
});
