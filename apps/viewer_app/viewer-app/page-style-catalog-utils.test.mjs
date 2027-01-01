import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { readStyleCatalog } from './style-catalog-test-support.mjs';

import {
  buildPageStyleCatalogTree,
  pageStyleCatalogEntries,
  pageStyleCatalogFolderKey,
  styleCatalogIdentityEntries,
  textStyleCatalogMetric,
} from './page-style-catalog-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

test('decoded iOS Page catalog excludes retained resources without changing linked-style admission', { skip: !hasFixture(new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const manifest = JSON.parse(readFileSync(new URL(
    '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
    import.meta.url,
  ), 'utf8'));
  const { localStyleNodes: localStyles, documentStyleRows: pageRows } = readStyleCatalog(viewerSource, manifest.nodes);
  const expectedRoots = {
    TEXT: ['Caption2', 'Caption1', 'Footnote', 'Subheadline', 'Callout', 'Body', 'Headline', 'Title3', 'Title2', 'Title1', 'LargeTitle', 'Helper'],
    FILL: ['Default', 'Accessible', 'System Background', 'Label Color', 'Separator Color', 'Fill Color'],
    EFFECT: ['[Helper] Frame Shadow'],
    GRID: ['iOS Safe Area'],
  };
  const expectedExcludedCounts = { TEXT: 8, FILL: 8, EFFECT: 1, GRID: 2 };
  for (const [kind, names] of Object.entries(expectedRoots)) {
    const source = localStyles(kind);
    const before = source.slice();
    const catalog = pageStyleCatalogEntries(source);
    assert.deepEqual(pageRows(kind), catalog);
    assert.deepEqual(buildPageStyleCatalogTree(catalog).map((row) => row.name), names);
    assert.equal(source.length - catalog.length, expectedExcludedCounts[kind]);
    assert.deepEqual(source, before);
    assert.ok(catalog.every((style) => source.includes(style)));
  }
  assert.ok(localStyles('TEXT').some((style) => style.id === '1713:16143'));
  assert.ok(localStyles('FILL').some((style) => style.id === '1343:17080'));
});

test('Digital Health legacy catalogs retain all 82 decoded hidden style resources', { skip: !hasFixture(new URL('../../converter_app/jobs/66d7f05697944d5093fcd425586f3f37/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const manifest = JSON.parse(readFileSync(new URL(
    '../../converter_app/jobs/66d7f05697944d5093fcd425586f3f37/manifest.json',
    import.meta.url,
  ), 'utf8'));
  const styles = manifest.nodes.filter((node) => node.styleType);
  assert.equal(styles.length, 82);
  assert.equal(styles.some((style) => style.isPublishable === true && style.sortPosition), false);
  assert.deepEqual(pageStyleCatalogEntries(styles), styles);
  for (const id of ['1:3', '1:34', '1:120', '1:1559']) {
    const style = styles.find((entry) => entry.id === id);
    assert.equal(style.visible, false);
    assert.equal(style.locked, true);
    assert.equal(style.isPublishable, false);
    assert.ok(pageStyleCatalogEntries(styles).includes(style));
  }
});

test('catalog admission is family-scoped and preserves local, ordered, or incomplete identities', () => {
  const resource = {
    id: 'resource', name: 'Legacy', styleType: 'TEXT',
    isPublishable: false, visible: false, locked: true,
    key: 'resource-key', version: '1:1',
  };
  const ordered = {
    id: 'catalog', name: 'Published', styleType: 'TEXT',
    isPublishable: true, sortPosition: 'a',
  };
  assert.deepEqual(pageStyleCatalogEntries([resource, { ...ordered, styleType: 'FILL' }]), [
    resource, { ...ordered, styleType: 'FILL' },
  ]);
  const retained = [
    { ...resource, id: 'visible', visible: true },
    { ...resource, id: 'unlocked', locked: false },
    { ...resource, id: 'ordered-private', sortPosition: 'b' },
    { ...resource, id: 'no-key', key: null },
    { ...resource, id: 'no-version', version: null },
    { id: 'local-style-text-1', name: 'Created', styleType: 'TEXT' },
  ];
  assert.deepEqual(pageStyleCatalogEntries([resource, ordered, ...retained]), [ordered, ...retained]);
  assert.deepEqual(pageStyleCatalogEntries([resource, { ...ordered, isSoftDeleted: true }]), [
    resource, { ...ordered, isSoftDeleted: true },
  ]);
  assert.deepEqual(pageStyleCatalogEntries([resource, { ...ordered, sourceLibraryKey: 'external' }]), [
    resource, { ...ordered, sourceLibraryKey: 'external' },
  ]);
});

