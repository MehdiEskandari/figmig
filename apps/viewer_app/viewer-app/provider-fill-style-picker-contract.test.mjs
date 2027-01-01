import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

test('Fill Libraries combines exact provider styles without inserting them into document nodes', () => {
  assert.match(viewerSource, /mergeProviderFillStyleCatalogs\(data\)/);
  assert.match(viewerSource, /providerFillStylesForFilter\(providerFillStyles, activeLibraryFilter\)/);
  assert.match(viewerSource, /nodeById\.get\(styleId\) \|\| providerFillStyleById\.get\(styleId\)/);
  assert.match(viewerSource, /styleNodeByRef\.set\(key, style\)/);
  assert.doesNotMatch(viewerSource, /nodes\.push\([^\n]*providerFillStyle/);
});

test('provider styles retain Figma group paths in grid, list, and search results', () => {
  assert.match(viewerSource, /group: nameParts\.slice\(0, -1\)\.join\('\/'\)/);
  assert.match(viewerSource, /libraryStyleGroups\.push\(\{ name: entry\.group, entries: \[entry\] \}\)/);
  assert.match(viewerSource, /libraryGridRowsMarkup\(group\.entries\)/);
  assert.match(viewerSource, /design-color-picker-library-group-row/);
  assert.match(viewerSource, /libraryVariableMarkup \|\| libraryStyleMarkup \? ''/);
  assert.match(
    viewerSource,
    /data-color-picker-library-list="true">\s*\$\{libraryVariableMarkup \|\| libraryStyleMarkup[\s\S]*?\$\{libraryVariableMarkup\}\s*\$\{libraryStyleMarkup\}/,
  );
});

test('solid provider styles are writable while unresolved multi-paint styles fail closed', () => {
  assert.match(viewerSource, /styleNode\.catalogOnly === true && styleNode\.applicationStatus !== 'ready'/);
  assert.match(viewerSource, /editable multi-paint definition is not available yet/);
  assert.match(
    viewerSource,
    /if \(applyDocumentStyleToSelection\(menuOption\.dataset\.designValue \|\| '', \{ collection \}\)\)/,
  );
});

test('Grid styles fail closed only when their editable guide definition is unavailable', () => {
  const applySource = functionSource('applyDocumentStyleToSelection', 'updateLinkedNodesForStyle');
  const gridGuardPosition = applySource.indexOf("styleKind === 'GRID' && !Array.isArray(styleNode.layoutGrids)");
  const selectionPosition = applySource.indexOf('selectedLocalInspectorTarget()');
  const paintPatchPosition = applySource.indexOf('paintStylePatch(styleNode, collection)');

  assert.match(
    viewerSource,
    /showDocumentLibraries \? localStyleNodes\('FILL'\) : \[\]/,
    'Fill Libraries must offer only canonical Fill style definitions',
  );
  assert.notEqual(gridGuardPosition, -1, 'Unresolved Grid styles need an explicit definition guard');
  assert.ok(gridGuardPosition < selectionPosition, 'Unresolved Grid styles must be rejected before selection mutation starts');
  assert.ok(gridGuardPosition < paintPatchPosition, 'Unresolved Grid styles must return before any paint patch can run');

  const hints = [];
  const buildApply = new Function(
    'nodeById',
    'providerFillStyleById',
    'flashToolHint',
    'selectedLocalInspectorTarget',
    `${applySource}; return applyDocumentStyleToSelection;`,
  );
  const applyStyle = buildApply(
    new Map([['grid-style', {
      id: 'grid-style',
      name: 'iOS Safe Area',
      styleType: 'GRID',
      layoutGrids: null,
    }]]),
    new Map(),
    (message, duration) => hints.push({ message, duration }),
    () => {
      throw new Error('An unresolved Grid style must return before reading the selected layer');
    },
  );

  assert.equal(applyStyle('grid-style', { collection: 'fills' }), false);
  assert.deepEqual(hints, [{
    message: 'This grid style is visible, but its editable guide definition is not available yet.',
    duration: 2200,
  }]);
});

test('provider style swatches use circular style paint and bounded thumbnail ownership', () => {
  assert.match(viewerSource, /loading="lazy"/);
  assert.match(viewerSource, /entry\.thumbnailUrl \? ' has-thumbnail' : ''/);
  assert.match(viewerCss, /design-color-picker-library-grid-swatch\.is-style/);
  assert.match(viewerCss, /border-radius: 50%/);
  assert.match(viewerCss, /object-fit: cover/);
});

test('provider style rows expose the audited read-only View color style dialog', () => {
  assert.match(viewerSource, /aria-label="Edit style"[^>]*aria-haspopup="dialog"/);
  assert.match(viewerSource, /role="dialog" aria-label="View color style"/);
  assert.match(viewerSource, /data-provider-fill-style-viewer-close="true"/);
  assert.doesNotMatch(viewerSource, /This remote library style is view-only\./);
  assert.match(viewerSource, /providerFillStyleViewerInert\.closest\('\[data-provider-fill-style-viewer\]'\)/);
  assert.match(viewerSource, /setAttribute\?\.\('aria-expanded', 'false'\)/);
  assert.match(viewerSource, /providerFillStyleViewer\?\.focus\?\.\(\{ preventScroll: true \}\)/);
  assert.match(viewerSource, /267 \+ viewedProviderPaints\.length \* 32 \+ \(viewedProviderDescription \? 29 : 0\)/);
  assert.match(viewerSource, /definitionStatus === 'missing-image-resource'/);
  assert.match(viewerSource, /design-provider-fill-style-viewer-missing-icon[^>]*aria-hidden="true">\?<\/span>/);
  assert.match(viewerSource, /design-provider-fill-style-viewer-description/);
  assert.match(viewerCss, /\.design-provider-fill-style-viewer\s*\{[^}]*width: 304px;/s);
  assert.match(viewerCss, /grid-template-rows: 40px 138px 37px 40px minmax\(0, 1fr\)/);
  assert.match(viewerCss, /\.design-provider-fill-style-viewer\.has-description\s*\{[^}]*grid-template-rows: 40px 138px 37px 29px 40px minmax\(0, 1fr\)/s);
  assert.match(viewerCss, /\.design-provider-fill-style-viewer-preview-paint\s*\{[^}]*width: 272px;[^}]*height: 104px;/s);
  assert.match(viewerCss, /\.design-provider-fill-style-viewer-missing-icon\s*\{[^}]*width: 16px;[^}]*height: 16px;/s);
});
