import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readTypographyStyleCatalog } from './inspector-typography-styles.js';

import { buildPageStyleCatalogTree } from './page-style-catalog-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const effectsSource = readFileSync(
  new URL('../inspector/effects-section.js', import.meta.url),
  'utf8',
);
const pageStyleSource = readFileSync(new URL('../src/components/organisms/InspectorPageStyles.tsx', import.meta.url), 'utf8');
const pageStyleRowSource = readFileSync(new URL('../src/components/molecules/InspectorPageStyleRow.tsx', import.meta.url), 'utf8');
const layoutGuideSource = readFileSync(
  new URL('./inspector-guides-presentation.js', import.meta.url),
  'utf8',
);

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `${startMarker} must exist`);
  assert.notEqual(end, -1, `${endMarker} must follow ${startMarker}`);
  return source.slice(start, end);
}

function treePathIds(tree, path) {
  let branches = tree;
  let node = null;
  for (const segment of path) {
    node = branches.find((candidate) => candidate.name === segment);
    assert.ok(node, `catalog path segment ${segment} must exist`);
    branches = node.children;
  }
  return node?.style?.id || '';
}

test('Digital Health slash names form recursive page folders without changing style identity', () => {
  const styles = [
    { id: '1:34', styleType: 'TEXT', name: 'Text sm/Medium' },
    { id: '1:1572', styleType: 'FILL', name: 'Label Color/Light/Primary' },
    { id: '1:120', styleType: 'EFFECT', name: 'Shadows/shadow-xs' },
    { id: '1:3', styleType: 'GRID', name: 'Grid' },
  ];
  const tree = buildPageStyleCatalogTree(styles);

  assert.equal(treePathIds(tree, ['Text sm', 'Medium']), '1:34');
  assert.equal(treePathIds(tree, ['Label Color', 'Light', 'Primary']), '1:1572');
  assert.equal(treePathIds(tree, ['Shadows', 'shadow-xs']), '1:120');
  assert.equal(treePathIds(tree, ['Grid']), '1:3');
});

test('renaming a slash path regroups the same style instead of replacing active identity', () => {
  const style = { id: '1:120', styleType: 'EFFECT', name: 'Shadows/shadow-xs' };
  const before = buildPageStyleCatalogTree([style]);
  assert.equal(treePathIds(before, ['Shadows', 'shadow-xs']), style.id);

  style.name = 'Focus rings/shadow-xs';
  const after = buildPageStyleCatalogTree([style]);
  assert.equal(treePathIds(after, ['Focus rings', 'shadow-xs']), style.id);
  assert.equal(after.some((node) => node.name === 'Shadows'), false);

  const renameSource = sourceBetween(
    viewerSource,
    'function renameDocumentStyle(styleId, nextName)',
    'function deleteDocumentStyle(styleId, options = {})',
  );
  assert.match(
    renameSource,
    /const nextStyle = \{ \.\.\.styleNode, name: cleanName \}[\s\S]*syncStyleNodeRecord\(nextStyle\)/,
  );
  assert.match(
    viewerSource,
    /if \(previousNode\.styleType \|\| nextNode\.styleType\) \{\s*return true;\s*\}/,
  );
});