test('page style catalogs preserve manifest order and every iOS 16 top-level family', () => {
  const styles = [
    { id: 'caption2-regular', name: 'Caption2/Regular' },
    { id: 'caption1-regular', name: 'Caption1 / Regular' },
    { id: 'caption2-medium', name: 'Caption2/Medium' },
    { id: 'caption2-bold', name: 'Caption2/Bold' },
    { id: 'helper-header', name: 'Helper/Header/Large' },
  ];

  const tree = buildPageStyleCatalogTree(styles);
  assert.deepEqual(tree.map((row) => row.name), ['Caption2', 'Caption1', 'Helper']);
  assert.deepEqual(tree[0].children.map((row) => row.name), ['Regular', 'Medium', 'Bold']);
  assert.equal(tree[0].children[0].style.id, 'caption2-regular');
  assert.equal(tree[2].children[0].children[0].style.id, 'helper-header');
});

test('standalone styles remain leaves while slash paths become expandable folders', () => {
  const tree = buildPageStyleCatalogTree([
    { id: 'gradient', name: 'Gradient' },
    { id: 'default-light', name: 'Default/SystemBlue/Light' },
    { id: 'default-dark', name: 'Default/SystemBlue/Dark' },
    { id: 'safe-area', name: 'iOS Safe Area' },
  ]);

  assert.equal(tree[0].style.id, 'gradient');
  assert.equal(tree[0].children.length, 0);
  assert.equal(tree[1].children[0].name, 'SystemBlue');
  assert.deepEqual(tree[1].children[0].children.map((row) => row.name), ['Light', 'Dark']);
  assert.equal(tree[2].style.id, 'safe-area');
});

test('duplicate names preserve every style identity and expose stable catalog disambiguation', () => {
  const styles = [
    { id: '201:1849', name: 'Black', key: 'black', version: '5524:0' },
    { id: '1535:2706', name: 'Black', key: 'black', version: '5524:0@S2_DEDUPE_1535:2706' },
  ];
  const identities = styleCatalogIdentityEntries(styles);
  assert.deepEqual(
    identities.map(({ identityMeta, accessibleName }) => ({ identityMeta, accessibleName })),
    [
      { identityMeta: '1/2', accessibleName: 'Black, style 1 of 2' },
      { identityMeta: '2/2', accessibleName: 'Black, style 2 of 2' },
    ],
  );

  const tree = buildPageStyleCatalogTree(styles);
  assert.deepEqual(tree.map((row) => row.style.id), ['201:1849', '1535:2706']);
  assert.deepEqual(tree.map((row) => row.identity.identityMeta), ['1/2', '2/2']);
});

test('folder identity and text metrics are stable across rerenders', () => {
  assert.equal(pageStyleCatalogFolderKey('TEXT', ['Caption2']), 'text:caption2');
  assert.equal(pageStyleCatalogFolderKey('FILL', ['System Background', 'Dark Base']), 'fill:system background/dark base');
  assert.equal(textStyleCatalogMetric({ fontSize: 11, lineHeight: 13 }), '11/13');
  assert.equal(textStyleCatalogMetric({ fontSize: 11.5, lineHeight: 13.25 }), '11.5/13.25');
  assert.equal(textStyleCatalogMetric({ fontSize: 11 }), '');
});

