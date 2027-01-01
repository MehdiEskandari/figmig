import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  buildPageStyleCatalogTree,
  styleCatalogIdentityEntries,
} from './page-style-catalog-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const videosManifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

const baseStyleId = '201:1849';
const dedupedStyleId = '1535:2706';
const baseStyle = videosManifest.nodes.find((node) => node.id === baseStyleId);
const dedupedStyle = videosManifest.nodes.find((node) => node.id === dedupedStyleId);

test('Videos preserves two same-name style identities with independently linked fill and stroke consumers', () => {
  assert.ok(baseStyle);
  assert.ok(dedupedStyle);
  assert.equal(baseStyle.name, 'Black');
  assert.equal(dedupedStyle.name, 'Black');
  assert.equal(baseStyle.key, dedupedStyle.key);
  assert.equal(baseStyle.version, '5524:0');
  assert.equal(dedupedStyle.version, '5524:0@S2_DEDUPE_1535:2706');

  const baseIdentity = `${baseStyle.key}@${baseStyle.version}`;
  const dedupedIdentity = `${dedupedStyle.key}@${dedupedStyle.version}`;
  const fillConsumers = videosManifest.nodes.filter(
    (node) => node.fillStyleRef?.assetId === baseIdentity,
  );
  const strokeConsumers = videosManifest.nodes.filter(
    (node) => node.strokeStyleRef?.assetId === dedupedIdentity,
  );
  assert.equal(fillConsumers.length, 13);
  assert.equal(strokeConsumers.length, 6);
  assert.ok(strokeConsumers.some((node) => node.id === '2247:2255'));
});

test('Page catalog retains both identities instead of collapsing them by name', () => {
  const identities = styleCatalogIdentityEntries([baseStyle, dedupedStyle]);
  assert.deepEqual(
    identities.map((entry) => entry.accessibleName),
    ['Black, style 1 of 2', 'Black, style 2 of 2'],
  );

  const tree = buildPageStyleCatalogTree([baseStyle, dedupedStyle]);
  assert.deepEqual(tree.map((row) => row.style.id), [baseStyleId, dedupedStyleId]);
  assert.deepEqual(tree.map((row) => row.identity.identityMeta), ['1/2', '2/2']);

  const pageRowsSource = functionSource('documentStyleRows', 'designPageTextStyleGroupRows');
  assert.doesNotMatch(pageRowsSource, /seen|toLowerCase\(\)/);
  assert.match(pageRowsSource, /return !!name/);
  assert.match(
    viewerSource,
    /row\.identityMeta \? ` aria-label="\$\{escapeHtml\(row\.accessibleName\)\}"/,
  );
});

test('Paint picker gives both keyboard targets unique visible and accessible names without changing identity dispatch', () => {
  const pickerSource = functionSource('designFillColorPickerMarkup', 'designEffectColorPickerMarkup');
  assert.match(
    pickerSource,
    /styleCatalogIdentityEntries\(fillStyles\)\.map\(\(identity\) =>/,
  );
  assert.match(
    pickerSource,
    /aria-label="\$\{escapeHtml\(entry\.accessibleName \|\| entry\.leaf\)\}"/,
  );
  assert.match(
    pickerSource,
    /entry\.identityMeta \? ` · \$\{escapeHtml\(entry\.identityMeta\)\}`/,
  );
  assert.match(
    pickerSource,
    /data-design-menu-option="true" data-design-action="apply-document-style" data-design-value="\$\{escapeHtml\(style\.id\)\}"/,
  );

  const matchSource = functionSource('styleRefMatchesNode', 'nextDocumentStyleName');
  const styleRefMatchesNode = new Function(
    'styleRefLookupKey',
    `${matchSource}; return styleRefMatchesNode;`,
  )((ref) => ref?.assetId || ref?.nodeId || '');
  assert.equal(
    styleRefMatchesNode(
      { assetId: `${baseStyle.key}@${baseStyle.version}` },
      baseStyle,
    ),
    true,
  );
  assert.equal(
    styleRefMatchesNode(
      { assetId: `${baseStyle.key}@${baseStyle.version}` },
      dedupedStyle,
    ),
    false,
  );
  assert.equal(
    styleRefMatchesNode(
      { assetId: `${dedupedStyle.key}@${dedupedStyle.version}` },
      dedupedStyle,
    ),
    true,
  );
});