test('page catalog is expandable while apply pickers expose searchable breadcrumb groups', () => {
  assert.match(pageStyleSource, /className="design-page-style-tree" role="tree"[\s\S]*row\.ancestors\.every\(key => expanded\.includes\(key\)\)/);
  assert.match(pageStyleRowSource, /role=\{folder \|\| text \? 'treeitem' : 'button'\}[\s\S]*aria-expanded=\{folder \? expanded : undefined\}/);
  assert.match(pageStyleSource, /toggle=\{\(\) => toggle\(row\.folderKey\)\}/);

  const styles = [
    { id: 'label', name: 'Forms/Labels/Primary', fontSize: 14, lineHeight: 20 },
    { id: 'body', name: 'Text/Body', libraryName: 'Components', fontSize: 16, lineHeight: 24 },
    { id: 'title', name: 'Title', fontSize: 24, lineHeight: 32 },
  ];
  for (const [query, group, name] of [['forms/labels', 'Forms/Labels', 'Primary'],
    ['components', 'Components', 'Body'], ['document', 'Document', 'Title']]) {
    const { rows } = readTypographyStyleCatalog({ styles, query });
    assert.deepEqual(rows.map(row => [row.group, row.name]), [[group, name]]);
  }
  assert.match(
    viewerSource,
    /normalizeStyleCatalogSearch\(style\.name\)\.includes\(styleLibrarySearchQuery\)[\s\S]*styleCatalogPathSegments\(style\.name \|\| 'Color style'\)[\s\S]*nameParts\.slice\(0, -1\)\.join\('\/'\)[\s\S]*styleRefMatchesNode/,
  );
  assert.match(
    effectsSource,
    /const query = searchValue\.trim\(\)\.toLowerCase\(\)[\s\S]*String\(style\?\.name \|\| ''\)\.toLowerCase\(\)\.includes\(query\)[\s\S]*styleRefMatchesNode/,
  );
  assert.match(
    layoutGuideSource,
    /source\.resources\.styles\.values\(\)[\s\S]*styleMatches\(target\.model\.gridStyleRef, style\)/,
  );
});

test('Effect style search commits on input and uses Figma two-step Escape restoration', () => {
  const keydownListener = sourceBetween(
    viewerSource,
    "el.designFlyoutRoot?.addEventListener('keydown', (event) => {",
    "el.designFlyoutRoot?.addEventListener('input', (event) => {",
  );
  const effectKeydown = sourceBetween(
    keydownListener,
    "const effectStyleSearchInput = event.target.closest('[data-design-effect-style-search]');",
    "const searchInput = event.target.closest('[data-design-font-family-search]');",
  );
  assert.match(effectKeydown, /event\.stopPropagation\(\)/);
  assert.match(effectKeydown, /event\.key === 'Escape'/);
  assert.match(
    effectKeydown,
    /String\(effectStyleSearchInput\.value \|\| ''\)[\s\S]*state\.designEffectStyleSearch = ''[\s\S]*renderDesignFlyouts\(\)[\s\S]*data-design-effect-style-search/,
  );
  assert.match(effectKeydown, /closeActiveEffectStyleMenuAndRestoreFocus\(\)/);
  assert.doesNotMatch(effectKeydown, /state\.designEffectStyleSearch = nextValue/);

  const inputListener = sourceBetween(
    viewerSource,
    "el.designFlyoutRoot?.addEventListener('input', (event) => {",
    "el.designFlyoutRoot?.addEventListener('keydown', (event) => {",
  );
  const effectInput = sourceBetween(
    inputListener,
    "const effectStyleSearchInput = event.target.closest('[data-design-effect-style-search]');",
    "const colorPickerInput = event.target.closest('[data-color-picker-field]');",
  );
  assert.match(
    effectInput,
    /const nextValue = effectStyleSearchInput\.value[\s\S]*state\.designEffectStyleSearch = nextValue[\s\S]*renderDesignFlyouts\(\)/,
  );
  assert.match(effectInput, /nextInput\.focus\(\)[\s\S]*nextInput\.setSelectionRange\(selectionStart, selectionEnd\)/);

  const closeHelper = sourceBetween(
    viewerSource,
    'function closeActiveEffectStyleMenuAndRestoreFocus()',
    'function closeActiveTextVariableMenuAndRestoreFocus()',
  );
  assert.match(closeHelper, /data-design-menu-trigger="effects-apply-styles"/);
  assert.match(closeHelper, /state\.activeDesignMenu = null/);
  assert.match(closeHelper, /aria-expanded', 'false'/);
  assert.match(closeHelper, /requestAnimationFrame[\s\S]*focus\?\.\(\{ preventScroll: true \}\)/);
});