test('text style catalog displays authored Auto and percent units without changing resolved metrics', { skip: !hasFixture(new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const manifest = JSON.parse(readFileSync(new URL(
    '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
    import.meta.url,
  ), 'utf8'));
  const nodes = new Map(manifest.nodes.map((node) => [node.id, node]));
  for (const [id, size, resolved, expected] of [
    ['5:1833', 40, 48, '40/Auto'],
    ['5:1834', 24, 29, '24/Auto'],
  ]) {
    const style = nodes.get(id);
    assert.equal(style.fontSize, size);
    assert.equal(style.lineHeightUnit, 'AUTO');
    assert.equal(style.lineHeight, resolved);
    const before = structuredClone(style);
    assert.equal(textStyleCatalogMetric(style), expected);
    assert.deepEqual(style, before);
  }
  assert.equal(textStyleCatalogMetric(nodes.get('5:1835')), '14/24');
  assert.equal(textStyleCatalogMetric(nodes.get('5:1836')), '18/24');
  assert.equal(textStyleCatalogMetric({ fontSize: 16, lineHeightUnit: 'AUTO' }), '16/Auto');
  assert.equal(textStyleCatalogMetric({ fontSize: 16, lineHeight: 150, lineHeightUnit: 'PERCENT' }), '16/150%');
  assert.equal(textStyleCatalogMetric({ fontSize: 16, lineHeight: 24, lineHeightPercent: 125, lineHeightUnit: 'PERCENT' }), '16/125%');
  assert.equal(textStyleCatalogMetric({ fontSize: 16, lineHeight: 24, lineHeightUnit: 'PIXELS' }), '16/24');
});

test('the active Page inspector owns manifest-driven trees and pointer plus keyboard toggles', async () => {
  const { outputFiles } = await build({
    stdin: { resolveDir: fileURLToPath(new URL('../', import.meta.url)), contents: `
      export { createElement } from 'react';
      export { renderToStaticMarkup } from 'react-dom/server';
      export { InspectorPageStyles } from './src/components/organisms/InspectorPageStyles';
      export { InspectorPageStyleRow } from './src/components/molecules/InspectorPageStyleRow';
      export { InspectorPageStyleIcon } from './src/components/atoms/InspectorPageStyleIcon';
    ` },
    bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
    banner: { js: `import {createRequire} from 'node:module'; const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
  });
  const ui = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
  const families = { text: 'TEXT', color: 'FILL', effect: 'EFFECT', grid: 'GRID' };
  const nodes = Object.values(families).map(styleType => ({
    id: `style-${styleType}`, styleType, name: 'Common/Primary', fontSize: 14, lineHeight: 20,
  }));
  const { groups } = readStyleCatalog(viewerSource, nodes).readPageStyleCatalogSource();
  const expanded = new Set();
  const toggle = key => expanded.has(key) ? expanded.delete(key) : expanded.add(key);
  const render = () => ui.renderToStaticMarkup(ui.createElement(ui.InspectorPageStyles, {
    groups, expanded: [...expanded], selected: '', renaming: '', editable: true, toggle,
  }));
  assert.deepEqual(groups.map(group => group.kind), Object.keys(families));
  for (const { kind, rows } of groups) {
    const [folder, leaf] = rows;
    assert.equal(folder.folderKey, pageStyleCatalogFolderKey(kind, ['Common']));
    assert.deepEqual(leaf.ancestors, [folder.folderKey]);
    assert.equal(leaf.id, `style-${families[kind]}`);
    assert.equal(leaf.meta, kind === 'text' ? '14/20' : '');
    const leafSelector = `data-design-page-style-row="${leaf.id}"`;
    assert.equal(render().includes(leafSelector), false);
    const props = { row: folder, toggle: () => toggle(folder.folderKey) };
    const icon = ui.InspectorPageStyleIcon({ ...props, expanded: false });
    assert.equal(icon.props['data-design-page-style-toggle'], folder.folderKey);
    icon.props.onClick({ stopPropagation() {} });
    assert.equal(render().includes(leafSelector), true);
    for (const [key, visible] of [['Enter', false], [' ', true]]) {
      const row = ui.InspectorPageStyleRow({ ...props, expanded: expanded.has(folder.folderKey) });
      assert.equal(row.props['aria-expanded'], !visible);
      const target = {};
      row.props.onKeyDown({ key, target, currentTarget: target, nativeEvent: {}, preventDefault() {}, stopPropagation() {} });
      assert.equal(render().includes(leafSelector), visible);
    }
    assert.equal(expanded.size, 1);
    expanded.clear();
  }
});
