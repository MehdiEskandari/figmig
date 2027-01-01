import assert from 'node:assert/strict';
import test from 'node:test';

import {
  resolveActiveVariableModes,
  resolveInheritedVariableModes,
} from './variable-mode-resolution.js';

test('resolves page, source, instance ancestry, and virtual leaf modes in Figma ownership order', () => {
  const page = {
    id: 'page',
    variableModeBySet: [
      { setId: 'theme', modeId: 'page-light' },
      { setId: 'density', modeId: 'page-comfortable' },
    ],
  };
  const nodes = [
    { id: 'component-root', pageId: 'library', variableModeBySet: [{ setId: 'theme', modeId: 'component-light' }] },
    { id: 'component-child', parentId: 'component-root', pageId: 'library', variableModeBySet: [{ setId: 'language', modeId: 'english' }] },
    { id: 'frame', pageId: 'page', variableModeBySet: [{ setId: 'density', modeId: 'compact' }] },
    { id: 'instance', parentId: 'frame', pageId: 'page', variableModeBySet: [{ setId: 'theme', modeId: 'instance-dark' }] },
  ];
  const virtualLeaf = {
    id: 'instance::component-child',
    pageId: 'page',
    originInstanceId: 'instance',
    sourceNodeId: 'component-child',
    variableModeBySet: [{ setId: 'language', modeId: 'portuguese' }],
  };
  const modes = resolveActiveVariableModes(virtualLeaf, {
    nodeById: new Map(nodes.map((node) => [node.id, node])),
    pageById: new Map([[page.id, page]]),
  });

  assert.deepEqual(Object.fromEntries(modes), {
    theme: 'instance-dark',
    density: 'compact',
    language: 'portuguese',
  });
});

test('treats DEFAULT and INHERIT as absence markers instead of corrupting inherited modes', () => {
  const page = {
    id: 'page',
    variableModeBySet: [{ setId: 'theme', modeId: 'dark' }],
  };
  const parent = {
    id: 'parent',
    pageId: 'page',
    variableModeBySet: [
      { setId: 'theme', modeId: 'INHERIT' },
      { setId: 'density', modeId: 'DEFAULT' },
    ],
  };
  const child = { id: 'child', parentId: 'parent', pageId: 'page' };
  const modes = resolveActiveVariableModes(child, {
    nodeById: new Map([[parent.id, parent], [child.id, child]]),
    pageById: new Map([[page.id, page]]),
  });

  assert.deepEqual(Object.fromEntries(modes), { theme: 'dark' });
});

test('terminates malformed ancestry cycles while preserving the nearest explicit mode', () => {
  const a = { id: 'a', parentId: 'b', pageId: 'page', variableModeBySet: [{ setId: 'theme', modeId: 'a-mode' }] };
  const b = { id: 'b', parentId: 'a', pageId: 'page', variableModeBySet: [{ setId: 'theme', modeId: 'b-mode' }] };
  const modes = resolveActiveVariableModes(a, {
    nodeById: new Map([[a.id, a], [b.id, b]]),
    pageById: new Map(),
  });

  assert.equal(modes.get('theme'), 'a-mode');
});

test('Auto excludes the selected override while retaining page and nearest ancestor ownership', () => {
  const page = { id: 'page', variableModeBySet: [{ setId: 'language', modeId: 'english' }] };
  const parent = {
    id: 'parent',
    pageId: 'page',
    variableModeBySet: [{ setId: 'language', modeId: 'portuguese' }],
  };
  const child = {
    id: 'child',
    parentId: 'parent',
    pageId: 'page',
    variableModeBySet: [{ setId: 'language', modeId: 'english' }],
  };
  const inherited = resolveInheritedVariableModes(child, {
    nodeById: new Map([[parent.id, parent], [child.id, child]]),
    pageById: new Map([[page.id, page]]),
  });

  assert.deepEqual(Object.fromEntries(inherited), { language: 'portuguese' });
});

test('Auto for a virtual leaf still inherits its source and placed-instance lineages', () => {
  const source = { id: 'source', variableModeBySet: [{ setId: 'language', modeId: 'english' }] };
  const frame = { id: 'frame', pageId: 'page', variableModeBySet: [{ setId: 'density', modeId: 'compact' }] };
  const instance = { id: 'instance', parentId: 'frame', pageId: 'page', variableModeBySet: [{ setId: 'theme', modeId: 'dark' }] };
  const leaf = {
    id: 'instance::source',
    originInstanceId: 'instance',
    sourceNodeId: 'source',
    pageId: 'page',
    variableModeBySet: [{ setId: 'language', modeId: 'portuguese' }],
  };
  const inherited = resolveInheritedVariableModes(leaf, {
    nodeById: new Map([[source.id, source], [frame.id, frame], [instance.id, instance]]),
    pageById: new Map(),
  });

  assert.deepEqual(Object.fromEntries(inherited), {
    language: 'english',
    density: 'compact',
    theme: 'dark',
  });
});
